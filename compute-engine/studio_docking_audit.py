"""Retrospective search diagnostics. Inputs and labels follow the immutable 0.28 study."""
from pathlib import Path
import gzip
import json
import math
import shutil
import subprocess
import studio_recovery as frozen
from studio_recovery import encode, atomic, require, sha

ROOT=Path(__file__).resolve().parent
KIND='analysis_docking_audit'
LABEL='Replay all seven complexes'
METHOD='sampling-2026-12-v1'
REFERENCE='8b8cd2599ae4b0d568920e57ca44d83a44b80aba5dde5210d5dbc2ad2c62ac8f'


def specs():
    return [dict(id=KIND,title='Docking diagnostics',resource='cpu',env='main',
                 description='Compare original and revised rigid placement on a fixed public panel, including every sampled pose. Requires Node.js.',
                 fields=[dict(key='protocol',label='Benchmark',default=LABEL,options=[LABEL],kind='choice',
                              help='Local CPU. Includes missed and failed cases. No user coordinates required.')],presets=[])]


def validate(kind,p):
    require(kind==KIND and p==dict(protocol=LABEL),'Select the complete docking audit.')
    frozen.validate(frozen.KIND,dict(protocol=frozen.PROTOCOL))
    require(shutil.which('node') and (ROOT/'pocket-study/run.mjs').is_file(),'Install the complete study and Node.js 22+.')


