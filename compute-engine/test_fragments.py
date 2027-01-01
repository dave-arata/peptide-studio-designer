"""Offline K29 checks with no Scheduler state, files or campaign data."""
import hashlib
import importlib.util
import json
import unittest
from collections import Counter

HAS_RDKIT = importlib.util.find_spec('rdkit') is not None
if HAS_RDKIT:
    from rdkit import Chem
    import studio_fragments as sf


SAMPLE = 'CCOC(=O)Nc1ccccc1'


def edit(text=SAMPLE, cuts=(1, 5), method='manual'):
    request = dict(text=text, cuts=list(cuts), method=method)
    before = sf.handle(request)
    return dict(request, sourceKey=before['sourceKey'], pieces=[p['smiles'] for p in before['pieces']])


@unittest.skipUnless(HAS_RDKIT, 'Requires the local RDKit environment')
class FragmentReview(unittest.TestCase):
    def test_source_drawing_and_bond_hit_map(self):
        row = sf.handle(dict(text=SAMPLE))
        json.dumps(row, allow_nan=False)
        self.assertEqual(row['sourceKey'], hashlib.sha256(SAMPLE.encode()).hexdigest())
        self.assertIsNone(row['joined'])
        self.assertIn("viewBox='0 0 720 400'", row['svg'])
        self.assertEqual((row['width'], row['height']), (720, 400))
        self.assertIn('C2–O3', row['bonds'][1]['description'])
        self.assertFalse(row['bonds'][3]['eligible'])
        self.assertFalse(row['bonds'][6]['eligible'])
        for i, bond in enumerate(row['bonds']):
            self.assertEqual(bond['index'], i)
            self.assertEqual(len(bond['midpoint']), 2)
            self.assertTrue(all(0 < v < 1 for v in bond['midpoint']))

    def test_multisite_cut_following_requested_label_order(self):
        row = sf.handle(dict(text=SAMPLE, cuts=[5, 1]))
        self.assertEqual([p['labels'] for p in row['pieces']], [[2], [1, 2], [1]])
        self.assertEqual([p['atoms'] for p in row['pieces']], [[0, 1], [2, 3, 4, 5], list(range(6, 12))])
        self.assertTrue(row['joined']['verified'] and row['joined']['identical'])
        self.assertEqual(row['joined']['smiles'], SAMPLE)

    def test_replace_core_preserves_provenance(self):
        request = edit()
        original = request['pieces'][1]
        request['pieces'][1] = '[*:1]OCCN[*:2]'
        row = sf.handle(request)
        self.assertEqual(row['pieces'][1]['original'], original)
        self.assertEqual([p['edited'] for p in row['pieces']], [False, True, False])
        self.assertEqual(row['joined']['smiles'], 'CCOCCNc1ccccc1')
        self.assertTrue(row['joined']['verified'])
        self.assertFalse(row['joined']['identical'])
        self.assertEqual(row['smiles'], SAMPLE)

    def test_exact_stereo_charge_and_isotope_round_trip(self):
        for text, cuts in [('F[C@@H](Cl)CC', [0, 2]), ('F[C@](Cl)(Br)I', [0, 1, 2]),
                           ('C/C=C/CC', [0, 2]), ('C/C=C\\CC', [0, 2]), ('[13CH3]C[NH3+]', [1]),
                           ('[2H]CCO', [1, 2])]:
            with self.subTest(text=text):
                joined = sf.handle(edit(text, cuts))['joined']
                self.assertTrue(joined['identical'])
                self.assertEqual(joined['smiles'], sf.handle(dict(text=text))['smiles'])

    def test_molfile_atom_order(self):
        mol = Chem.MolFromSmiles('N[C@@H](C)C(=O)O')
        text = Chem.MolToMolBlock(mol)+'$$$$\n'
        result = sf.handle(dict(text=text, cuts=[0]))
        self.assertEqual(result['pieces'][0]['atoms'], [0])
        self.assertEqual(result['joined']['smiles'], Chem.MolToSmiles(mol))

    def test_bridging_atom_can_be_shared_by_four_cuts(self):
        result = sf.handle(dict(text='CC(C)(C)C', cuts=[0, 1, 2, 3]))
        self.assertEqual(result['pieces'][1]['labels'], [1, 2, 3, 4])
        self.assertTrue(result['joined']['identical'])

    def test_brics_environment_ids_do_not_define_pairs(self):
        row = sf.handle(dict(text=SAMPLE, method='brics'))
        self.assertEqual(row['cuts'], [1, 2, 4, 5])
        self.assertTrue(all(row['bonds'][i]['brics'] for i in row['cuts']))
        counts = Counter(label for p in row['pieces'] for label in p['labels'])
        self.assertEqual(counts, {1: 2, 2: 2, 3: 2, 4: 2})
        self.assertTrue(row['joined']['identical'])
        request = edit(SAMPLE, [], 'brics')
        request['pieces'][0] = 'C[*:1]'
        self.assertEqual(sf.handle(request)['joined']['smiles'], 'COC(=O)Nc1ccccc1')

    def test_brics_multiple_bonds_are_explicitly_skipped(self):
        row = sf.handle(dict(text='CC=CC', method='brics'))
        self.assertEqual(row['cuts'], [])
        self.assertIsNone(row['joined'])
        self.assertIn('multiple bonds', ' '.join(row['warnings']))

    def test_first_layer_recap_is_a_catalog_only(self):
        row = sf.handle(dict(text=SAMPLE, method='recap'))
        self.assertIn('*Nc1ccccc1', [p['smiles'] for p in row['pieces']])
        self.assertTrue(all(p['atoms'] and p['rule'] and not p['labels'] for p in row['pieces']))
        self.assertIsNone(row['joined'])
        self.assertIn('First-level', ' '.join(row['warnings']))
        self.assertRaises(ValueError, sf.handle, dict(text=SAMPLE, method='recap', pieces=['C[*:1]']))
        self.assertRaises(ValueError, sf.handle, dict(text=SAMPLE, method='recap', cuts=[1]))

    def test_recap_bounds_are_reported(self):
        row = sf.handle(dict(text='CCOCC'*15, method='recap'))
        self.assertTrue(row['limited'])
        self.assertLessEqual(len(row['pieces']), 24)
        self.assertIn('truncated', ' '.join(row['warnings']))

    def test_invalid_sources_and_cut_lists_never_reach_molzip(self):
        for text in ['CC.C', 'C'*129, '*CC', '[CH3:1]N', 'CC\nCO', 'C[C@H](C)O', '']:
            with self.subTest(text=text):
                self.assertRaises(ValueError, sf.handle, dict(text=text))
        for bad in [[True], [1, 1], [3], [6], ['1'], [-1], [99], '1', list(range(13))]:
            with self.subTest(cuts=bad):
                self.assertRaises(ValueError, sf.handle, dict(text=SAMPLE, cuts=bad))
        self.assertRaises(ValueError, sf.handle, dict(text=SAMPLE, method='brics', cuts=[0]))
        self.assertRaisesRegex(ValueError, 'More than 12', sf.handle, dict(text='CCOCC'*15, method='brics'))

    def test_reject_stale_unpaired_and_duplicate_attachments(self):
        request = edit()
        self.assertRaisesRegex(ValueError, 'source changed', sf.handle, dict(request, sourceKey='stale'))
        self.assertRaises(ValueError, sf.handle, dict(request, pieces=request['pieces'][:2]))
        for invalid in ['C[*:2]', 'C[*]', 'C[*:1][*:2]', 'C[*:1].N[*:2]', '[*:1]C([*:1])[*:2]',
                        '[*:1]=CC[*:2]', '[*:1][OH:3][*:2]', '[*:1]C[*:3]', '[*:1]OC[*:2] extra']:
            with self.subTest(invalid=invalid):
                request['pieces'][1] = invalid
                self.assertRaises(ValueError, sf.handle, request)

    def test_invalid_valence_and_stereo_cannot_be_accepted(self):
        for invalid, expected in [('[*:1][C](O)(O)(O)O', 'valence'), ('C[C@H](C)[*:1]', 'stereochemistry'),
                                  ('[*:1]C/C=C(/C)C', 'stereochemistry')]:
            request = edit('CCO', [1])
            request['pieces'][1] = invalid
            with self.assertRaisesRegex(ValueError, '(?i)'+expected):
                sf.handle(request)
        request = edit('CC[C@H](Cl)O', [1])
        request['pieces'][1] = 'OC(Cl)[*:1]'
        self.assertRaisesRegex(ValueError, 'specified stereochemistry', sf.handle, request)
        # A replacement can erase stereo outside the edited piece.
        request = edit('CC[C@H](Cl)O', [1])
        request['pieces'][0] = 'Cl[*:1]'
        self.assertRaisesRegex(ValueError, '(?i)stereochemistry', sf.handle, request)


if __name__ == '__main__':
    unittest.main()
