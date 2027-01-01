"""Version 2 of the local Designer bridge. No job is released by this module."""
import json
import math
import os
from pathlib import Path
import re
import uuid
from studio_topology import atoms, encoded, match_map, review, sha, verify_files
import studio_designer as design

KINDS={'loops':'analysis_loops','variants':'analysis_variants','surface':'analysis_surface','inspect':'inspect','prepare':'md_prepare','dynamics':'md_dynamics',
       'relax':'design_relax','numbering':'design_numbering','ensemble':'analysis_replicas','docking':'dock_vina','partner':'partner_search'}
RETRY=('Cancelled','Failed','Interrupted')
FIELDS={'loops':{'sites','attempts','keep','seed'},'variants':{'cutoff','variants'},'surface':{'probe','points'},'inspect':{'positions','radius'},'prepare':{'chain','ph'},
        'dynamics':{'chain','ph','review','platform','production_ns','eq_ps','temp','replicas','interval','seed'},
        'numbering':set(),'relax':{'ri'}}
JOIN='SELECT j.*,d.* FROM designer_links d JOIN jobs j ON d.id=j.id '
HEX=re.compile('[0-9a-f]{64}')


def install(c):
    c.execute("""CREATE TABLE IF NOT EXISTS designer_links(
        id TEXT PRIMARY KEY, request TEXT, revision INTEGER, digest TEXT, identity TEXT,
        tool TEXT, settings TEXT, frozen TEXT, snapshot TEXT, output TEXT)""")
    c.execute('CREATE INDEX IF NOT EXISTS designer_search ON designer_links(identity,revision,digest,request)')


def link(c, task, info, params):
    # Called in the same transaction as queue insertion.
    c.execute('INSERT INTO designer_links VALUES(?,?,?,?,?,?,?,?,?,?)',
              (task,info['key'],info['revision'],info['digest'],info['identity'],info['kind'],
               encoded(info['settings']).decode(),sha(encoded(params)),info['snapshot'],None))


def validate(req):
    pdb=req['pdb'].encode()
    if not 0<len(pdb)<=12_000_000 or req['digest']!=sha(pdb) or not HEX.fullmatch(req['identity']):
        raise ValueError('Invalid molecular snapshot.')
    if type(req['revision'])!=int or not 0<=req['revision']<=5000:
        raise ValueError('Invalid revision.')
    if 'taskId' in req and (req['action']!='status' or not isinstance(req['taskId'],str)
                            or not re.fullmatch('[0-9a-f]{32}',req['taskId'])):
        raise ValueError('Use a valid Scheduler task ID to look up a linked result.')
    if req['action']=='history':
        return
    k=req['kind']
    opts=req['settings']
    if (req['action'] not in ('submit','status') or k not in FIELDS or not isinstance(opts,dict)
            or (k!='loops' and set(opts)!=FIELDS[k] and not (k=='inspect' and set(opts)==FIELDS[k]|{'site'}))):
        raise ValueError('Unknown action or task parameters.')
    def number(field,lo,hi,integer=False):
        x=opts[field]
        if type(x) not in ((int,) if integer else (int,float)) or not math.isfinite(x) or not lo<=x<=hi:
            raise ValueError(f'Choose {field} between {lo} and {hi}.')
    if k=='loops':
        # The loop protocol validates both the original and multi-seed schemas.
        import studio_loops
        studio_loops.settings(opts)
    if k=='variants':
        import studio_variants
        studio_variants.settings(opts)
    if k=='surface':
        number('probe',0,3)
        number('points',96,4096,True)
    if k=='inspect':
        if 'site' in opts:
            import studio_structure
            studio_structure.site_key(opts['site'])
            if opts['positions']!='':
                raise ValueError('An exact site cannot also select residue numbers.')
        if opts['positions'] and not re.fullmatch(r'-?\d{1,4}(,-?\d{1,4}){0,31}',opts['positions']):
            raise ValueError('Enter up to 32 comma-separated residue numbers.')
        number('radius',1,10)
    if k in ('prepare','dynamics'):
        number('ph',2,12)
        if not re.fullmatch(r'[!-~]?|@ATP|@ADP',opts['chain']):
            raise ValueError('Choose a PDB chain, * for a protein complex, @ATP or @ADP for a nucleotide preset.')
    if k=='dynamics':
        for spec in [('temp',270,350),('production_ns',.002,1000),('replicas',1,32,True),
                     ('seed',1,2147400000,True),('interval',2,40,True),('eq_ps',0,5000,True)]:
            number(*spec)
        if (opts['platform'] not in ('CPU','CUDA') or opts['interval'] not in (2,4,10,20,40)
                or not HEX.fullmatch(opts['review'])):
            raise ValueError('Review the prepared topology and choose valid dynamics settings.')
    if k=='relax':
        number('ri',0,1999,True)


