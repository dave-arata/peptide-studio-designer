"""Small local reaction fixtures. No simulation, queue or network."""
import hashlib
import json
import unittest

try:
    from rdkit.Chem import rdChemReactions as rx
except ImportError:
    rx = None
else:
    import studio_reaction_review as review


PRIMARY = '[CH3:1][CH2:2][OH:3]>>[CH3:1][CH:2]=[O:3]'
SECOND = '[CH3:1][OH:2]>>[CH2:1]=[O:2]'
QUERY = '[#6:1]-[O;H1:2]>>[#6:1]=[O:2]'
CHIRAL = '[C@H:1]([F:2])([Cl:3])[Br:4]>>[C@@H:1]([F:2])([Cl:3])[Br:4]'


@unittest.skipUnless(rx, 'Requires the optional RDKit environment')
class ReviewTests(unittest.TestCase):
    def read(self, text=PRIMARY, **kwargs):
        return review.handle(dict(text=text, **kwargs))

    def test_demo_and_agents(self):
        source = PRIMARY.replace('>>', '>O>')
        result = self.read(source)
        self.assertEqual(result['format'], 'smiles')
        self.assertEqual(result['sourceDigest'], hashlib.sha256(source.encode()).hexdigest())
        self.assertEqual(result['validation']['missing'], 0)
        self.assertTrue(result['validation']['complete'])
        self.assertEqual([r['role'] for r in result['components']], ['Reactant', 'Agent', 'Product'])
        self.assertEqual(result['components'][1]['missing'], [0])
        self.assertIn(dict(kind='Bond', site='2–3', before='Single', after='Double'), result['changes'])
        self.assertIn('<svg', result['svg'])
        self.assertEqual(set(result['exports']), {'rxn', 'smiles', 'smarts', 'rdf'})
        self.assertEqual(json.loads(json.dumps(result, allow_nan=False)), result)
        for fmt in ('rxn', 'rdf', 'smiles'):
            with self.subTest(fmt=fmt):
                check = self.read(result['exports'][fmt])
                self.assertEqual(check['format'], fmt)
                self.assertEqual(check['exports']['smiles'], result['exports']['smiles'])

    def test_duplicates_missing_unpaired_and_mismatched_elements(self):
        data = self.read('[CH3:1][CH:1]([CH3:2])O>>[CH3:1][CH3:4]')
        status = data['validation']
        self.assertEqual(status['duplicates'], [1])
        self.assertEqual(status['missing'], 1)
        self.assertEqual(status['leftOnly'], [2])
        self.assertEqual(status['rightOnly'], [4])
        self.assertFalse(status['complete'])
        self.assertEqual(data['changes'], [])
        self.assertFalse(self.read('[O:1]>>[C:1]')['validation']['complete'])
        self.assertEqual(self.read('C>>C')['validation']['missing'], 2)
        self.assertEqual(self.read('[CH3:1][CH3:2]>>[CH3:1][CH3:1]')['validation']['duplicates'], [1])

    def test_smarts_constraints_not_exported_as_concrete_molecules(self):
        result = self.read(QUERY, compare=PRIMARY)
        self.assertTrue(result['query'])
        self.assertTrue(all(c['format'] == 'smarts' for c in result['components']))
        self.assertIsNone(result['comparison']['difference'])
        self.assertIsNone(result['comparison']['structural'])
        self.assertEqual(set(result['exports']), {'smarts'})
        self.assertIn('H1', result['exports']['smarts'])
        self.assertEqual(set(result['reasons']), {'rxn', 'rdf', 'smiles'})
        self.assertEqual(self.read(SECOND, format='smarts')['format'], 'smarts')

    def test_stereo_changes_and_equivalent_neighbor_reordering(self):
        result = self.read(CHIRAL)
        self.assertEqual([c['kind'] for c in result['changes']], ['Stereo'])
        self.assertEqual(result['changes'], self.read(result['exports']['rxn'])['changes'])
        same = CHIRAL.replace('@@H:1]([F:2])([Cl:3])', '@@H:1]([Cl:3])([F:2])')
        self.assertEqual(self.read(same)['changes'], [])
        ez = self.read(r'[F:1]/[CH:2]=[CH:3]/[F:4]>>[F:1]/[CH:2]=[CH:3]\[F:4]')
        self.assertIn(dict(kind='Stereo', site='2–3', before='E', after='Z'), ez['changes'])

    def test_bond_formation_and_loss(self):
        pair = '[CH3:1].[CH3:2]>>[CH3:1][CH3:2]'
        add = self.read(pair)['changes']
        remove = self.read('>>'.join(reversed(pair.split('>>'))))['changes']
        self.assertIn(dict(kind='Bond', site='1–2', before='Absent', after='Single'), add)
        self.assertIn(dict(kind='Bond', site='1–2', before='Single', after='Absent'), remove)

    def test_multirecord_rd_file_and_selected_comparison(self):
        a, b = self.read()['exports'], self.read(SECOND)['exports']
        text = (a['rdf']+'$DTYPE Name\n$DATUM sensitive metadata\n$RFMT $RIREG 2\n'+b['rxn']).replace('\n','\r\n')
        result = self.read(text, record=1, compare=text, compareRecord=0)
        self.assertEqual(result['exports']['smiles'], SECOND)
        self.assertEqual(result['recordCount'], 2)
        self.assertEqual(result['comparison']['recordCount'], 2)
        self.assertEqual(result['comparison']['record'], 0)
        self.assertNotIn('sensitive metadata', json.dumps(result))
        self.assertEqual(result['exports']['rdf'].count('$RXN'), 1)
        with self.assertRaises(ValueError):
            self.read(text, record=2)
        with self.assertRaises(ValueError):
            self.read(text+'$MFMT\nunsupported')

    def test_signed_difference_fingerprints(self):
        same = self.read(compare=PRIMARY.replace('>>', '>O>'))['comparison']
        self.assertEqual((same['structural'], same['difference']), (1.0, 1.0))
        reverse = self.read(compare='>>'.join(reversed(PRIMARY.split('>>'))))['comparison']
        self.assertEqual(reverse['difference'], 0.0)
        self.assertIsNone(self.read(compare='C>>C')['comparison']['difference'])
        different = self.read(compare=SECOND)['comparison']
        for score in (different['structural'], different['difference']):
            self.assertGreaterEqual(score, 0)
            self.assertLess(score, 1)

    def test_v3000_record(self):
        source = rx.ReactionFromSmarts(PRIMARY, useSmiles=True)
        block = rx.ReactionToRxnBlock(source, separateAgents=True, forceV3000=True)
        result = self.read(block)
        self.assertEqual(result['format'], 'rxn')
        self.assertEqual(result['exports']['smiles'], PRIMARY)

    def test_invalid_request_and_limits(self):
        for text in (None, '', 'bad>>C', 'C>>', '>>C', 'C>>[CH5]', PRIMARY+'\0', 'C'*257+'>>C',
                     '$RXN\n', PRIMARY+'\n'+SECOND, 'C.'*12+'C>>O', 'C'*1048577,
                     '$RDFILE 1\n'+('$RFMT\n$RXN\nM  END\n'*17)):
            with self.subTest(kind=str(text)[:24]), self.assertRaises(ValueError):
                self.read(text)
        for extra in (dict(format='xyz'), dict(record=True), dict(record=1), dict(compare='bad'),
                      dict(format='rxn'), dict(compareRecord=-1, compare=PRIMARY)):
            with self.subTest(extra=extra), self.assertRaises(ValueError):
                self.read(**extra)


if __name__ == '__main__':
    unittest.main()