def find_pockets(data):
    payload=encode({k:d['pdb'] for k,d in data.items() if 'ligand' in d})
    proc=subprocess.run([shutil.which('node'),str(ROOT/'pocket-study/run.mjs')],input=payload,
                        capture_output=True,timeout=135,check=True,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    return json.loads(proc.stdout)


def search(source,seed,enhanced):
    if 'ligand' in source:
        import studio_ligand_audit
        return studio_ligand_audit.sample(source,seed,enhanced)
    import studio_ab_audit
    return studio_ab_audit.search(source,seed,enhanced)


def seal_trials(p,data,out,runner=search):
    checks=frozen.split_check(p,data)
    pockets=find_pockets(data)
    hashes={}
    for c in p['cases']:
        code=c['code']
        for seed in p['seeds']:
            for new in (False,True):
                key=code+str(seed)+str(new)
                print(f'PROGRESS {1+int(85*len(hashes)/42)} {code} · {seed} · '+('revised' if new else 'original'),flush=True)
                try:
                    trials=runner(data[code],seed,new)
                    raw=encode(trials)
                except (ValueError,RuntimeError,ArithmeticError) as exc:
                    raw=encode(dict(reason=type(exc).__name__+' · '+str(exc)[:165]))
                hashes[key]=sha(raw)
                atomic(out/(key+'.json.gz'),gzip.compress(raw,compresslevel=2,mtime=0))
    manifest=encode(dict(panelHash=frozen.PANEL,method=METHOD,checks=checks,pockets=pockets,hashes=hashes))
    atomic(out/'audit-inputs.json',manifest)
    return sha(manifest)


def diagnose(trial,measure,n):
    if trial.get('reason'):
        return dict(reason=trial['reason'])
    rows=trial['trials']
    choices=trial['picks']
    require(len(rows)==n and all(t['id']==i for i,t in enumerate(rows,1)),'Missing trial ID.')
    require(1<=len(choices)<=5 and len(set(choices))==len(choices) and all(1<=i<=n for i in choices))
    errors=[measure(t) for t in rows]
    before=[measure(t['initial']) for t in rows]
    require(all(math.isfinite(v) and v>=0 for v in errors+before))
    order=sorted(range(n),key=lambda k:-rows[k]['score'])
    best=min(range(n),key=lambda k:errors[k])
    picks=[dict(id=i,rmsd=round(errors[i-1],5),score=round(rows[i-1]['score'],8)) for i in choices]
    first=picks[0]['rmsd']
    returned=min(t['rmsd'] for t in picks)
    near=sum(v<=2 for v in errors)
    if first<=2:
        note='First pose recovered'
    elif returned<=2:
        note='Near pose returned below rank 1'
    elif near:
        note='Near pose outside retained set'
    elif min(before)<=2:
        note='Near start lost during refinement'
    else:
        note='No sample within 2 Å'
    return dict(reason='',sampled=n,near=near,first=first,bestReturned=returned,bestSampled=round(errors[best],5),
                initialBest=round(min(before),5),bestId=best+1,bestRank=order.index(best)+1,firstId=choices[0],
                picks=picks,diagnosis=note,warnings=trial['warnings'],
                initialNear=sum(v<=2 for v in before),refined=sum(bool(t.get('refined')) for t in rows))


def control(source,target,left,right):
    """Score a deliberately answer-informed placement only after all predictions have been sealed."""
    import numpy as np
    import studio_ligand_audit
    xyz,_,ideal,_,_=studio_ligand_audit.geometry(source)
    align=frozen.superpose(right,left)
    bound=align(np.array([target['ligand'][k] for k in sorted(source['ligand'])]))
    mapped=frozen.superpose(ideal,bound)(ideal)
    gaps=np.linalg.norm(xyz[None,:,:]-mapped[:,None,:],axis=2)
    distances=gaps.min(axis=1)
    score=float((np.exp(-((distances-3.6)/0.8)**2)-4*np.maximum(0,2.8-distances)**2).sum())
    def landmarks(pdb):
        return {int(l[22:26]):[float(l[i:i+8]) for i in (30,38,46)] for l in pdb.splitlines()
                if l[12:16].strip()=='CA' and int(l[22:26]) in source['anchors']}
    a,b=landmarks(source['pdb']),landmarks(target['pdb'])
    keys=sorted(a.keys()&b.keys())
    require(len(keys)>=3,'Too few corresponding pocket landmarks.')
    shift=frozen.rms(np.array([a[k] for k in keys]),align(np.array([b[k] for k in keys])))
    return dict(clashes=int((gaps<2.2).sum()),minDistance=round(float(gaps.min()),4),
                referenceScore=round(score,8),anchorShift=round(shift,4),ranks=[])


def pocket_result(source,target,cavities):
    import numpy as np
    left,right=frozen.pairs(source['pdb'],target['pdb'],'A')
    bound=np.array(list(target['ligand'].values()))
    center=frozen.superpose(right,left)(bound).mean(0)
    ds=[float(np.linalg.norm(np.array(c['center'])-center)) for c in cavities]
    import studio_ligand_audit
    _,site,ideal,_,_=studio_ligand_audit.geometry(source)
    edge=float(np.max(np.abs(site-center)))
    return dict(control=control(source,target,left,right),distance=round(ds[0],4) if ds else None,best=round(min(ds),4) if ds else None,
                distances=[round(v,4) for v in ds],hits=sum(v<=4 for v in ds),proposals=len(ds),
                boxOffset=round(edge,4),inside=edge<=5,
                parameterNote=f'{len(ideal)} named heavy atoms · ideal rigid geometry. No charges, waters or metal terms. '
                              f'Largest center offset {edge:.2f} Å in a ±5 Å search box.')


def evaluate(p,data,out,expected):
    raw=(out/'audit-inputs.json').read_bytes()
    require(sha(raw)==expected,'The sealed trial manifest changed.')
    saved=json.loads(raw)
    require(saved['panelHash']==frozen.PANEL and saved['method']==METHOD)
    baseline=(frozen.ROOT/'results.json').read_bytes().strip()
    require(sha(baseline)==REFERENCE,'Restore the original 0.28 reference.')
    old=json.loads(baseline)
    targets=frozen.dataset(p,True)
    rows=[]
    for c,original in zip(p['cases'],old['rows'],strict=True):
        key=c['code']
        is_ligand=c['track']=='ligand'
        error,transfer,_,_=frozen.metric(data[key],targets[key])
        pocket=pocket_result(data[key],targets[key],saved['pockets'][key]) if is_ligand else None
        row=dict(c,attempts=[],reason='',pocket=pocket,transfer=transfer)
        for seed,ref in zip(p['seeds'],original['attempts'],strict=True):
            attempt=dict(seed=seed)
            for new in (False,True):
                name=key+str(seed)+str(new)
                raw=gzip.decompress((out/(name+'.json.gz')).read_bytes())
                require(sha(raw)==saved['hashes'][name],'A trial file changed after search.')
                n=(4096 if is_ligand else 512) if new else p['samples'][c['track']]
                trials=json.loads(raw)
                result=diagnose(trials,error,n)
                if not new and pocket:
                    ctrl=pocket['control']
                    rank=None if result['reason'] else 1+sum(t['score']>ctrl['referenceScore'] for t in trials['trials'])
                    ctrl['ranks'].append(rank)
                if not new and not result['reason']:
                    require([(x['id'],x['rmsd']) for x in result['picks']]==
                            [(x['representative'],x['rmsd']) for x in ref['poses']],
                            'Original ranks or errors did not reproduce. Do not compare methods.')
                attempt['revised' if new else 'original']=result
            row['attempts'].append(attempt)
        rows.append(row)
    return dict(version=1,method=METHOD,panelHash=frozen.PANEL,trialHash=expected,
                threshold=p['threshold'],seeds=p['seeds'],rows=rows)


def verify(report):
    p=frozen.plan()
    require(report['version']==1 and report['method']==METHOD and report['panelHash']==frozen.PANEL
            and len(report['trialHash'])==64 and report['threshold']==2 and report['seeds']==p['seeds'])
    require(len(report['rows'])==len(p['cases']))
    for c,row in zip(p['cases'],report['rows']):
        require(all(row[k]==v for k,v in c.items()))
        require([a['seed'] for a in row['attempts']]==p['seeds'])
        if c['track']=='ligand':
            cavity=row['pocket']
            ds=cavity['distances']
            ctrl=cavity['control']
            require(len(ctrl['ranks'])==len(p['seeds']) and all(k is None or 1<=k<=513 for k in ctrl['ranks']))
            require(ctrl['clashes']>=0 and ctrl['minDistance']>=0 and ctrl['anchorShift']>=0)
            require(len(ds)==cavity['proposals']<=5 and all(math.isfinite(d) and d>=0 for d in ds))
            require(cavity['hits']==sum(d<=4 for d in ds) and cavity['best']==min(ds,default=None))
        for attempt in row['attempts']:
            for k,count in [('original',1),('revised',8)]:
                item=attempt[k]
                if item['reason']:
                    require(isinstance(item['reason'],str) and not item.get('picks'))
                    continue
                n=count*p['samples'][row['track']]
                require(item['sampled']==n and 0<=item['near']<=n and 1<=item['bestRank']<=n)
                picks=item['picks']
                require(1<=len(picks)<=5 and len({x['id'] for x in picks})==len(picks))
                require(item['first']==picks[0]['rmsd'] and item['firstId']==picks[0]['id'])
                require(0<=item['bestSampled']<=item['bestReturned']==min(x['rmsd'] for x in picks))
                require(all(1<=x['id']<=n and math.isfinite(x['score']) and math.isfinite(x['rmsd']) for x in picks))


def run(kind,params,out):
    validate(kind,params)
    p=frozen.plan()
    data=frozen.dataset(p)
    out=Path(out)
    out.mkdir(exist_ok=True,parents=True)
    digest=seal_trials(p,data,out)
    print('PROGRESS 88 Comparing all initial and final positions with the experimental structures.',flush=True)
    report=evaluate(p,data,out,digest)
    verify(report)
    atomic(out/'audit.json',encode(report))
    print('PROGRESS 100 Saved diagnostics and sealed trial archives.',flush=True)


def seal(q,key,out):
    raw=(Path(out)/'audit.json').read_bytes()
    result=json.loads(raw)
    verify(result)
    require(result['trialHash']==sha((Path(out)/'audit-inputs.json').read_bytes()))
    with q.db(True) as c:
        q.put(c,'dock_audit:'+key,sha(raw))


def reports(q,req):
    key=req.get('id')
    with q.db() as c:
        if not key:
            return dict(jobs=[dict(id=r['id'],name=r['name'],state=r['state'],target=r['assigned'] or r['target'],
                                   progress=r['pct'],message=r['message']) for r in c.execute(
                q.ROWS+' WHERE j.kind=? ORDER BY j.seq DESC LIMIT 60',(KIND,))])
        r=c.execute(q.ROWS+' WHERE j.id=? AND j.kind=? AND j.state=?',(key,KIND,'Complete')).fetchone()
        expected=q.setting(c,'dock_audit:'+key)
    require(r and expected,'Choose a completed, verified docking audit.')
    path=q.folder(r)/'audit.json'
    require(path.is_file() and path.resolve().is_relative_to(q.HOME.resolve()) and path.stat().st_size<4000000)
    raw=path.read_bytes()
    require(sha(raw)==expected,'Docking report changed. Run the panel again.')
    report=json.loads(raw)
    verify(report)
    return dict(report=report,id=key,sha256=expected)
