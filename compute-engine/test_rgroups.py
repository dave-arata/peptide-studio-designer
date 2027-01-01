"""Offline, synthetic fixtures for the Designer R-group comparison."""
from hashlib import sha256
import json
import unittest
from unittest.mock import patch

try:
    from rdkit import Chem
except ImportError:
    Chem = None
else:
    import studio_rgroups as rgroups


def request(*inputs, cores=None, **extra):
    return dict(cores=cores if cores is not None else ['c1ccccc1'],
                records=[dict(id='row-'+str(i+1), name='Example '+str(i+1), text=s, source='local fixture')
                         for i, s in enumerate(inputs)], **extra)


@unittest.skipUnless(Chem, 'Optional RDKit runtime unavailable')
class RGroupTests(unittest.TestCase):
    def test_original_indices_molfile_and_malformed_rows(self):
        texts = ['CNC', 'Cc1ccccc1', 'bad', Chem.MolToMolBlock(Chem.MolFromSmiles('c1ccccc1Cl'))]
        req = request(*texts)
        original = json.dumps(req)
        table = rgroups.handle(req)
        self.assertEqual(json.dumps(req), original)
        self.assertEqual([r['status'] for r in table['rows']], ['unmatched', 'matched', 'invalid', 'matched'])
        for i, row in enumerate(table['rows']):
            self.assertEqual(row['index'], i)
            self.assertEqual(row['sourceDigest'], sha256(texts[i].encode()).hexdigest())
            self.assertEqual(row['source'], 'local fixture')
            self.assertEqual(row['verified'], not row['reason'])
        self.assertEqual(len(table['pairs']), 1)
        pair = table['pairs'][0]
        self.assertEqual((pair['left'], pair['right'], pair['leftId'], pair['rightId']),
                         (1, 3, 'row-2', 'row-4'))
        self.assertEqual((pair['leftAtoms'], pair['rightAtoms']), ([0], [6]))
        self.assertIn('<svg', table['leftSvg'])
        self.assertIn('<svg', table['rightSvg'])
        self.assertEqual(table, json.loads(json.dumps(table, allow_nan=False)))

    def test_symmetric_core_repeated_input_and_single_site_changes(self):
        req = request('Nc1ccc(C)cc1', 'Cc1ccc(Cl)cc1', 'Cc1ccc(N)cc1', 'Fc1ccc(O)cc1',
                      cores=['[*:1]c1ccc([*:2])cc1'])
        table = rgroups.handle(req)
        self.assertEqual(table, rgroups.handle(req))
        a, b, duplicate, _ = table['rows']
        self.assertEqual(table['labels'], ['R1', 'R2'])
        self.assertGreater(a['mappingCount'], 1)
        self.assertEqual(a['groups'], duplicate['groups'])
        self.assertEqual(len(a['coreAtoms']), 6)
        self.assertEqual(a['core'], b['core'])
        self.assertEqual([(p['left'], p['right']) for p in table['pairs']], [(0, 1), (1, 2)])
        self.assertEqual(table['pairs'][0]['leftAtoms'], [0])
        self.assertEqual(table['pairs'][0]['rightAtoms'], [5])
        self.assertEqual(rgroups.handle(dict(req, selectedPair=1))['selectedPair'], 1)

    def test_first_matching_core_and_restricted_sites(self):
        req = request('c1ccccc1', 'Cc1ccccc1', 'Cc1ccc(Cl)cc1', 'NC', cores=['[*:7]c1ccccc1', 'c1ccccc1'])
        table = rgroups.handle(req)
        a, b, c, d = table['rows']
        self.assertEqual(a['coreMatches'], [0, 1])
        self.assertEqual(b['coreMatches'], [0, 1])
        self.assertEqual(c['coreMatches'], [1])
        self.assertEqual([r['coreIndex'] for r in table['rows']], [0, 0, 1, -1])
        self.assertEqual(a['groupAtoms'], {'R7': []})
        self.assertEqual(d['status'], 'unmatched')
        self.assertEqual([p['label'] for p in table['pairs']], ['R7'])
        empty = rgroups.handle(request('c1ccccc1', cores=['[*:7]c1ccccc1']))
        self.assertEqual(empty['labels'], ['R7'])

    def test_stereochemistry_isotopes_and_explicit_hydrogens(self):
        inputs = ['N[C@@H](C)c1ccccc1', 'C[C@@H](N)c1ccccc1', 'c1ccccc1/C=C/F',
                  'c1ccccc1/C=C\\F', '[13CH3]c1ccccc1', '[H]Oc1ccccc1']
        table = rgroups.handle(request(*inputs))
        for row, text in zip(table['rows'], inputs):
            self.assertTrue(row['verified'], row['reason'])
            self.assertEqual(row['rebuilt'], Chem.MolToSmiles(Chem.MolFromSmiles(text)))
        self.assertEqual(table['rows'][-1]['groupAtoms'], {'R1': [1]})
        self.assertEqual(len({r['rebuilt'] for r in table['rows']}), len(inputs))

    def test_stereo_specific_core(self):
        table = rgroups.handle(request('N[C@@H](C)C(=O)OC', 'N[C@H](C)C(=O)OC', cores=['N[C@@H](C)C(=O)O']))
        self.assertEqual([r['status'] for r in table['rows']], ['matched', 'unmatched'])

    def test_multiple_attachments_and_bridged_fragment(self):
        table = rgroups.handle(request('CC(C)C', 'C1CC1', 'CCC', cores=['CC']))
        for row in table['rows']:
            self.assertTrue(row['verified'], row['reason'])
            self.assertEqual(row['smiles'], row['rebuilt'])
        self.assertEqual(len([v for v in table['rows'][1]['groupAtoms'].values() if v]), 2)
        self.assertFalse(any(1 in (p['left'], p['right']) for p in table['pairs']))

    def test_bad_export_never_verified_or_paired(self):
        with patch.object(rgroups, '_rebuild', side_effect=['CC', RuntimeError('unavailable')]):
            table = rgroups.handle(request('Cc1ccccc1', 'Nc1ccccc1'))
        for row in table['rows']:
            self.assertFalse(row['verified'])
            self.assertEqual(row['status'], 'unverified')
            self.assertFalse(row['rebuilt'])
        self.assertFalse(table['pairs'])
        self.assertEqual(table['selectedPair'], -1)
        self.assertFalse(table['leftSvg'] or table['rightSvg'])

    def test_reject_ambiguous_records_preserve_valid_row(self):
        inputs = ['CC.[Cl-]', 'C[*:1]', '[CH3:1]C', 'C'*129, None, '{}', 'c1ccccc1']
        table = rgroups.handle(request(*inputs))
        self.assertTrue(all(r['status'] == 'invalid' for r in table['rows'][:-1]))
        self.assertTrue(table['rows'][-1]['verified'])
        self.assertFalse(table['labels'])

    def test_core_labels_and_preview_limits(self):
        for core in ('', 'C.C', '[*:1]CC[*:1]', '[*:1]C*C', '[CH3:1]C', '*C', 'C[*:100]',
                     '[1*]C', 'C'*49, '[]', 'O[*:3]C'):
            with self.subTest(core=core), self.assertRaises(ValueError):
                rgroups.handle(request('CCC', cores=[core]))
        for req in (None, request(), request(*(['CC']*33)), request('CC', cores=[]),
                    request('CC', cores=['CC']*5), request('O'*2097153),
                    request('CC', selectedPair=True), request('Cc1ccccc1', 'Oc1ccccc1', selectedPair=1)):
            with self.assertRaises(ValueError):
                rgroups.handle(req)


if __name__ == '__main__':
    unittest.main()
