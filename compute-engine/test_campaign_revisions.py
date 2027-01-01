"""Offline checks for conditional stages and verified, read-only reuse."""
import csv
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import studio_campaigns as plans
import studio_queue as q


def call(op,**values):
    return q.request(dict(action='plans',op=op,**values))


class RevisionTests(unittest.TestCase):
    def setUp(self):
        self.root=Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(q,'HOME',self.root/'queue'))
        self.enterContext(patch.object(q.studio_pdb,'CACHE',self.root/'cache'))
        self.enterContext(patch.object(q,'PY',dict(main=Path(sys.executable),dock=Path(sys.executable))))
        self.enterContext(patch.object(q,'wake'))
        self.pdb=self.root/'input.pdb'
        self.pdb.write_text('ATOM      1  CA  GLY A   1       1.000   2.000   3.000  1.00 20.00           C\n')

    def stage(self,key,depends=(),**overrides):
        value=dict(id=key,name='Stage '+key,kind='inspect',params=dict(peptide=str(self.pdb)),
                   depends=list(depends),gate='verified',target='local',computeHours=.1,storageMB=5)
        return {**value,**overrides}

    def plan(self,*stages,**options):
        return {**dict(version=1,name='Example',targets=['local'],computeHours=5,storageMB=200,
                       stages=list(stages)),**options}

    def launch(self,plan):
        preview=call('preview',plan=plan)
        token=preview['token']
        self.run_id=call('launch',plan=plan,token=token)['id']
        self.assertEqual(self.run_id,call('launch',plan=plan,token=token)['id'])
        self.tick()
        return preview

    def tick(self):
        plans.advance(q)
        self.run=next(r for r in call('list')['runs'] if r['id']==self.run_id)
        self.rows={s['id']:s for s in self.run['stages']}

    def state(self,sid,state):
        task=self.rows[sid]['taskId']
        self.assertTrue(task)
        with q.db(True) as c:
            q.setstate(c,task,state,'')

    def complete(self,sid):
        output=q.folder(dict(id=self.rows[sid]['taskId']))
        output.mkdir(parents=True)
        path=output/'copy.pdb'
        path.write_bytes(self.pdb.read_bytes())
        self.state(sid,'Complete')
        self.tick()
        return path

    def count(self):
        with q.db() as c:
            return c.execute('SELECT count(*) FROM jobs').fetchone()[0]

    def test_skip_join_and_slot_bound(self):
        stages=[
            self.stage('a',condition='skip',params=dict(peptide='missing.pdb')),
            self.stage('b',['a'],condition='ifComplete'),
            self.stage('c',['a'],condition='ifSkipped'),
            self.stage('d'),
            self.stage('e',['b','c','d'],condition='join'),
            self.stage('f',['e'],condition='ifSkipped')]
        preview=self.launch(self.plan(*stages,maxParallel=1,storageMB=15))
        self.assertEqual((preview['newJobs'],preview['skipped'],preview['storageMB']),(3,3,15))
        self.assertEqual(self.count(),1)
        self.assertEqual(self.rows['b']['state'],'Skipped')
        self.assertIn('slot',self.rows['d']['reason'])
        self.complete('c')
        self.assertEqual(self.count(),2)
        self.complete('d')
        self.assertEqual(self.count(),3)
        self.complete('e')
        self.assertEqual(self.rows['f']['state'],'Skipped')
        self.assertEqual((self.run['state'],self.run['progress']),('Complete',100))

    def test_conditional_join_never_accepts_failed_inputs(self):
        self.launch(self.plan(self.stage('a'),self.stage('b',['a'],condition='join')))
        self.state('a','Failed')
        self.tick()
        self.assertIn('Failed',self.rows['b']['reason'])
        self.assertFalse(self.rows['b']['taskId'])
        self.assertEqual(self.run['state'],'Blocked')

    def test_invalid_rules_and_skipped_artifacts(self):
        x=self.stage('a',condition='skip')
        for options in [dict(retryLimit=True),dict(retryLimit=4),dict(maxParallel=0),dict(maxParallel=2.5)]:
            with self.assertRaises(ValueError):
                call('preview',plan=self.plan(x,**options))
        for y in [self.stage('b',condition='wrong'),self.stage('b',condition='ifSkipped'),
                  self.stage('b',['a']),self.stage('b',['a'],condition='join',params=dict(peptide='@a/copy.pdb'))]:
            with self.assertRaises(ValueError):
                call('preview',plan=self.plan(x,y))
        missing=self.stage('c',params=dict(peptide=str(self.root/'missing.pdb')))
        with self.assertRaisesRegex(ValueError,'Stage c'):
            call('preview',plan=self.plan(missing))
        self.assertEqual(self.count(),0)

    def test_release_and_pause_share_campaign_limit(self):
        self.launch(self.plan(self.stage('a'),self.stage('b'),maxParallel=1))
        task=self.rows['a']['taskId']
        q.change('hold',task)
        self.tick()
        self.assertEqual(self.rows['b']['state'],'Queued')
        with self.assertRaisesRegex(ValueError,'slot'):
            q.change('release',task)
        call('pause',id=self.run_id)
        self.tick()
        call('resume',id=self.run_id)
        self.tick()
        self.assertEqual(self.rows['a']['state'],'Held')
        self.complete('b')
        q.change('release',task)
        self.tick()
        self.assertEqual(self.rows['a']['taskId'],task)
        self.assertEqual(self.count(),2)

    def test_revision_reuses_only_verified_unchanged_branch(self):
        a=self.stage('a')
        b=self.stage('b',['a'],params=dict(peptide='@a/copy.pdb'))
        c=self.stage('c')
        d=self.stage('d',['b','c'])
        self.launch(self.plan(a,b,c,d))
        for sid in ('a','b','c','d'):
            self.complete(sid)
        source=self.run_id
        original=self.rows
        altered=self.stage('c',params=dict(peptide=str(self.pdb),radius=3.5))
        revised=self.plan(a,b,altered,d,reuseRun=source,storageMB=10)
        preview=self.launch(revised)
        self.assertEqual((preview['newJobs'],preview['reused'],self.run['reused']),(2,2,2))
        for sid in ('a','b'):
            self.assertEqual(self.rows[sid]['reusedFrom'],source)
            self.assertEqual(self.rows[sid]['taskId'],original[sid]['taskId'])
            self.assertEqual(self.rows[sid]['manifest'],original[sid]['manifest'])
        self.assertNotEqual(self.rows['c']['taskId'],original['c']['taskId'])
        self.assertFalse(self.rows['d']['taskId'])
        self.complete('c')
        self.complete('d')
        self.assertEqual(self.run['state'],'Complete')
        self.assertEqual(self.count(),6)
        self.launch(dict(revised,reuseRun=self.run_id))
        self.assertEqual(self.run['reused'],4)
        self.assertEqual(self.run['state'],'Complete')
        self.assertEqual(self.count(),6)
        with q.db() as con:
            self.assertEqual(plans._run(con,source)['state'],'Complete')
            self.assertTrue(plans.owned(con,original['b']['taskId']))

    def test_damaged_source_blocks_stale_launch_and_queued_child(self):
        p=self.plan(self.stage('a'))
        self.launch(p)
        path=self.complete('a')
        source=self.run_id
        revised=self.plan(self.stage('a'),self.stage('b',['a']),reuseRun=source)
        preview=call('preview',plan=revised)
        data=path.read_bytes()
        path.write_bytes(data+b'damaged')
        self.assertEqual(call('preview',plan=revised)['reused'],0)
        with self.assertRaisesRegex(ValueError,'changed'):
            call('launch',plan=revised,token=preview['token'])
        path.write_bytes(data)
        self.launch(revised)
        child=self.rows['b']['taskId']
        path.unlink()
        self.tick()
        self.assertEqual(self.rows['a']['state'],'Blocked')
        with q.db() as c:
            self.assertTrue(plans.blocked(c,child))
        path.write_bytes(data)
        self.tick()
        self.assertEqual(self.rows['b']['taskId'],child)
        self.assertEqual(self.count(),2)

    def test_review_must_be_approved_on_new_run(self):
        p=self.plan(self.stage('a',gate='review'))
        self.launch(p)
        self.complete('a')
        call('approve',id=self.run_id,stage='a')
        self.tick()
        self.launch(dict(p,reuseRun=self.run_id))
        self.assertEqual(self.rows['a']['state'],'Review')
        call('approve',id=self.run_id,stage='a')
        self.tick()
        self.assertEqual(self.run['state'],'Complete')
        self.assertEqual(self.count(),1)

    def test_unchanged_revision_never_duplicates_active_or_unconfirmed_work(self):
        plan=self.plan(self.stage('a'))
        self.launch(plan)
        revised=self.plan(self.stage('a',name='Revised',gate='review'),reuseRun=self.run_id)
        for state in ('Queued','Running','Held','Paused','Cancelling'):
            self.state('a',state)
            with self.assertRaisesRegex(ValueError,'original job'):
                call('preview',plan=revised)
        with q.db(True) as c:
            c.execute("UPDATE routes SET assigned='offline-fixture' WHERE id=?",(self.rows['a']['taskId'],))
        self.state('a','Interrupted')
        with self.assertRaisesRegex(ValueError,'unconfirmed'):
            call('preview',plan=revised)
        self.assertEqual(self.count(),1)
        self.state('a','Failed')
        self.assertEqual(call('preview',plan=revised)['newJobs'],1)

    def test_changed_input_or_unverified_source_disables_reuse(self):
        p=self.plan(self.stage('a'),self.stage('b',gate='complete'))
        self.launch(p)
        self.complete('a')
        self.complete('b')
        revised=dict(p,reuseRun=self.run_id)
        self.assertEqual(call('preview',plan=revised)['reused'],1)
        self.pdb.write_bytes(self.pdb.read_bytes()+b'\n')
        self.assertEqual(call('preview',plan=revised)['reused'],0)
        self.assertEqual(self.count(),2)

    def test_checkpoint_limit_stop_and_unconfirmed_route(self):
        csv=self.root/'table.csv'
        csv.write_text('smiles\nC\n')
        a=self.stage('a',kind='library_build',params=dict(file=str(csv)))
        mark=dict(records=10,sha256='test',rdkit='example')
        with patch('studio_library.checkpoint',return_value=mark):
            for limit in (0,2):
                self.launch(self.plan(a,retryLimit=limit))
                task=self.rows['a']['taskId']
                for i in range(limit+1):
                    self.state('a','Interrupted')
                    self.tick()
                    self.assertEqual(self.rows['a']['taskId'],task)
                    self.assertEqual(self.rows['a']['state'],'Queued' if i<limit else 'Blocked')
                self.assertEqual(self.rows['a']['continuations'],limit)
            self.launch(self.plan(a,retryLimit=3))
            self.state('a','Cancelling')
            self.tick()
            self.state('a','Interrupted')
            self.tick()
            self.tick()
            self.assertEqual(self.rows['a']['state'],'Blocked')
            self.launch(self.plan(a,retryLimit=3))
            with q.db(True) as c:
                c.execute("UPDATE routes SET assigned='unknown-worker' WHERE id=?",(self.rows['a']['taskId'],))
            self.state('a','Interrupted')
            self.tick()
            self.assertEqual(self.rows['a']['state'],'Blocked')
            self.assertIn('worker',self.rows['a']['reason'])
            self.assertEqual(self.count(),4)

    @unittest.skipUnless(importlib.util.find_spec('rdkit'),'Requires the optional docking runtime.')
    def test_interrupted_library_resumes_once_then_releases_one_successor(self):
        import studio_library as library
        table=self.root/'input.csv'
        table.write_text('id,smiles\na,C[C@H](N)O\nb,C[C@H](N)O\nc,broken\nd,C[C@@H](N)O\ne,CO\n')
        first=self.stage('a',kind='library_build',
                         params=dict(file=str(table),batch_size=2,invalid='Quarantine'))
        follow=self.stage('b',['a'],kind='library_build',params=dict(file='@a/compounds.sdf',mode='SDF file'))
        self.launch(self.plan(first,follow))
        task=self.rows['a']['taskId']
        out=q.folder(dict(id=task))
        with q.db() as c:
            params=json.loads(c.execute('SELECT params FROM jobs WHERE id=?',(task,)).fetchone()[0])
        self.state('a','Running')
        self.tick()
        process=library._process
        def stop(*args):
            if args[2]==4:
                raise KeyboardInterrupt()
            return process(*args)
        with patch.object(library,'_process',side_effect=stop),self.assertRaises(KeyboardInterrupt):
            library.run('library_build',params,out)
        self.state('a','Interrupted')
        self.tick()
        self.assertEqual(self.rows['a']['state'],'Queued')
        self.assertEqual(self.rows['a']['taskId'],task)
        self.assertEqual(self.rows['a']['checkpoint'],'2 source records')
        self.assertFalse(self.rows['b']['taskId'])
        self.state('a','Running')
        with patch.object(library,'_process',wraps=process) as resumed:
            library.run('library_build',params,out)
        self.assertEqual([call.args[2] for call in resumed.call_args_list],[3,4,5])
        self.state('a','Complete')
        self.tick()
        child=self.rows['b']['taskId']
        self.assertTrue(child,self.rows['b']['reason'])
        self.tick()
        self.assertEqual(self.rows['b']['taskId'],child)
        self.assertEqual(self.count(),2)
        library.run('library_build',params,self.root/'clean')
        for filename in library.OUTPUTS:
            self.assertEqual((out/filename).read_bytes(),(self.root/'clean'/filename).read_bytes())
        with (out/'records.csv').open(encoding='utf8',newline='') as f:
            rows=list(csv.DictReader(f))
        self.assertEqual([r['status'] for r in rows],['accepted','duplicate','invalid','accepted','accepted'])
        self.assertEqual([int(r['record']) for r in rows],list(range(1,6)))

    @unittest.skipUnless(importlib.util.find_spec('rdkit'),'Requires the optional docking runtime.')
    def test_interrupted_library_export_and_first_seal_reconcile_both_stages(self):
        import studio_library as library
        from rdkit import Chem

        table=self.root/'mixed.csv'
        table.write_text('id,smiles\na,C[C@H](N)O\nb,C[C@H](N)O\nc,broken\nd,C[C@@H](N)O\ne,CO\n')
        first=self.stage('a',kind='library_build',params=dict(file=str(table),batch_size=2,
                         invalid='Quarantine',registration='Canonical structure'))
        follow=self.stage('b',['a'],kind='library_build',params=dict(file='@a/compounds.sdf',mode='SDF file'))
        self.launch(self.plan(first,follow))

        def task(sid):
            key=self.rows[sid]['taskId']
            with q.db() as c:
                params=json.loads(c.execute('SELECT params FROM jobs WHERE id=?',(key,)).fetchone()[0])
            return key,q.folder(dict(id=key)),params

        def read(path):
            with path.open(encoding='utf8',newline='') as stream:
                return list(csv.DictReader(stream))

        key,out,params=task('a')
        self.state('a','Running')
        self.tick()
        replace=Path.replace
        def interrupt(path,dest):
            if dest==out/'compounds.csv':
                raise KeyboardInterrupt
            return replace(path,dest)
        with patch.object(Path,'replace',interrupt),self.assertRaises(KeyboardInterrupt):
            library.run('library_build',params,out)
        self.assertTrue((out/'compounds.sdf').exists())
        self.assertFalse((out/'summary.json').exists())
        self.state('a','Interrupted')
        self.tick()
        self.assertEqual(self.rows['a']['taskId'],key)
        self.assertEqual(self.rows['a']['checkpoint'],'5 source records')
        self.assertFalse(self.rows['b']['taskId'])
        self.state('a','Running')
        self.tick()
        with patch.object(library,'_process',side_effect=AssertionError('Committed rows repeated')):
            library.run('library_build',params,out)
        clean=self.root/'clean'
        library.run('library_build',params,clean)
        for name in (*library.OUTPUTS,library.REGISTRATION):
            self.assertEqual((out/name).read_bytes(),(clean/name).read_bytes(),name)
        self.state('a','Complete')
        # Corrupt a table before the first seal, when no archive digest yet exists.
        for name in ('compounds.csv','registration.csv'):
            with self.subTest(name=name):
                original=(out/name).read_bytes()
                (out/name).write_bytes(original+b'changed')
                self.tick()
                self.assertEqual(self.rows['a']['state'],'Blocked')
                self.assertIn(name,self.rows['a']['reason'])
                self.assertFalse(self.rows['b']['taskId'])
                (out/name).write_bytes(original)
        receipt=json.loads((out/'summary.json').read_bytes())
        for change in (dict(accepted=4),dict(input_sha256='0'*64),dict(outputs={})):
            with self.subTest(change=change):
                (out/'summary.json').write_text(json.dumps(receipt|change))
                self.tick()
                self.assertEqual(self.rows['a']['state'],'Blocked')
                self.assertFalse(self.rows['b']['taskId'])
        (out/'summary.json').write_bytes((clean/'summary.json').read_bytes())
        self.tick()
        self.assertTrue(self.rows['b']['taskId'],self.rows['a']['reason'])
        child_id,child,values=task('b')
        self.state('b','Running')
        self.tick()
        library.run('library_build',values,child)
        self.state('b','Complete')
        self.tick()
        self.assertEqual(self.run['state'],'Complete',self.rows['b']['reason'])
        self.assertEqual(self.count(),2)
        self.assertEqual(self.rows['b']['taskId'],child_id)
        rows=read(out/'records.csv')
        self.assertEqual([r['record'] for r in rows],list('12345'))
        self.assertEqual([r['id'] for r in read(out/'issues.csv')],['b','c'])
        self.assertEqual(rows[1]['duplicate_of'],'1')
        self.assertEqual([r['record'] for r in read(out/'registration.csv')],list('12345'))
        props=read(out/'compounds.csv')
        self.assertEqual([r['id'] for r in props],['a','d','e'])
        self.assertNotEqual(props[0]['smiles'],props[1]['smiles'])
        self.assertEqual(read(child/'compounds.csv'),props)
        self.assertEqual([Chem.MolToSmiles(m) for m in Chem.SDMolSupplier(str(child/'compounds.sdf'))],
                         [r['smiles'] for r in props])
        self.assertAlmostEqual(float(props[2]['mw']),32.042,places=3)
        self.assertEqual(int(props[2]['heavy_atoms']),2)


if __name__=='__main__':
    unittest.main()
