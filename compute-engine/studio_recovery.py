"""Frozen CPU-only panel. Seal predictions before reading bound coordinates."""
from pathlib import Path
import math
import gzip
import hashlib
import json
from functools import lru_cache

KIND = 'analysis_blind_recovery'
ROOT = Path(__file__).resolve().parent/'recovery-study'
PANEL = 'f698c797618973be15ad8a2fb91a5da1fb6fbf3114cf5367dcb0934c73ba5587'
PROTOCOL = 'Frozen unbound panel'


def specs():
    return [dict(id=KIND, title='Blinded complex recovery', resource='cpu', env='main',
                 description='Reproduce the seven-complex panel from frozen unbound inputs. Local CPU only.',
                 fields=[dict(key='protocol', kind='choice', label='Protocol', default=PROTOCOL, options=[PROTOCOL],
                              help='Scores all planned seeds including failures. Reads no user projects.')], presets=[])]


def require(condition, message='The frozen recovery panel or report has changed.'):
    if not condition:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def encode(obj):
    return json.dumps(obj, allow_nan=False, separators=(',', ':'), sort_keys=True).encode()


def plan():
    data = (ROOT/'panel.json').read_bytes().replace(b'\r\n', b'\n')
    require(sha(data)==PANEL)
    return json.loads(data)


def dataset(p, answers=False):
    f,k = ('references','answers') if answers else ('inputs','inputs')
    data = gzip.decompress((ROOT/(f+'.json.gz')).read_bytes())
    require(sha(data)==p[k])
    values = json.loads(data)
    require(set(values)=={c['code'] for c in p['cases']})
    return values


def validate(kind,p):
    require(kind==KIND and p=={'protocol':PROTOCOL},'Choose the complete frozen recovery panel.')
    plan()
    require(all((ROOT/(k+'.json.gz')).is_file() for k in ['inputs','references']),
            'Restore the bundled recovery panel.')


def trace(pdb,chain):
    return tuple((l[17:20],tuple(float(l[i:i+8]) for i in (30,38,46)))
                 for l in pdb.splitlines() if l[21]==chain and l[12:16].strip()=='CA')


@lru_cache(maxsize=64)
def alignment(a,b):
    """Global sequence alignment with deterministic tie handling. Fit exact matches only."""
    old = [-2*i for i in range(len(b)+1)]
    steps = []
    for i,x in enumerate(a):
        new,row = [-2*(i+1)],bytearray()
        for j,y in enumerate(b):
            choices = (old[j]+(2 if x==y else -1),old[j+1]-2,new[j]-2)
            best = max(choices)
            new.append(best)
            row.append(choices.index(best))
        old = new
        steps.append(row)
    i,j,pairs = len(a),len(b),[]
    while i and j:
        k = steps[i-1][j-1]
        if k==0 and a[i-1]==b[j-1]:
            pairs.append((i-1,j-1))
        i -= k!=2
        j -= k!=1
    return tuple(reversed(pairs))


def split_check(p,data):
    cases = p['cases']
    require(len({c['code'] for c in cases})==len(cases))
    require({(c['track'],c['split']) for c in cases} ==
            {(a,b) for a in ['antibody','ligand'] for b in ['development','test']})
    checks = []
    for a in cases:
        for b in cases:
            if a['split']!='development' or b['split']!='test':
                continue
            require(not set([a['code'],*a['inputs']]) & set([b['code'],*b['inputs']]),'Source crosses split.')
            if a['track']!=b['track']:
                continue
            require(a['group']!=b['group'],'Family or scaffold crosses split.')
            for chain in ('HY' if a['track']=='antibody' else 'A'):
                def seq(c):
                    r = trace(data[c['code']]['pdb'],chain)
                    return tuple(x[0] for x in (r[:110] if chain=='H' else r))
                x,y = seq(a),seq(b)
                identity = len(alignment(x,y))/min(len(x),len(y))
                require(identity < (0.85 if chain=='H' else 0.9),'Related sequence crosses split.')
                checks.append(dict(development=a['code'],test=b['code'],chain=chain,identity=round(identity,5)))
    return checks


def rms(a,b):
    import numpy as np
    return float(np.sqrt(np.mean(np.sum((a-b)**2,axis=1))))


def superpose(a,b):
    import numpy as np
    x,y = a.mean(0), b.mean(0)
    u,_,v = np.linalg.svd((a-x).T @ (b-y))
    u[:,-1] *= np.sign(np.linalg.det(u@v))
    return lambda c: (c-x) @ (u@v)+y


def pairs(a,b,chain):
    import numpy as np
    x,y = trace(a,chain),trace(b,chain)
    ij = alignment(tuple(i[0] for i in x),tuple(j[0] for j in y))
    require(len(ij)>=0.75*max(len(x),len(y)) and len(ij)>20,'Insufficient matched Cα coverage.')
    return np.array([x[i][1] for i,j in ij]),np.array([y[j][1] for i,j in ij])


