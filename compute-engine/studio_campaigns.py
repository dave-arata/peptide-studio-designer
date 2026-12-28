"""Reusable research campaigns on the ordinary Scheduler queue.

This module never imports a study coordinator or a deployment configuration.
The dispatcher's existing single-owner lock drives advance(). Attaching a task
and inserting its job share one transaction, so restarts cannot create a twin.
"""
from functools import lru_cache
from hashlib import sha256
import json
import math
import os
from pathlib import Path
import re
import shutil
import time
import uuid


def install(c):
    c.execute("""CREATE TABLE IF NOT EXISTS plan_drafts(
        id TEXT PRIMARY KEY, plan TEXT NOT NULL, updated REAL NOT NULL)""")
    c.execute("""CREATE TABLE IF NOT EXISTS plan_runs(
        id TEXT PRIMARY KEY, plan TEXT NOT NULL, created REAL NOT NULL,
        token TEXT NOT NULL UNIQUE, state TEXT NOT NULL)""")
    c.execute("""CREATE TABLE IF NOT EXISTS plan_stages(
        run TEXT NOT NULL, stage TEXT NOT NULL, task TEXT UNIQUE,
        state TEXT NOT NULL DEFAULT 'Waiting', reason TEXT NOT NULL DEFAULT '',
        approved INTEGER NOT NULL DEFAULT 0, paused INTEGER NOT NULL DEFAULT 0,
        continuations INTEGER NOT NULL DEFAULT 0, checkpoint TEXT NOT NULL DEFAULT '',
        manifest TEXT NOT NULL DEFAULT '', inputs TEXT NOT NULL,
        PRIMARY KEY(run,stage))""")
    c.execute("""CREATE TABLE IF NOT EXISTS plan_checkpoints(
        task TEXT PRIMARY KEY, marks TEXT NOT NULL)""")


def owned(c,key):
    return bool(c.execute('SELECT 1 FROM plan_stages WHERE task=?',(key,)).fetchone())


def active(c):
    return bool(c.execute("SELECT 1 FROM plan_runs WHERE state IN ('Running','Blocked')").fetchone())


def _run(c,key):
    row=c.execute('SELECT * FROM plan_runs WHERE id=?',(key,)).fetchone()
    if not row:
        raise ValueError('Choose an existing campaign run.')
    return row


def _dump(data):
    return json.dumps(data,sort_keys=True,separators=(',',':'),allow_nan=False)


def _hash(data):
    return sha256(_dump(data).encode()).hexdigest()


def _check(valid,message):
    if not valid:
        raise ValueError(message)


def _text(value,limit=100):
    return isinstance(value,str) and 0<len(value)<=limit and value.isprintable() and bool(value.strip())


def _number(value):
    return type(value) in (int,float) and 0<value<=1e12 and math.isfinite(value)


def _name(value):
    return _text(value,64) and re.fullmatch(r'[a-zA-Z0-9_-]+',value)


def _shape(plan,public,draft=False):
    _check(isinstance(plan,dict) and type(plan.get('version')) is int and plan['version']==1,
           'Only campaign format version 1 is supported.')
    _check(set(plan)=={'version','name','targets','stages','computeHours','storageMB'} and
           _text(plan['name']) and len(_dump(plan))<=1_000_000,'Check the campaign name and plan fields.')
    targets=plan['targets']
    _check(isinstance(targets,list) and all(_name(x) for x in targets) and
           len(set(targets))==len(targets) and (targets or draft),'Choose allowed destinations.')
    stages=plan['stages']
    _check(isinstance(stages,list) and (stages or draft) and len(stages)<=100,'Add 1 to 100 stages.')
    names=set()
    for s in stages:
        _check(isinstance(s,dict) and set(s)=={'id','name','kind','params','target','depends','gate','computeHours','storageMB'},
               'Each stage needs an ID, name, task, parameters, destination, dependencies, gate and estimates.')
        _check(_name(s['id']) and s['id'] not in names and _text(s['name']),'Choose distinct stage IDs and valid names.')
        names.add(s['id'])
        _check(_name(s['kind']) and s['kind'] in public,'Choose a task in this Scheduler catalog.')
        _check(s['gate'] in ('complete','verified','review'),'Unknown validation rule.')
        _check(_name(s['target']) and (draft or s['target'] in targets),s['name']+' uses a destination outside the plan.')
        deps=s['depends']
        _check(isinstance(deps,list) and all(_name(x) for x in deps) and len(set(deps))==len(deps),
               'Choose each prerequisite only once.')
        params=s['params']
        _check(isinstance(params,dict) and all(isinstance(k,str) and type(v) in (bool,int,float,str)
                for k,v in params.items()),'Use task fields from the registered catalog.')
    for key in ('computeHours','storageMB'):
        _check(all(_number(x[key]) for x in [plan,*stages]),'Use positive estimates and limits for '+key+'.')
        if not draft:
            _check(math.fsum(s[key] for s in stages)<=plan[key]+1e-9,'Stage estimates exceed the '+key+' budget.')
    _check(all(x['storageMB']==int(x['storageMB']) for x in [plan,*stages]),'Use whole megabytes for storage.')
    list(_order(plan))


