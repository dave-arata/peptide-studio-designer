"""Shared desktop API for the docked and floating Scheduler.

The same catalog, validators, jobs and history power both desktop programs.
Reading a panel never starts a worker or contacts an SSH or Colab account.
"""
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import time

import studio_devices as devices
import studio_fleet as fleet

ACTIONS = frozenset(('chemistry','motion','track','siteRefine','siteResult','foldResult','evaluation','plans','catalog','structurePreview','search','fetch','import','submit','recover','deviceList',
                     'deviceProbe','deviceSave','deviceRemove','deviceAdd',
                     'colabStatus','colabConnect','colabSwitch'))
RATE = re.compile(r'(\d+(?:\.\d+)?)\s*ns/day\b')
ACTIVE = {'Running','Equilibrating','Starting','Pausing','Cancelling','Pause pending','Cancel pending','Analyzing'}
REPORTS = {'.txt','.log','.err','.json','.html','.png','.mp4','.pdb','.pdbqt','.npz','.sdf','.csv'}


def sources(q,c):
    result=[]
    for key,d in devices.registry(c).items():
        sample=devices.sample(c,key)
        age=time.time()-sample.get('checked',0)
        available=True if key=='local' else sample.get('available') if 0<=age<=180 else None
        result.append(dict(id=key,name=d['name'],gpu=d['gpu'],auto=d['auto'],available=available,
                           idleOnly=d.get('idleOnly',False),kinds=devices.supported(d)))
    enabled={k for d in result if d['auto'] for k in d['kinds']}
    result.insert(0,dict(id='auto',name='Automatic',gpu='',auto=True,available=None,kinds=sorted(enabled)))
    if fleet.has_cloud():
        result.append(dict(id='colab',name='Free Colab T4',gpu='Tesla T4',available=None,auto=False,
                           kinds=['md_dynamics']))
    return result


def _snapshot(q):
    import studio_bridge
    try:
        return getattr(studio_bridge,'desktop_data',studio_bridge.snapshot)()
    except (OSError,ValueError,TypeError,KeyError,RuntimeError):
        # A status file can temporarily be unreadable. Keep the queue usable.
        view=q.view()
        # Completed jobs stay reachable from Designer even if the optional
        # aggregate monitor has not written a status file yet.
        history=[]
        for row in sorted(view.get('items',[]),key=lambda j:j.get('updated',0),reverse=True):
            if not row.get('finished'):
                continue
            folder=row.get('folder')
            history.append(dict(sourceId='job:'+row['id'],title=row.get('name',''),
                taskType=row.get('title',''),state=row.get('state',''),stamp=row.get('stamp',''),
                detail=row.get('message',''),path=folder if folder and Path(folder).is_dir() else ''))
        return dict(queue=view,history=history,backups=[],note='Waiting for the next status update.',
                    free=shutil.disk_usage(q.ROOT).free/1024**3,updated=time.strftime('%H:%M:%S'))


def _speed(value):
    try:
        n=float(value)
        if 0<n<1e7 and math.isfinite(n):
            return n
    except (TypeError,ValueError):
        pass
    return None


def _measure(text):
    found=RATE.findall(text or '')
    return _speed(found[-1]) if found else None


def _receipt(group,r):
    # A refresh may insert, remove or reorder records before an Open click.
    identity=[group,r.get('sourceId'),r.get('ts'),r.get('stamp'),r.get('title'),r.get('path')]
    return group+'-'+hashlib.sha256(json.dumps(identity).encode()).hexdigest()[:32]


def _records(snapshot,group):
    result=[]
    for row in snapshot.get(group,()):
        source=row.get('sourceId') or ''
        result.append(dict(id=_receipt(group,row),stamp=row.get('stamp',''),title=row.get('title',''),
                           taskType=row.get('taskType',''),detail=row.get('detail',''),state=row.get('state',''),
                           sourceId=source,event=group=='history' and not source,canOpen=bool(row.get('path'))))
    return result