def storage(q,row):
    return q.HOME/'designer-inputs'/row['request']


def one(c,job):
    return c.execute(JOIN+'WHERE j.id=?',(job,)).fetchone()


def find(c,request):
    return c.execute(JOIN+'WHERE d.request=? ORDER BY j.created DESC LIMIT 1',(request,)).fetchone()


def signature(req,kind,settings):
    return sha(encoded([2,req['digest'],req['identity'],req['revision'],kind,settings]))


def check(row,params):
    if row['tool'] in ('loops','variants'):
        expected=encoded(dict(digest=row['digest'],settings=json.loads(row['settings'])))
        if Path(params['batch']).read_bytes()!=expected:
            raise ValueError('The frozen '+('loop plan' if row['tool']=='loops' else 'variant batch')+' has changed.')
    if (KINDS[row['tool']]!=row['kind'] or sha(encoded(params))!=row['frozen']
            or (row['tool']!='ensemble' and sha(Path(params['peptide']).read_bytes())!=row['digest'])):
        raise ValueError('The frozen structure or settings changed. The task cannot be used.')


def snapshot(q,row):
    raw=(storage(q,row)/'manifest.json').read_bytes()
    if sha(raw)!=row['snapshot']:
        raise ValueError('The original atom map has changed.')
    return json.loads(raw)


def preparation(q,req,opts):
    key=signature(req,'prepare',dict(chain=opts['chain'],ph=opts['ph']))
    with q.db() as c:
        row=find(c,key)
    if not row or row['state']!='Complete':
        raise ValueError('Complete protein preparation for this revision and pH first.')
    check(row,json.loads(row['params']))
    out=q.folder(row)
    data=json.loads(artifact(row,out))
    if (not data['topology']['ok'] or data['token']!=opts['review'] or
            data['inputs']!=verify_files(out,row['digest'])):
        raise ValueError('Prepared topology is unsupported or changed. Review the matching preparation.')
    return str(out)


def parameters(q,req,source):
    opts=req['settings']
    kind=req['kind']
    if kind in ('prepare','dynamics'):
        design.require_openmm(kind=='prepare')
    p=dict(peptide=str(source))
    if kind in ('loops','variants'):p['batch']=str(source.parent/'batch.json')
    if kind=='surface':p.update(opts)
    if kind=='inspect':
        p.update(chain='',**opts)
    if kind=='prepare':
        if opts['chain']=='*':
            import studio_topology
            studio_topology.validate_complex(req['pdb'])
        if opts['chain'] in ('@ATP','@ADP'):
            import studio_cofactor
            studio_cofactor.parse(req['pdb'],opts['chain'])
        p.update(platform='CPU',threads=1,**opts)
    if kind=='dynamics':
        import studio_dynamics
        p.update(source=studio_dynamics.SETUP,previous=preparation(q,req,opts),portable=True,
                 strong_ps=min(opts['eq_ps'],40),weak_ps=min(opts['eq_ps'],80),
                 **{k:v for k,v in opts.items() if k not in ('review','ph')})
    if kind in ('numbering','relax'):
        if kind=='relax':
            p['site']=design.sites(req['pdb'])[opts['ri']][1]
        data=design.inputs(KINDS[kind],p,source.read_bytes())
        if kind=='relax' and data['ri']!=opts['ri']:
            raise ValueError('The selected side chain cannot be mapped.')
        if kind=='numbering' and data['chains']!=req['chains']:
            raise ValueError('The observed chains cannot be mapped to the PDB. Check nonstandard sites.')
    return p


def filename(row):
    return {'prepare':'topology-review.json','dynamics':'protocol.json',
            'inspect':'report.txt'}.get(row['tool'],'design-result.json')


def artifact(row,out):
    path=out/filename(row)
    if not path.is_file() or row['output']!=sha(raw:=path.read_bytes()):
        raise ValueError('The saved result does not match the completed Scheduler task.')
    return raw


