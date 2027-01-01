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
    # A task still has exactly one owner. Revisions can read its sealed outputs
    # without taking ownership of its pause/stop controls or editing History.
    c.execute("""CREATE TABLE IF NOT EXISTS plan_reuse(
        run TEXT NOT NULL, stage TEXT NOT NULL, source_run TEXT NOT NULL,
        source_task TEXT NOT NULL, PRIMARY KEY(run,stage))""")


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
    _check(set(plan)-{'maxParallel','retryLimit','reuseRun'}=={'version','name','targets','stages','computeHours','storageMB'} and
           _text(plan['name']) and len(_dump(plan))<=1_000_000,'Check the campaign name and plan fields.')
    for field,low,high in [('maxParallel',1,100),('retryLimit',0,3)]:
        if field in plan:
            _check(type(plan[field]) is int and low<=plan[field]<=high,
                   f'Use a whole number from {low} to {high} for {field}.')
    _check(plan.get('reuseRun','')=='' or _name(plan['reuseRun']),'Choose a previous run from History.')
    targets=plan['targets']
    _check(isinstance(targets,list) and all(_name(x) for x in targets) and
           len(set(targets))==len(targets) and (targets or draft),'Choose allowed destinations.')
    stages=plan['stages']
    _check(isinstance(stages,list) and (stages or draft) and len(stages)<=100,'Add 1 to 100 stages.')
    names=set()
    for s in stages:
        _check(isinstance(s,dict) and set(s)-{'condition'}=={'id','name','kind','params','target','depends','gate','computeHours','storageMB'},
               'Each stage needs an ID, name, task, parameters, destination, dependencies, gate and estimates.')
        _check(_name(s['id']) and s['id'] not in names and _text(s['name']),'Choose distinct stage IDs and valid names.')
        names.add(s['id'])
        _check(_name(s['kind']) and s['kind'] in public,'Choose a task in this Scheduler catalog.')
        _check(s['gate'] in ('complete','verified','review'),'Unknown validation rule.')
        _check(_name(s['target']) and (draft or s['target'] in targets),s['name']+' uses a destination outside the plan.')
        deps=s['depends']
        _check(isinstance(deps,list) and all(_name(x) for x in deps) and len(set(deps))==len(deps),
               'Choose each prerequisite only once.')
        _check(s.get('condition','always') in ('always','skip','ifComplete','ifSkipped','join'),
               s['name']+' has an unknown branch rule.')
        _check(deps or s.get('condition')!='ifSkipped',s['name']+' needs a prerequisite for the skipped branch.')
        params=s['params']
        _check(isinstance(params,dict) and all(isinstance(k,str) and type(v) in (bool,int,float,str)
                for k,v in params.items()),'Use task fields from the registered catalog.')
        _check(set(params)<={f['key'] for f in public[s['kind']]['fields']},
               s['name']+' · Unexpected task parameter.')
    for key in ('computeHours','storageMB'):
        _check(all(_number(x[key]) for x in [plan,*stages]),'Use positive estimates and limits for '+key+'.')
    _check(all(x['storageMB']==int(x['storageMB']) for x in [plan,*stages]),'Use whole megabytes for storage.')
    list(_order(plan))


def _order(plan):
    pending=list(plan['stages'])
    seen=set()
    while pending:
        stage=next((s for s in pending if seen.issuperset(s['depends'])),None)
        if not stage:
            pending_ids={s['id'] for s in pending}
            for s in pending:
                missing=set(s['depends'])-seen-pending_ids
                _check(not missing,s['name']+' · Missing prerequisite '+', '.join(sorted(missing))+'.')
            raise ValueError('Dependency cycle involving '+', '.join(sorted(pending_ids))+'.')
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
    pins=dict(files=paths,catalog=_hash(spec))
    import studio_artifacts
    fingerprint=studio_artifacts.fingerprint(q,s['kind'])
    if fingerprint:
        pins['runtime']=fingerprint
    return cursor,deferred,pins


def _skip(s,skipped):
    rule=s.get('condition','always')
    if rule=='skip':
        return 'Skipped by the saved plan.'
    if rule=='ifComplete' and skipped:
        return 'Branch skipped because a prerequisite was skipped.'
    if rule=='ifSkipped' and not skipped:
        return 'Branch skipped because all prerequisites completed.'
    return ''


