"""Offline library and campaign tests. All output is temporary."""
import csv
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import studio_library as lib


@unittest.skipUnless(importlib.util.find_spec('rdkit'),'Optional local RDKit runtime')
class CombinationTests(unittest.TestCase):
    def setUp(self):
        self.root=Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.file=self.root/'parts.csv'
        self.file.write_text('site,id,smiles\n1,F,F[*:1]\n1,F2,F[*:1]\n1,X,C[*:4]\n2,Me,C[*:2]\n2,OH,O[*:2]\n')
        self.out=self.root/'out'
        self.p=dict(mode=lib.MULTI,file=str(self.file),core='[*:1]CC[*:2]',combination_limit=5,
                    invalid='Quarantine',unique=True,batch_size=2,
                    combination_sha=hashlib.sha256(self.file.read_bytes()).hexdigest())

    def test_sample_and_queue_agree(self):
        result=lib.combination_preview(dict(core=self.p['core'],file=self.p['file'],limit=5))
        self.assertEqual((result['total'],result['count'],result['skipped_by_cap']),(6,5,1))
        self.assertEqual(result['sha256'],self.p['combination_sha'])
        self.assertIn('<svg',result['rows'][0]['svg'])
        self.assertEqual([r['status'] for r in result['rows']],['accepted','accepted','duplicate','duplicate','invalid'])
        self.assertIn('csv line 4',result['rows'][-1]['error'].lower())
        lib.run('library_build',self.p,self.out)
        with (self.out/'records.csv').open(encoding='utf-8') as f:
            rows=list(csv.DictReader(f))
        self.assertEqual([r['smiles'] for r in rows],[r['smiles'] for r in result['rows']])
        self.assertEqual([json.loads(r['source_fields_json'])['parts'] for r in rows],
                         [r['parts'] for r in result['rows']])
        summary=json.loads((self.out/'summary.json').read_text())
        self.assertEqual(summary['enumeration']['skipped_by_cap'],1)
        self.assertEqual(summary['duplicate'],2)
        self.assertEqual(summary['accepted'],2)
        self.assertEqual(summary['invalid'],1)

    def test_cancel_then_resume_without_repeating_rows(self):
        old=lib._process
        def signal(*args,**kwargs):
            row=old(*args,**kwargs)
            if row['record']==2:(self.out/'cancel.request').touch()
            return row
        with patch.object(lib,'_process',signal):
            lib.run('library_build',self.p,self.out)
        self.assertEqual(lib.checkpoint(self.out,self.p)['records'],2)
        self.assertFalse((self.out/'compounds.sdf').exists())
        for name in ('cancel.request','paused'):(self.out/name).unlink()
        with self.assertRaisesRegex(ValueError,'changed'):
            lib.checkpoint(self.out,{**self.p,'combination_limit':6})
        with patch.object(lib,'_process',wraps=old) as process:
            lib.run('library_build',self.p,self.out)
            self.assertEqual(process.call_count,3)
        self.assertEqual(json.loads((self.out/'summary.json').read_text())['records'],5)

    def test_rebuild_from_real_decomposition_and_preserve_stereo(self):
        import studio_rgroups
        core='[*:1]c1ccc([*:2])cc1'
        compounds=['C[C@H](O)c1ccc(Cl)cc1','C[C@@H](O)c1ccc(Cl)cc1']
        rows=studio_rgroups.handle(dict(cores=[core],records=[dict(id='r'+str(i),text=text) for i,text in enumerate(compounds)]))['rows']
        self.assertTrue(all(r['verified'] for r in rows))
        self.assertEqual(rows[0]['core'],rows[1]['core'])
        with self.file.open('w',newline='',encoding='utf-8') as stream:
            writer=csv.writer(stream)
            writer.writerow(['site','id','smiles'])
            for i,r in enumerate(rows):
                for key,value in r['groups'].items():
                    writer.writerow([int(key[1:]),'row'+str(i+1)+'-'+key,value])
        recipe={**self.p,'combination_sha':hashlib.sha256(self.file.read_bytes()).hexdigest(),'core':rows[0]['core']}
        lib.run('library_build',recipe,self.out)
        with (self.out/'compounds.csv').open(encoding='utf-8') as stream:
            self.assertEqual({r['smiles'] for r in csv.DictReader(stream)},{r['smiles'] for r in rows})
        summary=json.loads((self.out/'summary.json').read_text())
        self.assertEqual((summary['accepted'],summary['duplicate'],summary['invalid']),(2,2,0))

    def test_bad_cap_and_changed_file(self):
        for limit in (0,10001,False,1.2):
            with self.assertRaises(ValueError):lib.validate('library_build',{**self.p,'combination_limit':limit})
        self.file.write_text('site,id,smiles\n1,x,F[*:1]\n2,y,N[*:2]\n')
        with self.assertRaisesRegex(ValueError,'CSV changed'):
            lib.run('library_build',self.p,self.out)
        self.assertFalse(self.out.exists())

    def test_legacy_checkpoint_has_no_new_defaults(self):
        p=lib._options(dict(mode='SMILES table',file=str(self.file)))
        self.assertFalse(set(p)&{'combination_sha','combination_limit'})
        self.assertNotIn('combination_sources',lib._identity(p,'old'))


if __name__=='__main__':
    unittest.main()
