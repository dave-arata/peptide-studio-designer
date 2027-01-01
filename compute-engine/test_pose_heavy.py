"""Hydrogen-removal checks on local 3D V2000 fixtures."""
from hashlib import sha256
import importlib.util
import json
import unittest
from unittest.mock import patch

import studio_pose_heavy as helper
from studio_pose_compare import read_pose


@unittest.skipUnless(importlib.util.find_spec('rdkit'), 'Optional RDKit runtime')
class HeavyPoseTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from rdkit import Chem
        from rdkit.Chem import AllChem
        cls.chem, cls.ff = Chem, AllChem

    def make(self, smiles='CCO'):
        mol = self.chem.AddHs(self.chem.MolFromSmiles(smiles))
        self.assertEqual(self.ff.EmbedMolecule(mol, randomSeed=42), 0)
        # Interleave heavy and light atoms, preserving neither input sequence.
        order = list(range(mol.GetNumAtoms()))
        return self.chem.RenumberAtoms(mol, order[::-2]+order[-2::-2])

    def block(self, mol):
        return self.chem.MolToMolBlock(mol)

    def test_every_heavy_coordinate_and_stereo_survive(self):
        for smiles in ('C[C@H](F)O', 'C[C@@H](F)O', 'C/C=C/C', 'C/C=C\\C', 'C[C@H](F)[NH3+]',
                       'c1[nH]ccn1', 'C[C@H](O)C(=O)[O-]', 'CCOC(=O)c1ccccc1'):
            with self.subTest(smiles=smiles):
                mol = self.make(smiles)
                src = self.block(mol).replace('\n', '\r\n')
                params = dict(mol=src)
                data = helper.heavy(params)
                self.assertEqual(params['mol'], src)
                self.assertEqual(data, json.loads(json.dumps(data, allow_nan=False)))
                self.assertEqual(data['sourceSha256'], sha256(src.encode()).hexdigest())
                self.assertTrue(data['rdkit'])
                before = self.chem.MolFromMolBlock(src, removeHs=False)
                after = read_pose(data['mol'])
                self.assertEqual(self.chem.MolToSmiles(after), self.chem.MolToSmiles(self.chem.MolFromSmiles(smiles)))
                self.assertEqual(data['sourceAtoms'], [a.GetIdx()+1 for a in before.GetAtoms() if a.GetAtomicNum() > 1])
                self.assertEqual(after.GetConformer().GetPositions().tolist(),
                                 before.GetConformer().GetPositions()[[i-1 for i in data['sourceAtoms']]].tolist())

    def test_isotope_and_map_on_heavy_atom_are_preserved(self):
        m = self.make()
        a = next(atom for atom in m.GetAtoms() if atom.GetAtomicNum() == 6)
        a.SetAtomMapNum(21)
        a.SetIsotope(13)
        data = helper.heavy(dict(mol=self.block(m)))
        saved = read_pose(data['mol']).GetAtomWithIdx(data['sourceAtoms'].index(a.GetIdx()+1))
        self.assertEqual((saved.GetIsotope(), saved.GetAtomMapNum()), (13, 21))

    def test_nonordinary_hydrogen_is_never_silently_removed(self):
        for prop, value in [('SetIsotope', 2), ('SetIsotope', 3), ('SetAtomMapNum', 8)]:
            with self.subTest(prop=prop, value=value):
                m = self.make()
                h = next(atom for atom in m.GetAtoms() if atom.GetAtomicNum() == 1)
                getattr(h, prop)(value)
                with self.assertRaisesRegex(ValueError, 'unlabelled'):
                    helper.heavy(dict(mol=self.block(m)))

    def test_invalid_input_and_limits(self):
        mol = self.make()
        raw = self.block(mol)
        self.ff.Compute2DCoords(mol)
        lines = raw.splitlines()
        lines[2] = 'Peptide Studio (approximate PDB graph)'
        large = raw.splitlines()
        large[3] = '257' + large[3][3:]
        for params in [{}, None, dict(mol=2), dict(mol=raw, extra=True)]:
            with self.assertRaises(ValueError):
                helper.heavy(params)
        for src in [self.block(mol), self.block(self.make('CC.[Na+]')), self.block(self.chem.RemoveHs(self.make())),
                    self.block(self.make('C')), raw.replace('3D', '2D'), raw.replace('V2000', 'V3000'),
                    raw+'\n$$$$\n', raw+raw, 'x'*64001, '\n'.join(lines), '\n'.join(large), raw+'\0']:
            with self.subTest(header=src[:45]), self.assertRaises(ValueError):
                helper.heavy(dict(mol=src))
        with patch.object(helper, 'MAX_ATOMS', 2), self.assertRaisesRegex(ValueError, 'heavy atoms'):
            helper.heavy(dict(mol=raw))

    def test_rejects_changed_coordinates_and_mirror(self):
        mol = self.make('C[C@H](F)O')
        raw = self.block(mol)
        bad = self.chem.RemoveHs(mol)
        bad.GetConformer().SetAtomPosition(0, (3, 2, 1))
        with patch.object(helper, 'read_pose', return_value=bad), self.assertRaisesRegex(ValueError, 'change'):
            helper.heavy(dict(mol=raw))
        bad = self.chem.RemoveHs(self.chem.MolFromMolBlock(raw, removeHs=False))
        center = next(a for a in bad.GetAtoms() if a.GetChiralTag() != self.chem.ChiralType.CHI_UNSPECIFIED)
        center.InvertChirality()
        with patch.object(helper, 'read_pose', return_value=bad), self.assertRaisesRegex(ValueError, 'change'):
            helper.heavy(dict(mol=raw))


if __name__ == '__main__':
    unittest.main()