def verify_inspection(raw,digest,settings):
    lines=raw.decode().splitlines()
    if len(lines)<2 or lines[1]!='SHA256 '+digest:
        raise ValueError('Inspection result does not match the frozen structure.')
    if settings.get('site') and lines[3:5]!=['Exact site '+settings['site'],'Radius '+str(float(settings['radius']))+' Å']:
        raise ValueError('Inspection result does not match the exact residue and radius.')


def details(q,row,report=True):
    kind=row['tool']
    result=dict(id=row['id'],kind=kind,key=row['request'],settings=json.loads(row['settings']),
                revision=row['revision'],state=row['state'],progress=row['pct'],message=row['message'],
                report='',digest=row['digest'])
    if not report:
        return result
    check(row,json.loads(row['params']))
    if row['state']!='Complete':
        return result
    out=q.folder(row)
    raw=artifact(row,out)
    if kind=='loops':
        import studio_loops
        result['payload']=studio_loops.verify(raw,snapshot(q,row),Path(json.loads(row['params'])['peptide']).read_bytes())
        result['report']='Loop ensemble saved in '+str(out/'loops.csv')
    elif kind=='variants':
        import studio_variants
        result['payload']=studio_variants.verify(raw,snapshot(q,row))
        result['report']='Variant contacts saved in '+str(out/'variants.csv')
    elif kind=='surface':
        import studio_surface
        result['payload']=studio_surface.verify(raw,snapshot(q,row))
        result['report']='Residue areas saved in '+str(out/'surface.csv')
    elif kind=='inspect':
        verify_inspection(raw,row['digest'],result['settings'])
        result['report']=raw.decode()[:12000]
    elif kind=='ensemble':
        result['report']='Replica comparison saved in '+str(out/'replicas.csv')
    elif kind=='docking':
        result['report']='Docking results saved in '+str(out/'poses.sdf')
    elif kind in ('numbering','relax'):
        result['payload']=json.loads(raw)['payload']
    elif kind=='prepare':
        data=json.loads(raw)
        result['topology']=dict(data['topology'],token=data['token'])
        result['report']=data['topology']['summary']+'\nAtom mapping · '+str(out/filename(row))
    else:
        p=json.loads(raw)
        result['report']=f"{len(p['replicas'])} run(s) · {p['production_ps']/1000:g} ns each\nOutput · {out}"
    return result


def submission(req,result,receipt=None):
    """Only the submitting client can request a new-task receipt, never history."""
    if req.get('receipt') is True and req['action'] in ('submit','pair'):
        result['created']=bool(receipt and receipt.get('created') is True and receipt.get('id')==result['id'])
    return result


def _publish_input(path,blob):
    """Publish a complete frozen file once, even across concurrent submissions."""
    if not path.exists():
        tmp=path.with_name(uuid.uuid4().hex+'.tmp')
        try:
            tmp.write_bytes(blob)
            try:
                if os.name=='nt':
                    # On Windows rename refuses an existing destination. Never
                    # replace the winning file while a worker is reading it.
                    tmp.rename(path)
                else:
                    # POSIX rename would overwrite the other submitter.
                    os.link(tmp,path)
                return
            except OSError as exc:
                # Windows can report a sharing violation rather than EEXIST.
                if not path.exists():
                    raise ValueError('Cannot save the frozen Designer input. Check queue permissions and use a filesystem supporting atomic file creation.') from exc
        finally:
            tmp.unlink(missing_ok=True)
    if path.read_bytes()!=blob:
        raise ValueError('The saved Designer input differs from this snapshot.')


