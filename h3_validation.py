"""Matched, fixed-budget CDR-H3 evaluation. Never attaches to the user's queue."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
from pathlib import Path
from math import isfinite
from random import Random
from statistics import median
import subprocess
import sys
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
PANEL = HERE / 'examples' / 'loop-panel'
OUT = HERE / 'examples' / 'h3-validation.json'
PLAN = {'seeds':[13,14,15], 'attempts':128, 'keep':5}
METHODS = ['classic','enhanced']

# Use the same desktop template generator and result parser as the loop window.
# No reference RMSD can be computed until all methods have returned.
JS = r"""
import {readFileSync} from 'node:fs'
import {makeProject} from './project.js'
import {siteMap} from './reports.js'
import {checkedRuns,loopSettings,loopRegions,enhanced,longLoop,seedSpread} from './loop-ensemble.js'
import {toPDB} from './model.js'
const {entry,plan,jobs}=JSON.parse(readFileSync(0,'utf8'))
const {code}=entry,prior=code==='1JHL',sampling=plan.method===longLoop,ranked=plan.ranking==='consensus-v1'
const read=f=>readFileSync('examples/'+(prior?'':sampling?'sampling-panel/':ranked?'rank-panel/':'loop-panel/')+f,'utf8')
const doc=makeProject({kind:'pdb',text:read(code+'.pdb')},{name:code})
const maps=JSON.parse(read(prior?'1JHL-domains.json':'domains.json'))
const m=doc.model
const loops=loopRegions(doc,maps).filter(r=>r.label.startsWith('Heavy CDR3')&&m.residues[r.ids[0]].chain===entry.heavy)
if(loops.length!==1)throw Error('Expected exactly one specified H3 in '+code)
const ids=loops[0].ids
if(ids.length!==entry.length||ids.map(i=>m.residues[i].letter).join('')!==entry.sequence)throw Error('Sequence mismatch in '+code)
if(!jobs){
  const classic=plan.seeds.map(s=>loopSettings(m,ids,plan.attempts,plan.keep,s))
  const next=loopSettings(m,ids,plan.attempts,plan.keep,plan.seeds[0],{method:enhanced,repeats:plan.seeds.length})
  const options=sampling?[enhanced,longLoop].map(method=>({...next,method,ranking:plan.ranking})):ranked?[...(plan.seeds[0]===13?[next]:[]),{...next,ranking:plan.ranking}]:[...classic,next]
  console.log(JSON.stringify({pdb:toPDB(m),atoms:siteMap(m),options}))
}else if(sampling){
  if(jobs.length!==2)throw Error('Expected two searches')
  const methods=jobs.map((j,i)=>{
    if(j.failure)return {models:[],failed:plan.seeds}
    if(j.settings.method!==[enhanced,longLoop][i])throw Error('Mismatched worker method')
    const runs=checkedRuns(j,m)
    const models=runs.flatMap(r=>r.rows.map(row=>({
      seed:r.seed,rank:row.rank,penalty:row.model.score,clashes:row.model.clashes,
      ca:row.ca,backbone:row.backbone,consensus:row.consensus??null
    })))
    return {models,failed:runs.filter(r=>r.error).map(r=>r.seed)}
  })
  console.log(JSON.stringify({guided:methods[0],long:methods[1]}))
}else if(ranked){
  if(jobs.length!==(plan.seeds[0]===13?2:1)||jobs.some(j=>j.failure))throw Error('Incomplete jobs for '+code)
  // Replicates compare the original ordering and the pooled choice within one job.
  const base=jobs[0],pooled=jobs.at(-1)
  if(base!==pooled)checkedRuns(base,m)
  const runs=checkedRuns(pooled,m)
  if(JSON.stringify(base.payload.runs)!==JSON.stringify(pooled.payload.runs))
    throw Error('The 0.14 and 0.15 candidate pools differ for '+code)
  const models=runs.flatMap(r=>r.rows.map(row=>({
    seed:r.seed,rank:row.rank,penalty:row.model.score,clashes:row.model.clashes,
    ca:row.ca,backbone:row.backbone,consensus:row.consensus??null
  })))
  const {createHash}=await import('node:crypto')
  const pool=createHash('sha256').update(JSON.stringify(base.payload.runs)).digest('hex')
  console.log(JSON.stringify({models,pool,failed:runs.filter(r=>r.error).map(r=>r.seed)}))
}else{
  const runs=jobs.flatMap(j=>j.failure?j.seeds.map(seed=>({seed,error:j.failure,rows:[]})):checkedRuns(j,m))
  const summary=rs=>({spread:seedSpread(rs)?.rms??null,runs:rs.map(r=>({
    seed:r.seed,error:r.error?'Prediction failed':null,
    models:r.rows.map(({ca,backbone,model:{score,closure,clashes}})=>({ca,backbone,score,closure,clashes}))
  }))})
  console.log(JSON.stringify({classic:summary(runs.slice(0,3)),enhanced:summary(runs.slice(3))}))
}
"""

def desktop(entry, jobs=None, plan=PLAN):
    data=json.dumps(dict(entry=entry,plan=plan,jobs=jobs),allow_nan=False).encode()
    return json.loads(subprocess.check_output(['node','--input-type=module','-e',JS],
                                              input=data,cwd=HERE,timeout=120))

def isolated(entry,plan=PLAN):
    root=Path.cwd().resolve()
    if root.name!='proof-scheduler' or not root.parent.name.startswith('designer-test-') or not (root/'test-copy').is_file():
        raise RuntimeError('A disposable queue is required.')
    sys.path.insert(0,str(root))
    import studio_queue as q
    import studio_link as link
    import studio_dispatch as dispatch
    import studio_pdb
    if q.ROOT!=root or not q.HOME.is_relative_to(root) or q.HOME.exists() or not studio_pdb.CACHE.is_relative_to(root):
        raise RuntimeError('Refusing to use a live queue.')
    q.wake=lambda:None
    data=desktop(entry,plan=plan)
    options=data.pop('options')
    submissions=[]
    for settings in options:
        req=dict(**data,version=2,kind='loops',action='submit',target='local',revision=0,
                 title=entry['code']+' H3',identity=entry['sha256'],digest=link.sha(data['pdb'].encode()),
                 settings=settings)
        job=link.execute(q,req)
        with q.db() as conn:
            row=conn.execute(q.ROWS+' WHERE j.id=?',(job['id'],)).fetchone()
            if (row['state'],row['device'],row['target'],row['kind'])!=('Held','cpu','local','analysis_loops'):
                raise RuntimeError('Unexpected Scheduler route.')
        submissions.append(req)
        q.change('release',job['id'])
    dispatch.dispatch()
    results=[]
    for req in submissions:
        job=link.execute(q,dict(req,action='status'))
        if job['state']=='Complete':
            results.append(job)
        elif job['state']=='Failed':
            print(entry['code'],job['state'],job.get('message'),flush=True)
            results.append(dict(failure='Worker failed',seeds=PLAN['seeds'] if req['settings'].get('repeats') else [req['settings']['seed']]))
        else:
            raise RuntimeError('Unexpected job state '+job['state'])
    result=desktop(entry,results,plan)
    (root/'results.json').write_bytes(json.dumps(result,allow_nan=False).encode())

def evaluate(source,entry,script=Path(__file__).resolve(),extra=()):
    python=source/'.venv/Scripts/python.exe'
    with TemporaryDirectory(prefix='designer-test-') as tmp:
        root=Path(tmp)/'proof-scheduler'
        subprocess.run([str(python),'-I','-B',str(HERE/'proof_queue.py'),str(root),'create',str(source)],
                       cwd=source,check=True,timeout=90)
        subprocess.run([str(root/'.venv/Scripts/python.exe'),'-I','-X','utf8','-B',str(script),
                        '--isolated',entry['code'],*extra],cwd=root,check=True,timeout=1800)
        result=json.loads((root/'results.json').read_bytes())
        print(entry['code'],'completed',flush=True)
        return dict(code=entry['code'],length=entry['length'],sha256=entry['sha256'],**result)

def entries():
    manifest=json.loads((PANEL/'manifest.json').read_bytes())
    if sha256((PANEL/'domains.json').read_bytes()).hexdigest()!=manifest['domainsSha256']:
        raise ValueError('Panel numbering mismatch')
    panel=manifest['entries']
    if len({e['sequence'] for e in panel})!=len(panel):
        raise ValueError('Duplicated H3 sequence')
    control=dict(code='1JHL',heavy='H',sequence='TRDDNYGAMDY',length=11,
                 sha256='c5f395f98351cf820e39265e49a4029ad184be83b283100172db67d65ed58774')
    for e in [*panel,control]:
        file=(PANEL if e!=control else PANEL.parent)/(e['code']+'.pdb')
        if sha256(file.read_bytes()).hexdigest()!=e['sha256']:
            raise ValueError('Mismatched coordinates for '+e['code'])
    return panel,control

def stats(data):
    # Pair by structure, not by seed. Do not treat 3 seeds as 3 antibodies.
    paired=[]
    for row in data:
        scores=[]
        for key in METHODS:
            runs=row[key]['runs']
            if [r['seed'] for r in runs]!=PLAN['seeds']:
                raise ValueError('Missing planned runs')
            top=[r['models'][0]['ca'] for r in runs if r['models']]
            scores.append(median(top) if len(top)==3 else None)
        if None not in scores:
            paired.append(scores)
    if not paired:raise ValueError('No structures completed all six runs.')
    delta=[b-a for a,b in paired]
    rng=Random(1400)
    bootstrap=sorted(median(rng.choices(delta,k=len(delta))) for _ in range(10000))
    return dict(total=len(data),paired=len(delta),improved=sum(d<0 for d in delta),
                classic=median(a for a,b in paired),enhanced=median(b for a,b in paired),
                pairedDelta=median(delta),interval=[bootstrap[249],bootstrap[9749]])

def validate(report,panel,control):
    if report['plan']!=PLAN or report['summary']!=stats(report['results']):
        raise ValueError('Inconsistent saved summary')
    rows=[*report['results'],report['control']]
    for row,entry in zip(rows,[*panel,control],strict=True):
        if any(row[k]!=entry[k] for k in ('code','length','sha256')):
            raise ValueError('Inconsistent panel or development control')
        for key in METHODS:
            batch=row[key]
            if [r['seed'] for r in batch['runs']]!=PLAN['seeds']:
                raise ValueError('Unscheduled seed')
            returned=0
            for run in batch['runs']:
                if bool(run['models'])==bool(run['error']) or len(run['models'])>PLAN['keep']:
                    raise ValueError('Missing models or failure record')
                returned+=bool(run['models'])
                score=0
                for model in run['models']:
                    if (any(not isfinite(model[k]) or model[k]<0 for k in ('ca','backbone','score','clashes','closure'))
                            or model['score']<score or model['closure']>.040001 or type(model['clashes'])!=int):
                        raise ValueError('Invalid model summary or rank order')
                    score=model['score']
            spread=batch['spread']
            if ((spread is None)!=(returned<2) or
                    spread is not None and (not isfinite(spread) or spread<0)):
                raise ValueError('Invalid between-seed spread')

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--scheduler',type=Path)
    p.add_argument('--parallel',type=int,default=2,choices=(1,2,3))
    p.add_argument('--write',action='store_true')
    p.add_argument('--isolated',help=argparse.SUPPRESS)
    args=p.parse_args()
    panel,control=entries()
    if args.isolated:
        isolated(next(e for e in [*panel,control] if e['code']==args.isolated))
        sys.exit()
    if args.scheduler:
        source=args.scheduler.resolve()
        with ThreadPoolExecutor(max_workers=args.parallel) as pool:
            rows=list(pool.map(lambda e:evaluate(source,e),[*panel,control]))
        report=dict(plan=PLAN,engine=sha256((source/'studio_loop_model.py').read_bytes().replace(b'\r\n',b'\n')).hexdigest(),
                    results=rows[:-1],control=rows[-1],summary=stats(rows[:-1]))
        validate(report,panel,control)
        if args.write:
            OUT.write_text(json.dumps(report,indent=2,allow_nan=False)+'\n',encoding='utf8',newline='\n')
    else:
        if args.write:p.error('Rebuilding requires --scheduler')
        report=json.loads(OUT.read_bytes())
        validate(report,panel,control)
    for row in report['results']+[report['control']]:
        print(row['code'],row['length'],*[[(round(r['models'][0]['ca'],3),r['models'][0]['clashes']) if r['models'] else 'failed'
                                           for r in row[key]['runs']] for key in METHODS])
    print('Excluding the 1JHL control:',report['summary'])