def _order(plan):
    pending=list(plan['stages'])
    seen=set()
    while pending:
        stage=next((s for s in pending if seen.issuperset(s['depends'])),None)
        _check(stage,'The dependencies contain a cycle or missing stage.')
        pending.remove(stage)
        seen.add(stage['id'])
        yield stage


def _path(value):
    if not isinstance(value,str) or not value.startswith('@'):
        return None
    stage,sep,tail=value[1:].partition('/')
    _check(_name(stage) and not any(t in ('','.','..') or '\\' in t or ':' in t or t.endswith(('.', ' '))
           for t in tail.split('/') if tail),'Use @stage or @stage/relative-file with no parent directory.')
    return stage,tail


def _filehash(path):
    h=sha256()
    with path.open('rb') as f:
        for block in iter(lambda:f.read(1024*1024),b''):
            h.update(block)
    return h.hexdigest()


def _inputs(q,s,spec,validate=True):
    """Parse catalog fields now, defer only checks needing an upstream output."""
    params=s['params']
    fields={f['key']:f for f in spec['fields']}
    _check(not set(params)-fields.keys(),'Unexpected task parameter.')
    cursor={k:f['default'] for k,f in fields.items()}
    paths={}
    deferred={}
    done=set()
    while len(done)<len(fields):
        n=len(done)
        for key,f in fields.items():
            if key in done or not done.issuperset(f.get('when',{})):
                continue
            done.add(key)
            if not q.matches(f,cursor):
                continue
            value=params.get(key,cursor[key])
            ref=_path(value) if f['kind'] in ('folder','file','peptide') else None
            if ref:
                _check(ref[0] in s['depends'],'Referenced outputs must be direct dependencies.')
                deferred[key]=ref
                cursor[key]=value
                continue
            parsed=cursor[key]=q.parse(f,value)
            if parsed and f['kind'] in ('file','peptide') and Path(parsed).is_file():
                paths[key]=_filehash(Path(parsed))
        _check(n!=len(done),'Invalid field dependencies.')
    _check(q.PY[spec['env']].is_file(),'The task environment is unavailable.')
    if validate and not deferred:
        cursor=q.validate(spec,params)
    return cursor,deferred,dict(files=paths,catalog=_hash(spec))


