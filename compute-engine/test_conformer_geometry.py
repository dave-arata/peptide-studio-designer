"""Small offline fixtures for conformer generation and constrained minimization."""
import importlib.util
import json
import math
import sys
import unittest
from unittest.mock import patch

import studio_conformer_geometry as geometry


class SettingsTests(unittest.TestCase):
    def test_valid_without_rdkit(self):
        raw = dict(seed=0, count=32, attempts=500, steps=2000, cluster=0.1, prune=5, fixed='1, 2',
                   restraints='angle 1 2 3 15 100 10\ntorsion 1 2 3 4 -180 180 10\nposition 5 0 10')
        with patch.dict(sys.modules, {'rdkit': None}):
            self.assertEqual(geometry.validate(raw), geometry.defaults() | raw)
            self.assertEqual(geometry.validate({}), geometry.defaults())
            self.assertEqual(geometry.validate(dict(fixed='   ', restraints=' \n ')), geometry.defaults())
            geometry.validate_indices(raw, 5)
            with self.assertRaisesRegex(ValueError, 'last source atom'):
                geometry.validate_indices(raw, 4)

    def test_invalid_settings(self):
        for settings in (None, {'extra': 'x'}, dict(mode='Auto'), dict(method='Automatic'), dict(force='mmff'),
                         dict(seed=-1), dict(seed=2**31), dict(count=0), dict(count=33), dict(count=True),
                         dict(attempts=501), dict(attempts=1.0), dict(steps=0), dict(steps=2001),
                         dict(cluster=0), dict(cluster=math.nan), dict(prune=False), dict(prune=5.1),
                         dict(chirality='false'), dict(macrocycle=1), dict(smallRing=0),
                         dict(force='None', mode='Minimize supplied'),
                         dict(force='None', restraints='position 1 0.4 2'),
                         dict(fixed='1,2', restraints='distance 1 2 1 2 10')):
            with self.subTest(settings=settings), self.assertRaises(ValueError):
                geometry.validate(settings)

    def test_strict_ids_and_restraint_grammar(self):
        for text in ('1,', '2,2', '0', '1 2', '-1', '129', '2.0', '1,,2', 'x'):
            with self.subTest(text=text), self.assertRaises(ValueError):
                geometry.validate(dict(fixed=text))
        for text in ('unsupported 1 2 3', 'distance 1 1 2 3 10', 'position 0 2 100', 'position 1 2 inf',
                     'position 1 2 -5', 'angle 1 2 3 -2 60 5', 'distance 1 2 3 1 5', 'distance 1 2 3 5',
                     'torsion 1 2 3 4 -181 160 5', 'angle 1 2 3 90 181 10', 'position 1 0 100001',
                     'angle 1 2 3 90 100 10\nangle 3 2 1 10 20 10', 'position 1 nan 10',
                     '\n'.join(f'position {i+1} 0.3 20' for i in range(33))):
            with self.subTest(text=text), self.assertRaises(ValueError):
                geometry.validate(dict(restraints=text))


