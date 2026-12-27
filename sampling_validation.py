"""Matched-budget comparison of two masked H3 samplers. Windows for live reruns."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
import math
from pathlib import Path
from random import Random
from statistics import median
import sys

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
import h3_validation as bench
import rank_validation as rank

PANEL=HERE/'examples'/'sampling-panel'
OUT=HERE/'examples'/'sampling-validation.json'
PLAN=dict(rank.PLAN,method='anchored-loop-v3')
METHODS=('guided','long')

def entries():
    meta=json.loads((PANEL/'manifest.json').read_bytes())
    if sha256((PANEL/'domains.json').read_bytes()).hexdigest()!=meta['domainsSha256']:
        raise ValueError('Panel numbering mismatch')
    seen={r['sequence'] for r in [*rank.panel(),*bench.entries()[0]]}
    for e in meta['entries']:
        if e['sequence'] in seen or e['context'] not in ('bound','unbound'):
            raise ValueError('Duplicate sequence or invalid context')
        seen.add(e['sequence'])
        if sha256((PANEL/(e['code']+'.pdb')).read_bytes()).hexdigest()!=e['sha256']:
            raise ValueError('Coordinate mismatch for '+e['code'])
    return meta['entries']

def summary(rows):
    paired=[r for r in rows if all(r[k]['selection'] for k in METHODS)]
    if not paired:
        raise ValueError('No matched pairs')
    result=dict(total=len(rows),paired=len(paired))
    for field in ('closest','selected'):
        a,b=([r[k]['selection'][field] for r in paired] for k in METHODS)
        delta=[y-x for x,y in zip(a,b)]
        rng=Random(1600)
        samples=sorted(median(rng.choices(delta,k=len(delta))) for _ in range(10000))
        result[field]=dict(guided=median(a),long=median(b),difference=median(delta),
                           interval=[samples[249],samples[9749]],improved=sum(d<0 for d in delta),
                           tied=delta.count(0),within2=[sum(x<=2 for x in values) for values in (a,b)])
    return result

def validate(report,panel):
    if report['plan']!=PLAN:
        raise ValueError('Unexpected experiment plan')
    for row,source in zip(report['results'],panel,strict=True):
        if any(row[k]!=source[k] for k in ('code','length','context','sha256')):
            raise ValueError('Unexpected panel result')
        for k in METHODS:
            if rank.check(row[k])!=row[k]['selection']:
                raise ValueError('Invalid model selection')
            if not math.isfinite(row[k]['cpuSeconds']) or row[k]['cpuSeconds']<0:
                raise ValueError('Unexpected CPU time')
    if report['summary']!=summary(report['results']):
        raise ValueError('Invalid summary')

def run_inside(entry):
    # Instrument only the worker in the disposable copy. Measure CPU time
    # around predict(), excluding dispatch, imports, ranking and reporting.
    root=Path.cwd().resolve()
    if root.name!='proof-scheduler' or not root.parent.name.startswith('designer-test-') or not (root/'test-copy').is_file():
        raise ValueError('A disposable queue is required')
    with (root/'studio_loop_model.py').open('a',encoding='utf8') as worker:
        worker.write("""
from time import process_time_ns
from pathlib import Path
_original_predict=predict
def predict(raw,settings,progress=None):
    start=process_time_ns()
    try:
        return _original_predict(raw,settings,progress)
    finally:
        elapsed=process_time_ns()-start
        with Path(__file__).with_name(settings['method']+'.timing').open('a') as f:
            print(elapsed,file=f)
""")
    bench.isolated(entry,PLAN)
    path=root/'results.json'
    data=json.loads(path.read_bytes())
    for k,method in zip(METHODS,['anchored-loop-v2',PLAN['method']]):
        times=(root/(method+'.timing')).read_text().splitlines()
        if len(times)!=len(PLAN['seeds']):
            raise ValueError('Incomplete CPU timing')
        data[k]['cpuSeconds']=sum(map(int,times))/1e9
    path.write_bytes(json.dumps(data,allow_nan=False).encode())

def run(source,panel,parallel):
    hashes=rank.engines(source)
    def pair(entry):
        row=bench.evaluate(source,entry,Path(__file__).resolve())
        row['context']=entry['context']
        for k in METHODS:
            row[k]['selection']=rank.check(row[k])
        return row
    with ThreadPoolExecutor(max_workers=parallel) as pool:
        rows=list(pool.map(pair,panel))
    if hashes!=rank.engines(source):
        raise ValueError('Engine changed during comparison')
    return dict(plan=PLAN,engines=hashes,results=rows,summary=summary(rows))

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--scheduler',type=Path)
    parser.add_argument('--parallel',type=int,choices=(1,2,3),default=2)
    parser.add_argument('--write',action='store_true')
    parser.add_argument('--isolated',help=argparse.SUPPRESS)
    args=parser.parse_args()
    panel=entries()
    if args.isolated:
        run_inside(next(e for e in panel if e['code']==args.isolated))
        sys.exit()
    if args.write and not args.scheduler:
        parser.error('--write requires --scheduler')
    data=run(args.scheduler.resolve(),panel,args.parallel) if args.scheduler else json.loads(OUT.read_bytes())
    validate(data,panel)
    if args.write:
        OUT.write_text(json.dumps(data,indent=2,allow_nan=False)+'\n',encoding='utf8',newline='\n')
    elif args.scheduler and OUT.exists():
        stored=json.loads(OUT.read_bytes())
        for out,current in zip(stored['results'],data['results'],strict=True):
            for k in METHODS:
                out[k]['cpuSeconds']=current[k]['cpuSeconds']
        if data!=stored:
            raise ValueError('Numerical results changed. Inspect the engines and environment.')
    for row in data['results']:
        print(row['code'],row['context'],row['length'],*[(
            round(row[k]['selection']['closest'],3),round(row[k]['selection']['selected'],3),round(row[k]['cpuSeconds'],2)
        ) if row[k]['selection'] else 'failed' for k in METHODS])
    print(data['summary'])
