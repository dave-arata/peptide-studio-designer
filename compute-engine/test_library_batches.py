"""Local fixtures for the 0.36 molecular library workflow. No real queue or devices."""
import csv
import gzip
from hashlib import sha256
import importlib.util
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import studio_library as lib


class LibraryRuntimeTests(unittest.TestCase):
    def test_missing_toolkit_diagnostic(self):
        with patch.dict(sys.modules,{'rdkit':None}):
            with self.assertRaisesRegex(ValueError,'RDKit is unavailable.*docking environment'):
                lib._toolkit()

    def test_catalog_defaults_preserve_older_requests(self):
        spec=lib.specs()[0]
        fields={f['key']:f for f in spec['fields']}
        self.assertTrue(spec['pausable'])
        self.assertEqual(fields['invalid']['default'],'Stop')
        self.assertFalse(fields['keep_columns']['default'])
        self.assertTrue(fields['unique']['default'])
        with tempfile.TemporaryDirectory() as tmp:
            f=Path(tmp)/'records.csv'
            f.write_text('id,smiles\none,CCO\n')
            p=dict(file=str(f),mode='SMILES table',prefix='OLD',core='',unique=True)
            lib.validate('library_build',p)
            for extra in ({'batch_size':0},{'batch_size':2001},{'batch_size':True},
                          {'invalid':'skip'},{'smiles_column':'absent'},{'id_column':'smiles'}):
                with self.subTest(extra=extra),self.assertRaises(ValueError):
                    lib.validate('library_build',p|extra)