def _campaign(snapshot):
    result=[]
    for r in snapshot.get('campaign',()):
        row={k:r.get(k,'') for k in ('name','key','host','role','state','where','memory','completed',
                                    'checkpoint','message','eta','pct','actions')}
        row.update(id='campaign-'+str(r['key']),device=r['gpu'],rate=_speed(r.get('rate')),
                   canOpen=bool(r.get('folder') and Path(r['folder']).is_dir()),
                   canLog=bool(r.get('log') and Path(r['log']).is_file()))
        result.append(row)
    return result


def _job(q,c,r,linked,choices):
    job={k:r[k] for k in ('id','name','title','kind','device','target','assigned','state','pct',
                          'message','stamp','caption','peptide','updated')}
    settings=fleet.policy(c,r['id'])
    tool=linked['tool'] if linked else ''
    targets=[] if r.get('planned') else fleet.targets(r,choices)
    out=q.folder(r)
    if r['state']!='Running' and (out/'task.json').exists() and not (
            (out/'transfer-ready.json').is_file() and (out/'paused').is_file()):
        targets=[]
    speed=_measure(r['message']) if r['state'] in ACTIVE and not r['idle'] else None
    log=out/'task.log'
    last=None
    when=0
    # The dispatcher's last progress line may no longer contain ns/day during
    # checkpoint sync. Read a bounded tail, and never carry a rate across devices.
    if r['kind'] in ('md_dynamics','md_benchmark') and r['assigned'] and log.is_file():
        try:
            with log.open('rb') as stream:
                stream.seek(max(0,stream.seek(0,2)-32768))
                tail=stream.read().decode('utf8','replace')
            last=_measure(tail.rsplit(' Starting worker',1)[-1])
            when=log.stat().st_mtime
        except OSError:
            pass
    eta=''
    p=r['params']
    if speed and r['kind']=='md_dynamics' and 0<r['pct']<100:
        work=(p['eq_ps']/1000+p['production_ns'])*p['replicas']
        import studio_dynamics as md
        minutes=math.ceil(work*len(md._variants(p['peptide']))*(1-r['pct']/100)*1440/speed)
        eta=f'{minutes//60}h {minutes%60:02}m' if minutes>=60 else f'{minutes}m'
    job.update(designer=bool(linked),revision=linked['revision'] if linked else None,tool=tool,
               planned=bool(r.get('planned')),canEdit=not linked and not r.get('planned') and r['state'] in ('Held','Queued') and not out.exists(),
               idle=bool(r['idle']),canLog=log.is_file(),canOpen=out.is_dir(),rate=speed,lastRate=last,
               eta=eta,pausable=bool(r['pausable']),checkpoint=fleet.checkpoint(out),
               canFastest=not r.get('planned') and r['device']=='gpu' and fleet.movable(r['kind'],p),
               fastest=bool(settings['fastest']),pendingTarget=settings['pending'],
               targets=targets,canMove=len(targets)>1 and not settings['pending'],
               analysisSource=p.get('parent') if tool=='ensemble' else None,
               playable=tool in ('dynamics','ensemble') and r['state']=='Complete')
    return job,when


def _fleet(choices,items,campaign,measurements):
    result=[]
    for d in choices:
        key=d['id']
        if key=='auto':
            continue
        source={'local':'Local','colab':'Cloud'}.get(key,'SSH')
        linked=[j for j in items if (j['assigned'] or j['target'])==key and j['state'] not in ('Complete','Failed','Cancelled','Interrupted')]
        linked.extend(j for j in campaign if j['host']==key)
        active=[j for j in linked if j['state'] in ACTIVE and not j.get('idle')]
        reserved=any(j.get('idle') or j['state'] in ('Resuming','Waiting for GPU') for j in linked)
        live=next((j['rate'] for j in active if j.get('rate') and j.get('device')!='cpu'),None)
        last=_speed(measurements.get(key,(None,None))[1])
        available=True if active else d['available']
        if active:
            state,status='Active',' · '.join(j['name'] for j in active)
        elif reserved:
            state,status='Reserved','Waiting for idle or a free GPU'
        elif available is False:
            state,status='Unavailable','Connection check failed'
        else:
            state='Inactive'
            status=('Free capacity checked at launch' if key=='colab' else
                    'Ready' if available else 'Connection not checked recently')
        result.append(dict(id=key,name=d['name'],gpu=d['gpu'],source=source,active=bool(active),
                           state=state,status=status,rate=live,lastRate=last,available=available,
                           idleOnly=d.get('idleOnly',False),auto=d['auto'],jobIds=[j['id'] for j in linked]))
    return result


