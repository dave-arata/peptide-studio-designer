"""Small offline fixtures for bounded single-source variation tables."""
from hashlib import sha256
import json
import unittest
from unittest.mock import patch

import studio_variations as variation

try:
    from rdkit import Chem
    from rdkit.Chem import rdMolEnumerator as enum
except ImportError:
    Chem = None


POSITION, LINK, REPEAT, RING, REMOVE = variation.MODES
EXAMPLES = variation.examples()
RULE = EXAMPLES[REMOVE]['rule']


def sample(mode, limit=1000):
    return variation.build(mode=mode, limit=limit, **EXAMPLES[mode])


@unittest.skipUnless(Chem, 'Requires the optional local RDKit environment')
class VariationTests(unittest.TestCase):
    def test_examples_and_exact_prefixes(self):
        self.assertEqual(list(EXAMPLES), variation.MODES)
        catalog = variation.rules()
        self.assertIn(RULE, catalog)
        self.assertEqual(len(catalog), len(set(catalog)))
        for mode, expected in zip(variation.MODES, (3, 3, 3, 6, 1)):
            with self.subTest(mode=mode):
                full = sample(mode)
                self.assertEqual(full['total'], expected)
                self.assertEqual(len(full['rows']), expected)
                self.assertFalse(full['limited'])
                self.assertEqual(full, json.loads(json.dumps(full, allow_nan=False)))
                self.assertEqual(full, sample(mode, expected))
                digest = sha256(EXAMPLES[mode]['text'].encode('utf8')).hexdigest()
                for i, row in enumerate(full['rows'], 1):
                    self.assertEqual(row['id'], f'V{i:05d}')
                    self.assertFalse(row['error'])
                    self.assertEqual(Chem.MolToSmiles(Chem.MolFromSmiles(row['smiles'])), row['smiles'])
                    self.assertEqual(row['parts']['sourceDigest'], digest)
                    self.assertEqual(row['parts']['step'], i)
                    self.assertEqual(row['parts']['mode'], mode)
                    self.assertTrue(row['parts']['rule'])
                short = sample(mode, 1)
                self.assertEqual(short['rows'], full['rows'][:1])
                self.assertEqual(short['limited'], expected > 1)
                self.assertEqual(short['total'], None if mode == RING else expected)

    def test_v3000_sources_round_trip_in_all_modes(self):
        for mode, source in EXAMPLES.items():
            with self.subTest(mode=mode):
                expected = [row['smiles'] for row in sample(mode)['rows']]
                block = Chem.MolToV3KMolBlock(Chem.MolFromSmiles(source['text']))
                for actual in (block.replace('\n', '\r\n'), block.strip()):
                    output = variation.build(mode, actual, 10, source['rule'])
                    self.assertEqual([row['smiles'] for row in output['rows']], expected)

    def test_native_bound_sent_before_generation(self):
        real = enum.Enumerate
        calls = []
        def guarded(mol, params):
            self.assertEqual(params.maxToEnumerate, 2)
            self.assertFalse(params.doRandom)
            calls.append(True)
            return real(mol, params)
        with patch.object(enum, 'Enumerate', side_effect=guarded):
            for mode in (POSITION, LINK, REPEAT):
                self.assertEqual(len(sample(mode, 2)['rows']), 2)
        self.assertEqual(len(calls), 3)

    def test_atom_budget_and_unbounded_annotations_rejected_before_generation(self):
        fixtures = [(POSITION, 'Oc1ccccc1.*F |m:7:2.2|'),
                    (POSITION, 'Oc1ccccc1.*F |m:7:7.8|'),
                    (LINK, 'OCCO |LN:1:1.300|'),
                    (LINK, 'OCCO |LN:1:1.3,2:1.2|'),
                    (REPEAT, 'OCCO |Sg:n:1,2:n:ht|'),
                    (REPEAT, 'OCCO |Sg:n:1,2:1-200:ht|'),
                    (REPEAT, 'OCCO |Sg:n:1,2:4-2:ht|'),
                    (REPEAT, 'OCCO |Sg:n:1,2:1-3:hh|'),
                    (POSITION, 'OCCO |LN:1:1.3|')]
        with patch.object(enum, 'Enumerate', side_effect=AssertionError('late bound')):
            for mode, text in fixtures:
                with self.subTest(mode=mode, text=text), self.assertRaises(ValueError):
                    variation.build(mode, text, 1)

    def test_position_keeps_invalid_attempt_and_next_product(self):
        d = variation.build(POSITION, 'Oc1ccccc1.*F |m:7:1.2|', 2)
        bad, good = d['rows']
        self.assertEqual(bad['parts']['targetAtom'], 2)
        self.assertEqual(good['parts']['targetAtom'], 3)
        self.assertTrue(bad['error'])
        self.assertFalse(bad['smiles'])
        self.assertEqual(good['smiles'], 'Oc1ccccc1F')
        self.assertFalse(good['error'])
        self.assertEqual(d['total'], 2)

    def test_link_and_repeat_ranges_start_at_input_lower_bound(self):
        for mode, text, expected in ((LINK, 'OCCO |LN:1:2.4|', [5, 6, 7]),
                                     (REPEAT, 'OCCO |Sg:n:1,2:2-4:ht|', [6, 8, 10])):
            table = variation.build(mode, text, 3)
            self.assertEqual([r['parts']['copies'] for r in table['rows']], [2, 3, 4])
            self.assertEqual([Chem.MolFromSmiles(r['smiles']).GetNumAtoms() for r in table['rows']], expected)

    def test_catalog_attempts_are_capped_at_the_call_site(self):
        reactions = variation._rules(RING, '')
        calls = []
        class Proxy:
            def __init__(self, rule):
                self.rule = rule
            def __getattr__(self, key):
                return getattr(self.rule, key)
            def RunReactants(self, molecules, maxProducts):
                self_outer.assertGreater(maxProducts, 0)
                calls.append(maxProducts)
                self_outer.assertLessEqual(sum(calls), 2)
                return self.rule.RunReactants(molecules, maxProducts=maxProducts)
        self_outer = self
        with patch.object(variation, '_rules', return_value=[(k, Proxy(r)) for k, r in reactions]):
            d = sample(RING, 2)
        self.assertEqual(len(d['rows']), 2)
        self.assertEqual(sum(calls), 2)
        self.assertTrue(d['limited'])
        self.assertIsNone(d['total'])
        exact = sample(RING, 6)
        self.assertEqual(len({row['smiles'] for row in exact['rows']}), 4)

    def test_deprotection_is_one_catalog_step(self):
        self.assertEqual(sample(REMOVE)['rows'][0]['smiles'], 'CCO')
        # Both ends can match. Each attempt is applied to the original once.
        d = variation.build(REMOVE, 'CC(=O)OCCOC(=O)C', 2, RULE)
        self.assertEqual([row['smiles'] for row in d['rows']], ['CC(=O)OCCO']*2)
        self.assertEqual([row['parts']['match'] for row in d['rows']], [1, 2])
        self.assertNotEqual(d['rows'][0]['parts']['mappedAtoms'], d['rows'][1]['parts']['mappedAtoms'])
        for mode, name in ((REMOVE, RULE), (RING, '')):
            empty = variation.build(mode, 'CCO', 1, name)
            self.assertEqual(empty['total'], 0)
            self.assertFalse(empty['rows'] or empty['limited'])
            self.assertTrue(any('No catalog rule' in msg for msg in empty['warnings']))

    def test_source_mode_and_limit_validation(self):
        for cap in (0, -1, True, 1001, 1.0, None):
            with self.subTest(cap=cap), self.assertRaises(ValueError):
                sample(RING, cap)
        for text in ('', 'bad', 'C'*129, '[CH3:2]C', '[13CH3]C', '[C@H](F)(Cl)O', 'C.C',
                     'C\x00', 'C\nCC', 'C'*1048577, 'CC.[Na+]', 'C*', 'OCCO |LN:1:1.3|'):
            with self.subTest(text=text[:24]), self.assertRaises(ValueError):
                variation.build(RING, text, 1)
        for mode, rule in (('unknown', ''), (REMOVE, ''), (REMOVE, 'custom'), (RING, RULE)):
            with self.subTest(mode=mode), self.assertRaises(ValueError):
                variation.build(mode, 'CCO', 1, rule)


if __name__ == '__main__':
    unittest.main()
