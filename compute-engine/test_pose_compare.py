"""Offline checks for the coordinate frame, chemistry and atom-map contract."""
import importlib.util
import json
import math
import unittest
from unittest.mock import patch

import studio_pose_compare as pose


@unittest.skipUnless(importlib.util.find_spec('rdkit'), 'Optional RDKit runtime')
class PoseTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import numpy as np
        from rdkit import Chem
        from rdkit.Chem import AllChem
        cls.np, cls.chem, cls.ff = np, Chem, AllChem

    def mol(self, smiles='CCOC(=O)c1ccccc1', seed=42):
        mol = self.chem.AddHs(self.chem.MolFromSmiles(smiles))
        self.assertEqual(self.ff.EmbedMolecule(mol, randomSeed=seed), 0)
        return self.chem.RemoveHs(mol)

    def block(self, mol):
        return self.chem.MolToMolBlock(mol)

    def compare(self, method, probe, reference=None, pairs=None):
        params = dict(probe=self.block(probe), reference=self.block(reference if reference is not None else probe),
                      method=method, atomMap=[] if pairs is None else pairs)
        original = json.dumps(params)
        result = pose.compare(params)
        self.assertEqual(original, json.dumps(params))
        self.assertEqual(result, json.loads(json.dumps(result, allow_nan=False)))
        self.assertEqual(result['method'], method)
        self.assertTrue(result['rdkit'])
        for field, key in [('originalRmsd', 'before'), ('alignedRmsd', 'after')]:
            if result[field] is not None:
                self.assertAlmostEqual(result[field], math.sqrt(sum(p[key]**2 for p in result['pairs'])
                                                              / len(result['pairs'])), places=10)
            else:
                self.assertTrue(all(p[key] is None for p in result['pairs']))
        if result['transform'] is not None:
            matrix = self.np.array(result['transform'])
            self.assertAlmostEqual(self.np.linalg.det(matrix[:3, :3]), 1.0, places=6)
            xyz = pose.read_pose(params['probe']).GetConformer().GetPositions()
            actual = pose.read_pose(result['alignedMol']).GetConformer().GetPositions()
            self.np.testing.assert_allclose(actual, xyz @ matrix[:3, :3].T + matrix[:3, 3], atol=0.000051, rtol=0)
        return result

    def transformed(self, mol):
        moved = self.chem.Mol(mol)
        for i, (x, y, z) in enumerate(mol.GetConformer().GetPositions()):
            moved.GetConformer().SetAtomPosition(i, (-y+4, x-7, z+2))
        return moved

    def test_rigid_motion_preserves_input_error_and_round_trips(self):
        ref = self.mol()
        moved = self.transformed(ref)
        fixed = self.compare('fixed', moved, ref)
        self.assertGreater(fixed['originalRmsd'], 7.)
        self.assertIsNone(fixed['transform'])
        self.assertFalse(fixed['alignedMol'])
        fit = self.compare('fit', moved, ref)
        self.assertAlmostEqual(fit['originalRmsd'], fixed['originalRmsd'])
        self.assertLess(fit['alignedRmsd'], 1e-10)
        self.assertEqual(fit['coverage'], {'probe': 1, 'reference': 1})
        self.assertAlmostEqual(self.compare('fixed', pose.read_pose(fit['alignedMol']), ref)['originalRmsd'], 0)
        self.assertEqual([x['before'] for x in fit['pairs']], [x['before'] for x in fixed['pairs']])

    def test_symmetry_maps_reordered_equivalent_atoms(self):
        ref = self.mol('CC(C)CO')
        probe = self.chem.RenumberAtoms(ref, [2, 1, 0, 3, 4])
        self.assertGreater(self.compare('fit', probe, ref)['alignedRmsd'], 0.2)
        sym = self.compare('symmetry', probe, ref)
        self.assertLess(sym['alignedRmsd'], 1e-10)
        self.assertLess(sym['bestFixedRmsd'], 1e-10)
        self.assertEqual(sym['bestFixedMap'], [[1, 3], [2, 2], [3, 1], [4, 4], [5, 5]])
        self.assertEqual(sym['limits']['matchesEvaluated'], 2)
        # Reorder non-equivalent atoms as well, then apply independent displacement.
        other = self.transformed(self.chem.RenumberAtoms(ref, [4, 1, 2, 3, 0]))
        with self.assertRaisesRegex(ValueError, 'atom order'):
            self.compare('fixed', other, ref)
        fitted = self.compare('symmetry', other, ref)
        self.assertLess(fitted['alignedRmsd'], 1e-10)
        self.assertGreater(fitted['originalRmsd'], 5.)
        self.assertLessEqual(fitted['bestFixedRmsd'], fitted['originalRmsd'])

    def test_symmetry_never_silently_truncates(self):
        mol = self.mol('C1CCCCC1')
        with patch.object(pose, 'MAX_MATCHES', 11):
            with self.assertRaisesRegex(ValueError, '11 maps'):
                self.compare('symmetry', mol)
        with patch.object(pose, 'MAX_MATCHES', 12):
            self.assertEqual(self.compare('symmetry', mol)['limits']['matchesEvaluated'], 12)

    def test_symmetry_keeps_pyrrole_and_pyridine_nitrogens_distinct(self):
        ring = self.mol('c1cnc[nH]1')
        reordered = self.chem.RenumberAtoms(ring, [1, 0, 4, 3, 2])
        result = self.compare('symmetry', reordered, ring)
        self.assertEqual(result['limits']['matchesEvaluated'], 1)
        self.assertEqual(result['pairs'][2]['reference'], 5)
        self.assertEqual(result['pairs'][4]['reference'], 3)

    def test_chirality_and_graph(self):
        a, b = self.mol('C[C@H](F)Cl'), self.mol('C[C@@H](F)Cl')
        for method in ('fixed', 'fit', 'symmetry', 'tfd', 'map'):
            pairs = [[i, i] for i in range(1, 5)] if method == 'map' else []
            with self.subTest(method=method), self.assertRaisesRegex(ValueError, 'stereochemistry'):
                self.compare(method, a, b, pairs)
        for s, t in [('CCCC', 'C=CCC'), ('C/C=C/C', 'C/C=C\\C'), ('CCN', 'CC[NH3+]'),
                     ('[13CH3]CC', 'CCC'), ('CC(C)C', 'CCCC')]:
            with self.subTest(s=s, t=t), self.assertRaises(ValueError):
                self.compare('symmetry', self.mol(s), self.mol(t))
        a = self.mol('CCCC')
        mirror = self.chem.Mol(a)
        for i, (x, y, z) in enumerate(a.GetConformer().GetPositions()):
            mirror.GetConformer().SetAtomPosition(i, (-x, y, z))
        self.assertGreater(self.compare('fit', mirror, a)['alignedRmsd'], 0.02)

    def test_user_map_with_partial_ring(self):
        probe, ref = self.mol('Cc1ccccc1'), self.mol('Oc1ccccc1')
        pairs = [[x, x] for x in range(2, 8)]
        result = self.compare('map', probe, ref, pairs)
        self.assertAlmostEqual(result['coverage']['probe'], 6/7)
        self.assertEqual(len(result['pairs']), 6)
        self.assertEqual(result['pairs'][0]['probe'], 2)
        self.assertTrue(result['warnings'])
        self.assertLess(result['alignedRmsd'], 0.2)
        for invalid in [[], pairs[:2], pairs+[[1, 1]], pairs+[[2, 3]], pairs+[[8, 8]], pairs+[[0, 0]],
                        pairs+[[True, 1]], pairs+['4:3'], [[2, 2], [3, 4], [4, 3]], pairs+[[1.0, 1]]]:
            with self.subTest(pairs=invalid), self.assertRaises(ValueError):
                self.compare('map', probe, ref, invalid)
        with self.assertRaises(ValueError):
            self.compare('fit', probe, probe, pairs)

    def test_known_torsion_and_ring(self):
        from rdkit.Chem import rdMolTransforms as transform
        ref = self.mol('CCCC')
        a, b = (self.chem.Mol(ref) for _ in range(2))
        transform.SetDihedralDeg(a.GetConformer(), 0, 1, 2, 3, 60)
        transform.SetDihedralDeg(b.GetConformer(), 0, 1, 2, 3, -60)
        result = self.compare('tfd', a, b)
        self.assertAlmostEqual(result['tfd'], 120/180, places=3)
        self.assertEqual(result['torsions'], 1)
        self.assertFalse(result['alignedMol'])
        self.assertIsNone(result['alignedRmsd'])
        ring = self.mol('C1CCCCC1')
        self.assertAlmostEqual(self.compare('tfd', ring, self.transformed(ring))['tfd'], 0)
        with self.assertRaisesRegex(ValueError, 'No supported torsions'):
            self.compare('tfd', self.mol('CCO'))

    def test_o3a_and_unavailable_parameters(self):
        mol = self.mol('CC(=O)Nc1ccccc1')
        result = self.compare('o3a', self.mol('c1ccccc1O'), mol)
        self.assertGreater(result['o3a'], 0.)
        self.assertLess(result['coverage']['reference'], 1.)
        self.assertGreaterEqual(len(result['pairs']), 3)
        self.assertTrue(result['warnings'])
        self.assertLess(result['alignedRmsd'], result['originalRmsd'])
        with self.assertRaisesRegex(ValueError, 'MMFF94 lacks parameters'):
            self.compare('o3a', self.mol('B(O)(O)O'))

    def test_incomplete_invalid_and_unsupported_inputs(self):
        mol = self.mol('CCO')
        b = self.block(mol)
        for settings in (None, {}, dict(method='other'), dict(method='map', probe=b, reference=b, atomMap=''),
                         dict(method='fit', probe=b, reference=b, overwrite=True)):
            with self.subTest(settings=settings), self.assertRaises(ValueError):
                pose.compare(settings)
        flat = self.chem.MolFromSmiles('CCO')
        self.ff.Compute2DCoords(flat)
        for invalid in (b.replace('3D', '2D'), b.replace('V2000', 'V3000'), ' ' * 65000, b+b,
                        b.replace('V2000', 'V2000\0'), b.replace('  3  2', ' 97  2'),
                        self.block(flat), self.block(self.chem.AddHs(mol, addCoords=True)),
                        self.block(self.mol('CC.C')), b+'\n$$$$\n'):
            with self.subTest(block=invalid[:55]), self.assertRaises(ValueError):
                pose.read_pose(invalid)
        for i in range(3):
            mol.GetConformer().SetAtomPosition(i, (i, i, i))
        with self.assertRaisesRegex(ValueError, 'non-collinear'):
            self.compare('fit', mol)
        mol.GetConformer().SetAtomPosition(1, (0, 0, 0))
        with self.assertRaisesRegex(ValueError, 'overlapping'):
            pose.read_pose(self.block(mol))
        ethane = self.mol('CC')
        self.assertEqual(self.compare('fixed', ethane)['originalRmsd'], 0.)
        with self.assertRaisesRegex(ValueError, 'non-collinear'):
            self.compare('fit', ethane)


if __name__ == '__main__':
    unittest.main()