@unittest.skipUnless(importlib.util.find_spec('rdkit'), 'Optional RDKit runtime')
class GeometryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from rdkit import Chem
        from rdkit.Chem import AllChem
        cls.chem = Chem
        cls.ff = AllChem

    def make(self, text='CCO'):
        mol = self.chem.AddHs(self.chem.MolFromSmiles(text))
        self.assertEqual(self.ff.EmbedMolecule(mol, randomSeed=42), 0)
        return self.chem.RemoveHs(mol)

    def block(self, data):
        self.assertIn('V2000', data)
        mol = self.chem.MolFromMolBlock(data, removeHs=False, strictParsing=True)
        self.assertIsNotNone(mol)
        self.assertTrue(mol.GetConformer().Is3D())
        return mol

    def test_no_optimization_methods_seeds_and_pruning(self):
        mol = self.chem.MolFromSmiles('CCO')
        for method in geometry.METHODS:
            with self.subTest(method=method):
                p = dict(method=method, count=3, prune=0, seed=2147483647, force='None')
                result = geometry.generate(mol, p)
                self.assertEqual(result, geometry.generate(mol, p))
                self.assertEqual(result, json.loads(json.dumps(result, allow_nan=False)))
                self.assertEqual(result['attempts'], 3)
                self.assertEqual([r['seed'] for r in result['rows']], [2147483647, 0, 1])
                self.assertEqual([r['cluster'] for r in result['rows']], [1]*3)
                for row in result['rows']:
                    self.assertEqual(row['mol'], row['beforeMol'])
                    self.assertEqual(row['steps'], 0)
                    self.assertIsNone(row['before'])
                    self.assertIsNone(row['energy'])
                    self.assertIsNone(row['converged'])
                pruned = geometry.generate(mol, dict(p, prune=4))
                self.assertEqual(pruned['rows'], result['rows'][:1])
                self.assertEqual(pruned['failures'], {'Pruned': 2})
        self.assertEqual(mol.GetNumConformers(), 0)

    def test_force_energy_and_observed_steps_match_independent_runs(self):
        src = self.make()
        for force in geometry.FORCES[1:]:
            def reference(cap):
                m = self.chem.AddHs(src, addCoords=True)
                if force == 'UFF':
                    f = self.ff.UFFGetMoleculeForceField(m)
                else:
                    props = self.ff.MMFFGetMoleculeProperties(m, mmffVariant=force)
                    f = self.ff.MMFFGetMoleculeForceField(m, props)
                f.Initialize()
                initial = f.CalcEnergy()
                result = f.Minimize(maxIts=cap)
                return result, initial, f.CalcEnergy()
            with self.subTest(force=force):
                settings = dict(mode='Minimize supplied', force=force, count=16)
                result = geometry.generate(src, settings)
                self.assertEqual(result['attempts'], 1)
                row, = result['rows']
                self.assertTrue(row['converged'])
                self.assertGreater(row['steps'], 1)
                self.assertLess(row['steps'], 200)
                self.assertLess(row['energy'], row['before'])
                self.assertNotEqual(row['mol'], row['beforeMol'])
                self.assertEqual(reference(row['steps']-1)[0], 1)
                status, initial, final = reference(row['steps'])
                self.assertEqual(status, 0)
                self.assertAlmostEqual(initial, row['before'])
                self.assertAlmostEqual(final, row['energy'])
                short = geometry.generate(src, dict(settings, steps=2))
                limit, = short['rows']
                self.assertEqual(limit['steps'], 2)
                self.assertFalse(limit['converged'])
                self.assertAlmostEqual(reference(2)[2], limit['energy'])
                self.assertTrue(any('step limit' in x for x in short['warnings']))

    def test_anchor_coordinates_and_source_order_are_preserved(self):
        src = self.make('CCCOCC')
        src.SetProp('_Name', 'private title')
        for atom in src.GetAtoms():
            atom.SetAtomMapNum(atom.GetIdx()+11)
        original = self.chem.MolToMolBlock(src)
        for mode in geometry.MODES:
            with self.subTest(mode=mode):
                report = geometry.generate(src, dict(mode=mode, fixed='1,2,3', count=2, prune=0))
                self.assertTrue(report['rows'])
                for row in report['rows']:
                    for key in ('beforeMol', 'mol'):
                        self.assertNotIn('private title', row[key])
                        output = self.block(row[key])
                        self.assertEqual([a.GetAtomMapNum() for a in output.GetAtoms()], list(range(11, 17)))
                        for i in range(3):
                            point = output.GetConformer().GetAtomPosition(i)
                            self.assertLess((src.GetConformer().GetAtomPosition(i)-point).Length(), 0.0001)
                self.assertEqual(self.chem.MolToMolBlock(src), original)

    def test_restraints_in_both_force_field_families(self):
        src = self.make('CCCC')
        terms = ('position 1 0.25 100\ndistance 1 3 2.0 3.0 100\n'
                 'angle 1 2 3 95 115 10\ntorsion 1 2 3 4 -60 -45 5')
        for force in ('MMFF94s', 'UFF'):
            with self.subTest(force=force):
                p = dict(mode='Minimize supplied', force=force)
                report = geometry.generate(src, dict(p, restraints=terms))
                row, = report['rows']
                self.assertLess(row['energy'], row['before'])
                self.assertTrue(any('Position penalties' in x for x in report['warnings']))
                simple, = geometry.generate(src, p)['rows']
                self.assertNotEqual(row['mol'], simple['mol'])

    def test_preserve_declared_stereo_and_report_separate_clusters(self):
        for text in ('N[C@@H](C)C(=O)O', 'F/C=C/C'):
            with self.subTest(text=text):
                src = self.chem.MolFromSmiles(text)
                row, = geometry.generate(src, dict(count=1))['rows']
                self.assertEqual(self.chem.MolToSmiles(self.block(row['mol'])), self.chem.MolToSmiles(src))
        source = self.chem.MolFromSmiles('C1CCCCCCCCCCC1')
        params = dict(count=4, prune=0, cluster=0.1, smallRing=True, macrocycle=True)
        fine = geometry.generate(source, params)
        coarse = geometry.generate(source, dict(params, cluster=5))
        self.assertGreater(len({x['cluster'] for x in fine['rows']}), 1)
        self.assertEqual({x['cluster'] for x in coarse['rows']}, {1})
        self.assertEqual([x['mol'] for x in coarse['rows']], [x['mol'] for x in fine['rows']])

    def test_missing_force_parameters_do_not_fall_back(self):
        for text, force in [('B(O)O', 'MMFF94'), ('B(O)O', 'MMFF94s'), ('[Xe]', 'UFF')]:
            with self.subTest(force=force), patch.object(geometry, '_embed') as embed:
                with self.assertRaisesRegex(ValueError, force+' lacks parameters'):
                    geometry.generate(self.chem.MolFromSmiles(text), dict(force=force))
                embed.assert_not_called()

    def test_bad_input_and_absent_3d_rejected(self):
        flat = self.chem.MolFromSmiles('CCO')
        self.ff.Compute2DCoords(flat)
        duplicated = self.make()
        duplicated.AddConformer(duplicated.GetConformer(), assignId=True)
        overlap = self.make()
        overlap.GetConformer().SetAtomPosition(1, overlap.GetConformer().GetAtomPosition(0))
        for m, params in [(flat, dict(fixed='1')), (duplicated, dict(fixed='2')),
                          (flat, dict(mode='Minimize supplied')), (overlap, dict(mode='Minimize supplied')),
                          (flat, dict(restraints='position 4 0.5 100')), (self.make(), dict(fixed='4')),
                          (self.chem.AddHs(flat), {}), (self.chem.MolFromSmiles('C.C'), {}),
                          (self.chem.MolFromSmiles('C'*129), {}), (self.chem.MolFromSmarts('CC'), {})]:
            with self.subTest(params=params), self.assertRaises(ValueError):
                geometry.generate(m, params)

    def test_failed_slots_and_embedding_trials_are_not_conflated(self):
        real = geometry._embed
        def first_failure(work, src, p, seed, anchors, errors):
            if seed == 42:
                errors['INITIAL_COORDS'] += 3
                return False
            return real(work, src, p, seed, anchors, errors)
        with patch.object(geometry, '_embed', first_failure):
            result = geometry.generate(self.chem.MolFromSmiles('CCO'), dict(count=2, force='None'))
        self.assertEqual(result['attempts'], 2)
        self.assertEqual(result['failures'], {'Embedding': 1})
        self.assertGreaterEqual(result['embedFailures']['INITIAL_COORDS'], 3)
        self.assertEqual([r['index'] for r in result['rows']], [2])
        self.assertEqual(len(result['rows'])+sum(result['failures'].values()), result['attempts'])


if __name__ == '__main__':
    unittest.main()
