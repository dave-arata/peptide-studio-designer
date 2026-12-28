"""Scheduler contract for rigid-body docking of two protein chain groups."""
import hashlib
import json
import math
from pathlib import Path
import re
import uuid

TASK='partner_search'
TOOL='partner'
def specs():
    def field(key,label,help='',default='',kind='text',**kw):
        return dict(key=key,label=label,kind=kind,default=default,help=help,**kw)
    return [dict(id=TASK,title='Protein partner docking',resource='cpu',env='main',pausable=True,
        description='Dock two groups from a single coordinate model. Scores describe contact geometry. A pause restarts the same seeded search.',
        fields=[
            field('peptide','Protein complex','Open a multichain PDB.',kind='peptide',options=[],allowPdb=True,models=True),
            field('kind','Partners','Choose the model type.','antibody','choice',options=['antibody','peptide','protein']),
            field('fixed','Fixed chains','Separate IDs with commas. Use - for a blank chain.'),
            field('mobile','Moving chains','Use one matching chain for C2 or two for C3. Other modes move the group together.'),
            field('mode','Search','Global samples all directions. C2 and C3 rotate exact copies of one fixed chain. Guided requires both site lists. Recovery perturbs a reference.','local','choice',options=['local','guided','recovery','global','c2','c3']),
            field('mask','Fixed surface mask','With antibody partners, cdr limits contact rewards to verified CDR positions entered in Fixed sites. Steric penalties remain active.','none','choice',options=['none','cdr']),
            field('fixedSites','Fixed sites','Chain:position IDs separated by commas.',optional=True),
            field('mobileSites','Moving sites','Both lists are required in guided mode.',optional=True),
            field('restraints','Distance limits','One pair per comma, for example H:100 Y:24 6. Upper bound in Å.',optional=True),
            field('samples','Samples','Number of starting orientations.',128,'int',min=16,max=4096),
            field('modes','Keep poses','Maximum number of distinct poses.',5,'int',min=1,max=20),
            field('seed','Random seed','Repeat a search with the same settings.',123,'int',min=1,max=2147483647)])]


def settings(p):
    opts={k:p[k] for k in ('kind','mode','samples','modes','seed')}
    if p.get('mask','none')!='none':
        opts['mask']=p['mask']
    for key in ('fixed','mobile','fixedSites','mobileSites'):
        opts[key]=['' if s=='-' else s for s in re.split(r'[,\s]+',p[key].strip()) if s]
    opts['restraints']=[]
    for item in p['restraints'].split(','):
        if not item.strip():
            continue
        parts=item.split()
        if len(parts)!=3:
            raise ValueError('Each restraint needs a fixed site, a moving site and a distance in Å.')
        distance=float(parts[2])
        if not math.isfinite(distance):
            raise ValueError('Enter a finite distance.')
        opts['restraints'].append(dict(fixed=parts[0],mobile=parts[1],distance=distance))
    return opts


def validate(kind,p):
    import studio_partner
    if kind!=TASK or Path(p['peptide']).stat().st_size>12000000:
        raise ValueError('Choose a PDB smaller than 12 MB.')
    studio_partner.validate(settings(p),Path(p['peptide']).read_bytes().decode())


def run(kind,p,out):
    import studio_partner
    out=Path(out)
    raw=Path(p['peptide']).read_bytes()
    s=settings(p)
    def progress(done,total,message):
        print(f'PROGRESS {int(100*done/max(1,total))} {message}',flush=True)
    result=studio_partner.run(raw.decode(),s,progress,lambda:(out/'pause.request').exists())
    if result is None:
        (out/'paused').write_text('Paused. Resume repeats the seeded search.')
        return
    result.update(settings=s,digest=hashlib.sha256(raw).hexdigest(),version=1)
    temp=out/'design-result.tmp'
    temp.write_text(json.dumps(result,allow_nan=False),encoding='utf8')
    temp.replace(out/'design-result.json')
    progress(1,1,'Partner docking complete')


def _transform(pose):
    def vector(v):
        return isinstance(v,list) and len(v)==3 and all(type(x) in (int,float) and math.isfinite(x) for x in v)
    if not isinstance(pose,dict):
        raise ValueError('Incomplete partner pose.')
    r,t=pose.get('rotation'),pose.get('translation')
    if not isinstance(r,list) or len(r)!=3 or not all(map(vector,r)) or not vector(t):
        raise ValueError('Invalid pose transform.')
    if any(abs(sum(a*b for a,b in zip(r[i],r[j]))-int(i==j))>1e-5 for i in range(3) for j in range(3)):
        raise ValueError('Pose transform changed the molecular geometry.')
    if sum(r[0][i]*(r[1][(i+1)%3]*r[2][(i+2)%3]-r[2][(i+1)%3]*r[1][(i+2)%3]) for i in range(3))<0.99999:
        raise ValueError('Reflected poses are invalid.')
    return r,t