def execute(q,req):
    validate(req)
    with q.db() as c:
        if req['action']=='history':
            # Docking uses its own project history. Avoid copying every full MOL
            # block into the unrelated inspection, preparation and dynamics UI.
            rows=c.execute(JOIN+"WHERE d.identity=? AND d.revision=? AND d.digest=? AND d.tool NOT IN ('docking','partner') ORDER BY j.created DESC",
                           (req['identity'],req['revision'],req['digest'])).fetchall()
            return [details(q,r,False) for r in rows]
        kind,opts=req['kind'],req['settings']
        key=signature(req,kind,opts)
        if 'taskId' in req:
            # Never replace a portable reference with a newer retry of the same job.
            previous=one(c,req['taskId'])
            if (not previous or previous['request']!=key or previous['revision']!=req['revision']
                    or previous['digest']!=req['digest'] or previous['identity']!=req['identity']
                    or previous['tool']!=kind or previous['settings']!=encoded(opts).decode()):
                raise ValueError('Linked task is missing or belongs to another revision. Reconnect its original Scheduler queue and structure.')
        else:
            previous=find(c,key)
    if previous and (req['action']=='status' or previous['state'] not in RETRY):
        return submission(req,details(q,previous))
    if req['action']=='status':
        return dict(state='Not submitted',key=key,kind=kind,settings=opts,digest=req['digest'],revision=req['revision'])
    folder=q.HOME/'designer-inputs'/key
    folder.mkdir(parents=True,exist_ok=True)
    source=folder/'structure.pdb'
    # Compare the precise coordinates to the PDB-rounded copy before accepting it.
    if kind in ('prepare','dynamics','relax','numbering','variants','loops') or (kind=='inspect' and 'site' in opts):
        match_map(list(atoms(req['pdb'])),req['atoms'])
    manifest=encoded(dict(format='designer-task',version=2,units='angstrom',key=key,
                          **{k:req[k] for k in ('digest','identity','revision','kind','settings','atoms')}))
    inputs=[(source,req['pdb'].encode()),(folder/'manifest.json',manifest)]
    if kind in ('loops','variants'):
        inputs.append((folder/'batch.json',encoded(dict(digest=req['digest'],settings=opts))))
    for path,blob in inputs:
        _publish_input(path,blob)
    params=parameters(q,req,source)
    name=f"Designer · {req['title'][:40]} · r{req['revision']} · {kind} · {key[:8]}"
    response=q.submit(dict(kind=KINDS[kind],name=name,hold=True,target=req.get('target','local'),
                           fastest=req.get('fastest',False),params=params),
                      designer=dict(req,key=key,snapshot=sha(manifest)))
    with q.db() as c:
        return submission(req,details(q,one(c,response['id'])),response)


def before(q,job,params):
    with q.db() as c:
        row=one(c,job)
    if not row:
        return
    check(row,params)
    data=snapshot(q,row)
    if row['tool']=='partner':
        import studio_partner_task
        if studio_partner_task.settings(params)!=data['settings']:
            raise ValueError('Partner settings changed.')
    if row['tool']=='docking':
        import studio_ligand
        if studio_ligand.inputs(params)[0]!=data:
            raise ValueError('The submitted ligand belongs to another structure.')
    if row['tool']=='ensemble':
        from studio_ensemble import plan
        source,_=plan(q,params)
        if data['settings']!=params or any(data[k]!=source[k] for k in ('token','revision','digest')):
            raise ValueError('The original dynamics snapshot has changed.')
    if row['tool']=='dynamics' and preparation(q,data,data['settings'])!=params['previous']:
        raise ValueError('Wrong preparation directory.')
    return row


def after(q,row,params,out):
    if row is None or (out/'paused').exists():
        return
    check(row,params)
    data=snapshot(q,row)
    kind=row['tool']
    path=out/filename(row)
    if kind=='prepare':
        path.write_bytes(encoded(review(out,data,row['digest'],row['request'])))
    raw=path.read_bytes()
    if kind=='loops':
        import studio_loops
        studio_loops.verify(raw,data,Path(params['peptide']).read_bytes())
    if kind=='variants':
        import studio_variants
        studio_variants.verify(raw,data)
    if kind=='surface':
        import studio_surface
        studio_surface.verify(raw,data)
    if kind=='ensemble':
        import studio_ensemble
        studio_ensemble.verify(raw,out,data)
    if kind=='partner':
        import studio_partner_task
        studio_partner_task.verify(raw,data)
    if kind=='docking':
        import studio_ligand
        studio_ligand.verify(raw,out,data)
    if kind=='inspect':
        verify_inspection(raw,row['digest'],data['settings'])
    if kind in ('numbering','relax'):
        r=json.loads(raw)
        if (r['kind']!=row['kind'] or r['digest']!=row['digest'] or r['site']!=params.get('site')):
            raise ValueError('Wrong engine result.')
    if kind=='dynamics':
        p=json.loads(raw)
        if (p['pdb_sha256']!=row['digest'] or p['task']!=row['kind'] or
                any(p['parameters'][k]!=v for k,v in params.items())):
            raise ValueError('Dynamics protocol does not match the submitted settings.')
        if verify_files(out,row['digest'])['hashes']!=verify_files(Path(params['previous']),row['digest'])['hashes']:
            raise ValueError('Dynamics did not use the reviewed topology.')
    with q.db(True) as c:
        c.execute('UPDATE designer_links SET output=? WHERE id=?',(sha(raw),row['id']))