def _preview(q,plan):
    import studio_devices
    import studio_dynamics as md
    specs=q.catalog()
    _shape(plan,q.protocols.menu(specs))
    warnings=[]
    inputs={}
    stages=[]
    for s in _order(plan):
        try:
            parsed,refs,inputs[s['id']]=_inputs(q,s,specs[s['kind']])
            if s['kind']==md.MD and parsed.get('source')==md.EXTEND and 'previous' in refs:
                # An unresolved @stage is not a local task directory. The actual
                # ticket and its assigned host are checked again at submission.
                parent=next(p for p in stages if p['id']==refs['previous'][0])
                _check(parent['target']=='auto' or s['target'] in ('auto',parent['target']),
                       'A native continuation must use the original worker or automatic assignment.')
                parsed=dict(parsed,source=md.BUILD)
            with q.db() as c:
                if refs and s['target']=='colab' and hasattr(studio_devices,'COLAB_PY'):
                    _check(s['kind']==md.MD and parsed.get('source')==md.SETUP,
                           'Deferred notebook input requires a Studio preparation.')
                else:
                    studio_devices.check_target(s['target'],s['kind'],parsed,c)
            if s['target']=='colab':
                warnings.append(s['name']+' · Notebook launch requires manual confirmation in Scheduler.')
            if refs:
                warnings.append(s['name']+' · Output paths and dependent task checks will be validated when prerequisites finish.')
            if any(f['kind']=='folder' and f['key'] not in refs and parsed.get(f['key']) and q.matches(f,parsed)
                   for f in specs[s['kind']]['fields']):
                warnings.append(s['name']+' · Direct input folders are live. Use @stage with a verified gate to check their contents.')
            if any(p['gate']=='complete' and p['id'] in s['depends'] for p in stages):
                warnings.append(s['name']+' · A prerequisite uses completion only. Its output contents are not verified.')
            stages.append({k:v for k,v in s.items() if k!='params'})
        except (KeyError,ValueError,OSError) as e:
            raise ValueError(s['name']+' · '+str(e)) from e
    hours=math.fsum(s['computeHours'] for s in stages)
    volume=math.fsum(s['storageMB'] for s in stages)
    free=shutil.disk_usage(q.HOME).free
    _check(free>=volume*1e6+6*1024**3,'Insufficient free storage for these estimates and the Scheduler reserve of 6 GiB.')
    if any(s['target']=='auto' for s in stages):
        warnings.append('Automatic assignment allows all enabled compatible workers, including SSH computers.')
    warnings.append('The budgets limit planned estimates. Actual runtime and storage can differ.')
    return dict(stages=stages,computeHours=hours,storageMB=volume,warnings=warnings,
                token=_hash([plan,inputs])),inputs

def _rows(c,run):
    return {r['stage']:dict(r) for r in c.execute("""SELECT s.*, j.state AS jobstate,j.message,j.kind,j.params,
        j.pct,j.pausable,d.assigned,d.target,p.marks FROM plan_stages s LEFT JOIN jobs j ON j.id=s.task
        LEFT JOIN plan_checkpoints p ON p.task=s.task
        LEFT JOIN routes d ON d.id=s.task WHERE s.run=?""",(run,))}


def _level(c,key,stage):
    return c.execute('SELECT * FROM plan_stages WHERE run=? AND stage=?',(key,stage)).fetchone()


def _set(c,key,stage,**changes):
    if 'marks' in changes:
        c.execute('INSERT OR REPLACE INTO plan_checkpoints(task,marks) SELECT task,? FROM plan_stages WHERE run=? AND stage=?',
                  (changes.pop('marks'),key,stage))
    if changes:
        c.execute('UPDATE plan_stages SET '+','.join(k+'=?' for k in changes)+' WHERE run=? AND stage=?',
                  [*changes.values(),key,stage])


def _reason(s,states):
    held=[i for i in s['depends'] if states[i]['state']!='Complete']
    if held:
        return 'Waiting for '+', '.join(i+' ('+states[i]['state']+')' for i in held)
    return ''


def attach(c,key,campaign):
    """Called in the same write transaction that created the job."""
    run,stage=campaign
    row=_run(c,run)
    s=next(s for s in json.loads(row['plan'])['stages'] if s['id']==stage)
    states=_rows(c,run)
    _check(row['state'] in ('Running','Blocked') and not states[stage]['task'] and not _reason(s,states),
           'The campaign changed while preparing this job.')
    _set(c,run,stage,task=key,state='Queued',reason='')


def blocked(c,key):
    stage=c.execute('SELECT * FROM plan_stages WHERE task=?',(key,)).fetchone()
    if stage is None:
        return ''
    row=_run(c,stage['run'])
    if row['state'] not in ('Running','Blocked') or stage['paused']:
        return 'Campaign paused or inactive.'
    if stage['state']=='Blocked':
        return stage['reason'] or 'Validation blocked.'
    s=next(s for s in json.loads(row['plan'])['stages'] if s['id']==stage['stage'])
    return _reason(s,_rows(c,row['id']))