def _mapping(pose,settings,initial=False):
    r,t=_transform(pose)
    if type(pose.get('score')) not in (int,float) or not math.isfinite(pose['score']):
        raise ValueError('Invalid partner pose score.')
    order={'c2':2,'c3':3}.get(settings['mode'])
    if not order or initial:
        if 'transforms' in pose or 'symmetry' in pose:
            raise ValueError('Unexpected cyclic transformation.')
        return
    images=pose.get('transforms',[])
    symmetry=pose.get('symmetry',{})
    if (not isinstance(images,list) or len(images)!=order-1 or not isinstance(symmetry,dict)
            or symmetry.get('order')!=order):
        raise ValueError('Missing symmetry image.')
    axis,origin=symmetry.get('axis'),symmetry.get('origin')
    if any(not isinstance(v,list) or len(v)!=3 or
           any(type(x) not in (int,float) or not math.isfinite(x) for x in v) for v in (axis,origin)):
        raise ValueError('Invalid axis line.')
    if abs(math.hypot(*axis)-1)>1e-6:
        raise ValueError('Invalid unit axis.')
    # Reconstruct each expected image using Rodrigues rotation. A rigid
    # transform alone need not close a cyclic assembly or share one axis.
    x,y,z=axis
    cross=[[0,-z,y],[z,0,-x],[-y,x,0]]
    for n,(chain,image) in enumerate(zip(settings['mobile'],images),1):
        rotation,shift=_transform(image)
        if image.get('chain')!=chain or (n==1 and (rotation!=r or shift!=t)):
            raise ValueError('Missing or mismatched symmetry image.')
        angle=math.tau*n/order
        c,s=math.cos(angle),math.sin(angle)
        for i in range(3):
            for j in range(3):
                expected=c*(i==j)+(1-c)*axis[i]*axis[j]+s*cross[i][j]
                if abs(rotation[i][j]-expected)>1e-6:
                    raise ValueError('Invalid cyclic rotation.')
            if abs(shift[i]-origin[i]+sum(a*b for a,b in zip(rotation[i],origin)))>1e-6:
                raise ValueError('Cyclic copies do not share an axis.')


def _clusters(record,s):
    poses,trials,info=record['poses'],record.get('trials'),record.get('clustering')
    samples=s['samples']
    cutoff=2. if s['mode'] in ('global','c2','c3') else 1.
    if (not isinstance(trials,list) or len(trials)!=samples or not isinstance(info,dict)
            or info.get('sampled')!=samples or info.get('cutoff')!=cutoff or record.get('samples')!=samples):
        raise ValueError('Incomplete partner cluster ledger.')
    groups=[[] for _ in range(len(poses)+1)]
    refined=0
    for i,item in enumerate(trials,1):
        _mapping(item,s)
        rank=item.get('rank')
        if (item.get('id')!=i or type(rank) is not int or not 0<=rank<=len(poses)
                or type(item.get('refined')) is not bool):
            raise ValueError('Invalid trial lineage.')
        if rank and (type(item.get('rmsdToRepresentative')) not in (int,float)
                     or not 0<=item['rmsdToRepresentative']<cutoff):
            raise ValueError('Invalid cluster distance.')
        groups[rank].append(i)
        refined+=item['refined']
    if (groups[0]!=info.get('unassigned') or info.get('assigned')!=samples-len(groups[0])
            or record.get('refined')!=refined):
        raise ValueError('Unaccounted partner samples.')
    for rank,pose in enumerate(poses,1):
        members=pose.get('members')
        if (pose.get('rank')!=rank or not isinstance(members,list) or not members
                or any(type(k) is not int for k in members) or sorted(members)!=groups[rank]
                or pose.get('representative')!=members[0] or pose.get('population')!=len(members)):
            raise ValueError('Invalid cluster population or missing representative.')
        first=trials[members[0]-1]
        if (first['rmsdToRepresentative']!=0 or
                any(pose.get(k)!=first.get(k) for k in ('score','rotation','translation','transforms','symmetry'))
                or any(trials[k-1]['score']>pose['score'] for k in members)):
            raise ValueError('Invalid cluster representative.')
        distances=pose.get('restraints')
        if not isinstance(distances,list) or len(distances)!=len(s.get('restraints',[])):
            raise ValueError('Missing distance limits.')
        for check,rule in zip(distances,s.get('restraints',[])):
            if (not isinstance(check,dict) or any(check.get(k)!=rule[k] for k in ('fixed','mobile'))
                    or check.get('limit')!=rule['distance'] or type(check.get('distance')) not in (float,int)
                    or not 0<=check['distance']<math.inf or check.get('violated') is not (check['distance']>rule['distance'])):
                raise ValueError('Inconsistent distance limit.')
        if pose.get('violations')!=sum(check['violated'] for check in distances):
            raise ValueError('Inconsistent violation count.')


