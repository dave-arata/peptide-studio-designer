"""Frozen, matched-CPU evaluation of two existing long-loop search methods.

This evaluator takes no external structures. Input settings and held-out
coordinates come from the bundled panel. It never opens a Scheduler database.
"""
import argparse
from hashlib import sha256
import gzip
import json
import math
import os
from pathlib import Path
import platform
from random import Random
from statistics import median, mean
import sys
import time

PANEL_SHA256 = 'ab4def84a3fb51c6868764954adb972373d4084e7b9ded4a339b7840a06620ba'
METHODS = ('guided','long')


def digest(path):
    return sha256(path.read_bytes().replace(b'\r\n',b'\n')).hexdigest()


def panel(folder, smoke=False):
    folder = Path(folder)
    if digest(folder/'panel.json') != PANEL_SHA256:
        raise ValueError('The preregistered panel or policy changed.')
    data = json.loads((folder/'panel.json').read_bytes())
    payload = gzip.decompress((folder/'inputs.json.gz').read_bytes())
    if sha256(payload).hexdigest()!=data['inputsSha256']:
        raise ValueError('The masked fixtures changed.')
    if smoke:
        data['entries'] = data['entries'][:2]
        data['plan']['secondsPerSeed'] = 1
    return data,json.loads(payload)


def engines():
    import studio_loop_model,studio_loop_rank,studio_surface,studio_variants
    return {p.name:digest(p) for p in [
        Path(module.__file__) for module in
        (studio_loop_model,studio_loop_rank,studio_surface,studio_variants)]}


class _Deadline(Exception):
    pass


def _search(raw, sites, method, seed, plan):
    """Keep complete batches only, within a per-seed process CPU deadline."""
    import studio_loop_model as engine
    cap = int(plan['secondsPerSeed'] * 1e9)
    pool = []
    complete = invalid = accepted = started = 0
    begin = time.process_time_ns()

    def check(*_):
        if time.process_time_ns()-begin >= cap:
            raise _Deadline

    error = None
    try:
        while True:
            check()
            settings = dict(sites=sites,method=method,seed=seed+started*1009,
                            attempts=plan['batch'], keep=plan['keep'])
            started += 1
            try:
                batch = engine.predict(raw,settings,progress=check)
            except ValueError as exc:
                if 'No loop closed' not in str(exc):
                    raise
                invalid += 1
                continue
            proposed = sorted(pool+batch,key=lambda m:m['score'])[:plan['keep']]
            check()
            pool = proposed
            complete += 1
            accepted = time.process_time_ns()-begin
    except _Deadline:
        pass
    except Exception as exc:
        error = type(exc).__name__+': '+str(exc)[:180]
        pool = []
    elapsed = time.process_time_ns()-begin
    if not pool and not error:
        error = ('No closed candidate within budget' if invalid else
                 'No complete batch within budget')
    return dict(seed=seed,started=started,complete=complete,noClosure=invalid,
                acceptedSeconds=accepted/1e9, cpuSeconds=elapsed/1e9, error=error),pool


def _method(raw,sites,plan,method):
    import studio_loop_rank
    records,runs = [],[]
    for seed in plan['seeds']:
        record,models = _search(raw,sites,method,seed,plan)
        records.append(record)
        runs.append(dict(seed=seed,models=models))
    failed = [r['seed'] for r in records if r['error']]
    row = dict(status='failed',reason='',selected=None,closest=None,confidence=None,
               agreement=None,cpuSeconds=sum(x['cpuSeconds'] for x in records),
               failed=failed,runs=records)
    if len(failed)>len(records)-2:
        row['reason'] = 'Fewer than two seeds returned models within the CPU budget.'
        return row,None
    try:
        choice = studio_loop_rank.rank(raw,dict(sites=sites),runs)[0]
        models = {(run['seed'],i+1):m for run in runs for i,m in enumerate(run['models'])}
        top = models[choice['seed'],choice['rank']]
        row.update(status='partial' if failed else 'complete',
                   reason='Some seeds did not finish.' if failed else '',
                   agreement=choice['distance'], retained=len(models),seed=choice['seed'],
                   rank=choice['rank'],penalty=top['score'],closure=top['closure'],
                   clashes=top['clashes'])
        return row,(top,list(models.values()))
    except Exception as exc:
        row['reason']=type(exc).__name__+': '+str(exc)[:160]
        return row,None


