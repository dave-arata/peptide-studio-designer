"""Isolated SSH CPU contract checks. No login or model required."""
from unittest.mock import patch
import base64
import unittest
import test_boltz_direct as test
import studio_paired_remote as remote
import studio_panel as panel
import studio_boltz_direct as direct
import studio_boltz as b
import studio_queue as q

@unittest.skipUnless(test.DOCK,'Requires the chemistry environment')
class Pair(unittest.TestCase):
    def setUp(self):
        f=test.Direct('test_inputs_and_local_preview')
        f.setUp()
        self.addCleanup(f.doCleanups)
        self.fixture=f
        self.host='user@worker:22'
        inputs=dict(f.data,**f.refs,platform=b.CPU,physics=b.PAIR,samples=1,seed=149)
        key=b.preview(q,inputs)['evaluation']['inputSha256']
        self.params=dict(inputs,planKey='a'*64+'.01.'+key,pairHost=self.host)
        for ctx in (patch.object(remote,'destination',return_value=self.host),
                    patch.object(b,'REMOTE',f.input)):
            ctx.start()
            self.addCleanup(ctx.stop)

    def test_host_and_frozen_settings_checked_before_submission(self):
        for patchdata in (dict(pairHost='wrong'),dict(planKey=''),dict(platform=b.GPU),dict(physics=b.ON),
                          dict(samples=2),dict(planKey='f'*64+'.01.'+'e'*64)):
            with self.assertRaises(ValueError):
                q.validate(self.fixture.spec,dict(self.params,**patchdata))

    def test_restart_only_checks_original_ticket(self):
        params=q.validate(self.fixture.spec,self.params)
        key='1'*32
        out=q.HOME/'jobs'/key
        out.mkdir(parents=True)
        source=direct.source(direct.prepare(params)[0])
        token=b.sha(b.encode([key,b.sha(source),149,params['planKey']]))
        (out/'paired-ticket.json').write_bytes(b.encode(dict(token=token)))
        with patch.object(remote,'call',return_value=dict(token=token,phase='absent')) as call:
            with self.assertRaisesRegex(ValueError,'No prediction was relaunched'):
                remote.run(b.KIND,params,out)
            call.assert_called_once_with(self.host,'status',key,token,None)

    def test_pair_and_private_reference_boundary(self):
        params=q.validate(self.fixture.spec,self.params)
        key=q.submit(dict(kind=b.KIND,params=params,hold=True))['id']
        out=q.HOME/'jobs'/key
        out.mkdir(parents=True)
        ready=direct.prepare(params)
        src=direct.source(ready[0])
        package=remote.package(src,149)
        self.assertEqual(set(package),{'seed','files','yaml'})
        self.assertEqual(base64.b64decode(package['yaml']),src)
        self.assertNotIn(b'ATOM  ',src)
        models=[self.fixture.make(2.18),self.fixture.make(.3)]
        items={arm:dict(data=base64.b64encode(blob).decode(),sha=b.sha(blob),profile=dict(
            completed=True,seconds=1.25,peakRSSBytes=129384,cudaAllocatedBytes=None),confidence=.99)
            for arm,blob in zip(b.panel.ARMS,models)}
        record=dict(token='c'*64,phase='complete',records=items,
                    results={arm:x['sha'] for arm,x in items.items()},seconds=2.5)
        bad=dict(record,results=dict(record['results'],plain='b'*64))
        with self.assertRaises(ValueError):remote.collect(q,params,ready,out,src,bad)
        remote.collect(q,params,ready,out,src,record)
        b.seal(q,key,out)
        with q.db(True) as db:db.execute("UPDATE jobs SET state='Complete' WHERE id=?",(key,))
        req=dict(action='evaluation',kind=b.KIND,id=key)
        report=panel.request(q,'request',req)['report']
        self.assertEqual(report['transport'],'SSH CPU')
        self.assertEqual(report['resources']['plain']['seconds'],1.25)
        self.assertEqual(report['planKey'],params['planKey'])
        receipt=dict(source='f'*64,model=items['plain']['sha'],counts=[13,3,0,38,0],passed=False)
        (out/'paired-ticket.json').write_text('{"token":"'+'a'*64+'"}',encoding='utf8')
        with patch.object(remote,'call',return_value=dict(checks=dict(plain=receipt),results=record['results'])):
            self.assertFalse(remote.quality(q,key,params)['plain']['passed'])
            self.assertEqual(panel.request(q,'request',req)['structureChecks']['plain']['counts'],receipt['counts'])
            receipt['passed']=True
            with self.assertRaises(ValueError):remote.quality(q,key,params)
            receipt.update(passed=False,model='b'*64)
            with self.assertRaises(ValueError):remote.quality(q,key,params)
        (out/'complex_plain.cif').write_bytes(b'changed')
        with self.assertRaises(ValueError):panel.request(q,'request',req)
