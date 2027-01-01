"""Conformer lab and Scheduler integration with a disposable, held queue."""
import contextlib
import copy
import csv
from hashlib import sha256
import importlib.util
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import studio_conformers as lab
import studio_panel as panel
import studio_queue as q


def sha(path):
    return sha256(path.read_bytes()).hexdigest()


def batch(*texts, limit=4, protonation=True, tautomers=True):
    return dict(records=[dict(name='Example '+str(i), text=text) for i, text in enumerate(texts, 1)],
                limit=limit, protonation=protonation, tautomers=tautomers)


@unittest.skipUnless(importlib.util.find_spec('rdkit'), 'Requires the optional local RDKit runtime')
class ConformerRouteTests(unittest.TestCase):
    def setUp(self):
        self.home = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.enterContext(patch.object(q, 'HOME', self.home))
        self.enterContext(patch.dict(q.PY, dock=Path(sys.executable)))
        self.wake = self.enterContext(patch.object(q, 'wake', side_effect=AssertionError('No dispatch during tests')))
        self.enterContext(patch.dict('os.environ', PEPTIDE_STUDIO_OFFLINE='1',
                                     OMP_NUM_THREADS='1', OPENBLAS_NUM_THREADS='1', MKL_NUM_THREADS='1'))

    def tearDown(self):
        self.wake.assert_not_called()

    def request(self, action, **params):
        return panel.request(q, 'request', dict(action=action, **params))

    def review(self, source):
        return self.request('chemistry', op='conformerReview', params=dict(input=source))

    def stage(self, source, selected, settings, shown=None):
        shown = shown or self.review(source)
        result = self.request('chemistry', op='conformerStage',
                              params=dict(input=source, sha256=shown['sha256'], selected=selected, settings=settings))
        plan = Path(result['plan_file'])
        self.assertTrue(plan.resolve().is_relative_to(self.home))
        self.assertEqual(sha(plan), result['plan_sha'])
        packet = json.loads(plan.read_bytes())
        self.assertEqual(packet['input'], source)
        self.assertEqual(packet['review'], shown['sha256'])
        self.assertEqual(packet['selected'], selected)
        return result

    def hold(self, params):
        receipt = self.request('submit', kind=lab.KIND, target='local', params=params, hold=True, receipt=True)
        self.assertIs(receipt['created'], True)
        key = receipt['id']
        with q.db() as db:
            job = db.execute(q.ROWS+' WHERE j.id=?', (key,)).fetchone()
            self.assertEqual(json.loads(job['params']), params)
            self.assertEqual((job['state'], job['device'], job['target']), ('Held', 'cpu', 'local'))
        jobs = self.request('evaluation', kind=lab.KIND)['jobs']
        self.assertEqual([(j['id'], j['state']) for j in jobs], [(key, 'Held')])
        with self.assertRaises(ValueError):
            self.request('evaluation', kind=lab.KIND, id=key)
        return key, q.folder(job)

    def complete(self, params):
        key, folder = self.hold(params)
        self.assertTrue(folder.resolve().is_relative_to(self.home))
        # Mimic the scheduler state changes around a real worker call. Never
        # release a job or start the dispatcher, even in the temporary queue.
        with q.db(True) as db:
            q.setstate(db, key, 'Running', '')
        with contextlib.redirect_stdout(io.StringIO()):
            lab.run(lab.KIND, params, folder)
        with self.assertRaises(ValueError):
            self.request('evaluation', kind=lab.KIND, id=key)
        with q.db(True) as db:
            self.assertEqual(q.setting(db, 'conformers:'+key), sha(folder/'conformers.json'))
            q.setstate(db, key, 'Complete', '')
        result = self.request('evaluation', kind=lab.KIND, id=key)
        self.assertEqual(result['id'], key)
        self.assertEqual(result['sha256'], sha(folder/'conformers.json'))
        self.assertEqual(result['report']['plan'], params['plan_sha'])
        return key, folder, result['report']

    def test_batch_retains_invalid_skipped_and_selected_records(self):
        from rdkit import Chem
        source = batch('CC(=O)O', 'CC.O', 'CCO', 'CN')
        before = copy.deepcopy(source)
        shown = self.review(source)
        acid, invalid, alcohol, amine = shown['records']
        self.assertEqual(4, len(shown['records']))
        self.assertEqual(invalid['states'], [])
        self.assertIn('connected', invalid['error'])
        self.assertTrue(all('<svg' in state['svg'] for state in acid['states']))
        self.assertIn('tautomer', [s['kind'] for s in acid['states']])
        ion = next(s for s in acid['states'] if s['kind']=='protonation')
        self.assertEqual(ion['charge'], -1)
        selected = [alcohol['states'][0]['id'], ion['id']]
        params = self.stage(source, selected, dict(count=2, prune=0, seed=113, force='None'), shown)
        _, folder, report = self.complete(params)
        self.assertEqual(source, before)
        self.assertEqual(sha(Path(params['plan_file'])), params['plan_sha'])
        self.assertEqual(report['selected'], selected)
        self.assertEqual([r['index'] for r in report['records']], [1, 2, 3, 4])
        a, b, c, d = report['records']
        self.assertEqual([v['id'] for v in a['states']], [ion['id']])
        self.assertEqual(a['skipped'], [v['id'] for v in acid['states'] if v['id']!=ion['id']])
        self.assertEqual(b['error'], invalid['error'])
        self.assertEqual(d['skipped'], [s['id'] for s in amine['states']])
        self.assertIn('No state selected', d['error'])
        self.assertEqual(report['shapes'], 4)
        for record in (a, c):
            state, = record['states']
            self.assertEqual(state['attempts'], 2)
            self.assertEqual([v['seed'] for v in state['rows']], [113, 114])
            self.assertTrue(all(v['energy'] is None and v['steps']==0 for v in state['rows']))
        with (folder/'shapes.csv').open(encoding='utf-8-sig', newline='') as f:
            rows = list(csv.DictReader(f))
        self.assertEqual(len(rows), 6)
        self.assertEqual([r['record'] for r in rows if r['issue']], ['2', '4'])
        with (folder/'shapes.sdf').open('rb') as f:
            molecules = list(Chem.ForwardSDMolSupplier(f, removeHs=False))
        self.assertEqual(len(molecules), 4)
        self.assertEqual({m.GetProp('STATE') for m in molecules}, set(selected))
        for mol in molecules:
            self.assertEqual(mol.GetProp('PLAN_SHA256'), params['plan_sha'])
            self.assertTrue(mol.GetConformer().Is3D())
            expected = ion['smiles'] if mol.GetProp('STATE')==ion['id'] else 'CCO'
            self.assertEqual(Chem.MolToSmiles(mol), expected)

    def test_minimize_original_geometry_preserves_source_and_heavy_atom_order(self):
        from rdkit import Chem
        from rdkit.Chem import AllChem
        import numpy as np
        # A hydrogen precedes the three heavy atoms in this input. Atom 1
        # in the heavy-atom constraint picker is atom 2 in the original file.
        m = Chem.AddHs(Chem.MolFromSmiles('CCO'))
        self.assertEqual(AllChem.EmbedMolecule(m, randomSeed=15), 0)
        m = Chem.RenumberAtoms(m, [3, 0, 1, 2, *range(4, m.GetNumAtoms())])
        m.SetProp('_Name', 'Private input name')
        conf = m.GetConformer()
        point = conf.GetAtomPosition(3)
        conf.SetAtomPosition(3, (point.x+.15, point.y+.22, point.z-.07))
        mol = Chem.MolToMolBlock(m)
        original = Chem.MolFromMolBlock(mol, removeHs=False)
        expected = original.GetConformer().GetPositions()[[1, 2, 3]]
        source = batch(mol+'\n>  <NOTE>\nOriginal note\n\n$$$$\n', limit=1)
        input_copy = copy.deepcopy(source)
        shown = self.review(source)
        record, = shown['records']
        self.assertTrue(record['has3D'])
        self.assertEqual(record['atomMap'], [2, 3, 4])
        settings = dict(mode='Minimize supplied', force='MMFF94s', steps=200, fixed='1', count=12)
        params = self.stage(source, ['1.1'], settings, shown)
        _, folder, report = self.complete(params)
        self.assertEqual(input_copy, source)
        self.assertEqual(json.loads(Path(params['plan_file']).read_bytes())['input'], input_copy)
        self.assertEqual(report['records'][0]['source'], mol)
        state, = report['records'][0]['states']
        self.assertEqual(state['attempts'], 1)
        self.assertEqual(report['shapes'], 1, state['warnings'])
        row, = state['rows']
        self.assertIsNone(row['seed'])
        self.assertTrue(0 < row['steps'] <= settings['steps'])
        self.assertLess(row['energy'], row['before'])
        supplied = Chem.MolFromMolBlock(row['beforeMol']).GetConformer().GetPositions()
        final = Chem.MolFromMolBlock(row['mol']).GetConformer().GetPositions()
        np.testing.assert_allclose(supplied, expected, rtol=0, atol=.00005)
        np.testing.assert_allclose(final[0], expected[0], rtol=0, atol=.00005)
        self.assertGreater(np.linalg.norm(final[1:]-expected[1:]), .001)
        sdf = (folder/'shapes.sdf').read_text(encoding='utf8')
        self.assertNotIn('Original note', sdf)
        self.assertNotIn('Private input name', sdf)

    def test_state_ids_limits_and_mismatched_review_are_blocked_before_dispatch(self):
        source = batch('CC(=O)O', 'CCO', 'CN')
        shown = lab.preview(dict(input=source))
        for ids, settings in [
            ([], {}), (['9.1'], {}), (['1.1', '1.1'], {}),
            (['1.1', '1.2', '1.3', '2.1', '3.1'], dict(count=32)),
            (['1.2'], dict(mode='Minimize supplied')), (['1.1'], dict(fixed='1')),
            (['1.1', '2.1'], dict(restraints='distance 1 2 1.0 1.5 100')),
            (['2.1'], dict(restraints='distance 1 4 1.0 1.5 100')),
        ]:
            with self.subTest(selected=ids, settings=settings), self.assertRaises(ValueError):
                lab.preview(dict(input=source, sha256=shown['sha256'], selected=ids, settings=settings), stage=True)
        for changed in [dict(source, protonation=False), batch('CC'), dict(source, tautomers=False)]:
            with self.assertRaises(ValueError):
                lab.preview(dict(input=changed, sha256=shown['sha256'], selected=['1.1'], settings={}), stage=True)
        self.assertEqual(self.request('evaluation', kind=lab.KIND)['jobs'], [])

    def test_tampered_plan_and_engine_are_rejected(self):
        p = batch('CCO', limit=1)
        args = dict(input=p, sha256=lab.preview(dict(input=p))['sha256'], selected=['1.1'], settings=dict(count=1))
        staged = lab.preview(args, stage=True)
        params = lab.store(self.home, staged)
        path = Path(params['plan_file'])
        path.write_bytes(path.read_bytes()+b' ')
        with self.assertRaises(ValueError):
            self.request('submit', kind=lab.KIND, params=params, target='local', hold=True, receipt=True)
        self.assertEqual(self.request('evaluation', kind=lab.KIND)['jobs'], [])
        with self.assertRaises(ValueError):
            lab.store(self.home, dict(staged, engine={'unexpected':'changed'}))
        for field, value in [('review', '7'*64), ('rdkit', 'wrong-version')]:
            path.write_bytes(lab.raw(dict(staged, **{field:value})))
            with contextlib.redirect_stdout(io.StringIO()), self.assertRaises(ValueError):
                lab.run(lab.KIND, dict(params, plan_sha=sha(path)), self.home/'bad')
            self.assertFalse((self.home/'bad'/'conformers.json').exists())

    def test_tampered_completed_report_or_missing_receipt_cannot_be_opened(self):
        p = batch('CCO', limit=1)
        args = dict(input=p, sha256=lab.preview(dict(input=p))['sha256'], selected=['1.1'], settings=dict(count=1))
        params = lab.store(self.home, lab.preview(args, stage=True))
        key, folder, report = self.complete(params)
        path = folder/'conformers.json'
        original = path.read_bytes()
        path.write_bytes(lab.raw(dict(report, shapes=999)))
        with self.assertRaisesRegex(ValueError, 'report has changed'):
            self.request('evaluation', kind=lab.KIND, id=key)
        path.write_bytes(original)
        with q.db(True) as c:
            q.put(c, 'conformers:'+key, '')
        with self.assertRaises(ValueError):
            self.request('evaluation', kind=lab.KIND, id=key)
        with self.assertRaises(ValueError):
            self.request('evaluation', kind=lab.KIND, id='../invalid')


if __name__ == '__main__':
    unittest.main()
