"""Local, tiny fixtures for the capped attachment index."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import studio_combinations as combo

try:
    from rdkit import Chem
except ImportError:
    Chem = None


CORE = '[*:1]CC[*:2]'
TABLE = '''site,id,smiles
2,methyl,C[*:2]
1,fluoro,F[*:1]
1,oxygen,O[*:1]
2,chlorine,Cl[*:2]
'''


@unittest.skipUnless(Chem, 'Optional RDKit runtime unavailable')
class CombinationTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / 'groups.csv'

    def plan(self, table=TABLE, core=CORE, limit=10000):
        self.path.write_text(table, encoding='utf-8')
        return combo.plan(self.path, core, limit)

    def test_mixed_radix_order_and_source_rows(self):
        plan = self.plan()
        self.assertEqual((plan.sites, plan.sizes), ([1, 2], [2, 2]))
        self.assertEqual((plan.count, plan.total), (4, 4))
        before = self.path.read_bytes()
        rows = [combo.product(plan, i) for i in range(plan.count)]
        self.assertEqual(rows[0], {'id': 'C00001', 'smiles': 'CCCF', 'error': '',
                                  'parts': [{'site': 1, 'id': 'fluoro', 'row': 3},
                                            {'site': 2, 'id': 'methyl', 'row': 2}]})
        self.assertEqual([r['smiles'] for r in rows], ['CCCF', 'FCCCl', 'CCCO', 'OCCCl'])
        self.assertEqual(rows, json.loads(json.dumps(rows, allow_nan=False)))
        self.assertEqual(self.path.read_bytes(), before)
        self.assertEqual(list(self.path.parent.iterdir()), [self.path])

    def test_resume_by_index_no_replay_and_no_input_reopen(self):
        a = self.plan(limit=3)
        self.assertEqual((a.count, a.total), (3, 4))
        sample = combo.product(a, 2)
        b = combo.plan(str(self.path), CORE, 4)
        self.path.unlink()
        with patch.object(combo, '_join', wraps=combo._join) as joins:
            self.assertEqual(combo.product(b, 2), sample)
            self.assertEqual(joins.call_count, 1)
        for i in (-1, 3, 4, False, 1.0, '2'):
            with self.subTest(i=i), self.assertRaises(ValueError):
                combo.product(a, i)

    def test_nonconsecutive_labels_and_literal_csv(self):
        plan = self.plan('\ufeffID,Site,SMILES\n"methyl, 1",7,C[*:7]\n\nO,4,O[*:4]\n', '[*:7]CC[*:4]')
        self.assertEqual(plan.sites, [4, 7])
        row = combo.product(plan, 0)
        self.assertEqual(row['smiles'], 'CCCO')
        self.assertEqual(row['parts'][0]['row'], 4)
        self.assertEqual(row['parts'][1]['id'], 'methyl, 1')

    def test_four_sites_count_without_materializing_entire_library(self):
        rows = [f'{n},row{i},C[*:{n}]' for n in range(1, 5) for i in range(250)]
        with patch.object(combo, '_join', side_effect=AssertionError('eager product creation')):
            plan = self.plan('site,id,smiles\n'+'\n'.join(rows), '[*:1]C([*:2])C([*:3])[*:4]')
        self.assertEqual(plan.total, 250**4)
        self.assertEqual(plan.count, 10000)
        row = combo.product(plan, 9999)
        self.assertEqual(row['id'], 'C10000')
        self.assertEqual(row['error'], '')
        self.assertEqual([r['id'] for r in row['parts']], ['row0','row0','row39','row249'])

    def test_bad_fragment_rows_keep_their_positions(self):
        rows = ['1,missing,', '1,double,C=[*:1]', '1,wrong,C[*:3]', '1,two,[*:1]C[*:1]',
                '1,query,C~C[*:1]', '1,invalid,C([*:1])([H])([H])([H])[H]', '1,,F[*:1]',
                '1,mapped,[CH3:3][*:1]', '1,bad,garbage', '1,unconnected,C.F[*:1]', '1,ok,F[*:1]']
        plan = self.plan('site,id,smiles\n2,oxygen,O[*:2]\n'+'\n'.join(rows))
        self.assertEqual(plan.total, len(rows))
        for i in range(len(rows)-1):
            result = combo.product(plan, i)
            with self.subTest(i=i):
                self.assertEqual(result['smiles'], '')
                self.assertIn(f'CSV line {i+3}', result['error'])
                self.assertEqual(result['parts'][0]['row'], i+3)
        self.assertEqual(combo.product(plan, len(rows)-1)['smiles'], 'OCCF')

    def test_stereochemistry_must_survive_cut_and_rejoin(self):
        p = self.plan('site,id,smiles\n1,cl,Cl[*:1]\n1,f,F[*:1]\n2,c,C[*:2]', '[*:1][C@H](F)C[*:2]')
        self.assertEqual(combo.product(p, 0)['smiles'], Chem.MolToSmiles(Chem.MolFromSmiles('Cl[C@H](F)CC')))
        failed = combo.product(p, 1)
        self.assertFalse(failed['smiles'])
        self.assertIn('stereo', failed['error'].lower())
        q = self.plan('site,id,smiles\n1,chain,F/C=C/[*:1]\n2,c,C[*:2]')
        self.assertEqual(combo.product(q, 0)['smiles'], 'CCC/C=C/F')

    def test_duplicate_graphs_keep_distinct_provenance(self):
        plan = self.plan('site,id,smiles\n1,a,F[*:1]\n1,b,[*:1]F\n2,c,C[*:2]')
        a, b = (combo.product(plan, i) for i in range(2))
        self.assertTrue(a['smiles'])
        self.assertEqual(a['smiles'], b['smiles'])
        self.assertNotEqual(a['parts'], b['parts'])
        self.assertNotEqual(a['id'], b['id'])

    def test_oversized_product_is_an_indexed_failure(self):
        plan = self.plan('site,id,smiles\n1,a,'+'C'*125+'[*:1]\n2,b,CC[*:2]')
        row = combo.product(plan, 0)
        self.assertEqual(row['smiles'], '')
        self.assertIn('128', row['error'])

    def test_reject_ambiguous_plan_and_hard_limits(self):
        invalid = ('', 'bad', 'CC', '[*:1]CC', '[*:2]C[*:2]', 'C([*:1])C([*:2])C([*:3])C([*:4])[*:5]',
                   'C([*:1])=O.[*:2]C', '[*:1]=CC[*:2]', '*C[*:1]', '[CH2:3]([*:1])C[*:2]')
        for core in invalid:
            with self.subTest(core=core), self.assertRaises(ValueError):
                self.plan(core=core)
        for limit in (-1, 0, True, 10001, 1.0, None):
            with self.subTest(limit=limit), self.assertRaises(ValueError):
                self.plan(limit=limit)
        for table in ('', 'site,id,id\n1,x,x', 'site,id,smiles\n1,a,F[*:1]', TABLE+'1,incomplete\n',
                      TABLE+'0,bad,C[*:1]', TABLE+'3,wrong,C[*:3]', TABLE+'1,"unfinished',
                      TABLE+'1,null,\x00', TABLE+'1,a,F[*:1]\n'*997):
            with self.subTest(size=len(table)), self.assertRaises(ValueError):
                self.plan(table)
        with self.assertRaisesRegex(ValueError, 'local CSV'):
            combo.plan(r'\\server\groups.csv', CORE, 1)


if __name__ == '__main__':
    unittest.main()