def _case(entry, example, plan, reverse=False):
    # Neither sampler nor the ranker gets the reference trace. Choose both
    # winners before scoring any prediction against the held-out coordinates.
    row = {k:entry[k] for k in ('code','length','group','context','sha256')}
    winners = {}
    for k in (METHODS[::-1] if reverse else METHODS):
        row[k],winners[k] = _method(example['pdb'].encode(),example['sites'],
                                    plan,plan['methods'][k])

    def rmsd(model):
        pairs = zip(model['sites'],example['reference'],strict=True)
        return math.sqrt(mean(math.dist(s['positions']['CA'],ref)**2 for s,ref in pairs))

    for k in METHODS:
        if winners[k]:
            top,models = winners[k]
            row[k].update(selected=rmsd(top),closest=min(map(rmsd,models)))
    return row


def _setup():
    # Use an isolated worker, with single-threaded numerical kernels.
    for env in ('OMP_NUM_THREADS','OPENBLAS_NUM_THREADS','MKL_NUM_THREADS','BLIS_NUM_THREADS'):
        os.environ[env]='1'
    import numpy
    return dict(platform=platform.system(), python=platform.python_version(),
                machine=platform.machine(),numpy=numpy.__version__,
                clock=time.get_clock_info('process_time').implementation,
                resolution=time.get_clock_info('process_time').resolution)


def evaluate(folder,progress=None,smoke=False):
    info = _setup()
    frozen,inputs = panel(folder,smoke)
    hashes = engines()
    rows = []
    for i,entry in enumerate(frozen['entries']):
        if progress:
            progress(1+int(97*i/len(frozen['entries'])),entry['code']+' · matched CPU search')
        rows.append(_case(entry,inputs[entry['code']],frozen['plan'],i%2))
    if hashes!=engines():
        raise ValueError('Engine sources changed during the comparison.')
    report = dict(version=1,panelSha256=PANEL_SHA256,engines=hashes,
                  environment=info,smoke=smoke,plan=frozen['plan'],results=rows)
    report['summary'] = summarize(rows,report['plan'])
    if progress:
        progress(100,'Finished grouped accuracy checks')
    return report


def quality_bin(score):
    return 'closure ≤ 0.10 Å, no clashes' if score['clashes']==0 and score['closure']<=.10 else 'other'


def _confidence(rows,method,threshold):
    """Cross-fitted geometry frequencies. No support count or distance is a feature."""
    for row in rows:
        score=row[method]
        if score['selected'] is None:
            continue
        pool=[r for r in rows if r['group']!=row['group'] and r[method]['selected'] is not None]
        peers=[r for r in pool if quality_bin(r[method])==quality_bin(score)]
        train=peers or pool
        groups=sorted(set(r['group'] for r in train))
        freq=[mean(r[method]['selected']<=threshold for r in train if r['group']==g)
              for g in groups]
        score.update(confidence=(sum(freq)+1)/(2+len(groups)) if groups else None,
                     confidenceBin=quality_bin(score),confidenceGroups=groups,
                     confidenceFallback=not bool(peers))


def _summary(rows,method,threshold,paired):
    usable=[r[method] for r in rows if r[method]['selected'] is not None]
    known=[s for s in usable if s['confidence'] is not None]
    estimates=[s['confidence'] for s in known]
    observed=[int(s['selected']<=threshold) for s in known]
    return dict(completed=len(usable), calibrated=len(known),failed=len(rows)-len(usable),
                partial=sum(s['status']=='partial' for s in usable),
                within2=sum(s['selected']<=threshold for s in usable),
                medianSelected=median(r[method]['selected'] for r in paired) if paired else None,
                medianClosest=median(r[method]['closest'] for r in paired) if paired else None,
                medianAgreement=median(s['agreement'] for s in usable) if usable else None,
                cpuSeconds=sum(r[method]['cpuSeconds'] for r in rows),
                brier=mean((p-y)**2 for p,y in zip(estimates,observed)) if known else None,
                meanConfidence=mean(estimates) if known else None,
                observed=mean(observed) if known else None)


