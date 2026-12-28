"""Production-only ensemble measurements on mapped Designer protein atoms.

No GPU, topology inference or user-provided paths. A registered CPU task can
also run on an SSH worker with a bounded input manifest and trajectory blocks.
"""
import csv
import hashlib
import json
from pathlib import Path
import re

from studio_topology import atoms, encoded, sha

TASK='analysis_replicas'
VERSION=1
RESULT='design-result.json'
MAX_ROWS=70000


def specs():
    def text(key,label,default,help,optional=False):
        return dict(key=key,label=label,kind='text',default=default,help=help,optional=optional)
    def integer(key,label,default,low,high,help):
        return dict(key=key,label=label,kind='int',default=default,min=low,max=high,help=help)
    return [dict(id=TASK,title='Replica comparison',resource='cpu',env='main',
        description='Compare Cα fluctuations and contact occupancy across completed Designer dynamics replicas. Use playback for saved selections.',
        fields=[
            text('parent','Completed Designer dynamics','', 'Choose the source simulation. Analysis uses the matched protein heavy atoms.'),
            text('runs','Replicas','all','All or comma-separated replica numbers.'),
            text('region','Measure residues','all','All except partners, or chain:position entries such as A:12,B:17A. Use :5 for a blank chain.'),
            text('partner','Contact partners','','Optional chain:position list. Occupancy counts contact with any of these sites.',True),
            text('fit','Align on','all','All mapped Cα atoms or at least three non-collinear chain:position entries.'),
            dict(key='cutoff',label='Contact cutoff (Å)',kind='float',default=4,min=1,max=12,
                 help='Minimum heavy-atom distance, inclusive. Coordinates as saved, without periodic imaging.'),
            integer('skip','Discard first (ps)',0,0,999999,'Time from start of production. Equilibration is always excluded.'),
            integer('end','Through (ps)',0,0,1000000,'Time from start of production, inclusive. Zero uses the entire run.'),
            integer('every','Every Nth frame',1,1,1000000,'Keep the first eligible frame, then every Nth saved frame.'),
            integer('blocks','Time blocks',2,2,10,'At least two selected frames per block. Short blocks have poor precision.'),
            integer('clusters','Conformation clusters',0,0,12,'Group aligned Cα coordinates and locate representative frames. Zero skips clustering.')])]


def populate(result,q):
    """Provide readable job choices without putting project names into task definitions."""
    form=next((f for f in result['types'] if f['id']==TASK),None)
    if form is None:
        return
    import studio_link as link
    with q.db() as c:
        jobs=c.execute(link.JOIN+"WHERE d.tool='dynamics' AND j.state='Complete' ORDER BY j.created DESC").fetchall()
    choices={r['id']:r['name']+' ['+r['id']+']' for r in jobs}
    field=form['fields'][0]
    field.update(kind='choice',options=list(choices.values()),help='Run Designer dynamics first. Use Analyze in playback to select sites by name.')
    saved=result.get('saved')
    if saved and saved['kind']==TASK:
        p=saved['params']
        p['parent']=choices.get(p.get('parent'),'')


