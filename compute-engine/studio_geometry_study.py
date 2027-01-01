"""Paired ligand ranking. All poses locked before scoring."""
import gzip
import json
import math
from pathlib import Path
import studio_recovery as old
from studio_recovery import require, sha, encode, atomic

ROOT=Path(__file__).resolve().parent
STUDY=ROOT/'geometry-study'
KIND='analysis_geometry_study'
LABEL='Five independent ligand complexes'
PANEL='e5f9cf8e3927e7e90e1c809ff4d714f1ccc4c535e5e8ea5e0ef76128b41fac1d'
ARMS=('baseline','smooth','ensemble','vina','vinardo','consensus')
VINA=ROOT/'.dockenv/Scripts/vina.exe'


def specs():
    return [dict(id=KIND,title='Ligand geometry and ranking',resource='cpu',env='dock',pausable=False,
        description='Compare conformers, convergence, Vina, Vinardo and consensus ranking on five public complexes. Requires Vina 1.2.',
        fields=[dict(key='protocol',label='Study',kind='choice',default=LABEL,options=[LABEL],
        help='Local CPU. All planned seeds, including failures. No user data.')],presets=[])]


def protocol():
    raw=(STUDY/'panel.json').read_bytes().replace(b'\r\n',b'\n')
    require(sha(raw)==PANEL,'Validation manifest changed.')
    p=json.loads(raw)
    return p


def validate(kind,p):
    require(kind==KIND and p==dict(protocol=LABEL))
    require(VINA.is_file(),'Select a workspace with Vina 1.2 in .dockenv/Scripts.')
    protocol()


def material(p,answers=False):
    key='answers' if answers else 'inputs'
    name='references' if answers else 'inputs'
    raw=gzip.decompress((STUDY/(name+'.json.gz')).read_bytes())
    require(sha(raw)==p[key],'Unexpected study data.')
    data=json.loads(raw)
    require(set(data)=={c['code'] for c in p['cases']})
    return data


def independence(p,data):
    prior=old.plan()
    import studio_flex_validation as prev
    more,_=prev.protocol()
    earlier={**old.dataset(prior),**prev.material(more)}
    prior['cases']+=more['cases']
    seen={x for c in prior['cases'] for x in [c['code'],*c['inputs']]}
    groups={c['group'] for c in prior['cases']}
    def seq(row):
        return tuple(k for k,_ in old.trace(row['pdb'],'A'))
    chains=[seq(earlier[c['code']]) for c in prior['cases'] if c['track']=='ligand']
    identities={}
    for c in p['cases']:
        code=c['code']
        require(c['group'] and c['group'] not in groups and not seen.intersection([code,*c['inputs']]),'Reused scaffold or structure.')
        q=seq(data[code])
        best=max(len(old.alignment(q,k))/min(len(q),len(k)) for k in chains)
        require(best<.90,'Reused receptor.')
        identities[code]=round(best,5)
        groups.add(c['group'])
        seen.update([code,*c['inputs']])
        chains.append(q)
    return identities


def symmetry(mol):
    maps=mol.GetSubstructMatches(mol,uniquify=False,useChirality=True,maxMatches=4097)
    require(0<len(maps)<=4096,'Symmetry enumeration incomplete.')
    return sorted(set(maps))


def deviations(x,y,maps):
    import numpy as np
    a,b=np.asarray(x),np.asarray(y)
    require(a.shape==b.shape and a.ndim==2 and a.shape[1]==3 and np.isfinite(a).all() and np.isfinite(b).all())
    sq=np.sum((a-b[np.array(maps)])**2,axis=2).mean(1)
    return old.rms(a,b),math.sqrt(float(sq.min()))


def aligned_rms(x,y,maps):
    import numpy as np
    a,b=np.asarray(x),np.asarray(y)
    return min(old.rms(old.superpose(a,t)(a),t) for t in b[np.array(maps)])