def _monitor(q):
    with q.db() as c:
        drafts=[]
        for row in c.execute('SELECT * FROM plan_drafts ORDER BY updated DESC'):
            plan=json.loads(row['plan'])
            drafts.append(dict(id=row['id'],name=plan['name'],plan=plan,updated=row['updated']))
        runs=[]
        for row in c.execute('SELECT * FROM plan_runs ORDER BY created DESC'):
            plan=json.loads(row['plan'])
            states=_rows(c,row['id'])
            stages=[]
            for s in plan['stages']:
                st=states[s['id']]
                state=st['state']
                if st['jobstate'] and st['jobstate']!='Complete' and state!='Blocked':
                    state=st['jobstate']
                pct=st['pct'] or 0
                if state=='Complete':
                    pct=100
                reason=st['reason'] or _reason(s,states)
                if st['jobstate'] and st['jobstate']!='Complete' and state!='Blocked':
                    reason=st['message'] or reason
                elif st['jobstate'] in q.ACTIVE and state=='Blocked':
                    state=st['jobstate']
                    reason='Worker still active. Validation is blocked. '+reason
                elif st['jobstate']=='Complete' and state not in ('Complete','Review','Blocked'):
                    state='Awaiting checks'
                    reason='Task completed. The campaign has yet to check its outputs.'
                    pct=100
                if row['state']=='Paused' and state not in ('Complete','Failed','Cancelled','Review'):
                    reason='Campaign paused. '+(reason or '')
                analysis=''
                if s['kind'].startswith(('analysis_','visual_')):
                    analysis=f'{state} · {pct:g}%'
                stages.append(dict(id=s['id'],name=s['name'],kind=s['kind'],state=state,
                    worker=st['assigned'] or st['target'] or s['target'],checkpoint=st['checkpoint'],
                    progress=pct,reason=reason,taskId=st['task'] or '',analysis=analysis,gate=s['gate']))
            runs.append(dict(id=row['id'],name=plan['name'],plan=plan,created=row['created'],
                    state=row['state'],progress=sum(s['progress'] for s in stages)/len(stages),stages=stages))
        return dict(drafts=drafts,runs=runs)


def _pause(q,c,key):
    for st in _rows(c,key).values():
        if st['jobstate']=='Running' and st['pausable']:
            _set(c,key,st['stage'],paused=1)
            q.setstate(c,st['task'],'Pausing','Campaign paused. Waiting for a safe checkpoint.')
        elif st['jobstate']=='Queued':
            _set(c,key,st['stage'],paused=1)
            q.setstate(c,st['task'],'Held','Campaign paused.')


def _review(q,key,s):
    with q.db() as c:
        stage=_level(c,key,s)
        _check(stage is not None and stage['state']=='Review' and stage['manifest'] and not stage['approved'],
               'Only completed, verified stages awaiting review can be approved.')
    # Read again on explicit approval, even if the filesystem metadata appears unchanged.
    digest=_archive(q.folder(dict(id=stage['task'])),refresh=True)
    _check(digest==stage['manifest'],'The archived outputs changed. Restore the verified files.')
    return digest


def request(q,req):
    op=req.get('op')
    if op=='list':
        return _monitor(q)
    key=req.get('id')
    if op=='save':
        plan=req['plan']
        _shape(plan,q.protocols.menu(q.catalog()),draft=True)
        with q.db(True) as c:
            if key:
                _check(bool(c.execute('SELECT 1 FROM plan_drafts WHERE id=?',(key,)).fetchone()),'Unknown draft.')
            else:
                key=uuid.uuid4().hex
            c.execute('INSERT OR REPLACE INTO plan_drafts VALUES(?,?,?)',(key,_dump(plan),time.time()))
        return dict(id=key)
    if op in ('preview','launch'):
        plan=req['plan']
        preview,inputs=_preview(q,plan)
        if op=='preview':
            nonce=uuid.uuid4().hex
            preview['token']=nonce+_hash([nonce,preview['token']])
            return preview
        token=req.get('token')
        _check(isinstance(token,str) and len(token)==96 and token[32:]==_hash([token[:32],preview['token']]),
               'The plan, catalog or input changed. Review it again before launch.')
        with q.db(True) as c:
            duplicate=c.execute('SELECT id FROM plan_runs WHERE token=?',(token,)).fetchone()
            if duplicate:
                return dict(id=duplicate['id'])
            key=uuid.uuid4().hex
            c.execute('INSERT INTO plan_runs VALUES(?,?,?,?,?)',(key,_dump(plan),time.time(),token,'Running'))
            for s in plan['stages']:
                c.execute('INSERT INTO plan_stages(run,stage,inputs) VALUES(?,?,?)',(key,s['id'],_dump(inputs[s['id']])))
    else:
        if op=='approve':
            digest=_review(q,key,req.get('stage'))
        with q.db(True) as c:
            row=_run(c,key)
            _check(row['state']!='Complete','This run has already finished.')
            if op in ('pause','resume'):
                c.execute('UPDATE plan_runs SET state=? WHERE id=?',('Paused' if op=='pause' else 'Running',key))
                if op=='pause':
                    _pause(q,c,key)
            elif op=='approve':
                s=req['stage']
                stage=_level(c,key,s)
                _check(stage is not None and stage['state']=='Review' and stage['manifest']==digest,
                       'Only completed, verified stages awaiting review can be approved.')
                _set(c,key,s,approved=1)
            else:
                raise ValueError('Unknown campaign operation.')
    result=dict(id=key)
    try:
        q.wake()
    except OSError:
        result['warning']='Saved. Restart Scheduler to reconnect the background worker.'
    return result