def schedule(meta,p):
    stride=meta['stride']
    end=p['end'] or meta['production']
    if not 0<=p['skip']<end<=meta['production']:
        raise ValueError('Select a production interval within the saved trajectory.')
    times=range((p['skip']//stride+1)*stride,end+1,stride*p['every'])
    if len(times)<2*p['blocks']:
        raise ValueError(f'Only {len(times)} sampled frames. Use at least two per block. Reduce stride or blocks, or run longer.')
    if p['runs']=='all':
        runs=meta['replicas']
    else:
        if not re.fullmatch(r'[1-9][0-9]*(,[1-9][0-9]*){0,31}',p['runs']):
            raise ValueError('Choose all replicas or a comma-separated list of replica numbers.')
        runs=sorted(map(int,p['runs'].split(',')))
    if len(set(runs))!=len(runs) or not set(runs)<=set(meta['replicas']):
        raise ValueError('Select unique replicas from this dynamics job.')
    return times,runs


def masks(lines,p):
    table={}
    for i,(key,_) in enumerate(atoms('\n'.join(lines))):
        chain,n,icode,res,name,element=key
        site=f'{chain}:{n}{icode}'
        row=table.setdefault(site,dict(site=site,residue=res,indices=[],ca=None))
        if row['residue']!=res or element in ('H','D','T'):
            raise ValueError('Ambiguous protein atom map.')
        if (name,element)==('CA','C'):
            if row['ca'] is not None:
                raise ValueError('Ambiguous Cα site '+site)
            row['ca']=i
        row['indices'].append(i)
    def resolve(field):
        raw=p[field]
        if raw=='all' and field!='partner':
            return list(table)
        ids=[s.strip() for s in raw.split(',')]
        for site in ids:
            if site not in table:
                raise ValueError('No matched protein site for '+site[:60]+'. Use chain:position including any insertion code.')
        if len(set(ids))!=len(ids):
            raise ValueError('Duplicate residue in '+field+'.')
        return ids
    partner=resolve('partner') if p['partner'] else []
    fit=resolve('fit')
    region=resolve('region')
    exclude=set(partner)
    if p['region']=='all':
        region=[s for s in region if s not in exclude]
    if not region or exclude.intersection(region):
        raise ValueError('Choose nonempty measured sites separate from contact partners.')
    if len(fit)<3 or any(table[s]['ca'] is None for s in set(region+fit)):
        raise ValueError('Each measured residue needs a Cα. Select at least three Cα sites for alignment.')
    groups={}
    for row in table.values():
        if row['ca'] is not None:
            groups.setdefault(row['site'].split(':')[0],[]).append(row['ca'])
    return dict(rows=[table[s] for s in region],fit=[table[s]['ca'] for s in fit],
                fitSites=fit,partnerSites=partner,groups=list(groups.values()),
                partner=[i for s in partner for i in table[s]['indices']])


def plan(q,p):
    import studio_playback as play
    meta,lines,xyz,_,ids,out,hashes,info=play._read_record(q,p['parent'])
    times,runs=schedule(meta,p)
    selection=masks(lines,p)
    if p.get('clusters',0)>len(times)*len(runs):
        raise ValueError('Choose no more clusters than sampled frames.')
    if len(selection['rows'])*len(runs)*(p['blocks']+1)>MAX_ROWS:
        raise ValueError('Reduce the measured region, replica count or block count for this comparison.')
    return dict(version=VERSION,params=p,reference=xyz,ids=ids,eq=meta['eq'],step=meta['step'],
                stride=meta['stride'],nprotein=info['nprotein'],runs=runs,token=meta['token'],
                digest=meta['digest'],system=hashes['system.xml'],revision=meta['revision'],
                times=[times.start,times.stop,times.step],**selection),out


def validate(task,p):
    import studio_queue as q
    parent=re.fullmatch(r'(?:.* \[([0-9a-f]{32})\]|([0-9a-f]{32}))',p['parent'])
    if not parent:
        raise ValueError('Choose a completed Designer dynamics job.')
    p['parent']=parent[1] or parent[2]
    if not p.get('clusters'):
        p.pop('clusters',None)  # Preserve the signatures of held 0.6 tasks.
    plan(q,p)


def chunks(data):
    """Only touch checkpoint intervals containing requested production samples."""
    step=data['step']
    for rep in data['runs']:
        prior=None
        for i,t in enumerate(range(*data['times'])):
            end=data['eq']+((t-1)//step+1)*step
            if end!=prior:
                prior=end
                yield rep,end,f'runs/PDB_{rep}/part_{end:07d}.npz'


def worker_payload(worker):
    root=Path(__file__).resolve().parent
    files={name:root/name for name in ('studio_topology.py','studio_ensemble.py','studio_playback.py','studio_statistics.py')}
    files['worker.py']=worker
    return dict(kind=TASK,params={'staged':True},prepare=False),files


def remote_files(q,p,out):
    data,root=plan(q,p)
    files={}
    if sum(1 for _ in chunks(data))>20000:
        raise ValueError('More than 20,000 files for SSH. Choose local CPU or a smaller time window.')
    for _,_,rel in chunks(data):
        path=(root/rel).resolve(strict=True)
        if not path.is_relative_to(root.resolve()):
            raise ValueError('Invalid trajectory path.')
        files[rel]=path
    # Include a checksum for every staged block. The remote engine checks it
    # against the same bytes that it actually decodes.
    data['hashes']={}
    for rel,path in files.items():
        with path.open('rb') as stream:
            data['hashes'][rel]=hashlib.file_digest(stream,'sha256').hexdigest()
    manifest=out/'analysis-input.json'
    manifest.write_bytes(encoded(data))
    return {**files,'analysis-input.json':manifest}


def _contact_counter(data):
    """Any mapped heavy atom at or below the cutoff, counted once per residue per frame."""
    import numpy as np
    if not data['partner']:
        return None
    rows=data['rows']
    lengths=[len(row['indices']) for row in rows]
    starts=np.cumsum([0]+lengths[:-1])
    indices=np.array([i for row in rows for i in row['indices']])
    partner=np.asarray(data['partner'])
    cutoff=data['params']['cutoff']
    # Most single-site comparisons have very few partners. Larger selections
    # use a tree when available. The portable fallback bounds pairwise memory.
    tree=None
    if len(partner)>20:
        try:
            from scipy.spatial import cKDTree as tree
        except ImportError:
            pass
    def count(x):
        a,b=x[indices],x[partner]
        if tree is not None:
            hit=tree(b).query(a,k=1)[0]<=cutoff
        else:
            hit=np.zeros(len(a),dtype=bool)
            near=np.flatnonzero(((a>=b.min(0)-cutoff)&(a<=b.max(0)+cutoff)).all(1))
            for k in range(0,len(near),512):
                j=near[k:k+512]
                for m in range(0,len(b),512):
                    dif=a[j,None,:]-b[None,m:m+512,:]
                    hit[j]|=(np.einsum('ijk,ijk->ij',dif,dif)<=cutoff**2).any(1)
        return np.logical_or.reduceat(hit,starts)
    return count


class Moments:
    """Welford sums around each Cα's own time mean, after a common fit."""
    def __init__(self,size,contacts):
        import numpy as np
        self.mean=np.zeros((size,3))
        self.m2=np.zeros(size)
        self.n=0
        self.hits=np.zeros(size,dtype=int) if contacts else None

    def add(self,x,contacts):
        import numpy as np
        self.n+=1
        delta=x-self.mean
        self.mean+=delta/self.n
        self.m2+=np.einsum('ij,ij->i',delta,x-self.mean)
        if self.hits is not None:
            self.hits+=contacts

    def metrics(self,start,end):
        import numpy as np
        return dict(first=start,last=end,count=self.n,rmsf=np.sqrt(np.maximum(0,self.m2/self.n)).tolist(),
                    hits=None if self.hits is None else self.hits.tolist())


def calculate(data,root,progress=print):
    import numpy as np
    from studio_statistics import Samples
    from studio_playback import _fit,_part
    times=range(*data['times'])
    ref=np.array(data['reference'],dtype=float)
    fit=np.array(data['fit'],dtype=int)
    _fit(ref,ref,fit)
    ca=np.asarray([row['ca'] for row in data['rows']])
    ids=np.asarray(data['ids'])
    step,stride=data['step'],data['stride']
    contact=_contact_counter(data)
    size=len(ca)
    n=len(times)
    blocks=data['params']['blocks']
    replicas=[]
    samples=Samples(data)
    stamp=hashlib.sha256()
    processed=0
    total=n*len(data['runs'])
    pct=-1
    for rep in data['runs']:
        whole=Moments(size,contact)
        segments=[]
        stop=-1
        for i,t in enumerate(times):
            if i==stop+1:
                block=Moments(size,contact)
                first=t
                stop=(len(segments)+1)*n//blocks-1
            absolute=data['eq']+t
            if not i or absolute>end:
                end=((absolute-1)//step+1)*step
                rel=f'runs/PDB_{rep}/part_{end:07d}.npz'
                path=root/rel
                expected=np.arange(end-step+stride,end+1,stride)
                fingerprints=[]
                boxes=[]
                part=_part(path,data['system'],data['nprotein'],expected,fingerprints,boxes)
                digest=fingerprints[0]
                if 'hashes' in data and data['hashes'].get(rel)!=digest:
                    raise ValueError('Transferred trajectory checksum mismatch for '+rel)
                stamp.update(encoded([rel,digest]))
            xyz=part[-1-(end-absolute)//stride,ids].astype(np.float64)*10.
            if not np.isfinite(xyz).all() or np.abs(xyz).max()>1e6:
                raise ValueError('Unsupported coordinates.')
            # Use stored distances (independent of alignment) for contacts.
            flags=contact(xyz) if contact else None
            coords=_fit(xyz,ref,fit)[ca]
            samples.add(len(replicas),i,coords,flags,xyz,boxes[-1-(end-absolute)//stride] if boxes else None)
            whole.add(coords,flags)
            block.add(coords,flags)
            if i==stop:
                segments.append(block.metrics(first,t))
            processed+=1
            now=5+processed*90//total
            if now>pct:
                pct=now
                progress(f'PROGRESS {pct} Replica {rep} · {i+1}/{n} production frames')
        replicas.append(dict(replica=rep,blocks=segments,**whole.metrics(times[0],times[-1])))
    values=np.array([r['rmsf'] for r in replicas])
    occ=np.array([r['hits'] for r in replicas])*100./n if contact else None
    def stats(x):
        return None if x is None else dict(mean=x.mean(0).tolist(),
            sd=x.std(0,ddof=1).tolist() if len(x)>1 else None)
    warnings=['Adjacent frames are correlated. Block variation is descriptive and does not establish convergence.']
    if len(replicas)<3:
        warnings.append('One replica cannot estimate between-run variation.' if len(replicas)==1 else
                        'Only two replicas. The sample SD is uncertain.')
    if n//blocks<20:
        warnings.append('Fewer than 20 frames per block. Treat this as a sampling check only.')
    if contact:
        warnings.append('Contacts use recorded coordinates without periodic wrapping. Check for separated periodic images and bonded neighbors.')
    progress('PROGRESS 96 Estimating correlated sampling and grouping conformations')
    diagnostics=samples.report(ref[ca],warnings)
    return dict(version=VERSION,kind=TASK,params=data['params'],token=data['token'],digest=data['digest'],
                diagnostics=diagnostics,fitSites=data.get('fitSites'),partnerSites=data.get('partnerSites'),
                revision=data['revision'],trajectory=stamp.hexdigest(),fitCount=len(fit),stepPs=times.step,
                sites=[dict(site=r['site'],residue=r['residue']) for r in data['rows']],
                replicas=replicas,rmsf=stats(values),occupancy=stats(occ),warnings=warnings)


def write_result(out,result):
    """Store the full recipe once in JSON and a tidy, spreadsheet-safe table."""
    def text(value):
        return "'"+value if value.startswith(('=','+','-','@','\t','\r')) else value
    tmp=out/'replicas.csv.tmp'
    with tmp.open('w',newline='',encoding='utf-8') as f:
        writer=csv.writer(f)
        writer.writerow(['source_job','trajectory_sha256','site','residue','scope','replica','block',
                         'first_ps','last_ps','frames','rmsf_angstrom','rmsf_sd_angstrom',
                         'contact_frames','contact_pct','contact_sd_percentage_points','cutoff_angstrom',
                         'diagnostic_stride','displacement_ess','displacement_split_rhat','displacement_drift_A',
                         'contact_ess','contact_split_rhat','contact_drift_pp'])
        rs=result['replicas']
        occ=result['occupancy']
        diag=result['diagnostics']
        def metrics(i,run=None):
            cells=[diag['every']]
            for item in (diag['motion'],diag['contacts']):
                if not item:
                    cells.extend(['']*3)
                elif run is None:
                    cells.extend(['',item['rhat'][i],''])
                else:
                    cells.extend([item['ess'][run][i],'',item['drift'][run][i] if item['drift'] else ''])
            return cells
        for i,row in enumerate(result['sites']):
            prefix=[result['params']['parent'],result['trajectory'],text(row['site']),text(row['residue'])]
            cutoff=result['params']['cutoff'] if occ else ''
            def sd(stats):
                return stats['sd'][i] if stats and stats['sd'] is not None else ''
            writer.writerow(prefix+['mean','','',rs[0]['first'],rs[0]['last'],sum(r['count'] for r in rs),
                    result['rmsf']['mean'][i],sd(result['rmsf']),
                    sum(r['hits'][i] for r in rs) if occ else '',occ['mean'][i] if occ else '',sd(occ),cutoff]+metrics(i))
            for index,run in enumerate(rs):
                for j,part in enumerate([run,*run['blocks']]):
                    hits=part['hits'][i] if occ else ''
                    writer.writerow(prefix+['block' if j else 'replica',run['replica'],j or '',
                            part['first'],part['last'],part['count'],part['rmsf'][i],'',hits,
                            hits*100./part['count'] if occ else '','',cutoff]+(['']*7 if j else metrics(i,index)))
    tmp.replace(out/'replicas.csv')
    result['csvSha256']=sha((out/'replicas.csv').read_bytes())
    tmp=out/(RESULT+'.tmp')
    tmp.write_bytes(encoded(result))
    tmp.replace(out/RESULT)


def run(task,p,out):
    if task!=TASK:
        raise ValueError('Unexpected analysis task.')
    if p=={'staged':True}:
        root=Path(__file__).resolve().parent
        data=json.loads((root/'analysis-input.json').read_bytes())
        if data['version']!=VERSION or not data.get('hashes'):
            raise ValueError('Invalid analysis manifest.')
    else:
        import studio_queue as q
        data,root=plan(q,p)
    class Paused(Exception):
        pass
    def progress(line):
        print(line,flush=True)
        if (out/'pause.request').exists():
            raise Paused()
    try:
        result=calculate(data,root,progress)
        write_result(out,result)
        print('PROGRESS 100 Replica comparison saved',flush=True)
    except Paused:
        (out/'paused').touch()


def verify(raw,out,snapshot):
    result=json.loads(raw)
    if (result['version']!=VERSION or result['kind']!=TASK or result['params']!=snapshot['settings']
            or any(result[k]!=snapshot[k] for k in ('digest','token','revision'))
            or result['csvSha256']!=sha((out/'replicas.csv').read_bytes())):
        raise ValueError('The replica comparison differs from the submitted job or its exported table.')
    manifest=out/'analysis-input.json'
    if manifest.exists():
        data=json.loads(manifest.read_bytes())
        stamp=hashlib.sha256()
        for _,_,rel in chunks(data):
            stamp.update(encoded([rel,data['hashes'][rel]]))
        if result['trajectory']!=stamp.hexdigest():
            raise ValueError('The remote results do not match the transferred trajectory.')
    return result


def compatible(a,b):
    """Cross-job contrasts require identical sampling clocks and explicit site masks."""
    if a['params']['parent']==b['params']['parent']:
        raise ValueError('Choose two different dynamics jobs.')
    def sites(data):
        return {row['site'] for row in data['rows']}
    if sites(a)!=sites(b) or any(set(a[k])!=set(b[k]) for k in ('fitSites','partnerSites')):
        raise ValueError('The measurement, alignment or partner sites differ. Choose explicit shared sites.')
    if (range(*a['times'])!=range(*b['times']) or any(a['params'][k]!=b['params'][k]
            for k in ('cutoff','blocks'))):
        raise ValueError('Different production clocks or cutoffs. Choose a shared end time and frame interval.')


def variant(q,req):
    import studio_link as link
    other=req.get('other')
    if not isinstance(other,str) or not re.fullmatch('[0-9a-f]{32}',other):
        raise ValueError('Select a comparison dynamics job.')
    base=request(q,dict(req,action='result'))
    left,root=plan(q,base['params'])
    settings=dict(base['params'],parent=other)
    right,another=plan(q,settings)
    compatible(left,right)
    # Reuse measured times and site identities. Never pool unlike protocols.
    records=[json.loads((directory/'protocol.json').read_bytes()) for directory in (root,another)]
    protocols=[dict(record['parameters'],openmm=record.get('openmm')) for record in records]
    with q.db() as c:
        for protocol,parent in zip(protocols,(base['params']['parent'],other)):
            settings_on_disk=link.snapshot(q,link.one(c,parent))['settings']
            protocol['ph']=settings_on_disk['ph']
            protocol['chain']=settings_on_disk['chain']
    different=[k for k in ('temp','dt','pressure','salt','ph','cutoff','friction','barostat','chain',
                            'eq_ps','strong_ps','weak_ps','strong','weak','ewald','box','padding','openmm')
               if protocols[0].get(k)!=protocols[1].get(k)]
    if different:
        raise ValueError('Simulation settings differ ('+', '.join(different)+'). Select a matched protocol.')
    with q.db() as c:
        source=link.one(c,other)
        key=link.signature(source,'ensemble',dict(settings,measurements=2))
        row=link.find(c,key)
    data=dict(id=other,token=right['token'],receipt=req.get('receipt'))
    if not row or row['state'] in link.RETRY:
        if req['action']=='match':
            return dict(state='New',replicas=len(right['runs']))
        return request(q,dict(data,action='submit',settings=settings,target=req.get('target','local')))
    if row['state']!='Complete':
        return link.submission(req,link.details(q,row,False))
    result=request(q,dict(data,action='result',job=row['id']))
    return link.submission(req,dict(state='Complete',id=row['id'],result=result))


def request(q,req):
    """Dedicated playback bridge. Bind each comparison to its frozen dynamics parent."""
    import uuid
    import studio_link as link
    import studio_panel
    from studio_playback import _read_record
    parent=req['id']
    meta=_read_record(q,parent)[0]
    if req.get('token')!=meta['token']:
        raise ValueError('Reopen the current trajectory before analyzing it.')
    action=req.get('action','list')
    if action in ('match','pair'):
        return variant(q,req)
    with q.db() as c:
        source=link.one(c,parent)
        if action=='list':
            rows=c.execute(link.JOIN+"WHERE d.tool='ensemble' AND d.digest=? AND d.identity=? "
                           "AND d.revision=? ORDER BY j.created DESC",
                           tuple(source[k] for k in ('digest','identity','revision'))).fetchall()
            variants=c.execute(link.JOIN+"WHERE d.tool='dynamics' AND j.state='Complete' AND j.id<>? "
                               "ORDER BY j.created DESC",(parent,)).fetchall()
            return dict(variants=[dict(id=r['id'],name=r['name']) for r in variants],
                        jobs=[link.details(q,r,False) for r in rows if json.loads(r['settings'])['parent']==parent],
                        devices=[d for d in studio_panel.sources(q,c) if TASK in d['kinds']])
        if action=='result':
            row=link.one(c,req.get('job'))
            if (not row or row['tool']!='ensemble' or row['state']!='Complete'
                    or json.loads(row['settings'])['parent']!=parent
                    or any(row[k]!=source[k] for k in ('digest','identity','revision'))):
                raise ValueError('Choose a completed comparison for this dynamics task.')
            link.check(row,json.loads(row['params']))
            snapshot=link.snapshot(q,row)
            if snapshot['token']!=meta['token']:
                raise ValueError('The simulation associated with this comparison changed.')
            out=q.folder(row)
            return verify(link.artifact(row,out),out,snapshot)
    if action!='submit' or not isinstance(req.get('settings'),dict):
        raise ValueError('Expected replica comparison settings.')
    p=q.validate(q.catalog()[TASK],dict(req['settings'],parent=parent))
    key=link.signature(source,'ensemble',dict(p,measurements=2))
    info=dict(key=key,kind='ensemble',settings=p,token=meta['token'],
              **{k:source[k] for k in ('identity','digest','revision')})
    raw=encoded(dict(format='designer-ensemble',version=VERSION,**info))
    folder=q.HOME/'designer-inputs'/key
    folder.mkdir(parents=True,exist_ok=True)
    path=folder/'manifest.json'
    if path.exists():
        if path.read_bytes()!=raw:
            raise ValueError('The saved comparison input differs from this snapshot.')
    else:
        tmp=folder/(uuid.uuid4().hex+'.tmp')
        tmp.write_bytes(raw)
        tmp.replace(path)
    name=f"Replica comparison · {source['name'][:55]} · {key[:8]}"
    response=q.submit(dict(kind=TASK,name=name,hold=True,target=req.get('target','local'),params=p),
                      designer=dict(info,snapshot=sha(raw)))
    with q.db() as c:
        return link.submission(req,link.details(q,link.one(c,response['id']),False),response)