def conformers(mol,seed):
    from rdkit import Chem
    from rdkit.Chem import AllChem as chem
    heavy=Chem.Mol(mol)
    heavy.RemoveAllConformers()
    maps=symmetry(heavy)
    m=Chem.AddHs(heavy)
    opts=chem.ETKDGv3()
    opts.randomSeed=seed
    opts.numThreads=1
    opts.clearConfs=True
    opts.enforceChirality=True
    ids=list(chem.EmbedMultipleConfs(m,numConfs=24,params=opts))
    require(ids and chem.MMFFHasAllMoleculeParams(m),'Cannot embed or parameterize the ligand.')
    fits=chem.MMFFOptimizeMoleculeConfs(m,numThreads=1,mmffVariant='MMFF94s',maxIters=1000)
    valid=sorted((energy,i) for i,(status,energy) in zip(ids,fits) if status==0 and math.isfinite(energy))
    require(valid,'No converged MMFF conformers.')
    bare=Chem.RemoveAllHs(m)
    selected=[]
    for energy,i in valid:
        delta=energy-valid[0][0]
        if delta>8:break
        xyz=bare.GetConformer(i).GetPositions()
        if all(aligned_rms(xyz,s['xyz'],maps)>.5 for s in selected):
            selected.append(dict(xyz=xyz.tolist(),penalty=round(delta,6),id=i))
        if len(selected)==5:break
    first=Chem.Mol(bare,confId=selected[0]['id'])
    first.GetConformer().SetId(0)
    require(first.GetNumConformers()==1 and first.GetNumAtoms()==mol.GetNumAtoms())
    stats=dict(requested=24,embedded=len(ids),converged=len(valid),selected=len(selected),
               strain=[c['penalty'] for c in selected],automorphisms=len(maps))
    return selected,first,stats


def diverse(candidates,maps):
    result=[]
    for item in sorted(candidates,key=lambda x:-x['score']):
        if all(deviations(item['xyz'],kept['xyz'],maps)[1]>2 for kept in result):
            result.append(item)
        if len(result)==10:break
    return result


def consensus(methods,maps):
    # Equal votes. Each method contributes its strongest rank/distance vote.
    groups={m:methods[m]['poses'] for m in ('ensemble','vina','vinardo')}
    require(all(groups.values()),'Missing input to consensus.')
    pool=[]
    for key,poses in groups.items():
        for pose in poses:
            total=0.
            for group in groups.values():
                total+=max(math.exp(-j/3-.5*(deviations(pose['xyz'],q['xyz'],maps)[1]/1.4)**2) for j,q in enumerate(group))
            pool.append(dict(pose,score=total,origin=key))
    return dict(poses=diverse(pool,maps),attempted=None,converged=None)


def rigid(source,seed):
    import numpy as np
    import studio_ligand_audit as legacy
    result=legacy.sample(source,seed,True)
    _,_,body,_,_=legacy.geometry(source)
    failed=sum(int(w.split()[0]) for w in result['warnings'])
    poses=[]
    for i in result['picks']:
        t=result['trials'][i-1]
        coords=body@np.asarray(t['rotation']).T+t['translation']
        poses.append(dict(id=i,xyz=coords.tolist(),score=t['score'],converged=None))
    return dict(poses=poses,attempted=32,converged=32-failed,warnings=result['warnings'])


def ensemble(source,seed,confs,maps):
    import studio_smooth_pose as smooth
    from collections import Counter
    poses=[]
    reasons=Counter()
    total=passed=0
    for c in confs:
        data=dict(source,ligand=dict(zip(sorted(source['ligand']),c['xyz'])))
        r=smooth.search(data,seed)
        total+=r['attempted']
        passed+=r['converged']
        reasons.update(r['reasons'])
        for t in r['poses']:
            poses.append(dict(t,conf=c['id'],score=t['score']-.25*c['penalty']))
    return dict(poses=diverse(poses,maps),attempted=total,converged=passed,reasons=dict(reasons))


def methods():
    return {name:sha((ROOT/name).read_bytes().replace(b'\r\n',b'\n')) for name in
        ('studio_ligand_audit.py','studio_flex_rank.py','studio_smooth_pose.py','studio_vina_compare.py')}