_META={'task.log','task.json','paused','pause.request','cancel.request','target.json',
       'ssh-session.json','transfer-ready.json','protocol.json'}


def _inside(root,path):
    _check(not root.is_symlink() and not path.is_symlink() and path.resolve().is_relative_to(root.resolve()),
           'Unexpected output path outside the job folder.')
    return path


def _stamp(path):
    st=path.stat()
    return st.st_mtime_ns,st.st_size,st.st_ctime_ns


@lru_cache(maxsize=16384)
def _digest(path,stamp):
    digest=_filehash(path)
    _check(stamp==_stamp(path),'An output changed while verifying it.')
    return digest


def _inventory(root,prefix=''):
    # Scandir can reuse directory-entry metadata on Windows. Do not resolve or
    # open every trajectory block again on every dispatcher pulse.
    with os.scandir(root/prefix) as entries:
        for entry in entries:
            _check(not entry.is_symlink() and not getattr(entry,'is_junction',lambda:False)(),
                   'Unexpected link in archived outputs.')
            name=prefix+entry.name
            if entry.is_dir(follow_symlinks=False):
                yield from _inventory(root,name+'/')
            elif name not in _META or name=='protocol.json':
                _check(entry.is_file(follow_symlinks=False),'Unexpected archive entry.')
                st=entry.stat(follow_symlinks=False)
                yield name,(st.st_mtime_ns,st.st_size,st.st_ctime_ns)


def _seal(root,inventory,refresh=False):
    files={}
    results=False
    for name,st in inventory:
        path=root/name
        digest=_filehash(path) if refresh else _digest(path,st)
        files[name]=(st[1],digest)
        results|=name not in _META and st[1]>0
    _check(results,'No nonempty result files to verify.')
    return _hash(files)


_cached_seal=lru_cache(maxsize=8)(_seal)


def _archive(root,refresh=False):
    """Pin names and content. Restoring an exact copy may change timestamps."""
    _check(root.is_dir() and not root.is_symlink() and not getattr(root,'is_junction',lambda:False)(),
           'The archived job folder is missing or a link.')
    inventory=tuple(sorted(_inventory(root)))
    if refresh:
        return _seal(root,inventory,True)
    return _cached_seal(root,inventory)


@lru_cache(maxsize=8192)
def _frame(path,stamp,system,atoms,start,end,stride):
    import numpy as np
    with np.load(path,allow_pickle=False) as data:
        times=np.arange(start+stride,end+stride,stride)
        xyz=data['xyz_nm']
        _check(str(data['system'])==system and np.array_equal(data['time_ps'],times) and
               xyz.shape==(len(times),atoms,3) and np.isfinite(xyz).all(),
               'Invalid coordinates, times or model in '+path.name)
    _check(_stamp(path)==stamp,'A trajectory block changed while checking it.')


def _model(root,v):
    model=root/'models'/v
    pins=json.loads(_inside(root,model/'integrity.json').read_bytes())
    _check(set(pins)=={'model.json','start_nm.npy','protein.pdb','system.xml'},'Missing model inputs.')
    for name,digest in pins.items():
        path=_inside(root,model/name)
        _check(_digest(path,_stamp(path))==digest,'Changed model input '+name)
    info=json.loads((model/'model.json').read_bytes())
    _check(info['system_sha256']==pins['system.xml'],'Incorrect system for '+v)
    return info


