"""Exercise the JS / actual Scheduler boundary with synthetic local inputs."""
from pathlib import Path
import json
import subprocess
import sys
from unittest.mock import patch

ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT.parent/'scheduler-public'))
from test_boltz_direct import Direct,b,q
import studio_panel


def node(code,data):
    script="""import * as api from './evaluation-plan.js'
    import fs from 'node:fs'
    const input=JSON.parse(fs.readFileSync(0,'utf8'))
    """+code
    result=subprocess.run(['node','--input-type=module','-e',script],cwd=ROOT,
                          input=json.dumps(data).encode(),capture_output=True,timeout=20,
                          creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    if result.returncode:
        raise RuntimeError(result.stderr.decode())
    return json.loads(result.stdout)


def verify():
    fixture=Direct('test_inputs_and_local_preview')
    try:
        fixture.setUp()
        original=dict(fixture.data,**fixture.refs)
        held=b.preview(q,original)
        dev=b.preview(q,dict(sequence='AAGG',smiles='Fc1ccccc1'))
        info=node("""
        const rows=[input.dev,input.held].map((v,i)=>api.entry({code:'case'+i,role:i?'Held out':'Development',
          family:'family'+i,series:'series'+i,training:'Unknown',reason:''},api.checkedCase(v)))
        const plan=await api.freezePlan({scope:'Synthetic bridge check',rows,seed:149,platform:'CPU'})
        const task=api.taskFor(plan,plan.protocol.rows[1],input.original,input.held)
        console.log(JSON.stringify({plan,task}))
        """,dict(original=original,dev=dev,held=held))
        key=q.submit(dict(kind=b.KIND,params=info['task'],target='local',hold=True))['id']
        folder=q.HOME/'jobs'/key
        # Only inference is replaced. The actual reference fit and geometry
        # checks run through the local production code and report seal.
        with patch.object(b,'predict',side_effect=[fixture.make(2.18),fixture.make(.3)]):
            b.run(b.KIND,q.validate(fixture.spec,info['task']),folder)
        with q.db(True) as db:
            db.execute("UPDATE jobs SET state='Complete' WHERE id=?",(key,))
        b.seal(q,key,folder)
        history=b.reports(q,dict(plan=info['plan']['sha256']))
        scored=node("""
        const read=async req=>req.id?input.receipt:input.history
        const results=await api.audit(input.plan,read)
        const {saveAudit,openAudit}=await import('./evaluation-replay.js')
        const text=await saveAudit(input.plan,results)
        const reopened=await openAudit(text)
        console.log(JSON.stringify({recount:reopened.report,text}))

        """,dict(receipt=studio_panel.request(q,'request',dict(action='evaluation',kind=b.KIND,id=key)),plan=info['plan'],history=history))
        from verify_evaluation import verify as recount
        summary=recount(scored['text'].encode())
        scored=scored['recount']
        assert summary['verified'] and summary['gained']==scored['gained']
        assert summary['stats']['potentials']['hits']==scored['stats']['potentials']['hits']
        assert scored['gained']==1 and scored['stats']['potentials']['hits']==1,scored
        assert scored['rows'][0]['plain']['status']=='Missed'
        assert scored['rows'][0]['potentials']['status']=='Recovered'
        (folder/'boltz.json').write_text('{}')
        try:
            b.reports(q,dict(id=key))
        except ValueError as exc:
            assert 'changed' in str(exc)
        else:
            raise AssertionError('Changed report was accepted.')
    finally:
        fixture.doCleanups()
    print('Isolated plan, Scheduler geometry, saved audit, Python recount and tamper rejection passed.')


if __name__=='__main__':
    verify()