def _source(q,plan):
    if not plan.get('reuseRun'):
        return {},{}
    with q.db() as c:
        row=_run(c,plan['reuseRun'])
        previous={s['id']:s for s in json.loads(row['plan'])['stages']}
        return previous,_rows(c,row['id'])


def _signature(s):
    # Display names and planning allowances do not affect a calculation.
    return _hash([s['kind'],s['params'],s['gate'],s['target'],sorted(s['depends']),s.get('condition','always')])


def _reuse_reason(q,s,pins,previous,states,unchanged,live):
    sid=s['id']
    old=states.get(sid)
    if not old:
        return 'New step.'
    # A revision is not a failover mechanism. A change to the destination,
    # display name or review policy cannot prove that the original job stopped.
    # Keep the existing Scheduler ID authoritative while the worker is unresolved.
    if (old['task'] and previous[sid]['kind']==s['kind'] and previous[sid]['params']==s['params']
            and unchanged.issuperset(s['depends'])):
        unconfirmed=old['jobstate']=='Interrupted' and (old['assigned'] or old['target'])!='local'
        _check(old['jobstate'] not in ('Running','Queued','Held','Paused','Pausing','Cancelling')
               and not unconfirmed,
               'The original job is still active, held or unconfirmed. Reconcile it in Scheduler before repeating this step.')
    if live:
        return 'Input folders may change.'
    if _signature(previous[sid])!=_signature(s):
        return 'Task settings or dependencies changed.'
    if not unchanged.issuperset(s['depends']):
        return 'A prerequisite needs a new result.'
    if old['state']!='Complete' or old['jobstate']!='Complete' or not old['manifest']:
        return 'No completed, verified result.'
    if pins!=json.loads(old['inputs']):
        return 'The input, catalog or runtime changed.'
    try:
        digest=_archive(q.folder(dict(id=old['task'])),refresh=True)
        if digest==old['manifest']:
            return ''
    except (OSError,ValueError,RuntimeError):
        pass
    return 'The original archive is missing or changed.'


def _preview(q,plan):
    import studio_artifacts
    import studio_devices
    import studio_dynamics as md
    specs=q.catalog()
    _shape(plan,q.protocols.menu(specs))
    studio_artifacts.validate(plan,specs)
    previous,states=_source(q,plan)
    unchanged=set()
    skipped=set()
    reused={}
    warnings=[]
    inputs={}
    stages=[]
    for s in _order(plan):
        sid=s['id']
        stage={k:v for k,v in s.items() if k!='params'}
        stage.update(warning='',reuseTaskId='',skipped=False)
        try:
            passed_over=skipped.intersection(s['depends'])
            skip=_skip(s,passed_over)
            if skip:
                skipped.add(sid)
                if sid in previous and states[sid]['state']=='Skipped' and _signature(previous[sid])==_signature(s):
                    unchanged.add(sid)
                inputs[sid]={}
                stage.update(skipped=True,warning=skip)
                stages.append(stage)
                continue
            _check(not passed_over or s.get('condition') in ('join','ifSkipped'),
                   'Skipped prerequisite. Choose a branch rule or change the dependencies.')
            parsed,refs,inputs[sid]=_inputs(q,s,specs[s['kind']])
            _check(not any(ref[0] in skipped for ref in refs.values()),
                   'A skipped step cannot supply an output file. Select an active prerequisite.')
            live=any(f['kind']=='folder' and f['key'] not in refs and parsed.get(f['key']) and q.matches(f,parsed)
                     for f in specs[s['kind']]['fields'])
            if plan.get('reuseRun'):
                reason=_reuse_reason(q,s,inputs[sid],previous,states,unchanged,live)
                if not reason:
                    source=states[sid]
                    unchanged.add(sid)
                    reused[sid]=(source['task'],source['manifest'])
                    stage.update(reuseTaskId=source['task'],reuseManifest=source['manifest'],
                                 warning='Reuse verified result.'+(' Approval required again.' if s['gate']=='review' else ''))
                    stages.append(stage)
                    continue
                stage['warning']='Run again. '+reason
            start=len(warnings)
            notice=studio_artifacts.chain_note(s['kind'],parsed)
            if notice:
                warnings.append(s['name']+' · '+notice)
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
            if live:
                warnings.append(s['name']+' · Direct input folders are live. Use @stage with a verified gate to check their contents.')
            if any(p['gate']=='complete' and p['id'] in s['depends'] for p in stages):
                warnings.append(s['name']+' · A prerequisite uses completion only. Its output contents are not verified.')
            stage['warning']=' '.join(w for w in [stage['warning'],*(w.split(' · ',1)[-1] for w in warnings[start:])] if w)
            stages.append(stage)
        except (KeyError,ValueError,OSError) as e:
            raise ValueError(s['name']+' · '+str(e)) from e
    fresh=[s for s in stages if not s['skipped'] and not s['reuseTaskId']]
    hours=math.fsum(s['computeHours'] for s in fresh)
    volume=math.fsum(s['storageMB'] for s in fresh)
    for field,total in [('computeHours',hours),('storageMB',volume)]:
        _check(total<=plan[field]+1e-9,'Stage estimates exceed the '+field+' budget.')
    free=shutil.disk_usage(q.HOME).free
    _check(not fresh or free>=volume*1e6+6*1024**3,'Insufficient free storage for these estimates and the Scheduler reserve of 6 GiB.')
    if any(s['target']=='auto' for s in fresh):
        warnings.append('Automatic assignment allows all enabled compatible workers, including SSH computers.')
    if plan.get('retryLimit',1):
        warnings.append('Automatic retries require a verified local checkpoint. Failed and unconfirmed remote tasks stay blocked.')
    warnings.append('The budgets limit planned estimates. Actual runtime and storage can differ.')
    return dict(stages=stages,computeHours=hours,storageMB=volume,warnings=warnings,elapsedHours=None,
                maxParallel=plan.get('maxParallel',100),retryLimit=plan.get('retryLimit',1),
                skipped=len(skipped),reused=len(reused),newJobs=len(fresh),
                token=_hash([plan,inputs,reused])),inputs

