"""Reviewed variation plans, local library batches and interruption recovery."""
import csv
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import studio_library as lib
import studio_variation_plan as plan


def _rows(path):
    with path.open(encoding='utf-8', newline='') as stream:
        return list(csv.DictReader(stream))


def _sha(path):
    return sha256(path.read_bytes()).hexdigest()


@unittest.skipUnless(importlib.util.find_spec('rdkit'), 'Optional local RDKit runtime')
class VariationPlanTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.out = self.root/'output'
        self.catalog = plan.catalog()

    def params(self, mode='Repeating units', **changes):
        return dict(mode=mode, limit=100, **self.catalog['examples'][mode]) | changes

    def stage(self, request):
        shown = plan.preview(request)
        prepared = plan.preview(dict(request, sha256=shown['sha256']), stage=True)
        stored = plan.store(self.root, prepared)
        self.assertEqual(shown['sha256'], stored['sha256'])
        self.assertEqual(_sha(Path(stored['file'])), stored['sha256'])
        self.assertEqual(plan.read(stored['file'], stored['sha256'])['request'], request)
        job = dict(mode=lib.VARIATION, file=stored['file'], variation_sha=stored['sha256'],
                   invalid='Quarantine', unique=True, batch_size=2)
        return shown, job

    def check_output(self, job, shown, out):
        metadata = json.loads((out/'summary.json').read_text(encoding='utf-8'))
        for name, digest in metadata['outputs'].items():
            self.assertEqual(_sha(out/name), digest, name)
        self.assertEqual(metadata['input_sha256'], job['variation_sha'])
        self.assertEqual(metadata['settings']['variation_sha'], job['variation_sha'])
        records = _rows(out/'records.csv')
        self.assertEqual([int(row['record']) for row in records], list(range(1, len(records)+1)))
        self.assertEqual(metadata['records'], len(records))
        self.assertEqual(metadata['enumeration']['count'], len(records))
        self.assertEqual(metadata['enumeration']['mode'], shown['mode'])
        self.assertEqual(metadata['enumeration']['limit'], shown['limit'])
        self.assertEqual(metadata['enumeration']['rule'], shown['rule'])
        self.assertEqual(metadata['accepted'], len(_rows(out/'compounds.csv')))
        self.assertEqual(metadata['duplicate']+metadata['invalid'], len(_rows(out/'issues.csv')))
        self.assertEqual(sum(metadata[k] for k in ('accepted', 'duplicate', 'invalid')), len(records))
        self.assertEqual((out/'compounds.sdf').read_bytes().count(b'$$$$'), metadata['accepted'])
        self.assertLessEqual(len(shown['rows']), len(records))
        for preview, saved in zip(shown['rows'], records):
            for key in ('status', 'id', 'smiles', 'reason'):
                self.assertEqual(preview[key], saved[key])
            self.assertEqual(preview['parts'], json.loads(saved['source_fields_json'])['parts'])
        self.assertIsNone(lib.checkpoint(out, job))
        return metadata

    def test_all_six_catalog_examples_from_review_through_library_export(self):
        expected = {'Positional variation': (3, 0, 0), 'Link nodes': (3, 0, 0),
                    'Repeating units': (3, 0, 0), 'Heterocycles': (4, 2, 0),
                    'Deprotection': (1, 0, 0), 'Reaction template': (2, 1, 1)}
        self.assertEqual(set(self.catalog['modes']), set(expected))
        self.assertEqual(set(self.catalog['examples']), set(expected))
        for index, (mode, counts) in enumerate(expected.items()):
            with self.subTest(mode=mode):
                shown, job = self.stage(self.params(mode))
                self.assertIn('<svg', shown['rows'][0]['svg'])
                self.assertEqual(shown['total'], sum(counts))
                self.assertFalse(shown['limited'])
                lib.validate('library_build', job)
                self.assertEqual(lib.preview(job)['rows'], [
                    {k: v for k, v in item.items() if k not in ('svg', 'error')} for item in shown['rows']])
                out = self.root/str(index)
                lib.run('library_build', job, out)
                summary = self.check_output(job, shown, out)
                self.assertEqual(tuple(summary[k] for k in ('accepted', 'duplicate', 'invalid')), counts)
                self.assertEqual(summary['enumeration']['skipped_by_cap'], 0)
                if mode == plan.REACTION:
                    rows = shown['rows']
                    self.assertEqual([r['parts']['line'] for r in rows], [1, 2, 2, 3])
                    self.assertNotEqual(rows[1]['parts']['site_atoms'], rows[2]['parts']['site_atoms'])
                    self.assertIn('No matching site', rows[-1]['error'])

    def test_preview_prefix_and_exact_known_cap(self):
        shown, job = self.stage(self.params(text='OCCO |Sg:n:1,2:1-12:ht|', limit=9))
        self.assertEqual((shown['count'], shown['total'], shown['skipped_by_cap']), (6, 12, 3))
        self.assertTrue(shown['limited'])
        self.assertTrue(lib.preview(job)['more'])
        lib.run('library_build', job, self.out)
        summary = self.check_output(job, shown, self.out)
        counts = summary['enumeration']
        self.assertEqual((counts['count'], counts['total'], counts['skipped_by_cap']), (9, 12, 3))
        self.assertTrue(counts['limited'])
        records = _rows(self.out/'records.csv')
        self.assertEqual([json.loads(r['source_fields_json'])['parts']['copies'] for r in records], list(range(1, 10)))

    def test_unknown_total_and_no_extra_matching_site(self):
        shown, job = self.stage(self.params(plan.REACTION, text='OCCO', limit=1))
        self.assertTrue(shown['limited'])
        self.assertIsNone(shown['total'])
        self.assertIsNone(shown['skipped_by_cap'])
        lib.run('library_build', job, self.out)
        summary = self.check_output(job, shown, self.out)
        self.assertEqual(summary['records'], 1)
        self.assertIsNone(summary['enumeration']['skipped_by_cap'])
        self.assertIsNone(summary['enumeration']['total'])

    def test_reviewed_prefix_does_not_authorize_changed_tail_or_cap(self):
        request = self.params(plan.REACTION, text='CCO\n'*6+'CCCO', limit=7)
        shown = plan.preview(request)
        self.assertEqual(shown['count'], 6)
        for changed in (dict(text='CCO\n'*6+'CCCCO'), dict(limit=8), dict(rule=self.catalog['templates'][1])):
            with self.subTest(changed=changed), self.assertRaisesRegex(ValueError, 'changed'):
                plan.preview(dict(request, sha256=shown['sha256'], **changed), stage=True)
        with self.assertRaisesRegex(ValueError, 'built-in'):
            plan.preview(dict(request, rule='unknown'))
        with self.assertRaisesRegex(ValueError, 'No attempts'):
            empty = self.params('Heterocycles', text='CCO')
            proof = plan.preview(empty)
            plan.preview(dict(empty, sha256=proof['sha256']), stage=True)

    def test_mutation_after_stage_blocks_dispatch_and_publication(self):
        _, job = self.stage(self.params())
        recipe = Path(job['file'])
        packet = json.loads(recipe.read_text(encoding='utf-8'))
        packet['request']['text'] = 'OCCO |Sg:n:1,2:1-7:ht|'
        recipe.write_bytes(plan.raw(packet))
        with self.assertRaisesRegex(ValueError, 'changed'):
            lib.run('library_build', job, self.out)
        self.assertFalse(self.out.exists())
        # Even a fresh outer digest cannot fix a stale preview signature.
        job['variation_sha'] = _sha(recipe)
        with self.assertRaisesRegex(ValueError, 'reproduce'):
            lib.run('library_build', job, self.out)
        self.assertFalse((self.out/'summary.json').exists())
        self.assertFalse((self.out/'compounds.sdf').exists())

    def test_changed_engine_and_runtime_block_replay(self):
        _, job = self.stage(self.params())
        with patch.object(plan, 'sources', return_value={'old': 'changed'}), self.assertRaisesRegex(ValueError, 'engine'):
            lib.validate('library_build', job)
        path = Path(job['file'])
        payload = json.loads(path.read_text(encoding='utf-8'))
        payload['rdkit'] = 'different'
        path.write_bytes(plan.raw(payload))
        with self.assertRaisesRegex(ValueError, 'RDKit version'):
            plan.reproduce(path, _sha(path))

    def test_pause_before_enumeration_then_cancel_mid_batch_and_resume(self):
        shown, job = self.stage(self.params(text='OCCO |Sg:n:1,2:1-12:ht|', limit=9))
        self.out.mkdir()
        (self.out/'pause.request').touch()
        with patch.object(plan, 'build', side_effect=AssertionError('Generated while paused')):
            lib.run('library_build', job, self.out)
        self.assertEqual(lib.checkpoint(self.out, job)['records'], 0)
        for name in ('pause.request', 'paused'):
            (self.out/name).unlink()
        old = lib._process
        def interrupt(*args, **kwargs):
            row = old(*args, **kwargs)
            if row['record'] == 3:
                (self.out/'cancel.request').touch()
            return row
        with patch.object(lib, '_process', interrupt):
            lib.run('library_build', job, self.out)
        verified = lib.checkpoint(self.out, job)
        self.assertEqual(verified['records'], 3)
        self.assertFalse((self.out/'compounds.sdf').exists())
        self.assertFalse((self.out/'summary.json').exists())
        with self.assertRaisesRegex(ValueError, 'changed'):
            lib.checkpoint(self.out, dict(job, unique=False))
        self.assertEqual(lib.checkpoint(self.out, job), verified)
        for name in ('cancel.request', 'paused'):
            (self.out/name).unlink()
        with patch.object(lib, '_process', wraps=old) as calls:
            lib.run('library_build', job, self.out)
        self.assertEqual([call.args[2] for call in calls.call_args_list], list(range(4, 10)))
        resumed = self.check_output(job, shown, self.out)
        control = self.root/'fresh'
        lib.run('library_build', job, control)
        uninterrupted = self.check_output(job, shown, control)
        self.assertEqual(resumed['record_sha256'], uninterrupted['record_sha256'])
        self.assertEqual(resumed['outputs'], uninterrupted['outputs'])


if __name__ == '__main__':
    unittest.main()