def predict(source,seed,folder):
    import studio_smooth_pose as smooth
    import studio_vina_compare as vina
    from rdkit import Chem
    import tempfile
    mol=Chem.MolFromMolBlock(source['mol'])
    maps=symmetry(mol)
    result={}
    stats=None
    confs=[]
    def attempt(key,f):
        try:
            item=f()
            require(1<=len(item['poses'])<=10)
            encode(item)
            result[key]=item
        except (ValueError,RuntimeError,ArithmeticError,TypeError,IndexError,KeyError,OSError) as e:
            result[key]=dict(failure=type(e).__name__+' in '+key,poses=[],attempted=None,converged=None)
            print('Method failed',key,str(e)[:190],flush=True)
    try:
        confs,initial,stats=conformers(mol,seed)
    except (ValueError,RuntimeError,ArithmeticError):
        stats=None
    with tempfile.TemporaryDirectory(dir=folder) as work:
        if stats:
            for m in ('vina','vinardo'):
                attempt(m,lambda:vina.search(source,seed,initial,VINA,work,scoring=m))
            attempt('ensemble',lambda:ensemble(source,seed,confs,maps))
        else:
            for m in ('vina','vinardo','ensemble'):
                result[m]=dict(failure='No initial conformer',poses=[],attempted=None,converged=None)
    attempt('smooth',lambda:smooth.search(source,seed))
    attempt('baseline',lambda:rigid(source,seed))
    attempt('consensus',lambda:consensus(result,maps))
    return dict(seed=seed,stats=stats,confs=confs,arms=result)


def save_predictions(source,code,seed,out):
    name=f'{code}-{seed}.json.gz'
    raw=encode(predict(source,seed,out))
    atomic(out/name,gzip.compress(raw,mtime=0))
    return name,sha(raw)


def search_all(p,data,out):
    from concurrent.futures import ProcessPoolExecutor, as_completed
    import multiprocessing as mp
    import os
    import rdkit, scipy, numpy
    tasks=[(c['code'],s) for c in p['cases'] for s in p['seeds']]
    manifest=dict(panel=PANEL,methods=methods(),similarities=independence(p,data),files={},
                  versions=dict(rdkit=rdkit.__version__,scipy=scipy.__version__,numpy=numpy.__version__))
    for key in ('OPENBLAS_NUM_THREADS','OMP_NUM_THREADS','MKL_NUM_THREADS'):
        os.environ[key]='1'
    with ProcessPoolExecutor(max_workers=min(3,os.cpu_count() or 1),mp_context=mp.get_context('spawn')) as pool:
        jobs=[pool.submit(save_predictions,data[c],c,s,out) for c,s in tasks]
        for job in as_completed(jobs):
            name,digest=job.result()
            manifest['files'][name]=digest
            print('PROGRESS',int(89*len(manifest['files'])/len(tasks)),name,'predictions sealed',flush=True)
    raw=encode(manifest)
    atomic(out/'predictions.json',raw)
    return sha(raw)


def evaluate(p,data,out,digest):
    raw=(out/'predictions.json').read_bytes()
    require(sha(raw)==digest,'Prediction manifest changed.')
    manifest=json.loads(raw)
    require(manifest['panel']==PANEL and manifest['methods']==methods())
    require(set(manifest['files'])=={f"{c['code']}-{s}.json.gz" for c in p['cases'] for s in p['seeds']})
    # All files are locked. Only now open the bound structures.
    import numpy as np
    from rdkit import Chem
    ref=material(p,True)
    rows=[]
    for c in p['cases']:
        code=c['code']
        src,target=data[code],ref[code]
        names=sorted(src['ligand'])
        require(names==sorted(target['ligand']))
        maps=symmetry(Chem.MolFromMolBlock(src['mol']))
        a,b=old.pairs(src['pdb'],target['pdb'],'A')
        truth=old.superpose(b,a)(np.array([target['ligand'][k] for k in names]))
        ideal=aligned_rms([src['ligand'][k] for k in names],truth,maps)
        attempts=[]
        for seed in p['seeds']:
            name=f'{code}-{seed}.json.gz'
            blob=gzip.decompress((out/name).read_bytes())
            require(sha(blob)==manifest['files'][name],'One or more pose files changed.')
            entry=json.loads(blob)
            require(entry['seed']==seed and set(entry['arms'])==set(ARMS))
            entry['idealFit']=round(ideal,6)
            fits=[aligned_rms(conf['xyz'],truth,maps) for conf in entry.pop('confs')]
            entry['ensembleFit']=round(min(fits),6) if fits else None
            for method,item in entry['arms'].items():
                item.setdefault('failure','')
                item.setdefault('reasons',{})
                item.setdefault('warnings',[])
                if method=='consensus':
                    item['warnings']=list(dict.fromkeys(w for key in ('ensemble','vina','vinardo') for w in entry['arms'][key].get('warnings',[])))
                for pose in item['poses']:
                    named,corrected=deviations(pose.pop('xyz'),truth,maps)
                    pose.update(named=round(named,6),symmetry=round(corrected,6))
            attempts.append(entry)
        rows.append(dict(**c,aligned=len(a),atoms=len(names),attempts=attempts))
    return dict(version=1,panel=PANEL,trialHash=digest,methods=manifest['methods'],versions=manifest['versions'],
                similarities=manifest['similarities'],rows=rows)