def _rows(c,run):
    return {r['stage']:dict(r,task=r['task'] or r['source_task']) for r in c.execute("""
        SELECT s.*, u.source_run,u.source_task,j.state AS jobstate,j.message,j.kind,j.params,
        j.pct,j.pausable,d.assigned,d.target,p.marks FROM plan_stages s
        LEFT JOIN plan_reuse u ON u.run=s.run AND u.stage=s.stage
        LEFT JOIN jobs j ON j.id=COALESCE(s.task,u.source_task)
        LEFT JOIN plan_checkpoints p ON p.task=j.id
        LEFT JOIN routes d ON d.id=j.id WHERE s.run=?""",(run,))}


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
    accept=('Complete','Skipped') if s.get('condition','always')!='always' else ('Complete',)
    held=[i for i in s['depends'] if states[i]['state'] not in accept]
    if held:
        return 'Waiting for '+', '.join(i+' ('+states[i]['state']+')' for i in held)
    return ''


def _capacity(plan,states,exclude=None):
    limit=plan.get('maxParallel',100)
    active=sum(1 for st in states.values() if st['stage']!=exclude and not st['source_run']
               and st['jobstate'] in ('Queued','Running','Pausing','Cancelling'))
    if active>=limit:
        return f'Waiting for a campaign slot ({limit} simultaneous tasks).'
    return ''