def verify(raw,data):
    record=json.loads(raw)
    if record.get('version')!=1 or record.get('digest')!=data['digest'] or record.get('settings')!=data['settings']:
        raise ValueError('Partner docking result belongs to a different request.')
    poses=record['poses']
    if not 1<=len(poses)<=data['settings']['modes']:
        raise ValueError('The search returned no valid poses.')
    s=data['settings']
    _mapping(record.get('start'),s,initial=True)
    for pose in poses:
        _mapping(pose,s)
    # Older local, guided and perturbation artifacts remain readable.
    if ('clustering' in record or 'trials' in record or s['mode'] in ('global','c2','c3')
            or s.get('mask')=='cdr'):
        _clusters(record,s)
    return record


def summary(row):
    return dict(id=row['id'],state=row['state'],message=row['message'],settings=json.loads(row['settings']))


def request(q,req):
    import studio_panel
    import studio_link as link
    import studio_pdb
    from studio_topology import encoded,sha
    if (not isinstance(req.get('pdb'),str) or not 0<len(req['pdb'])<=12000000 or
        not isinstance(req.get('lineage'),str) or not link.HEX.fullmatch(req['lineage']) or
        type(req.get('revision'))!=int or not 0<=req['revision']<=5000):
        raise ValueError('Invalid project snapshot.')
    raw=req['pdb'].encode()
    digest=sha(raw)
    identity=sha(encoded([digest,req['lineage']]))
    binding=dict(identity=identity,digest=digest,revision=req['revision'])
    if req['action']=='list':
        with q.db() as c:
            rows=c.execute(link.JOIN+'WHERE d.identity=? AND d.digest=? AND d.revision=? AND d.tool=? ORDER BY j.created DESC LIMIT 100',
                           (identity,digest,req['revision'],TOOL)).fetchall()
            return dict(jobs=[summary(row) for row in rows],devices=[
                dict(id=d['id'],name=d['name'],available=d['available']) for d in studio_panel.sources(q,c) if TASK in d['kinds']])
    if req['action']=='result':
        with q.db() as c:
            row=link.one(c,req.get('job'))
        if not row or row['tool']!=TOOL or row['state']!='Complete' or any(row[k]!=v for k,v in binding.items()):
            raise ValueError('Choose a completed search on the original revision.')
        link.check(row,json.loads(row['params']))
        data=link.snapshot(q,row)
        result=verify(link.artifact(row,q.folder(row)),data)
        if result['settings']!=json.loads(row['settings']):
            raise ValueError('The stored settings changed.')
        return dict(summary(row),result=result)
    if req['action']!='submit':
        raise ValueError('Unknown docking action.')
    fields={f['key'] for f in specs()[0]['fields']}-{'peptide'}
    if not isinstance(req.get('settings'),dict) or set(req['settings']) not in (fields,fields-{'mask'}):
        raise ValueError('Review all docking fields.')
    title=str(req.get('title') or 'Structure')[:40]
    params=q.validate(q.catalog()[TASK],dict(req['settings'],peptide=studio_pdb.store(raw,title)))
    s=settings(params)
    key=link.signature(binding,TOOL,s)
    data=dict(format='designer-partner',version=1,key=key,kind=TOOL,settings=s,**binding)
    folder=q.HOME/'designer-inputs'/key
    folder.mkdir(parents=True,exist_ok=True)
    path=folder/'manifest.json'
    payload=encoded(data)
    if not path.exists():
        tmp=folder/(uuid.uuid4().hex+'.tmp')
        tmp.write_bytes(payload)
        tmp.replace(path)
    if path.read_bytes()!=payload:
        raise ValueError('The saved partner docking snapshot changed.')
    name=f"Designer · {title} · r{req['revision']} · {s['kind']} · {s['mode']}"
    result=q.submit(dict(kind=TASK,name=name,hold=True,target=req.get('target','local'),params=params),
                    designer=dict(data,snapshot=sha(payload)))
    with q.db() as c:
        return link.submission(req,summary(link.one(c,result['id'])),result)
