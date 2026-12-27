"""Verify or run the paired H3 ranking comparison with temporary Scheduler CPU queues."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
from math import isfinite
from pathlib import Path
from random import Random
from statistics import median
import sys

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
import h3_validation as bench

PANEL=HERE/'examples'/'rank-panel'
OUT=HERE/'examples'/'rank-validation.json'
PLAN=dict(seeds=[13,14,15],attempts=128,keep=5,ranking='consensus-v1')

def panel():
    meta=json.loads((PANEL/'manifest.json').read_bytes())
    entries=meta['entries']
    if sha256((PANEL/'domains.json').read_bytes()).hexdigest()!=meta['domainsSha256']:
        raise ValueError('Panel numbering mismatch')
    prior,_=bench.entries()
    sequences={x['sequence'] for x in prior}
    for e in entries:
        if e['sequence'] in sequences or e['context'] not in ('bound','unbound'):
            raise ValueError('Repeated sequence or missing context')
        sequences.add(e['sequence'])
        if sha256((PANEL/(e['code']+'.pdb')).read_bytes()).hexdigest()!=e['sha256']:
            raise ValueError('PDB hash mismatch')
    return entries

def check(row):
    models=row['models']
    seen=set()
    for m in models:
        if (m['seed'] not in PLAN['seeds'] or not 1<=m['rank']<=PLAN['keep']
                or (m['seed'],m['rank']) in seen
                or any(not isfinite(m[k]) or m[k]<0 for k in ('ca','backbone','penalty','clashes'))):
            raise ValueError('Invalid candidate')
        seen.add((m['seed'],m['rank']))
    for seed in PLAN['seeds']:
        group=[m for m in models if m['seed']==seed]
        if ([m['rank'] for m in group]!=list(range(1,len(group)+1)) or
                [m['penalty'] for m in group]!=sorted(m['penalty'] for m in group)):
            raise ValueError('Incorrect order within a seed')
    if row['failed']!=[s for s in PLAN['seeds'] if (s,1) not in seen]:
        raise ValueError('Missing seed')
    if len(row['failed'])>1:
        if any(m['consensus'] for m in models):
            raise ValueError('Cannot compare a single seed')
        return None
    candidates=sorted(models,key=lambda m:(m['consensus']['score'],m['seed'],m['rank']))
    for i,m in enumerate(candidates,1):
        c=m['consensus']
        if (c['position']!=i or not 0<=c['support']<=c['otherSeeds']==2-len(row['failed'])
                or any(not isfinite(c[k]) or c[k]<0 for k in ('score','distance'))):
            raise ValueError('Inconsistent consensus metadata')
    top=candidates[0]
    return dict(first=models[0]['ca'],geometry=min(models,key=lambda m:m['penalty'])['ca'],
                typical=median(m['ca'] for m in models if m['rank']==1),
                selected=top['ca'],closest=min(m['ca'] for m in models),
                seed=top['seed'],rank=top['rank'],support=top['consensus']['support'],
                nearest=top['consensus']['distance'])

def summarize(rows):
    pairs=[row['selection'] for row in rows if row['selection']]
    if not pairs:
        raise ValueError('No paired results')
    delta=[p['selected']-p['first'] for p in pairs]
    rng=Random(1500)
    samples=sorted(median(rng.choices(delta,k=len(delta))) for _ in range(10000))
    return dict(total=len(rows),paired=len(pairs),improved=sum(x<0 for x in delta),
                tied=delta.count(0),pairedDelta=median(delta),interval=[samples[249],samples[9749]],
                **{k:median(p[k] for p in pairs) for k in ('first','geometry','typical','selected','closest')})

def validate(report,entries):
    if report['plan']!=PLAN:
        raise ValueError('Unrecognized budget')
    for row,e in zip(report['results'],entries,strict=True):
        if any(row[k]!=e[k] for k in ('code','context','length','sha256')) or check(row)!=row['selection']:
            raise ValueError('Panel or model selection mismatch')
    if report['summary']!=summarize(report['results']):
        raise ValueError('Summary mismatch')

def engines(source):
    return {name:sha256((source/name).read_bytes().replace(b'\r\n',b'\n')).hexdigest()
            for name in ('studio_loop_model.py','studio_loop_rank.py')}

def experiment(source,entries,parallel):
    hashes=engines(source)
    if hashes['studio_loop_model.py']!=json.loads(bench.OUT.read_bytes())['engine']:
        raise ValueError('Changed sampler since 0.14')
    def paired(entry):
        row=bench.evaluate(source,entry,Path(__file__).resolve(),('--seed',str(PLAN['seeds'][0])))
        return dict(row,context=entry['context'],selection=check(row))
    with ThreadPoolExecutor(max_workers=parallel) as pool:
        rows=list(pool.map(paired,entries))
    if hashes!=engines(source):
        raise ValueError('Worker code changed during evaluation')
    return dict(plan=PLAN,engines=hashes,summary=summarize(rows),results=rows)

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--scheduler',type=Path)
    parser.add_argument('--parallel',type=int,choices=(1,2,3),default=2)
    parser.add_argument('--write',action='store_true')
    parser.add_argument('--isolated',help=argparse.SUPPRESS)
    parser.add_argument('--seed',type=int,choices=(13,16,19),default=13,help='First seed, 13 for primary or 16 and 19 for sensitivity runs')
    args=parser.parse_args()
    if args.seed!=13:
        PLAN['seeds']=list(range(args.seed,args.seed+3))
        OUT=OUT.with_name(f'rank-validation-{args.seed}.json')
    entries=panel()
    if args.isolated:
        bench.isolated(next(e for e in entries if e['code']==args.isolated),PLAN)
        sys.exit()
    if args.write and not args.scheduler:
        parser.error('--write requires --scheduler')
    report=experiment(args.scheduler.resolve(),entries,args.parallel) if args.scheduler else json.loads(OUT.read_bytes())
    validate(report,entries)
    if args.write:
        OUT.write_text(json.dumps(report,indent=2,allow_nan=False)+'\n',encoding='utf8',newline='\n')
    elif args.scheduler and OUT.exists() and report!=json.loads(OUT.read_bytes()):
        raise ValueError('A result differs from the published run. Inspect engine and numerical environment.')
    for row in report['results']:
        print(row['code'],row['context'],row['length'],{k:round(v,3) for k,v in (row['selection'] or {}).items()})
    print(report['summary'])