def verify(r):
    p=protocol()
    require(r['version']==1 and r['panel']==PANEL and r['methods']==methods() and len(r['trialHash'])==64)
    require(len(p['cases'])==len(r['rows']))
    for c,row in zip(p['cases'],r['rows']):
        require(all(row[k]==v for k,v in c.items()) and [a['seed'] for a in row['attempts']]==p['seeds'])
        for t in row['attempts']:
            require(set(t['arms'])==set(ARMS))
            s=t['stats']
            if s:
                require(0<s['selected']<=min(5,s['converged']) and s['converged']<=s['embedded']<=s['requested']==24)
                require(s['automorphisms']>=1 and len(s['strain'])==s['selected'] and t['ensembleFit']>=0)
            for method,a in t['arms'].items():
                if a['failure']:
                    require(not a['poses'])
                    continue
                require(1<=len(a['poses'])<=10)
                if method in ('baseline','smooth','ensemble'):
                    require(0<=a['converged']<=a['attempted']<=160)
                    if method!='baseline':
                        require(sum(a['reasons'].values())==a['attempted']-a['converged'])
                else:
                    require(a['attempted'] is None and a['converged'] is None)
                prev=math.inf
                for k in a['poses']:
                    require(math.isfinite(k['score']) and k['score']<=prev and 0<=k['symmetry']<=k['named']<math.inf)
                    prev=k['score']
    return r


def run(kind,params,out):
    validate(kind,params)
    out=Path(out)
    out.mkdir(exist_ok=True,parents=True)
    p=protocol()
    data=material(p)
    digest=search_all(p,data,out)
    print('PROGRESS 91 Measuring paired errors after locking all placements',flush=True)
    atomic(out/'geometry.json',encode(verify(evaluate(p,data,out,digest))))
    print('PROGRESS 100 Ligand study saved',flush=True)


def seal(q,key,out):
    raw=(Path(out)/'geometry.json').read_bytes()
    result=json.loads(raw)
    verify(result)
    require(result['trialHash']==sha((Path(out)/'predictions.json').read_bytes()))
    with q.db(True) as c:
        q.put(c,'geometry_study:'+key,sha(raw))


def reports(q,req):
    key=req.get('id')
    with q.db() as c:
        if not key:
            return dict(jobs=[dict(id=r['id'],name=r['name'],state=r['state'],target=r['assigned'] or r['target'],
                                   progress=r['pct'],message=r['message']) for r in c.execute(
                q.ROWS+' WHERE j.kind=? ORDER BY j.seq DESC LIMIT 60',(KIND,))])
        r=c.execute(q.ROWS+' WHERE j.id=? AND j.kind=? AND j.state=?',(key,KIND,'Complete')).fetchone()
        expected=q.setting(c,'geometry_study:'+key)
    require(r and expected,'Choose a completed, verified ranking study.')
    path=q.folder(r)/'geometry.json'
    require(path.is_file() and path.resolve().is_relative_to(q.HOME.resolve()) and path.stat().st_size<4000000)
    raw=path.read_bytes()
    require(sha(raw)==expected,'Docking report changed. Run the panel again.')
    report=json.loads(raw)
    verify(report)
    return dict(report=report,id=key,sha256=expected)