def attach(c,key,campaign):
    """Called in the same write transaction that created the job."""
    run,stage=campaign
    row=_run(c,run)
    plan=json.loads(row['plan'])
    s=next(s for s in plan['stages'] if s['id']==stage)
    states=_rows(c,run)
    skipped=[i for i in s['depends'] if states[i]['state']=='Skipped']
    _check(row['state'] in ('Running','Blocked') and not states[stage]['task'] and not _reason(s,states)
           and not _skip(s,skipped) and not _capacity(plan,states),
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
    plan=json.loads(row['plan'])
    s=next(s for s in plan['stages'] if s['id']==stage['stage'])
    states=_rows(c,row['id'])
    return _reason(s,states) or _capacity(plan,states,s['id'])


def _restart(st,kind,retry_limit):
    """A recovery explanation, never an instruction to create another job."""
    if st['source_run']:
        return 'Read-only reference to a verified result in History.'
    if st['jobstate'] in ('Cancelled','Failed'):
        return 'Keep prior files. A new run starts this task from the beginning.'
    if st['jobstate']=='Complete' or st['state']=='Skipped':
        return ''
    if (st['assigned'] or st['target']) not in (None,'','local'):
        return 'Confirm the original worker before retrying. No second launch while its status is unknown.'
    if kind not in ('md_dynamics','library_build'):
        return 'An interrupted task requires a fresh run. All work for this step would repeat.'
    if st['continuations']>=retry_limit:
        return 'No automatic retries left. Preserve the original files and review the checkpoint.'
    if st['checkpoint']:
        return 'Resume from '+st['checkpoint']+' after verification. Work since that checkpoint may repeat.'
    return 'No verified checkpoint yet. An interruption could require repeating the entire step.'


def _library_receipt(root,st):
    """Compare the first archive against the worker's own output checksums.

    A new archive hash alone would bless an export damaged between worker
    completion and the next dispatcher pulse. Read only known output names.
    """
    import studio_library as lib
    pins=json.loads(st['inputs'])
    if 'runtime' not in pins:
        return  # Legacy runs predate the versioned chemistry receipt.
    summary=_inside(root,root/'summary.json')
    _check(summary.is_file() and summary.stat().st_size<=131072,
           'Missing or oversized molecular library receipt.')
    info=json.loads(summary.read_bytes())
    _check(isinstance(info,dict) and info.get('schema')==lib.LIBRARY_VERSION and
           isinstance(info.get('rdkit'),str) and info['rdkit'],'Missing or incompatible library receipt.')
    counts=[info.get(k) for k in ('records','accepted','duplicate','invalid')]
    _check(all(type(n) is int and n>=0 for n in counts) and counts[1]>0 and counts[0]==sum(counts[1:]),
           'Library counts do not reconcile. Check the original ledger.')
    options=lib._options(json.loads(st['params']))
    expected=lib._identity(options,info['rdkit'])
    _check(all(info.get(k)==v for k,v in expected.items()),
           'Library input or settings differ from the completed task.')
    if 'file' in pins['files']:
        _check(info['input_sha256']==pins['files']['file'],'The library input differs from the reviewed file.')
    mark=json.loads(st['marks'] or '{}')
    _check(not mark or (counts[0]>=mark['records'] and mark['rdkit']==info['rdkit']),
           'The final library disagrees with an earlier verified checkpoint.')
    names=set(lib.OUTPUTS)-{'summary.json'}
    if options['registration']!='Off':
        names.add(lib.REGISTRATION)
    checks=info.get('outputs')
    _check(isinstance(checks,dict) and set(checks)==names,'The library export list changed.')
    for name in sorted(names):
        path=_inside(root,root/name)
        _check(path.is_file() and _digest(path,_stamp(path))==checks[name],
               'Missing or changed library export '+name+'. Restore the original output.')


def _library_summary(q,st):
    """Show only reconciled counts from a verified, completed library."""
    if not st['manifest'] or not st['task']:
        return None
    root=q.folder(dict(id=st['task']))
    file=root/'summary.json'
    try:
        if not file.is_file() or file.is_symlink() or file.stat().st_size>131072:
            return None
        if _archive(root)!=st['manifest']:
            return None
        info=json.loads(file.read_bytes())
        counts={k:info[k] for k in ('records','accepted','duplicate','invalid')}
        if any(type(n) is not int or n<0 for n in counts.values()):
            return None
        if counts['records']==counts['accepted']+counts['duplicate']+counts['invalid']:
            registration=info.get('registration')
            keys=('groups','repeated_groups','ungrouped_records')
            if isinstance(registration,dict) and all(type(registration.get(k)) is int and 0<=registration[k]<=counts['records'] for k in keys):
                counts['registration']={k:registration[k] for k in keys}
            return counts
    except (ValueError,KeyError,TypeError,OSError,RuntimeError,RecursionError):
        return None


def _inspection(q,st):
    # Only include a summary sealed with its inspection. Legacy jobs may lack it.
    if not st['manifest'] or not st['task']:
        return None
    root=q.folder(dict(id=st['task']))
    file=root/'inspection.json'
    try:
        if not file.is_file() or file.is_symlink() or file.stat().st_size>1024:
            return None
        if _archive(root)!=st['manifest']:
            return None
        counts=json.loads(file.read_bytes())
        keys=('chains','residues','atoms','contacts')
        if not isinstance(counts,dict) or set(counts)!=set(keys):
            return None
        for k in keys:
            if not (k=='contacts' and counts[k] is None) and (type(counts[k]) is not int or counts[k]<0):
                return None
        return counts
    except (ValueError,KeyError,TypeError,OSError,RuntimeError,RecursionError):
        return None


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
                if state in ('Complete','Skipped'):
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
                if row['state']=='Paused' and state not in ('Complete','Failed','Cancelled','Review','Skipped'):
                    reason='Campaign paused. '+(reason or '')
                analysis=''
                if s['kind'].startswith(('analysis_','visual_')):
                    analysis=f'{state} · {pct:g}%'
                stages.append(dict(id=s['id'],name=s['name'],kind=s['kind'],state=state,
                    worker=st['assigned'] or st['target'] or s['target'],checkpoint=st['checkpoint'],
                    progress=pct,reason=reason,taskId=st['task'] or '',analysis=analysis,gate=s['gate'],
                    condition=s.get('condition','always'),depends=s['depends'],continuations=st['continuations'],
                    manifest=st['manifest'],reusedFrom=st['source_run'] or '',
                    restart=_restart(st,s['kind'],plan.get('retryLimit',1))))
                if state=='Complete' and s['kind']=='inspect':
                    stages[-1]['inspection']=_inspection(q,st)
                if state=='Complete' and s['kind']=='library_build':
                    stages[-1]['library']=_library_summary(q,st)
            runs.append(dict(id=row['id'],name=plan['name'],plan=plan,created=row['created'],
                    reused=sum(bool(s['reusedFrom']) for s in stages),
                    state=row['state'],progress=sum(s['progress'] for s in stages)/len(stages),stages=stages))
        return dict(drafts=drafts,runs=runs)


def _pause(q,c,key):
    for st in _rows(c,key).values():
        if st['source_run']:
            continue
        if st['jobstate']=='Running' and st['pausable']:
            _set(c,key,st['stage'],paused=1)
            q.setstate(c,st['task'],'Pausing','Campaign paused. Waiting for a safe checkpoint.')
        elif st['jobstate']=='Queued':
            _set(c,key,st['stage'],paused=1)
            q.setstate(c,st['task'],'Held','Campaign paused.')


def _review(q,key,s):
    with q.db() as c:
        stage=_rows(c,key).get(s)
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
                previous=c.execute('SELECT updated FROM plan_drafts WHERE id=?',(key,)).fetchone()
                _check(bool(previous),'Unknown draft.')
                if 'expected' in req:
                    _check(type(req['expected']) in (int,float) and previous['updated']==req['expected'],
                           'Draft changed in another window. Reopen the latest version or save a copy.')
                updated=max(time.time(),previous['updated']+0.000001)
            else:
                key=uuid.uuid4().hex
                updated=time.time()
            c.execute('INSERT OR REPLACE INTO plan_drafts VALUES(?,?,?)',(key,_dump(plan),updated))
        return dict(id=key,updated=updated)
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
            for s in preview['stages']:
                c.execute('INSERT INTO plan_stages(run,stage,inputs,manifest) VALUES(?,?,?,?)',
                          (key,s['id'],_dump(inputs[s['id']]),s.get('reuseManifest','')))
                if s['reuseTaskId']:
                    c.execute('INSERT INTO plan_reuse VALUES(?,?,?,?)',
                              (key,s['id'],plan['reuseRun'],s['reuseTaskId']))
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
    saved=json.loads(st['inputs'])
    if 'runtime' not in saved:
        # Pre-0.36 runs can continue on their original file and catalog pins.
        # Cross-run reuse always compares the full current fingerprint.
        pins.pop('runtime',None)
    _check(pins==saved,'The input, task definition or runtime changed. Restore it or launch a new preview.')
    params=s['params'].copy()
    for key,(parent,tail) in refs.items():
        _check(states[parent]['state']=='Complete' and states[parent]['task'],
               'A skipped or incomplete prerequisite cannot provide an output file.')
        root=q.folder(dict(id=states[parent]['task']))
        path=_inside(root,root/tail)
        _check(path.exists(),'The upstream output does not exist: '+params[key])
        params[key]=str(path)
    return params


def _resume(q,key,st,checkpoint,root,plan):
    """Only release campaign holds or continue verified local checkpoints."""
    interrupted=st['jobstate']=='Interrupted'
    if interrupted:
        if (st['assigned'] or st['target']) not in ('','local','colab'):
            raise ValueError(st['message'] or 'SSH worker unavailable. No automatic relaunch.')
        _check(st['continuations']<plan.get('retryLimit',1),'Automatic retry limit reached. Review the saved outputs.')
        _check(st['kind'] in ('md_dynamics','library_build') and (st['assigned'] or st['target'])=='local' and
               checkpoint and st['state'] not in ('Pausing','Cancelling') and
               not any((root/f).exists() for f in ('pause.request','cancel.request','paused')),
               'Interrupted. Check the original worker and saved outputs before restarting.')
    with q.db(True) as c:
        states=_rows(c,key)
        current=states[st['stage']]
        if (_run(c,key)['state'] not in ('Running','Blocked') or q.setting(c,'pause')=='1' or
                current['jobstate']!=st['jobstate'] or current['paused']!=st['paused'] or
                current['continuations']!=st['continuations'] or _capacity(plan,states,st['stage'])):
            return
        if st['target']=='colab':
            st['jobstate']='Held'
            q.setstate(c,st['task'],'Held','Select Launch T4 to confirm the notebook.')
        else:
            st['jobstate']='Queued'
            q.setstate(c,st['task'],'Queued','Continuing the campaign in the original task folder.')
        _set(c,key,st['stage'],paused=0,continuations=st['continuations']+int(interrupted))


def _step(q,key,s,states,specs,changes,plan):
    st=states[s['id']]
    reason=_reason(s,states)
    if reason:
        return ('Blocked' if st['task'] else 'Waiting'),reason
    skip=_skip(s,[i for i in s['depends'] if states[i]['state']=='Skipped'])
    if skip:
        return 'Skipped',skip
    if not st['task']:
        capacity=_capacity(plan,states)
        if capacity:
            return 'Waiting',capacity
        params=_resolve(q,s,st,states,specs[s['kind']])
        _check(shutil.disk_usage(q.HOME).free>=s['storageMB']*1e6+6*1024**3,
               'Insufficient storage for this stage and the Scheduler reserve.')
        task=q.submit(dict(kind=s['kind'],params=params,name=s['name'],target=s['target']),
                      campaign=(key,s['id']))
        st['task']=task['id']
        st['jobstate']='Queued'
        return 'Queued',''
    state=st['jobstate']
    _check(state,'The linked Scheduler task is missing.')
    root=q.folder(dict(id=st['task']))
    if st['source_run']:
        _check(state=='Complete','The source task is no longer complete. Review the previous run.')
        _resolve(q,s,st,states,specs[s['kind']])
    if state in ('Failed','Cancelled'):
        return state,st['message'] or state
    if state=='Interrupted' and st['state'] in ('Pausing','Cancelling'):
        # Preserve stop intent even if the worker died before writing a request file.
        changes['continuations']=plan.get('retryLimit',1)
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
    if st['kind']=='library_build' and state in ('Paused','Interrupted'):
        import studio_library
        mark=studio_library.checkpoint(root,json.loads(st['params']))
        prior=json.loads(st['marks'] or '{}')
        if prior:
            _check(mark and (mark==prior or mark['records']>prior['records']),
                   'A previously verified library checkpoint changed or was lost.')
        if mark:
            changes['checkpoint']=f"{mark['records']} source records"
            changes['marks']=_dump(mark)
    if state=='Complete':
        if s['gate']!='complete':
            if st['kind']=='md_prepare' and not checked:
                import studio_dynamics as md
                for v in md._variants(json.loads(st['params'])['peptide']):
                    _model(root,v)
            digest=_archive(root)
            if st['kind']=='library_build' and not checked:
                _library_receipt(root,st)
                _check(_archive(root)==digest,'Library files changed during verification.')
            _check(not st['manifest'] or digest==st['manifest'],'The archived outputs changed. Restore the verified files.')
            changes['manifest']=digest
            if s['gate']=='review' and not st['approved']:
                return 'Review','Outputs verified. Approve this stage to continue.'
        return 'Complete',('Verified result from run '+st['source_run'] if st['source_run'] else '')
    if state in ('Queued','Held','Paused','Interrupted'):
        _resolve(q,s,st,states,specs[s['kind']])
        if state=='Interrupted' or (state in ('Held','Paused') and st['paused']):
            _resume(q,key,st,changes.get('checkpoint'),root,plan)
        elif state=='Queued' and st['paused']:
            changes['paused']=0
    return st['jobstate'],''


def _advance(q,row,specs):
    key=row['id']
    with q.db() as c:
        states=_rows(c,key)
    plan=json.loads(row['plan'])
    for s in _order(plan):
        st=states[s['id']]
        changes={}
        try:
            state,reason=_step(q,key,s,states,specs,changes,plan)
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
    if statuses<={'Complete','Skipped'}:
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
