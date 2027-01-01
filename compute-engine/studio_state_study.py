"""Independent paired receptor study. Score the locked predictions once all searches finish."""
import gzip
import json
import math
from pathlib import Path

import studio_recovery as old
from studio_recovery import require, sha, encode, atomic
import studio_state_rank as model
import studio_geometry_study as geom

ROOT=Path(__file__).resolve().parent
STUDY=ROOT/'state-study'
KIND='analysis_state_study'
LABEL='Frozen ligand states'
PANEL='db3486ec819c198607d2af3cba35b38800212a6d98fb386b9750a5d15dac3fc9'


def specs():
    return [dict(id=KIND,title='Ligand states and site preparation',resource='cpu',env='dock',pausable=False,
        description='Compare alternative shapes, protonation and tautomers at equal search effort. Check conserved waters, zinc, alignment and strain.',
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
    import studio_context_study as prior_study
    prior=geom.protocol()
    last=prior_study.protocol()
    # Previous geometry implementation checks the two older panels as well.
    all_cases=prior['cases']+last['cases']+p['cases']
    checks=geom.independence(dict(cases=all_cases),{**geom.material(prior),**prior_study.material(last),**data})
    return {c['code']:checks[c['code']] for c in p['cases']}


def methods():
    return {name:sha((ROOT/name).read_bytes().replace(b'\r\n',b'\n')) for name in
        ('studio_microstates.py','studio_state_rank.py','studio_context_rank.py','studio_vina_compare.py','studio_geometry_study.py','studio_recovery.py')}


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
    print('PROGRESS 2 Generating mapped states from public compounds',flush=True)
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

def reference_frames(src,ref):
    import numpy as np
    fixed,mobile=old.pairs(src['pdb'],ref['pdb'],'A')
    anchors={tuple(float(l[i:i+8]) for i in (30,38,46)) for l in src['pdb'].splitlines()
             if l[21]=='A' and l[12:16].strip()=='CA' and int(l[22:26]) in src['anchors']}
    keep=np.array([tuple(p) in anchors for p in fixed])
    require(keep.sum()>=3 and sorted(src['ligand'])==sorted(ref['ligand']))
    coords=np.array([ref['ligand'][n] for n in sorted(src['ligand'])])
    targets=[]
    for a,b in ((fixed,mobile),(fixed[keep],mobile[keep])):
        require(min(np.linalg.matrix_rank(z-z.mean(0)) for z in (a,b))>=2)
        fit=old.superpose(b,a)
        targets.append((fit(coords),len(a),round(old.rms(a,fit(b)),6)))
    return targets


def evaluate(p,data,out,digest):
    raw=(out/'predictions.json').read_bytes()
    require(sha(raw)==digest,'Prediction manifest changed.')
    manifest=json.loads(raw)
    require(manifest['panel']==PANEL and manifest['methods']==methods())
    expected={f"{c['code']}-{s}.json.gz" for c in p['cases'] for s in p['seeds']}
    require(set(manifest['files'])==expected,'Incomplete prediction manifest.')
    entries={}
    for name,h in manifest['files'].items():
        blob=gzip.decompress((out/name).read_bytes())
        require(sha(blob)==h,'Pose file changed.')
        entries[name]=json.loads(blob)
    # No bound coordinates before every prediction and rank is sealed.
    from rdkit import Chem
    truth=material(p,True)
    rows=[]
    for c in p['cases']:
        code=c['code']
        src=data[code]
        maps=geom.symmetry(Chem.MolFromMolBlock(src['mol']))
        (global_xyz,n,fit),(site_xyz,k,localfit)=reference_frames(src,truth[code])
        attempts=[]
        for seed in p['seeds']:
            t=entries[f'{code}-{seed}.json.gz']
            for search in t['searches'].values():
                for pose in search['poses']:
                    xyz=pose.pop('xyz')
                    named,sym=geom.deviations(xyz,global_xyz,maps)
                    local=geom.deviations(xyz,site_xyz,maps)[1]
                    pose.update(named=round(named,8),symmetry=round(sym,8),local=round(local,8))
            attempts.append(t)
        rows.append(dict(**c,aligned=n,localAligned=k,fit=fit,localFit=localfit,atoms=len(src['ligand']),
                         waters=src['waters'],ions=src['ions'],gaps=src['gaps'],attempts=attempts))
    return dict(version=1,panel=PANEL,trialHash=digest,methods=manifest['methods'],versions=manifest['versions'],
                similarities=manifest['similarities'],rows=rows)


def verify(r):
    p=protocol()
    data=material(p)
    require(r['version']==1 and r['panel']==PANEL and r['methods']==methods() and
            len(r['trialHash'])==64 and all(c in '0123456789abcdef' for c in r['trialHash']))
    require(len(p['cases'])==len(r['rows']) and r['versions']['vina'].startswith('AutoDock Vina v1.2.7'))
    require(set(r['similarities'])=={c['code'] for c in p['cases']})
    for c,row in zip(p['cases'],r['rows']):
        src=data[c['code']]
        require(0<=r['similarities'][c['code']]<.9 and row['aligned']>=row['localAligned']>=3)
        require(0<=row['fit']<math.inf and 0<=row['localFit']<math.inf)
        require(row['atoms']==len(src['ligand']) and all(row[k]==src[k] for k in ('waters','ions','gaps')))
        require(all(row[k]==v for k,v in c.items()) and [a['seed'] for a in row['attempts']]==p['seeds'])
        for t in row['attempts']:
            runs=t['searches']
            require(t['requested']==model.SEEDS[t['seed']] and t['choice'] in (*model.SEEDS.values(),'unchanged'))
            require(1<=t['generated']<=12 and set(runs)=={'primary','repeat','variant'})
            lookup={}
            receptors=set()
            for origin,s in runs.items():
                require(s['seed']==t['seed']+(model.OFFSET if origin!='primary' else 0))
                if s['failure']:
                    require(not s['poses'])
                    continue
                state=s['state']
                require(state['atomMap']==list(range(1,row['atoms']+1)) and type(state['charge'])==int)
                require(all(math.isfinite(state[k]) for k in ('energy','delta','shapeRms','ringRms')))
                require(state['kind'] in ('input','protonation','tautomer') and 0<=state['delta']<=8)
                if origin=='variant':
                    choice=t['choice']
                    require(state['kind']==(choice if choice in ('protonation','tautomer') else 'input'))
                    require((choice=='conformation')==(state['conformer']>1))
                else:
                    require(state['kind']=='input' and state['conformer']==1)
                require(1<=len(s['poses'])<=10 and len(s['center'])==3 and all(map(math.isfinite,s['center'])))
                require(len(s['ligandHash'])==len(s['receptorHash'])==64)
                receptors.add(s['receptorHash'])
                for j,x in enumerate(s['poses'],1):
                    require(x['id']==j and x['origin']==origin and x['key']==origin+'-'+str(j))
                    require(math.isfinite(x['vina']) and 0<=x['symmetry']<=x['named']<math.inf and 0<=x['local']<math.inf)
                    require(all(type(x[k])==int and x[k]>=0 for k in ('clashes','internal','inversions')))
                    require(0<=x['distortion']<math.inf)
                    require(x['valid'] is (x['clashes']+x['internal']+x['inversions']==0 and x['distortion']<=.1))
                    require(x['strain'] is None or math.isfinite(x['strain']))
                    require([v['kind'] for v in x['sites']]==['water']*len(row['waters'])+['zinc']*len(row['ions']))
                    for v in x['sites']:
                        require(0<=v['distance']<math.inf and (v['interaction'] is None if x['strain'] is None
                                else math.isfinite(v['interaction'])))
                    require(x['pass'] is model.screened(x))
                    lookup[x['key']]=x
            require(len(receptors)<=1 and set(t['pools'])==set(t['orders'])==set(model.POOLS))
            if not runs['primary']['failure'] and not runs['repeat']['failure']:
                require(runs['primary']['ligandHash']==runs['repeat']['ligandHash'] and
                        runs['primary']['state']==runs['repeat']['state'])
            require(t['pools']['prepared']==t['pools']['diverse'])
            for pool,second in model.POOLS.items():
                keys=t['pools'][pool]
                if runs['primary']['failure'] or runs[second]['failure']:
                    require(not keys)
                else:
                    require(keys and keys[0]=='primary-1' and len(keys)==len(set(keys)))
                require(all(k in lookup and lookup[k]['origin'] in ('primary',second) for k in keys))
                require(t['orders'][pool]==model.order([lookup[k] for k in keys],pool=='prepared'))
    return r


def run(kind,params,out):
    validate(kind,params)
    out=Path(out)
    out.mkdir(exist_ok=True,parents=True)
    p=protocol()
    data=material(p)
    digest=search_all(p,data,out)
    print('PROGRESS 92 Scoring locked poses against experimental ligand positions',flush=True)
    atomic(out/'state.json',encode(verify(evaluate(p,data,out,digest))))
    print('PROGRESS 100 State comparison saved',flush=True)


def seal(q,key,out):
    raw=(Path(out)/'state.json').read_bytes()
    result=verify(json.loads(raw))
    require(result['trialHash']==sha((Path(out)/'predictions.json').read_bytes()))
    with q.db(True) as c:
        q.put(c,'state_study:'+key,sha(raw))


def reports(q,req):
    key=req.get('id')
    with q.db() as c:
        if not key:
            return dict(jobs=[dict(id=r['id'],name=r['name'],state=r['state'],target=r['assigned'] or r['target'],
                                   progress=r['pct'],message=r['message']) for r in c.execute(
                q.ROWS+' WHERE j.kind=? ORDER BY j.seq DESC LIMIT 60',(KIND,))])
        r=c.execute(q.ROWS+' WHERE j.id=? AND j.kind=? AND j.state=?',(key,KIND,'Complete')).fetchone()
        expected=q.setting(c,'state_study:'+key)
    require(r and expected,'Choose a completed ligand-state study.')
    path=q.folder(r)/'state.json'
    require(path.is_file() and path.resolve().is_relative_to(q.HOME.resolve()) and path.stat().st_size<4000000)
    raw=path.read_bytes()
    require(sha(raw)==expected,'Ligand-state study changed. Run it again.')
    return dict(report=verify(json.loads(raw)),id=key,sha256=expected)