def metric(source,target):
    """Fit receptor only. Build a separate answer-informed transfer control."""
    import numpy as np
    ligand = 'ligand' in source
    matches = [pairs(source['pdb'],target['pdb'],c) for c in ('A' if ligand else 'LH')]
    fixed,bound = [np.concatenate(x) for x in zip(*matches)]
    if ligand:
        names = sorted(source['ligand'])
        require(set(names)==set(target['ligand']))
        a,b = [np.array([d['ligand'][k] for k in names]) for d in (source,target)]
    else:
        a,b = pairs(source['pdb'],target['pdb'],'Y')
    truth = superpose(bound,fixed)(b)
    transfer = rms(superpose(a,truth)(a),truth)
    def error(pose):
        return rms(a@np.array(pose['rotation']).T+pose['translation'],truth)
    return error,round(transfer,5),len(fixed),len(a)


def ligand_baseline(source,seed,n,keep):
    """Fixed geometric baseline in an apo-defined pocket. No reference pose."""
    import numpy as np
    from scipy.spatial import cKDTree
    from scipy.spatial.transform import Rotation
    records = source['pdb'].splitlines()
    xyz = np.array([[float(l[i:i+8]) for i in (30,38,46)] for l in records])
    anchors = [i for i,l in enumerate(records) if l[12:16].strip()=='CA' and int(l[22:26]) in source['anchors']]
    require(len(anchors)==len(source['anchors']),'Missing pocket landmarks.')
    ideal = np.array([source['ligand'][k] for k in sorted(source['ligand'])])
    origin = ideal.mean(0)
    rng = np.random.default_rng(seed)
    rotations = Rotation.random(n,random_state=rng).as_matrix()
    centers = xyz[anchors].mean(0)+rng.uniform(-5.,5.,(n,3))
    offsets = centers-rotations@origin
    moved = ideal@rotations.transpose(0,2,1)+offsets[:,None,:]
    distances = cKDTree(xyz).query(moved)[0]
    scores = (np.exp(-((distances-3.6)/0.8)**2)-4*np.maximum(0,2.8-distances)**2).sum(axis=1)
    poses,lost = [],[]
    for i in np.argsort(-scores,kind='stable').tolist():
        for pose in poses:
            if rms(moved[i],moved[pose['representative']-1])<=2:
                pose['members'].append(i+1)
                pose['population']+=1
                break
        else:
            if len(poses)<keep:
                poses.append(dict(representative=i+1,population=1,members=[i+1],score=float(scores[i]),
                                  rotation=rotations[i].tolist(),translation=offsets[i].tolist()))
            else:
                lost.append(i+1)
    return poses,sorted(lost)


def predict(source,seed,n,keep):
    if 'ligand' in source:
        return ligand_baseline(source,seed,n,keep)
    import studio_partner
    answer = studio_partner.run(source['pdb'],dict(kind='antibody',mode='global',fixed=['L','H'],mobile=['Y'],
                                                   seed=seed,samples=n,modes=keep))
    fields = ('representative','population','members','score','rotation','translation')
    return [{k:pose[k] for k in fields} for pose in answer['poses']],answer['clustering']['unassigned']


def atomic(path,data):
    temp = path.with_suffix('.partial')
    temp.write_bytes(data)
    temp.replace(path)


def freeze(p,data,out,progress):
    attempts = []
    checks = split_check(p,data)
    for case in p['cases']:
        key = case['code']
        for seed in p['seeds']:
            progress(len(attempts),key+' · '+str(seed))
            try:
                poses,lost = predict(data[key],seed,p['samples'][case['track']],p['keep'])
                require(len(poses)>0,'No placements returned.')
                reason = ''
            except Exception as exc:
                poses,lost,reason = [],[],type(exc).__name__+': '+str(exc)[:180]
            attempts.append(dict(code=key,seed=seed,poses=poses,unassigned=lost,reason=reason))
    raw = encode(dict(panelHash=PANEL,attempts=attempts,checks=checks))
    atomic(out/'predictions.json',raw)
    return sha(raw)


def summary(attempts,threshold):
    n=len(attempts)
    successful=[a for a in attempts if not a['reason']]
    hits=sum(a['poses'][0]['rmsd']<=threshold for a in successful)
    z=1.959963984540054
    x=hits/n
    center=(x+z*z/(2*n))/(1+z*z/n)
    margin=z*math.sqrt(x*(1-x)/n+z*z/(4*n*n))/(1+z*z/n)
    return dict(hits=hits,planned=n,failed=n-len(successful),
                interval=[round(max(0,center-margin),6),round(min(1,center+margin),6)],
                best=min((pose['rmsd'] for a in successful for pose in a['poses']),default=None))