def _checkpoint(root,st):
    """Check committed blocks only. OpenMM validates the native state on load."""
    import studio_dynamics as md
    p=json.loads(st['params'])
    step=p['interval']
    target=p['eq_ps']+md._ps(p['production_ns'])
    previous=json.loads(st['marks'] or '{}')
    marks={}
    most_recent=None
    for v in md._variants(p['peptide']):
        info=None
        for r in range(p['first'],p['first']+p['replicas']):
            run=root/'runs'/f'{v}_{r}'
            parts=sorted(run.glob('part_*.npz'))
            done=step*len(parts)
            if st['jobstate']=='Complete':
                _check(done==target,'Incomplete trajectory for '+run.name)
            old=previous.get(run.name)
            _check(not old or done>=old['end'],'Missing previously verified checkpoint in '+run.name)
            if not parts:
                continue
            if not info:
                info=_model(root,v)
            # Only newly committed blocks need decoding during a running simulation.
            # On restart or completion check the whole prefix before advancing.
            start=old['end']//step if old and st['jobstate'] in ('Running','Pausing') else 0
            for i,path in enumerate(parts[start:],start+1):
                end=i*step
                _check(path.name==f'part_{end:07d}.npz' and end<=target,'Gap or excess trajectory frames in '+run.name)
                stride=p['eq_stride'] if end<=p['eq_ps'] else p['stride']
                _frame(_inside(root,path),_stamp(path),info['system_sha256'],info['nprotein'],end-step,end,stride)
            if old:
                prior=_inside(root,run/f"part_{old['end']:07d}.npz")
                _check(_digest(prior,_stamp(prior))==old['block'],'Changed trajectory checkpoint in '+run.name)
            last=_inside(root,parts[-1])
            stamp=_stamp(last)
            if most_recent is None or stamp[0]>=most_recent:
                most_recent,latest=stamp[0],run.name
            mark=marks[run.name]=dict(end=done,block=_digest(last,stamp))
            for suffix in (['chk','xml.gz'] if p['portable'] else ['chk']):
                path=_inside(root,run/f'state_{done:07d}.{suffix}')
                _check(path.is_file() and path.stat().st_size,'Missing or empty checkpoint in '+run.name)
                mark[suffix]=_digest(path,_stamp(path))
            _check(not old or done>old['end'] or mark==old,'Changed restart state in '+run.name)
    if not marks:
        return '',None
    label=f"{latest} · {marks[latest]['end']} ps"+(f' · {len(marks)} runs' if len(marks)>1 else '')
    return label,_dump(marks)


def _resolve(q,s,st,states,spec):
    _,refs,pins=_inputs(q,s,spec,validate=False)
    _check(pins==json.loads(st['inputs']),'The input or task definition changed. Restore it or launch a new preview.')
    params=s['params'].copy()
    for key,(parent,tail) in refs.items():
        root=q.folder(dict(id=states[parent]['task']))
        path=_inside(root,root/tail)
        _check(path.exists(),'The upstream output does not exist: '+params[key])
        params[key]=str(path)
    return params


def _resume(q,key,st,checkpoint,root):
    """Only campaign-held jobs and an interrupted, local MD job can auto-resume."""
    interrupted=st['jobstate']=='Interrupted'
    if interrupted:
        if (st['assigned'] or st['target']) not in ('','local','colab'):
            raise ValueError(st['message'] or 'SSH worker unavailable. No automatic relaunch.')
        _check(st['kind']=='md_dynamics' and (st['assigned'] or st['target'])=='local' and
               not st['continuations'] and checkpoint and st['state'] not in ('Pausing','Cancelling') and
               not any((root/f).exists() for f in ('pause.request','cancel.request','paused')),
               'Interrupted. Check the original worker and saved outputs before restarting.')
    with q.db(True) as c:
        current=_rows(c,key)[st['stage']]
        if (_run(c,key)['state']=='Paused' or q.setting(c,'pause')=='1' or
                current['jobstate']!=st['jobstate'] or current['paused']!=st['paused']):
            return
        if st['target']=='colab':
            st['jobstate']='Held'
            q.setstate(c,st['task'],'Held','Select Launch T4 to confirm the notebook.')
        else:
            st['jobstate']='Queued'
            q.setstate(c,st['task'],'Queued','Continuing the campaign in the original task folder.')
        _set(c,key,st['stage'],paused=0,continuations=st['continuations']+int(interrupted))


