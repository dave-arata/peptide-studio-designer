"""Offline 3D descriptor, radius, charge and failure-path checks."""
from hashlib import sha256
import importlib.util
import json
import math
import subprocess
import unittest
from unittest.mock import patch

import studio_properties3d as props


@unittest.skipUnless(importlib.util.find_spec('rdkit'), 'Needs local RDKit')
class PropertyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import numpy as np
        from rdkit import Chem
        from rdkit.Chem import AllChem
        cls.np, cls.chem, cls.embed = np, Chem, AllChem

    def molecule(self, smiles='CCOC(=O)c1ccccc1'):
        mol = self.chem.AddHs(self.chem.MolFromSmiles(smiles))
        self.assertEqual(self.embed.EmbedMolecule(mol, randomSeed=41), 0)
        return self.chem.RemoveHs(mol)

    def read(self, mol, **options):
        text = self.chem.MolToMolBlock(mol)
        p = dict(mol=text, **options)
        result = props.review(p)
        self.assertEqual(p, dict(mol=text, **options))
        self.assertEqual(result['sha256'], sha256(text.encode()).hexdigest())
        json.dumps(result, allow_nan=False)
        return result, {r['id']: r['value'] for r in result['scalars']}

    def test_inertia_and_plane_checked_independently(self):
        np = self.np
        m = self.molecule()
        data, s = self.read(m)
        rounded = props.read_pose(self.chem.MolToMolBlock(m))
        xyz = rounded.GetConformer().GetPositions()
        mass = np.array([a.GetMass() for a in rounded.GetAtoms()])
        centered = xyz - np.average(xyz, axis=0, weights=mass)
        scatter = (centered.T * mass) @ centered
        pmi = np.linalg.eigvalsh(np.eye(3)*np.trace(scatter) - scatter)
        np.testing.assert_allclose([s['PMI1'], s['PMI2'], s['PMI3']], pmi, atol=1e-8)
        self.assertAlmostEqual(s['NPR1'], pmi[0]/pmi[2])
        self.assertAlmostEqual(s['NPR2'], pmi[1]/pmi[2])
        self.assertAlmostEqual(s['RadiusOfGyration'], math.sqrt(np.trace(scatter)/sum(mass)))
        self.assertAlmostEqual(s['InertialShapeFactor'], pmi[1]/(pmi[0]*pmi[2]))
        center = xyz - xyz.mean(0)
        normal = np.linalg.svd(center, full_matrices=False)[2][-1]
        self.assertAlmostEqual(s['PBF'], abs(center @ normal).mean())
        self.assertEqual(data['coordinateRank'], 3)
        for key in ('SpherocityIndex', 'Asphericity', 'Eccentricity'):
            self.assertTrue(0 <= s[key] <= 1)
        self.assertEqual({a['id']: len(a['values']) for a in data['families']}, {
            'RDF':210, 'MORSE':224, 'WHIM':114, 'GETAWAY':273, 'AUTOCORR3D':80})
        self.assertTrue(all(row['unit'] for row in data['scalars'] + data['families']))

    def test_sasa_uses_supplied_probe_and_per_atom_radii(self):
        from rdkit.Chem import rdFreeSASA
        m = self.molecule('CC(F)CCl')
        table = self.chem.GetPeriodicTable()
        areas = []
        for probe in (1.4, 2.0):
            data, s = self.read(m, probeRadius=probe)
            radii = [table.GetRvdw(a.GetAtomicNum()) for a in m.GetAtoms()]
            self.assertEqual(radii, [a['radius'] for a in data['atoms']])
            self.assertEqual(data['atoms'][-1]['element'], 'CL')
            opts = rdFreeSASA.SASAOpts()
            opts.probeRadius = probe
            opts.algorithm = rdFreeSASA.SASAAlgorithm.LeeRichards
            expected = rdFreeSASA.CalcSASA(props.read_pose(self.chem.MolToMolBlock(m)), radii, opts=opts)
            self.assertEqual(data['sasa']['probeRadius'], probe)
            self.assertAlmostEqual(s['SASA'], expected)
            self.assertAlmostEqual(sum(a['area'] for a in data['atoms']), expected)
            self.assertEqual(s['SASA'], data['sasa']['area'])
            areas.append(expected)
        self.assertGreater(areas[1], areas[0])

    def test_hydrogens_are_grouped_on_the_correct_heavy_site(self):
        from rdkit.Chem import rdPartialCharges
        m = self.molecule('[NH3+]CCC')
        data, _ = self.read(m)
        self.assertEqual(data['formalCharge'], 1)
        self.assertEqual(data['hydrogenCount'], 10)
        self.assertEqual([a['hydrogens'] for a in data['atoms']], [3, 2, 2, 3])
        for method in ('mmff94', 'mmff94s', 'gasteiger'):
            self.assertAlmostEqual(data['charges'][method]['total'], 1.)
            self.assertAlmostEqual(sum(a[method] for a in data['atoms']), 1.)
        rdPartialCharges.ComputeGasteigerCharges(m, throwOnParamFailure=True)
        for row, atom in zip(data['atoms'], m.GetAtoms()):
            self.assertAlmostEqual(row['gasteiger'], atom.GetDoubleProp('_GasteigerCharge') +
                                   atom.GetDoubleProp('_GasteigerHCharge'))
            self.assertAlmostEqual(row['gasteigerAtom'], atom.GetDoubleProp('_GasteigerCharge'))

    def test_missing_parameters_keep_valid_methods(self):
        result, s = self.read(self.molecule('CB(O)O'))
        self.assertGreater(s['SASA'], 0)
        self.assertTrue(all(row['warning'] and not row['values'] for row in result['families']))
        for method in ('mmff94', 'mmff94s'):
            self.assertIsNone(result['charges'][method]['total'])
            self.assertTrue(result['charges'][method]['warning'])
            self.assertTrue(all(row[method] is None and row[method+'Atom'] is None for row in result['atoms']))
        self.assertAlmostEqual(result['charges']['gasteiger']['total'], 0.)

    def test_degenerate_coordinates_mask_undefined_channels(self):
        data, values = self.read(self.molecule('CC'))
        self.assertIsNone(values['PBF'])
        self.assertIsNone(values['InertialShapeFactor'])
        self.assertGreater(values['PMI3'], 0)
        self.assertEqual(data['coordinateRank'], 1)
        for f in data['families']:
            if f['id'] in ('WHIM', 'GETAWAY'):
                self.assertEqual(f['values'], [])
                self.assertTrue(f['warning'])

    def test_timeout_stays_separate_from_completed_measurements(self):
        m = self.molecule()
        err = subprocess.TimeoutExpired('worker', 12)
        err.stdout = (json.dumps(dict(key='RDF', result=[.2]*210, warning=''))+'\n{"partial').encode()
        with patch.object(props.subprocess, 'run', side_effect=err):
            data, s = self.read(m)
        self.assertIsNone(s['SASA'])
        self.assertGreater(s['RadiusOfGyration'], 0.)
        self.assertTrue(all(a['area'] is None for a in data['atoms']))
        self.assertEqual(data['families'][0]['values'], [.2]*210)
        self.assertTrue(all(v['warning'] and not v['values'] for v in data['families'][1:]))
        self.assertTrue(math.isfinite(data['charges']['gasteiger']['total']))

    def test_nonfinite_and_nonconserving_charges_never_become_zero(self):
        m = self.molecule()
        original = props._charge_values

        def invalid(explicit, method):
            if method == 'Gasteiger':
                return [float('nan')]*explicit.GetNumAtoms()
            if method == 'MMFF94':
                return [1.0]*explicit.GetNumAtoms()
            return original(explicit, method)

        with patch.object(props, '_charge_values', side_effect=invalid), patch.object(props, '_native', return_value={}):
            result, _ = self.read(m)
        self.assertIsNone(result['charges']['gasteiger']['total'])
        self.assertIsNone(result['charges']['mmff94']['total'])
        self.assertAlmostEqual(result['charges']['mmff94s']['total'], 0)

    def test_unsupported_geometry_and_controls_are_rejected_before_worker(self):
        m = self.molecule()
        text = self.chem.MolToMolBlock(m)
        with patch.object(props, '_native') as worker:
            for probe in [False, '1.4', 0., -1, float('nan'), float('inf'), 5.01]:
                with self.assertRaises(ValueError):
                    props.review(dict(mol=text, probeRadius=probe))
            for params in [None, {}, dict(mol=text, file='path'), dict(mol=text.replace('3D', '2D')),
                           dict(mol=text+text), dict(mol=self.chem.MolToMolBlock(self.chem.AddHs(m, addCoords=True)))]:
                with self.assertRaises(ValueError):
                    props.review(params)
            worker.assert_not_called()


if __name__ == '__main__':
    unittest.main()