def audit(p,rows):
    require(len(rows)==len(p['cases']))
    for c,r in zip(p['cases'],rows):
        require(all(r[k]==v for k,v in c.items()))
        require([a['seed'] for a in r['attempts']]==p['seeds'])
        require(r['transfer'] is None if r['reason'] else math.isfinite(r['transfer']) and r['transfer']>=0)
        for a in r['attempts']:
            if a['reason']:
                require(not a['poses'] and not a['unassigned'])
                continue
            require(not r['reason'] and 0<len(a['poses'])<=p['keep'])
            ids=a['unassigned'][:]
            last=math.inf
            for pose in a['poses']:
                require(pose['population']==len(pose['members']) and pose['representative'] in pose['members'])
                require(math.isfinite(pose['rmsd']) and pose['rmsd']>=0)
                require(math.isfinite(pose['score']) and pose['score']<=last+1e-7)
                last=pose['score']
                ids.extend(pose['members'])
            require(sorted(ids)==list(range(1,p['samples'][c['track']]+1)),'Missing or duplicate trial ID.')
        require(r['summary']==summary(r['attempts'],p['threshold']))


def reveal(p,data,out,expected):
    raw=(out/'predictions.json').read_bytes()
    require(sha(raw)==expected,'Prediction file changed before evaluation.')
    saved=json.loads(raw)
    require(saved['panelHash']==PANEL and saved['checks']==split_check(p,data))
    require([(a['code'],a['seed']) for a in saved['attempts']] ==
            [(c['code'],s) for c in p['cases'] for s in p['seeds']])
    targets=dataset(p,answers=True)
    rows=[]
    for c in p['cases']:
        key=c['code']
        reason=''
        try:
            score,transfer,fixed,mobile=metric(data[key],targets[key])
        except (ValueError,KeyError,ArithmeticError) as exc:
            reason='Reference alignment unavailable. '+str(exc)[:150]
            transfer,fixed,mobile=None,0,0
        attempts=[]
        for a in saved['attempts']:
            if a['code']!=key:
                continue
            why=reason or a['reason']
            poses=[]
            if not why:
                for pose in a['poses']:
                    poses.append(dict(pose,rmsd=round(score(pose),5)))
            attempts.append(dict(seed=a['seed'],reason=why,poses=poses,unassigned=[] if why else a['unassigned']))
        rows.append(dict(c,transfer=transfer,fixed=fixed,mobile=mobile,reason=reason,attempts=attempts,
                         summary=summary(attempts,p['threshold'])))
    audit(p,rows)
    return dict(version=1,panelHash=PANEL,predictionHash=expected,checks=saved['checks'],
                threshold=p['threshold'],seeds=p['seeds'],samples=p['samples'],rows=rows)


def run(kind,params,out):
    validate(kind,params)
    p=plan()
    data=dataset(p)
    out=Path(out)
    out.mkdir(exist_ok=True,parents=True)
    total=len(p['seeds'])*len(p['cases'])
    def progress(done,label):
        print(f'PROGRESS {1+int(92*done/total)} Blind search {done+1}/{total} · {label}',flush=True)
    digest=freeze(p,data,out,progress)
    print('PROGRESS 94 Predictions sealed. Comparing held-out coordinates.',flush=True)
    result=reveal(p,data,out,digest)
    atomic(out/'recovery.json',encode(result))
    print('PROGRESS 100 Saved all planned attempts and transfer controls.',flush=True)


def seal(q,key,out):
    raw=(Path(out)/'recovery.json').read_bytes()
    r=json.loads(raw)
    p=plan()
    require(r['panelHash']==PANEL and r['predictionHash']==sha((Path(out)/'predictions.json').read_bytes()))
    audit(p,r['rows'])
    with q.db(True) as c:
        q.put(c,'recovery:'+key,sha(raw))


def reports(q,req):
    key=req.get('id')
    with q.db() as c:
        if not key:
            return dict(jobs=[dict(id=r['id'],name=r['name'],state=r['state'],target=r['assigned'] or r['target'],
                                   progress=r['pct'],message=r['message']) for r in c.execute(
                q.ROWS+' WHERE j.kind=? ORDER BY j.seq DESC LIMIT 60',(KIND,))])
        r=c.execute(q.ROWS+' WHERE j.id=? AND j.kind=? AND j.state=?',(key,KIND,'Complete')).fetchone()
        expected=q.setting(c,'recovery:'+key)
    require(r and expected,'Choose a completed, verified recovery study.')
    out=q.folder(r)
    path=out/'recovery.json'
    require(path.is_file() and path.resolve().is_relative_to(q.HOME.resolve()) and path.stat().st_size<4000000)
    raw=path.read_bytes()
    require(sha(raw)==expected)
    report=json.loads(raw)
    require(report['panelHash']==PANEL)
    audit(plan(),report['rows'])
    return dict(report=report,id=key,sha256=expected)