def summarize(rows,plan):
    """Compare only paired selections, retaining all rows and failure counts."""
    paired=[r for r in rows if all(r[m]['selected'] is not None for m in METHODS)]
    delta=[r['long']['selected']-r['guided']['selected'] for r in paired]
    groups=sorted({r['group'] for r in paired})
    interval=[None,None]
    if len(groups)>1:
        rng=Random(plan['bootstrapSeed'])
        cluster=[[d for d,r in zip(delta,paired) if r['group']==g] for g in groups]
        samples=sorted(median(d for c in rng.choices(cluster,k=len(groups)) for d in c)
                       for _ in range(plan['bootstrapReplicates']))
        cut=len(samples)//40
        interval=[samples[cut-1],samples[-cut]]
    result=dict(total=len(rows),paired=len(paired),groups=len(groups),
                interval=interval,medianDelta=median(delta) if delta else None)
    for k in METHODS:
        _confidence(rows,k,plan['threshold'])
        result[k]=_summary(rows,k,plan['threshold'],paired)
    return result


def validate(report, folder, smoke=False):
    """Recompute group exclusions, outcome metrics and budget accounting."""
    frozen,_=panel(folder,smoke)
    plan=frozen['plan']
    if (report['version']!=1 or report['panelSha256']!=PANEL_SHA256 or
            report['smoke'] is not smoke or report['plan']!=plan):
        raise ValueError('Unrecognized study plan')
    rows=json.loads(json.dumps(report['results'],allow_nan=False))
    for entry,row in zip(frozen['entries'],rows,strict=True):
        if any(row[k]!=entry[k] for k in ('code','group','context','length','sha256')):
            raise ValueError('Case identity or relatedness group changed')
        for k in METHODS:
            result=row[k]
            runs=result['runs']
            if ([r['seed'] for r in runs]!=plan['seeds'] or
                    result['failed']!=[r['seed'] for r in runs if r['error']]):
                raise ValueError('Missing seed or inconsistent search failures')
            if any(not 0<=r['acceptedSeconds']<=min(r['cpuSeconds'],plan['secondsPerSeed'])
                   or not 0<=r['complete']+r['noClosure']<=r['started']
                   or (not r['complete'] and not r['error']) for r in runs):
                raise ValueError('Invalid matched CPU accounting')
            if result['cpuSeconds']!=sum(r['cpuSeconds'] for r in runs):
                raise ValueError('Invalid elapsed CPU time')
            if result['selected'] is None:
                if (result['status']!='failed' or not result['reason'] or
                        result['closest'] is not None or result['confidence'] is not None):
                    raise ValueError('Missing failure reason')
            elif (result['status']!=('partial' if result['failed'] else 'complete') or
                  len(result['failed'])>=2 or result['seed'] in result['failed'] or
                  result['seed'] not in plan['seeds'] or not 1<=result['rank']<=plan['keep'] or
                  result['agreement']<0 or not 0<=result['closest']<=result['selected']):
                raise ValueError('Invalid retained choice or agreement')
    if summarize(rows,plan)!=report['summary'] or rows!=report['results']:
        raise ValueError('Inconsistent held-out predictions or summary')


def cli():
    parser=argparse.ArgumentParser(description=__doc__)
    folder=Path(__file__).resolve().parent/'cpu-study'
    parser.add_argument('--scheduler',type=Path,help='Trusted local Scheduler source directory')
    parser.add_argument('--run',type=Path,help='Run a new study and write to a new JSON path')
    parser.add_argument('--smoke',action='store_true',help='Fast two-case route check only')
    parser.add_argument('--verify',type=Path,help='Check an existing report without running searches')
    args=parser.parse_args()
    if args.run and args.verify:
        parser.error('Choose --run or --verify')
    if args.run:
        if not args.scheduler or args.run.exists():
            parser.error('Choose --scheduler and a new output path')
        sys.path.insert(0,str(args.scheduler.resolve()))
        report=evaluate(folder,lambda n,t:print(f'{n}% {t}',flush=True),args.smoke)
        validate(report,folder,args.smoke)
        with args.run.open('x',encoding='utf8',newline='\n') as f:
            f.write(json.dumps(report,allow_nan=False,indent=2)+'\n')
    else:
        report=json.loads((args.verify or folder/'report.json').read_bytes())
        validate(report,folder,args.smoke)
        if args.scheduler:
            sys.path.insert(0,str(args.scheduler.resolve()))
            if engines()!=report['engines']:
                raise ValueError('The installed algorithms differ from the recorded versions')
    print(json.dumps(report['summary'],indent=2))


if __name__=='__main__':
    cli()