@unittest.skipUnless(importlib.util.find_spec('rdkit'),'Requires the optional docking runtime.')
class LibraryBatchTests(unittest.TestCase):
    def setUp(self):
        self.root=Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.file=self.root/'molecules.csv.gz'
        self.out=self.root/'results'
        self.p=dict(mode='SMILES table',file=str(self.file),smiles_column='structure',
                    id_column='label',prefix='ID',invalid='Quarantine',batch_size=2)
        text=('label,structure,extra\n'
              'a,C[C@H](O)N,"test, sample"\n'
              'b,C[C@H](O)N,two\n'
              'broken,not-a-molecule,notes\n'
              ',C[C@@H](O)N,four\n'
              'a,CC,duplicate-name\n'
              'c,CO,"two\nlines"\n')
        self.file.write_bytes(gzip.compress(text.encode('utf-8')))

    def read(self,name):
        with (self.out/name).open(newline='',encoding='utf-8') as f:
            return list(csv.DictReader(f))

    def test_preview_column_recovery_and_bounds(self):
        wrong=lib.preview(dict(file=str(self.file)))
        self.assertIn('SMILES',wrong['mappingError'])
        self.assertEqual(wrong['columns'],['label','structure','extra'])
        result=lib.preview(self.p|dict(keep_columns=True),3)
        self.assertEqual(result['sampled'],3)
        self.assertTrue(result['more'])
        self.assertEqual([r['status'] for r in result['rows']],['accepted','duplicate','invalid'])
        self.assertEqual(result['rows'][1]['duplicate_of'],1)
        self.assertNotIn('test, sample',json.dumps(result))
        self.assertFalse(self.out.exists())

    def test_quarantine_stereo_duplicates_and_provenance(self):
        lib.run('library_build',self.p,self.out)
        accepted=self.read('compounds.csv')
        self.assertEqual([r['id'] for r in accepted],['a','ID0004','c'])
        self.assertNotEqual(accepted[0]['smiles'],accepted[1]['smiles'])
        rows=self.read('records.csv')
        self.assertEqual([int(r['record']) for r in rows],list(range(1,7)))
        self.assertNotIn('source_fields_json',rows[0])
        self.assertEqual(rows[1]['duplicate_of'],'1')
        self.assertEqual([r['record'] for r in self.read('issues.csv')],['2','3','5'])
        summary=json.loads((self.out/'summary.json').read_bytes())
        self.assertEqual([summary[k] for k in ('records','accepted','invalid','duplicate')],[6,3,2,1])
        self.assertEqual(summary['input_sha256'],sha256(self.file.read_bytes()).hexdigest())
        self.assertTrue(summary['rdkit'])
        self.assertEqual(summary['schema'],lib.LIBRARY_VERSION)
        self.assertNotIn(str(self.file),str(summary))
        for name,digest in summary['outputs'].items():
            self.assertEqual(digest,sha256((self.out/name).read_bytes()).hexdigest())
        self.assertIsNone(lib.checkpoint(self.out,self.p))

    def test_keep_repeats_and_optional_csv_metadata(self):
        lib.run('library_build',self.p|dict(unique=False,keep_columns=True),self.out)
        self.assertEqual([r['id'] for r in self.read('compounds.csv')],['a','b','ID0004','c'])
        rows=self.read('records.csv')
        self.assertEqual(rows[1]['duplicate_of'],'1')
        self.assertEqual(json.loads(rows[0]['source_fields_json']),{'extra':'test, sample'})
        self.assertEqual(json.loads(rows[5]['source_fields_json']),{'extra':'two\nlines'})
        self.assertNotIn('source_fields_json',self.read('issues.csv')[0])
        self.assertNotIn('test, sample',(self.out/'compounds.sdf').read_text())

    def test_interruption_rolls_back_partial_batch_and_matches_clean_run(self):
        process=lib._process
        def interrupt(*args):
            if args[2]==4:
                raise KeyboardInterrupt
            return process(*args)
        with patch.object(lib,'_process',side_effect=interrupt),self.assertRaises(KeyboardInterrupt):
            lib.run('library_build',self.p,self.out)
        self.assertFalse((self.out/'compounds.csv').exists())
        self.assertEqual(lib.checkpoint(self.out,self.p)['records'],2)
        with patch.object(lib,'_process',wraps=process) as resumed:
            lib.run('library_build',self.p,self.out)
        self.assertEqual([c.args[2] for c in resumed.call_args_list],[3,4,5,6])
        lib.run('library_build',self.p,self.root/'clean')
        for name in lib.OUTPUTS:
            self.assertEqual((self.out/name).read_bytes(),(self.root/'clean'/name).read_bytes(),name)

    def pause(self):
        self.out.mkdir()
        (self.out/'pause.request').touch()
        lib.run('library_build',self.p,self.out)
        self.assertTrue((self.out/'paused').exists())
        self.assertEqual(lib.checkpoint(self.out,self.p)['records'],1)
        self.assertFalse((self.out/'summary.json').exists())
        for flag in ('paused','pause.request'):
            (self.out/flag).unlink()

    def test_recover_after_worker_process_disappears_mid_transaction(self):
        # Force dirty SQLite pages out of a tiny cache, then stop this disposable
        # child without closing its transaction or running Python exit handlers.
        source=self.root/'abrupt.csv'
        source.write_text('smiles,note\n'+('CC,'+'x'*12000+'\n')*8)
        p=dict(file=str(source),batch_size=4,keep_columns=True,unique=False)
        script="""import os,sys,json
from pathlib import Path
import studio_library as lib
insert=lib._insert
def abrupt(db,row):
    db.execute('PRAGMA cache_size=4')
    data=insert(db,row)
    if row['record']==7:
        os._exit(55)
    return data
lib._insert=abrupt
lib.run('library_build',json.loads(sys.argv[1]),Path(sys.argv[2]))
"""
        run=subprocess.run([sys.executable,'-B','-c',script,json.dumps(p),str(self.out)],
                           cwd=Path(lib.__file__).parent,capture_output=True,timeout=30)
        self.assertEqual(run.returncode,55,run.stderr)
        self.assertEqual(lib.checkpoint(self.out,p)['records'],4)
        lib.run('library_build',p,self.out)
        self.assertEqual([int(r['record']) for r in self.read('records.csv')],list(range(1,9)))

    def test_pause_and_resume_uses_record_based_ids(self):
        self.pause()
        lib.run('library_build',self.p,self.out)
        self.assertEqual(len(self.read('records.csv')),6)
        self.assertEqual(self.read('compounds.csv')[1]['id'],'ID0004')

    def test_changed_input_settings_build_or_checkpoint_blocks_resume(self):
        self.pause()
        original=self.file.read_bytes()
        self.file.write_bytes(gzip.compress(b'label,structure,extra\nnew,CCC,x\n'))
        with self.assertRaisesRegex(ValueError,'input, settings or RDKit changed'):
            lib.checkpoint(self.out,self.p)
        self.file.write_bytes(original)
        with self.assertRaisesRegex(ValueError,'input, settings or RDKit changed'):
            lib.run('library_build',self.p|dict(unique=False),self.out)
        with patch.object(lib,'LIBRARY_VERSION','new-build'),self.assertRaisesRegex(ValueError,'changed'):
            lib.run('library_build',self.p,self.out)
        db=sqlite3.connect(self.out/lib.CHECKPOINT)
        try:
            db.execute("UPDATE rows SET data=replace(data,'accepted','tampered')")
            db.commit()
        finally:
            db.close()
        with self.assertRaisesRegex(ValueError,'checkpoint'):
            lib.checkpoint(self.out,self.p)
        with self.assertRaisesRegex(ValueError,'checkpoint'):
            lib.run('library_build',self.p,self.out)
        self.assertFalse((self.out/'summary.json').exists())

    def test_sdf_gzip_properties_and_broken_record(self):
        from rdkit import Chem
        path=self.root/'library.sdf.gz'
        one=Chem.MolFromSmiles('[13CH3:7]O')
        one.SetProp('_Name','test')
        one.SetProp('source_field','example')
        sdf=Chem.SDWriter.GetText(one)+'bad\n$$$$\n'+Chem.SDWriter.GetText(Chem.MolFromSmiles('NC'))
        path.write_bytes(gzip.compress(sdf.encode()))
        p=dict(file=str(path),mode='SDF file',invalid='Quarantine')
        lib.run('library_build',p,self.out)
        molecules=list(Chem.SDMolSupplier(str(self.out/'compounds.sdf')))
        self.assertEqual([m.GetProp('_Name') for m in molecules],['test','MOL0003'])
        self.assertEqual(molecules[0].GetProp('source_field'),'example')
        self.assertEqual(molecules[0].GetAtomWithIdx(0).GetAtomMapNum(),7)
        self.assertEqual(molecules[0].GetAtomWithIdx(0).GetIsotope(),13)
        self.assertEqual(self.read('issues.csv')[0]['record'],'2')

    def test_stop_and_truncated_source_never_publish_results(self):
        with self.assertRaisesRegex(ValueError,'Entry 3'):
            lib.run('library_build',self.p|dict(invalid='Stop'),self.out)
        self.assertFalse((self.out/'compounds.csv').exists())
        self.file.write_bytes(self.file.read_bytes()[:-5])
        with self.assertRaisesRegex(ValueError,'gzip'):
            lib.run('library_build',self.p,self.root/'broken')
        self.assertFalse((self.root/'broken'/'summary.json').exists())

    def test_unsafe_names_wildcards_and_empty_collection(self):
        path=self.root/'test.csv'
        path.write_text('id,smiles\n=bad,CC\nok,*C\n')
        with self.assertRaisesRegex(ValueError,'No valid compounds'):
            lib.run('library_build',dict(file=str(path),invalid='Quarantine'),self.out)
        self.assertNotIn('=bad',(self.out/'issues.csv').read_text())
        self.assertEqual(len(self.read('issues.csv')),2)
        path.write_text('smiles\n')
        with self.assertRaisesRegex(ValueError,'No input molecules'):
            lib.run('library_build',dict(file=str(path)),self.root/'empty')


if __name__=='__main__':
    unittest.main()
