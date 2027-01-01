"""Rebuild a paired audit from the active Scheduler without launching any jobs.

Run with the Scheduler Python from its working directory. Requires Node.js.
Example: python designer/recount_queue.py examples/PDB-3-CPU.psplan OUTPUT --wait
"""
import argparse, json, os, subprocess, sys, time
from pathlib import Path
from verify_evaluation import verify

ROOT=Path(__file__).parent.resolve()
sys.path.insert(0,str(Path.cwd()))
import studio_queue as q
import studio_panel
import studio_boltz as b

PROGRAM="""import fs from 'node:fs'
import {restorePlan,audit,auditCSV} from './evaluation-plan.js'
import {saveAudit,openAudit} from './evaluation-replay.js'
const input=JSON.parse(fs.readFileSync(0,'utf8'))
const plan=await restorePlan(input.plan)
const report=await audit(plan,async req=>req.id?input.results[req.id]:input.history)
const text=await saveAudit(plan,report)
await openAudit(text)
console.log(JSON.stringify({text,csv:auditCSV(plan,report),pending:report.pending,
  unverified:report.rows.filter(r=>r.state==='Unverified').map(r=>r.code)}))
"""

def recount(plan,dest,diagnostics=False):
    raw=Path(plan).read_text(encoding='utf8')
    key=json.loads(raw)['sha256']
    history=b.reports(q,dict(plan=key))
    results={}
    for job in history['jobs']:
        if job['state']=='Complete':
            try:
                if diagnostics:
                    import studio_paired_remote as remote
                    with q.db() as db:
                        item=db.execute("SELECT params FROM jobs WHERE id=? AND kind=?",(job['id'],b.KIND)).fetchone()
                    if item:
                        try:remote.quality(q,job['id'],json.loads(item['params']))
                        except (OSError,ValueError,RuntimeError,subprocess.SubprocessError):
                            print('Worker checks unavailable. Preserving existing local diagnostics.',flush=True)
                results[job['id']]=studio_panel.request(q,'request',dict(action='evaluation',kind=b.KIND,id=job['id']))
            except (OSError,ValueError,RuntimeError):
                results[job['id']]=None
    proc=subprocess.run(['node','--input-type=module','-e',PROGRAM],cwd=ROOT,check=True,
        input=json.dumps(dict(plan=raw,history=history,results=results)).encode(),
        stdout=subprocess.PIPE,timeout=60,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    report=json.loads(proc.stdout)
    summary=verify(report['text'].encode())
    if not summary['verified']:raise ValueError('Independent recount failed.')
    dest=Path(dest)
    dest.mkdir(parents=True,exist_ok=True)
    quality={job:record.get('structureChecks',{}) for job,record in results.items() if record}
    for suffix,data in (('.chemistry.json',json.dumps(quality,indent=2)),('.psaudit',report['text']),('.csv',report['csv']),
                        ('.json',json.dumps(dict(summary,unverified=report['unverified']),indent=2))):
        path=dest/('paired-'+key[:12]+suffix)
        tmp=path.with_suffix(suffix+'.writing')
        tmp.write_bytes(data.encode('utf8'))
        os.replace(tmp,path)
    print('Verified register',key[:12],'Pending:',report['pending'],'Unverified:',report['unverified'],flush=True)
    return report['pending']

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('plan',type=Path)
    parser.add_argument('output',type=Path)
    parser.add_argument('--wait',action='store_true',help='Recheck when the original queue changes, for up to 72 hours.')
    parser.add_argument('--worker-checks',action='store_true',help='Fetch additional geometry checks by sealed job ID over the original SSH connection.')
    args=parser.parse_args()
    until=time.monotonic()+72*3600
    prior=None
    while True:
        state=b.reports(q,dict(plan=json.loads(args.plan.read_bytes())['sha256']))
        if state!=prior:
            remaining=recount(args.plan,args.output,args.worker_checks)
            if not remaining:break
            prior=state
        if not args.wait or time.monotonic()>until:break
        time.sleep(60)