def _step(q,key,s,states,specs,changes):
    st=states[s['id']]
    reason=_reason(s,states)
    if reason:
        return ('Blocked' if st['task'] else 'Waiting'),reason
    if not st['task']:
        params=_resolve(q,s,st,states,specs[s['kind']])
        _check(shutil.disk_usage(q.HOME).free>=s['storageMB']*1e6+6*1024**3,
               'Insufficient storage for this stage and the Scheduler reserve.')
        task=q.submit(dict(kind=s['kind'],params=params,name=s['name'],target=s['target']),
                      campaign=(key,s['id']))
        st['task']=task['id']
        return 'Queued',''
    state=st['jobstate']
    _check(state,'The linked Scheduler task is missing.')
    root=q.folder(dict(id=st['task']))
    if state in ('Failed','Cancelled'):
        return state,st['message'] or state
    if state=='Interrupted' and st['state'] in ('Pausing','Cancelling'):
        # Preserve stop intent even if the worker died before writing a request file.
        changes['continuations']=1
        return 'Blocked','Stopped during a pause or cancellation. Check the saved outputs.'
    checked=state=='Complete' and (st['manifest'] or st['state']=='Complete')
    if st['kind']=='md_dynamics' and state not in ('Queued','Held','Cancelling') and not checked:
        changes['checkpoint']=''
        try:
            changes['checkpoint'],changes['marks']=_checkpoint(root,st)
        except Exception:
            if state not in ('Running','Pausing'):
                raise
            # A remote copy or a new commit may be in progress. Keep the last good point.
            changes['checkpoint']=st['checkpoint']
    if state=='Complete':
        if s['gate']!='complete':
            if st['kind']=='md_prepare' and not checked:
                import studio_dynamics as md
                for v in md._variants(json.loads(st['params'])['peptide']):
                    _model(root,v)
            digest=_archive(root)
            _check(not st['manifest'] or digest==st['manifest'],'The archived outputs changed. Restore the verified files.')
            changes['manifest']=digest
            if s['gate']=='review' and not st['approved']:
                return 'Review','Outputs verified. Approve this stage to continue.'
        return 'Complete',''
    if state in ('Queued','Held','Paused','Interrupted'):
        _resolve(q,s,st,states,specs[s['kind']])
        if state=='Interrupted' or (state in ('Held','Paused') and st['paused']):
            _resume(q,key,st,changes.get('checkpoint'),root)
        elif state=='Queued' and st['paused']:
            changes['paused']=0
    return st['jobstate'],''


def _advance(q,row,specs):
    key=row['id']
    with q.db() as c:
        states=_rows(c,key)
    for s in _order(json.loads(row['plan'])):
        st=states[s['id']]
        changes={}
        try:
            state,reason=_step(q,key,s,states,specs,changes)
        except Exception as e:
            state,reason='Blocked',str(e)[:350] or type(e).__name__
        changes.update(state=state,reason=reason)
        changes={k:v for k,v in changes.items() if st[k]!=v}
        if changes:
            with q.db(True) as c:
                if _run(c,key)['state']=='Paused':
                    return
                _set(c,key,s['id'],**changes)
            st.update(changes)
    statuses={r['state'] for r in states.values()}
    status='Running'
    if statuses=={'Complete'}:
        status='Complete'
    elif statuses & {'Blocked','Failed','Cancelled','Interrupted','Review','Held','Paused'}:
        status='Blocked'
    if status!=row['state']:
        with q.db(True) as c:
            c.execute("UPDATE plan_runs SET state=? WHERE id=? AND state IN ('Running','Blocked')",(status,key))


def advance(q):
    """One dispatcher pulse. Never hold the SQLite writer while reading outputs."""
    with q.db() as c:
        if q.setting(c,'pause')=='1':
            return False
        runs=c.execute("SELECT * FROM plan_runs WHERE state IN ('Running','Blocked') ORDER BY created").fetchall()
    if not runs:
        return False
    specs=q.catalog()
    for run in runs:
        _advance(q,run,specs)
    return True
