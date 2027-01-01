"""Offline ligand overlap fixtures and known-transform acceptance checks."""
import importlib.util
import json
import math
import unittest
from unittest.mock import patch

import studio_pose_shape as shapes


@unittest.skipUnless(importlib.util.find_spec('rdkit'), 'Optional RDKit runtime')
class ShapeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from rdkit import Chem
        from rdkit.Chem import AllChem
        cls.chem = Chem
        cls.embed = AllChem

    def molecule(self, smiles):
        mol = self.chem.AddHs(self.chem.MolFromSmiles(smiles))
        self.assertEqual(self.embed.EmbedMolecule(mol, randomSeed=4), 0)
        return self.chem.RemoveHs(mol)

    def request(self, reference, probe, method='current', **options):
        params = dict(reference=self.chem.MolToMolBlock(reference),
                      probe=self.chem.MolToMolBlock(probe), method=method, **options)
        original = params.copy()
        result = shapes.shape(params)
        self.assertEqual(params, original)
        json.dumps(result, allow_nan=False)
        return result

    def test_rigid_transform_saved_copy_and_independent_scores(self):
        import numpy as np
        from rdkit.Chem import rdShapeAlign
        ref = self.molecule('Cc1ccc(C(=O)O)cc1')
        probe = self.chem.Mol(ref)
        for i, (x, y, z) in enumerate(ref.GetConformer().GetPositions()):
            probe.GetConformer().SetAtomPosition(i, (31-z, -21-x, 16+y))
        original = self.request(ref, probe)
        self.assertEqual(original['before'], original['after'])
        self.assertEqual(original['before']['overlap'], 0)
        self.assertEqual(original['originalMatches'], [])
        self.assertEqual(original['alignedMol'], '')
        self.assertIsNone(original['transform'])
        for method in ('shape', 'feature'):
            with self.subTest(method=method), patch.object(rdShapeAlign, 'AlignMol', wraps=rdShapeAlign.AlignMol) as align:
                result = self.request(ref, probe, method)
                self.assertEqual(align.call_args.kwargs['useColors'], method == 'feature')
                self.assertEqual(align.call_args.kwargs['opt_param'], 0.5 if method == 'feature' else 1.0)
                self.assertEqual(result['before'], original['before'])
                self.assertEqual(result['originalProbeFeatures'], original['probeFeatures'])
                self.assertGreater(result['after']['tanimoto'], 0.99)
                self.assertEqual(result['after']['matched'], len(result['referenceFeatures']))
                for score in ('usr', 'usrcat'):
                    self.assertAlmostEqual(result['before'][score], 1., places=6)
                    self.assertEqual(result['before'][score], result['after'][score])
                t = np.array(result['transform'])
                self.assertAlmostEqual(np.linalg.det(t[:3, :3]), 1.0, places=6)
                saved = shapes.read_pose(result['alignedMol'])
                source = shapes.read_pose(self.chem.MolToMolBlock(probe))
                xyz = source.GetConformer().GetPositions() @ t[:3, :3].T+t[:3, 3]
                np.testing.assert_allclose(saved.GetConformer().GetPositions(), xyz, atol=0.00006)
                again = self.request(ref, saved)
                for key in ('tanimoto', 'referenceProtrusion', 'probeProtrusion', 'overlap', 'matched'):
                    self.assertEqual(result['after'][key], again['before'][key])

    def test_same_positions_different_chemistry_and_directional_protrusion(self):
        ref = self.molecule('CCO')
        probe = self.molecule('CCF')
        for i, point in enumerate(ref.GetConformer().GetPositions()):
            probe.GetConformer().SetAtomPosition(i, point)
        result = self.request(ref, probe)
        a, b = result['before'], self.request(probe, ref)['before']
        self.assertEqual(a['usr'], 1.)
        self.assertLess(a['usrcat'], 0.99)
        self.assertEqual(a['matched'], 0)
        self.assertEqual({f['type'] for f in result['referenceFeatures']}, {'Donor', 'Acceptor'})
        self.assertEqual(a['tanimoto'], b['tanimoto'])
        self.assertEqual(a['overlap'], b['overlap'])
        self.assertGreater(a['referenceProtrusion'], a['probeProtrusion'])
        self.assertEqual(a['referenceProtrusion'], b['probeProtrusion'])
        self.assertAlmostEqual(a['overlap'], a['referenceVolume']*(1-a['referenceProtrusion']))
        self.assertAlmostEqual(a['overlap'], a['probeVolume']*(1-a['probeProtrusion']))
        self.assertAlmostEqual(a['tanimoto'], a['overlap']/(a['referenceVolume']+a['probeVolume']-a['overlap']))

    def test_centers_directions_formal_charge_and_atom_numbers(self):
        import numpy as np
        ref = self.molecule('[NH3+]C(Cc1ccccc1)C(=O)[O-]')
        result = self.request(ref, ref)
        points = result['referenceFeatures']
        self.assertEqual(result['after']['matched'], len(points))
        self.assertEqual(result['before']['tanimoto'], 1.0)
        self.assertEqual({f['type'] for f in points},
                         {'Positive', 'Negative', 'Donor', 'Acceptor', 'Aromatic', 'Hydrophobic'})
        for f in points:
            self.assertTrue(all(1 <= i <= ref.GetNumAtoms() for i in f['atoms']))
            if f['type'] in ('Positive', 'Negative'):
                charge = ref.GetAtomWithIdx(f['atoms'][0]-1).GetFormalCharge()
                self.assertEqual(charge, 1 if f['type'] == 'Positive' else -1)
            if f['type'] in ('Donor', 'Acceptor', 'Aromatic'):
                self.assertAlmostEqual(np.linalg.norm(f['direction']), 1.0)
                self.assertEqual(f['axial'], f['type'] == 'Aromatic')
            if f['axial']:
                xyz = ref.GetConformer().GetPositions()[np.array(f['atoms'])-1]
                self.assertLess(np.max(abs((xyz-f['position']) @ f['direction'])), 0.05)
        neutral = self.molecule('CN(C)C')
        types = {f['type'] for f in self.request(neutral, neutral)['referenceFeatures']}
        self.assertNotIn('Positive', types)
        self.assertNotIn('Donor', types)

    def test_assignment_respects_tolerance_type_cardinality_and_axial_angles(self):
        def point(i, x, sign=1, kind='Donor'):
            return dict(id=i, position=[x, 0., 0.], type=kind,
                        direction=[0., sign, 0.], axial=kind == 'Aromatic')
        # Nearest-first greedy matching would leave the second donor unmatched.
        ref = [point(1, 0.), point(2, 1.), point(3, 2., kind='Aromatic'), point(4, 2., kind='Acceptor')]
        probe = [point(1, 0.25), point(2, -0.75, -1), point(3, 2., -1, 'Aromatic')]
        self.assertEqual(len(shapes._matches(ref, probe, 0.74)), 2)
        pairs = shapes._matches(ref, probe, 0.75)
        self.assertEqual({(row['reference'], row['probe'], row['angle']) for row in pairs},
                         {(1, 2, 180.), (2, 1, 0.), (3, 3, 0.)})

    def test_two_atom_geometry_without_usr_or_features(self):
        ref = self.molecule('CC')
        result = self.request(ref, ref, 'feature')
        self.assertIsNone(result['after']['usr'])
        self.assertIsNone(result['before']['usrcat'])
        self.assertEqual(result['after']['matched'], 0)
        self.assertTrue(any('USR' in msg for msg in result['warnings']))
        self.assertTrue(any('No display features' in msg for msg in result['warnings']))

    def test_remote_boxes_do_not_allocate_the_gap(self):
        ref = self.molecule('CCO')
        probe = self.chem.Mol(ref)
        for i, xyz in enumerate(ref.GetConformer().GetPositions()):
            probe.GetConformer().SetAtomPosition(i, xyz+900.)
        result = self.request(ref, probe)
        for key in ('probeProtrusion', 'referenceProtrusion'):
            self.assertEqual(result['before'][key], 1.)
        self.assertEqual(result['before']['overlap'], 0.)
        self.assertEqual(result['before']['referenceVolume'], result['before']['probeVolume'])
        probe.GetConformer().SetAtomPosition(0, (0., 0., 0.))
        with self.assertRaisesRegex(ValueError, 'grid limit'):
            self.request(ref, probe)

    def test_reject_bad_schemas_and_coordinates(self):
        ref = self.molecule('CCO')
        block = self.chem.MolToMolBlock(ref)
        params = dict(method='current', probe=block, reference=block)
        for overrides in [dict(method='guess'), dict(atoms=[1,2]), dict(probe=block+'$$$$'),
                          dict(reference=self.chem.MolToMolBlock(self.chem.AddHs(ref, addCoords=True))),
                          *(dict(tolerance=x) for x in (0.0, 5.01, False, math.inf, math.nan, '1', None))]:
            with self.subTest(overrides=list(overrides)), self.assertRaises(ValueError):
                shapes.shape(params | overrides)

    def test_reject_nonrigid_proposal(self):
        from rdkit.Chem import rdShapeAlign
        def distort(reference, probe, **kwargs):
            probe.GetConformer().SetAtomPosition(1, (11., 22., 33.))
            return 1., 1.
        mol = self.molecule('CCO')
        with patch.object(rdShapeAlign, 'AlignMol', side_effect=distort):
            with self.assertRaisesRegex(ValueError, 'rigid shape fit'):
                self.request(mol, mol, 'shape')


if __name__ == '__main__':
    unittest.main()