def read_queue(q):
    snapshot=_snapshot(q)
    view=snapshot['queue']
    if 'items' not in view:
        raise ValueError('The Scheduler returned an incomplete queue.')
    history=_records(snapshot,'history')
    backups=_records(snapshot,'backups')
    campaign=_campaign(snapshot)
    items=[]
    rates=dict(snapshot.get('lastRates',{}))
    with q.db() as c:
        choices=sources(q,c)
        for r in c.execute('SELECT device,speed,updated FROM throughput ORDER BY updated'):
            if r['updated']>rates.get(r['device'],(0,))[0] and _speed(r['speed']):
                rates[r['device']]=(r['updated'],r['speed'])
        links={r['id']:r for r in c.execute('SELECT id,tool,revision FROM designer_links')}
        for r in view['items']:
            job,when=_job(q,c,r,links.get(r['id']),choices)
            if job['device']=='gpu' and job['lastRate'] and when>rates.get(job['assigned'],(0,))[0]:
                rates[job['assigned']]=(when,job['lastRate'])
            items.append(job)
    import studio_tracked
    studio_tracked.append(q,items,history)
    summary=dict(name=snapshot.get('summaryName','Queue progress'),
                 **{k:snapshot.get(k,0 if k=='percent' else '') for k in ('percent','total','remaining','note')})
    return dict(connected=True,devices=choices,items=items,campaign=campaign,history=history,backups=backups,
                fleet=_fleet(choices,items,campaign,rates),backupTitle=snapshot.get('backupTitle','Outputs'),
                free=round(snapshot['free'],1),updated=snapshot['updated'],stale=view.get('stale',False),
                waiting=view.get('waiting',0),paused=view['paused'],status=view['status'],
                summary=studio_tracked.overview(items,campaign,summary,ACTIVE))


def _open_path(q,req):
    key=req.get('id')
    what=req.get('what')
    raw=None
    if what=='record':
        snapshot=_snapshot(q)
        for group in ('history','backups'):
            for r in snapshot.get(group,()):
                if _receipt(group,r)==key:
                    raw=r.get('path')
                    break
    elif what in ('log','output'):
        field='folder' if what=='output' else 'log'
        if isinstance(key,str) and key.startswith('campaign-'):
            for row in _snapshot(q).get('campaign',()):
                if key=='campaign-'+str(row['key']):
                    raw=row.get(field)
                    break
        else:
            for row in q.view()['items']:
                if row['id']==key:
                    raw=row.get(field)
                    break
    if not raw:
        raise ValueError('The selected result is unavailable. Refresh and try again.')
    path=Path(raw).resolve(strict=True)
    if not path.is_relative_to(q.ROOT.resolve()) or not (path.is_dir() or
            (path.is_file() and path.suffix.lower() in REPORTS)):
        raise ValueError('Choose a supported report inside this Scheduler installation.')
    return path


