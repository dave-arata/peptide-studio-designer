"""Independent paired receptor study. Score the locked predictions once all searches finish."""
import gzip
import json
import math
from pathlib import Path

import studio_recovery as old
from studio_recovery import require, sha, encode, atomic
import studio_context_rank as model
import studio_geometry_study as geom

ROOT=Path(__file__).resolve().parent
STUDY=ROOT/'context-study'
KIND='analysis_context_study'
LABEL='Paired receptor structures'
PANEL='81315783efba7b4d484d94e7a5378c544de1471fee0793ae64113ba46cc11dd1'


def specs():
    return [dict(id=KIND,title='Receptor ensembles and rescoring',resource='cpu',env='dock',pausable=False,
        description='Compare paired receptor structures at equal search effort. Includes a partner-chain control and fixed-coordinate rescoring.',
        fields=[dict(key='protocol',label='Study',kind='choice',default=LABEL,options=[LABEL],
        help='Local CPU, Vina 1.2.7. Uses the bundled public panel only.')],presets=[])]


def protocol():
    raw=(STUDY/'panel.json').read_bytes().replace(b'\r\n',b'\n')
    require(sha(raw)==PANEL,'Receptor study manifest changed.')
    return json.loads(raw)


def validate(kind,p):
    require(kind==KIND and p==dict(protocol=LABEL))
    require(geom.VINA.is_file(),'Select a workspace with Vina 1.2.7 in .dockenv/Scripts.')
    protocol()


def material(p,answers=False):
    name,key=('references','answers') if answers else ('inputs','inputs')
    raw=gzip.decompress((STUDY/(name+'.json.gz')).read_bytes())
    require(sha(raw)==p[key],'Receptor study data changed.')
    data=json.loads(raw)
    require(set(data)=={c['code'] for c in p['cases']})
    return data


def independence(p,data):
    prior=geom.protocol()
    # Previous geometry implementation checks the two older panels as well.
    all_cases=prior['cases']+p['cases']
    checks=geom.independence(dict(cases=all_cases),{**geom.material(prior),**data})
    return {c['code']:checks[c['code']] for c in p['cases']}


def methods():
    return {name:sha((ROOT/name).read_bytes().replace(b'\r\n',b'\n')) for name in
        ('studio_context_rank.py','studio_vina_compare.py','studio_geometry_study.py','studio_recovery.py')}


def save_predictions(src,code,seed,out):
    name=f'{code}-{seed}.json.gz'
    result=model.predict(src,seed,geom.VINA,out)
    raw=encode(result)
    atomic(out/name,gzip.compress(raw,mtime=0))
    return name,sha(raw)


def search_all(p,data,out):
    from concurrent.futures import ProcessPoolExecutor, as_completed
    import multiprocessing as mp
    import os
    import rdkit, scipy, numpy, meeko
    version=model.vina._execute(geom.VINA,['--version'],out,15).strip()
    require(version.startswith('AutoDock Vina v1.2.7'),'This study requires AutoDock Vina 1.2.7.')
    tasks=[(c['code'],s) for c in p['cases'] for s in p['seeds']]
    manifest=dict(panel=PANEL,methods=methods(),similarities=independence(p,data),files={},
                  versions=dict(rdkit=rdkit.__version__,scipy=scipy.__version__,numpy=numpy.__version__,
                                vina=version,meeko=meeko.__version__))
    for key in ('OPENBLAS_NUM_THREADS','OMP_NUM_THREADS','MKL_NUM_THREADS'):
        os.environ[key]='1'
    print('PROGRESS 2 Checking full and alternative receptors',flush=True)
    with ProcessPoolExecutor(max_workers=min(3,os.cpu_count() or 1),mp_context=mp.get_context('spawn')) as pool:
        jobs=[pool.submit(save_predictions,data[c],c,s,out) for c,s in tasks]
        for job in as_completed(jobs):
            name,digest=job.result()
            manifest['files'][name]=digest
            print('PROGRESS',int(90*len(manifest['files'])/len(tasks)),name,'predictions sealed',flush=True)
    require(methods()==manifest['methods'],'Ranking code changed during search.')
    raw=encode(manifest)
    atomic(out/'predictions.json',raw)
    return sha(raw)


def evaluate(p,data,out,digest):
    raw=(out/'predictions.json').read_bytes()
    require(sha(raw)==digest,'Prediction manifest changed.')
    manifest=json.loads(raw)
    require(manifest['panel']==PANEL and manifest['methods']==methods())
    expected={f"{c['code']}-{s}.json.gz" for c in p['cases'] for s in p['seeds']}
    require(set(manifest['files'])==expected,'Incomplete prediction manifest.')
    # Validate all predictions before accessing a single answer.
    entries={}
    for name,h in manifest['files'].items():
        blob=gzip.decompress((out/name).read_bytes())
        require(sha(blob)==h,'Pose file changed.')
        entries[name]=json.loads(blob)
    import numpy as np
    from rdkit import Chem
    truth=material(p,True)
    rows=[]
    for c in p['cases']:
        code=c['code']
        src,ref=data[code],truth[code]
        names=sorted(src['ligand'])
        maps=geom.symmetry(Chem.MolFromMolBlock(src['mol']))
        a,b=old.pairs(src['pdb'],ref['pdb'],'A')
        transfer=old.superpose(b,a)
        def target(key):
            require(sorted(ref[key])==names,'Incomplete ligand reference.')
            return transfer(np.array([ref[key][k] for k in names]))
        primary=target('ligand')
        alt=target('alternateLigand') if 'alternateLigand' in ref else None
        attempts=[]
        for seed in p['seeds']:
            t=entries[f'{code}-{seed}.json.gz']
            require(t['pools']==model.pools(t['searches'],maps))
            for search in t['searches'].values():
                for pose in search['poses']:
                    xyz=pose.pop('xyz')
                    named,sym=geom.deviations(xyz,primary,maps)
                    either=min(sym,geom.deviations(xyz,alt,maps)[1]) if alt is not None else sym
                    pose.update(named=round(named,8),symmetry=round(sym,8),either=round(either,8))
            attempts.append(t)
        rows.append(dict(**c,aligned=len(a),atoms=len(names),attempts=attempts))
    return dict(version=1,panel=PANEL,trialHash=digest,methods=manifest['methods'],versions=manifest['versions'],
                similarities=manifest['similarities'],rows=rows)


