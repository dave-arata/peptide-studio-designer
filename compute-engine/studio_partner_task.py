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
            field('mobile','Moving chains','These chains move together.'),
            field('mode','Search','Local refines the input. Guided uses both site lists. Recovery perturbs a reference.','local','choice',options=['local','guided','recovery']),
            field('fixedSites','Fixed sites','Chain:position IDs separated by commas.',optional=True),
            field('mobileSites','Moving sites','Both lists are required in guided mode.',optional=True),
            field('restraints','Distance limits','One pair per comma, for example H:100 Y:24 6. Upper bound in Å.',optional=True),
            field('samples','Samples','Number of starting orientations.',128,'int',min=16,max=4096),
            field('modes','Keep poses','Maximum number of distinct poses.',5,'int',min=1,max=20),
            field('seed','Random seed','Repeat a search with the same settings.',123,'int',min=1,max=2147483647)])]


def settings(p):
    opts={k:p[k] for k in ('kind','mode','samples','modes','seed')}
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


def verify(raw,data):
    record=json.loads(raw)
    if record.get('version')!=1 or record.get('digest')!=data['digest'] or record.get('settings')!=data['settings']:
        raise ValueError('Partner docking result belongs to a different request.')
    poses=record['poses']
    if not 1<=len(poses)<=data['settings']['modes']:
        raise ValueError('The search returned no valid poses.')
    for pose in [record.get('start'),*poses]:
        if not isinstance(pose,dict) or not {'rotation','translation','score'}<=pose.keys():
            raise ValueError('Incomplete partner pose.')
        r,t=pose['rotation'],pose['translation']
        if (len(r)!=3 or any(len(a)!=3 for a in r) or len(t)!=3 or
                not all(math.isfinite(v) for v in [*t,*r[0],*r[1],*r[2],pose['score']])):
            raise ValueError('Invalid pose transform.')
        if any(abs(sum(a*b for a,b in zip(r[i],r[j]))-int(i==j))>1e-5 for i in range(3) for j in range(3)):
            raise ValueError('Pose transform changed the molecular geometry.')
        if sum(r[0][i]*(r[1][(i+1)%3]*r[2][(i+2)%3]-r[2][(i+1)%3]*r[1][(i+2)%3]) for i in range(3))<0.99999:
            raise ValueError('Reflected poses are invalid.')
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
    if not isinstance(req.get('settings'),dict) or set(req['settings'])!=fields:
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
