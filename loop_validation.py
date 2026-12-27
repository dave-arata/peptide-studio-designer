"""Reproduce the fixed antibody loop benchmarks via a temporary local Scheduler.

Run python loop_validation.py --scheduler ../scheduler-public --write to regenerate.
Add --code 1BVK for the related-framework control (chains A, B, C).
No retuning or retries. A failed preflight or worker is recorded against its CDR.
"""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

HERE=Path(__file__).resolve().parent
DEST=HERE/'examples/loop-validation.json'
PLAN=dict(code='1JHL',seed=13,attempts=128,keep=5)
PDB_SHA='c5f395f98351cf820e39265e49a4029ad184be83b283100172db67d65ed58774'
MAP_SHA='c280aa5f045ee44f4a07745fa76cf0c10fd8986070e1128b3d67898026265a57'

# Reuse the desktop atom map, ideal tripeptide templates and result validator.
# RMSDs are calculated only once the Scheduler's ensemble order is final.
NODE="""
import {readFileSync} from 'node:fs'
import {makeProject} from './project.js'
import {siteMap} from './reports.js'
import {loopRegions,loopSettings,checkedLoops} from './loop-ensemble.js'
import {toPDB} from './model.js'
const {plan,jobs}=JSON.parse(readFileSync(0,'utf8'))
const read=file=>readFileSync('examples/'+file,'utf8')
const doc=makeProject({kind:'pdb',text:read(plan.code+'.pdb')},{name:plan.code})
const m=doc.model
const rows=loopRegions(doc,JSON.parse(read(plan.code+'-domains.json')))
if(jobs){
  const results=rows.map(({label,ids},i)=>{
    const job=jobs[i],row={label:label.split(' · ')[0],length:ids.length,models:[]}
    if(job.error)return {...row,error:job.error}
    try{
      const models=checkedLoops(job,m).map(({ca,backbone,model:{score,closure,clashes}})=>
        ({ca,backbone,score,closure,clashes}))
      return {...row,models}
    }catch(e){return {...row,error:e.message}}
  })
  console.log(JSON.stringify({...plan,results}))
}else{
  const options=rows.map(({ids,label})=>{
    try{return {label,settings:loopSettings(m,ids,plan.attempts,plan.keep,plan.seed)}}
    catch(e){return {label,error:e.message}}
  })
  console.log(JSON.stringify({pdb:toPDB(m),atoms:siteMap(m),options}))
}
"""


def designer(jobs=None):
    args=json.dumps(dict(plan=PLAN,jobs=jobs),allow_nan=False).encode()
    return json.loads(subprocess.check_output(['node','--input-type=module','-e',NODE],
                                              cwd=HERE,input=args,timeout=90))


def isolated():
    root=Path.cwd().resolve()
    if root.name!='proof-scheduler' or not root.parent.name.startswith('designer-test-') or not (root/'test-copy').is_file():
        raise RuntimeError('Expected the temporary proof Scheduler.')
    sys.path.insert(0,str(root))
    import studio_queue as q
    import studio_dispatch as dispatch
    import studio_link as link
    import studio_pdb
    if (q.ROOT!=root or not q.HOME.is_relative_to(root) or q.HOME.exists()
            or not studio_pdb.CACHE.is_relative_to(root)):
        raise RuntimeError('Refusing to run in an existing queue.')
    q.wake=lambda:None
    data=designer()
    entries=data.pop('options')
    if [entry['label'].split(' · ')[0] for entry in entries]!=[
            f'{chain} CDR{i}' for chain in ('Heavy','Light') for i in range(1,4)]:
        raise ValueError('Expected all six CDRs in heavy then light order.')
    jobs=[]
    for entry in entries:
        if 'error' in entry:
            jobs.append(dict(error=entry['error']))
            continue
        req=dict(**data,version=2,kind='loops',action='submit',target='local',revision=0,
                 title=PLAN['code']+' '+entry['label'],identity=PDB_SHA,digest=link.sha(data['pdb'].encode()),
                 settings=entry['settings'])
        try:
            job=link.execute(q,req)
        except ValueError as e:
            jobs.append(dict(error=str(e)))
            continue
        with q.db() as conn:
            row=conn.execute(q.ROWS+' WHERE j.id=?',(job['id'],)).fetchone()
        if (row['state'],row['device'],row['target'],row['kind'])!=('Held','cpu','local','analysis_loops'):
            raise ValueError('Expected a held local CPU loop job.')
        jobs.append(req)
        q.change('release',job['id'])
    dispatch.dispatch()
    received=[]
    for req in jobs:
        if 'error' in req:
            received.append(req)
            continue
        job=link.execute(q,dict(req,action='status'))
        if job['state']!='Complete':
            print('Worker failed',req['title'],job['state'],job['message'])
            job=dict(error='Scheduler state '+job['state']+'. No accepted ensemble.')
        received.append(job)
    result=designer(received)
    (root/'checked.json').write_text(json.dumps(result,indent=2,allow_nan=False)+'\n',encoding='utf8',newline='\n')


def rebuild(source):
    python=source/'.venv/Scripts/python.exe'
    if not python.is_file() or not (source/'studio_loop_model.py').is_file():
        raise ValueError('Select a configured Windows Scheduler with loop prediction.')
    with TemporaryDirectory(prefix='designer-test-') as temp:
        root=Path(temp)/'proof-scheduler'
        subprocess.run([str(python),'-I','-B',str(HERE/'proof_queue.py'),str(root),'create',str(source)],
                       cwd=source,check=True,timeout=90)
        subprocess.run([str(root/'.venv/Scripts/python.exe'),'-I','-B','-X','utf8',str(Path(__file__).resolve()),'--isolated','--code',PLAN['code']],
                       cwd=root,check=True,timeout=1200)
        return (root/'checked.json').read_bytes()


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--scheduler',type=Path)
    parser.add_argument('--write',action='store_true')
    parser.add_argument('--isolated',action='store_true',help=argparse.SUPPRESS)
    parser.add_argument('--code',choices=['1JHL','1BVK'],default='1JHL')
    args=parser.parse_args()
    if args.code=='1BVK':
        PLAN['code']=args.code
        PDB_SHA='08e8a61ab57e91e20e02f1b5596f533f038eb87f21e75c24371b348104ddac57'
        MAP_SHA='803af99a73a924a1fd580359adc31c8c3d62dc0fb18ce4a106161b41ac18c375'
        DEST=HERE/'examples/loop-validation-1BVK.json'
    for file,digest in [(args.code+'.pdb',PDB_SHA),(args.code+'-domains.json',MAP_SHA)]:
        if sha256((HERE/'examples'/file).read_bytes()).hexdigest()!=digest:
            raise ValueError('Reference changed: '+file)
    if args.isolated:
        isolated()
    else:
        if args.write and not args.scheduler:parser.error('Rebuilding requires --scheduler')
        raw=rebuild(args.scheduler.resolve()) if args.scheduler else DEST.read_bytes()
        if args.write:DEST.write_bytes(raw)
        rows=json.loads(raw)['results']
        for row in rows:
            print(row['label'],row['length'],len(row['models']),row.get('error') or
                  'first CA %.3f, lowest CA %.3f'%(row['models'][0]['ca'],min(m['ca'] for m in row['models'])))