def verify(r):
    p=protocol()
    require(r['version']==1 and r['panel']==PANEL and r['methods']==methods() and
            len(r['trialHash'])==64 and all(c in '0123456789abcdef' for c in r['trialHash']))
    require(len(p['cases'])==len(r['rows']) and r['versions']['vina'].startswith('AutoDock Vina v1.2.7'))
    require(set(r['similarities'])=={c['code'] for c in p['cases']})
    for c,row in zip(p['cases'],r['rows']):
        multimer=c['code']=='3TCT'
        require(0<=r['similarities'][c['code']]<.9 and row['aligned']>20 and row['atoms']>1)
        require(all(row[k]==v for k,v in c.items()) and [a['seed'] for a in row['attempts']]==p['seeds'])
        for t in row['attempts']:
            runs=t['searches']
            require(set(runs)=={'primary','repeat','alternate'}|({'single'} if multimer else set()))
            lookup={}
            ligands=set()
            for origin,s in runs.items():
                require(s['seed']==t['seed']+(model.SEED_OFFSET if origin in ('repeat','alternate') else 0))
                if s['failure']:
                    require(not s['poses'])
                    continue
                require(s['chains']==(list('ABCD') if multimer and origin!='single' else ['A']))
                require(1<=len(s['poses'])<=10 and len(s['center'])==3 and all(map(math.isfinite,s['center'])))
                require(len(s['ligandHash'])==len(s['receptorHash'])==64)
                ligands.add(s['ligandHash'])
                for j,x in enumerate(s['poses'],1):
                    require(x['id']==j and x['origin']==origin and x['key']==origin+'-'+str(j))
                    require(math.isfinite(x['vina']) and math.isfinite(x['vinardo']) and
                            0<=x['either']<=x['symmetry']<=x['named']<math.inf and
                            (multimer or x['either']==x['symmetry']))
                    require(all(type(x[k])==int and x[k]>=0 for k in ('clashes','internal','inversions')))
                    require(0<=x['distortion']<math.inf and set(x['chains'])<=set(s['chains']))
                    require(x['valid'] is (x['clashes']+x['internal']+x['inversions']==0 and x['distortion']<=.1))
                    lookup[x['key']]=x
            require(len(ligands)<=1 and set(t['pools'])==set(t['orders'])==set(model.POOLS))
            if not runs['primary']['failure'] and not runs['repeat']['failure']:
                require(runs['primary']['receptorHash']==runs['repeat']['receptorHash'])
            for pool,second in (('apo','repeat'),('mixed','alternate')):
                keys=t['pools'][pool]
                if runs['primary']['failure'] or runs[second]['failure']:
                    require(not keys)
                else:
                    require(keys and keys[0]=='primary-1' and len(keys)==len(set(keys)))
                require(all(k in lookup and lookup[k]['origin'] in ('primary',second) for k in keys))
                require(t['orders'][pool]=={m:model.rank([lookup[k] for k in keys],m) for m in model.RANKS})
    return r


def run(kind,params,out):
    validate(kind,params)
    out=Path(out)
    out.mkdir(exist_ok=True,parents=True)
    p=protocol()
    data=material(p)
    digest=search_all(p,data,out)
    print('PROGRESS 92 Scoring locked poses against experimental ligand positions',flush=True)
    atomic(out/'context.json',encode(verify(evaluate(p,data,out,digest))))
    print('PROGRESS 100 Receptor comparison saved',flush=True)


def seal(q,key,out):
    raw=(Path(out)/'context.json').read_bytes()
    result=verify(json.loads(raw))
    require(result['trialHash']==sha((Path(out)/'predictions.json').read_bytes()))
    with q.db(True) as c:
        q.put(c,'context_study:'+key,sha(raw))


def reports(q,req):
    key=req.get('id')
    with q.db() as c:
        if not key:
            return dict(jobs=[dict(id=r['id'],name=r['name'],state=r['state'],target=r['assigned'] or r['target'],
                                   progress=r['pct'],message=r['message']) for r in c.execute(
                q.ROWS+' WHERE j.kind=? ORDER BY j.seq DESC LIMIT 60',(KIND,))])
        r=c.execute(q.ROWS+' WHERE j.id=? AND j.kind=? AND j.state=?',(key,KIND,'Complete')).fetchone()
        expected=q.setting(c,'context_study:'+key)
    require(r and expected,'Choose a completed receptor study.')
    path=q.folder(r)/'context.json'
    require(path.is_file() and path.resolve().is_relative_to(q.HOME.resolve()) and path.stat().st_size<4000000)
    raw=path.read_bytes()
    require(sha(raw)==expected,'Receptor study changed. Run it again.')
    return dict(report=verify(json.loads(raw)),id=key,sha256=expected)