def _open(q,req):
    # The renderer supplies a record ID. Never accept a renderer-supplied shell path.
    path=_open_path(q,req)
    if path.is_dir() or path.suffix.lower() in ('.png','.html','.mp4'):
        os.startfile(str(path))
    elif path.suffix.lower() in ('.log','.json','.txt','.err'):
        subprocess.Popen([str(Path(os.environ['SystemRoot'])/'System32/notepad.exe'),str(path)],
                         stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    else:
        # The data file may have an external application associated with it.
        # Reveal the exact file, without invoking that application.
        subprocess.Popen([str(Path(os.environ['SystemRoot'])/'explorer.exe'),'/select,',str(path)],
                         stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    return dict(message='Opened '+path.name+'.')


def _catalog(q,req,result):
    # Keep paths local to the trusted task editor. No private key contents,
    # host fingerprints or raw credentials are returned to the renderer.
    outputs=[]
    counts={}
    for r in sorted(q.view()['items'],key=lambda r:r['updated'],reverse=True):
        kind=r['kind']
        if r['state']!='Complete' or counts.get(kind,0)>=20:
            continue
        folder=q.folder(r)
        if not folder.is_dir():
            continue
        counts[kind]=counts.get(kind,0)+1
        outputs.append(dict(name=r['name'],stamp=r['stamp'],kind=kind,folder=str(folder),
                            library=str(folder/'ready') if (folder/'ready').is_dir() else ''))
    result['outputs']=outputs
    saved=result.get('saved')
    if saved and saved.get('id') and not req.get('adapt'):
        with q.db() as c:
            saved['fastest']=bool(fleet.policy(c,saved['id'])['fastest'])


def _boltz_review(q,req):
    # Read-time checks belong here: the inference module is part of the
    # frozen plan fingerprint. Historical plans must keep the same input ID.
    import studio_boltz as b
    key=req.get('id')
    if not key or 'plan' in req or 'preview' in req:
        reply=b.reports(q,req)
        if isinstance(reply,dict) and reply.get('host') and 'preflight' in reply:
            import studio_paired_remote
            try:
                reply['preflight']['sshCPU']=studio_paired_remote.destination()
            except (OSError,ValueError,KeyError,TypeError,RuntimeError):
                pass
        return reply
    with q.db() as c:
        row=c.execute("SELECT id,params FROM jobs WHERE id=? AND kind=? AND state='Complete'",
                      (key,b.KIND)).fetchone()
    plan=json.loads(row['params']).get('planKey') if row else None
    if not plan:
        return b.reports(q,req)

    # The sealed JSON contains the recorded byte digests. Check both
    # saved outputs, including an unscorable pose retained for diagnosis.
    receipt=b.reports(q,dict(req,model=None))
    report=receipt['report']
    invalid='Recorded evaluation arms or pose references changed.'
    b.require(isinstance(report,dict) and report.get('planKey')==plan
              and report.get('arms')==list(b.panel.ARMS) and isinstance(report.get('direct'),dict),invalid)
    models=report['direct'].get('models')
    records=report.get('records')
    issues=report.get('issues')
    tags={'complex_'+arm for arm in b.panel.ARMS}
    b.require(isinstance(models,dict) and models and set(models)<=set(b.panel.ARMS)
              and isinstance(records,dict) and set(records)==tags
              and isinstance(issues,dict) and set(issues)==tags-{'complex_'+arm for arm in models},invalid)
    folder=q.folder(row)
    b.require(isinstance(key,str) and re.fullmatch('[0-9a-f]{32}',key) and
              folder.resolve()==q.HOME.resolve()/'jobs'/key,'Evaluation folder unavailable.')
    selected=req.get('model')
    response=None
    for arm in b.panel.ARMS:
        tag='complex_'+arm
        digest=records[tag]
        if arm in models:
            model=models[arm]
            b.require(isinstance(model,dict) and model.get('tag')==tag and model.get('sha256')==digest,invalid)
        else:
            b.require(isinstance(issues[tag],str),invalid)
            if digest is None:
                continue  # Inference failed before producing any file.
        b.require(isinstance(digest,str) and re.fullmatch('[0-9a-f]{64}',digest),invalid)
        path=folder/(tag+'.cif')
        changed='Saved evaluation pose unavailable or changed: '+tag+'.'
        try:
            b.require(not path.is_symlink() and path.is_file() and path.resolve().parent==folder.resolve()
                      and 0<path.stat().st_size<=b.panel.LIMIT,changed)
            with path.open('rb') as stream:
                data=stream.read(b.panel.LIMIT+1)
        except OSError as exc:
            raise ValueError(changed) from exc
        b.require(0<len(data)<=b.panel.LIMIT and b.sha(data)==digest,changed)
        if selected==tag and arm in models:
            response=dict(model=data.decode('utf8'),sha256=digest)
    if selected:
        b.require(response is not None,'The requested model failed geometry checks.')
        return response
    with q.db() as db:
        extra=q.setting(db,'boltz-quality:'+key)
    if extra:
        checks=json.loads(extra)
        receipt['structureChecks']={arm:r for arm,r in checks.items()
            if arm in b.panel.ARMS and records.get('complex_'+arm)==r.get('model')}
    return receipt


def _request(q,req):
    action=req.get('action')
    if action=='track':
        import studio_track
        return studio_track.request(q,req)
    if action=='motion':
        import studio_motion
        return studio_motion.request(q,req)
    if not isinstance(action,str) or action not in ACTIONS:
        raise ValueError('Unsupported Scheduler request.')
    if action.startswith('colab') and not fleet.has_cloud():
        raise ValueError('Colab is not installed in this Scheduler.')
    if action=='evaluation':
        if req.get('tracked') is not None:
            import studio_tracked
            return studio_tracked.report(q,req['tracked'],req.get('kind'))
        if req.get('kind')=='prepare_conformers':
            import studio_conformers
            return studio_conformers.reports(q,req)
        if req.get('kind')=='analysis_boltz':
            return _boltz_review(q,req)
        if req.get('kind')=='analysis_state_study':
            import studio_state_study
            return studio_state_study.reports(q,req)
        if req.get('kind')=='analysis_context_study':
            import studio_context_study
            return studio_context_study.reports(q,req)
        if req.get('kind')=='analysis_geometry_study':
            import studio_geometry_study
            return studio_geometry_study.reports(q,req)
        if req.get('kind')=='analysis_flex_validation':
            import studio_flex_validation
            return studio_flex_validation.reports(q,req)
        if req.get('kind')=='analysis_docking_audit':
            import studio_docking_audit
            return studio_docking_audit.reports(q,req)
        if req.get('kind')=='analysis_blind_recovery':
            import studio_recovery
            return studio_recovery.reports(q,req)
        import studio_evaluation
        return studio_evaluation.reports(q,req)
    result=q.request(req)
    if action=='catalog':
        _catalog(q,req,result)
    if action=='catalog' or action.startswith('device'):
        result.update(canColab=fleet.has_cloud(),schedulerRoot=str(q.ROOT))
    return result


def request(q,operation,req):
    if not isinstance(req,dict):
        raise ValueError('Invalid Scheduler request.')
    if operation=='queue':
        return read_queue(q)
    if operation=='partner':
        import studio_partner_task
        return studio_partner_task.request(q,req)
    if operation=='docking':
        import studio_ligand
        return studio_ligand.request(q,req)
    if operation=='request':
        return _request(q,req)
    if operation=='open':
        return _open(q,req)
    key=req.get('id','')
    action=req.get('action')
    if operation=='campaign':
        import studio_bridge
        if (not hasattr(studio_bridge,'apply') or action not in ('pause','resume','cancel')
                or not isinstance(key,str) or not re.fullmatch('campaign-[0-9]{1,8}',key)):
            raise ValueError('Choose a campaign task.')
        match=next((j for j in _campaign(_snapshot(q)) if j['id']==key),None)
        if not match or action not in match['actions']:
            raise ValueError('This task has changed state. Refresh before retrying.')
        if (action=='cancel' or (match['host']=='colab' and action=='resume')) and req.get('confirm') is not True:
            raise ValueError('Confirm this campaign action first.')
        return dict(message=studio_bridge.apply(match['key'],action))
    if operation=='change' and action in ('pauseQueue','startQueue'):
        q.change(action,'')
        return dict(message='Dispatch paused.' if action=='pauseQueue' else 'Dispatch resumed.')
    if not isinstance(key,str) or not re.fullmatch('[0-9a-f]{32}',key):
        raise ValueError('Choose a queue task.')
    if operation=='change' and action in ('release','pause','cancel','up','down','hold'):
        q.change(action,key,req.get('confirm') is True)
        return dict(message='Task updated.')
    if operation=='move':
        with q.db() as c:
            row=c.execute("SELECT params FROM jobs WHERE id=? AND kind='analysis_boltz'",(key,)).fetchone()
        if row and json.loads(row['params']).get('planKey'):
            raise ValueError('This paired evaluation is frozen on the original device.')
        return fleet.move(q,key,req.get('target'),req.get('fastest',False))
    if operation=='ensemble':
        import studio_ensemble
        return studio_ensemble.request(q,req)
    if operation=='playback':
        import studio_playback
        return studio_playback.request(q,req)
    raise ValueError('Unsupported queue operation.')
