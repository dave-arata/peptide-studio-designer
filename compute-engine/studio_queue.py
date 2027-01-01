"""Peptide Studio task catalog and local persistent run queue. Only registered tasks can run."""
import base64
import contextlib
import importlib
import json
import math
import os
from pathlib import Path
import sqlite3
import subprocess as sp
import sys
import time
import uuid

import studio_pdb
import studio_campaigns
import studio_protocols as protocols

ROOT=Path(__file__).resolve().parent
HOME=ROOT/'runs/studio-queue'
PY={'main':ROOT/'.venv/Scripts/python.exe','dock':ROOT/'.dockenv/Scripts/python.exe'}
MODULES=('studio_boltz','studio_site_sensitivity','studio_cofold_pilot','studio_state_study','studio_ligand_states','studio_context_study','studio_geometry_study','studio_flex_validation','studio_docking_audit','studio_recovery','studio_modes','studio_motion','studio_track','studio_site_refine','studio_variant_fold','studio_evaluation','studio_template_check','studio_volume','studio_loops','studio_variants','studio_surface','studio_partner_task','studio_designer','studio_ensemble','studio_dynamics','studio_structure','studio_measurements','studio_visuals','studio_screening','studio_library','studio_series','studio_conformers')
TERMINAL=('Complete','Failed','Cancelled','Interrupted')
ACTIVE=('Running','Pausing','Cancelling')
ROWS="""SELECT j.*,COALESCE(r.target,'local') AS target,COALESCE(r.assigned,'') AS assigned,
        COALESCE(r.idle,0) AS idle FROM jobs j LEFT JOIN routes r ON j.id=r.id """


def catalog():
    """Worker registry for both old tickets and generic tasks. The GUI uses protocols.menu."""
    specs={}
    for name in MODULES:
        mod=importlib.import_module(name)
        for original in mod.specs():
            s=dict(original,module=name)
            assert s['id'] not in specs and len(set(f['key'] for f in s['fields']))==len(s['fields'])
            specs[s['id']]=s
    return specs


def matches(f,params):
    for key,match in f.get('when',{}).items():
        val=params.get(key,'')
        if match=='__pdb__':
            if not str(val).lower().endswith('.pdb'):
                return False
        elif val not in (match if isinstance(match,list) else [match]):
            return False
    return True


def parse(f,v):
    kind,label=f['kind'],f['label']
    s=str(v).strip()
    if not s and f.get('optional'):
        return ''
    if not s:
        raise ValueError('Enter a value for '+label+'.')
    if kind in ('int','float'):
        try:
            n=(float if kind=='float' else int)(s)
            if not math.isfinite(n) or n<f.get('min',-math.inf) or n>f.get('max',math.inf):
                raise ValueError()
            return n
        except (OverflowError,ValueError):
            what='a whole number' if kind=='int' else 'a number'
            raise ValueError(f"Use {what} from {f.get('min','−∞')} to {f.get('max','∞')} for {label}.") from None
    if kind=='bool':
        if s.lower() not in ('true','false'):
            raise ValueError('Choose a value for '+label+'.')
        return s.lower()=='true'
    if kind in ('peptide','choice') and s not in f['options']:
        if kind=='peptide' and f.get('allowPdb'):
            import studio_structure
            for name,path in studio_structure.MODELS.items():
                if str(path)==s:
                    return studio_pdb.store(path.read_bytes(),name)
            return studio_pdb.import_local(s)
        raise ValueError('Select a listed option for '+label+'.')
    if kind in ('file','folder'):
        path=Path(s.strip('"')).expanduser().resolve()
        if not (path.is_file() if kind=='file' else path.is_dir()):
            raise ValueError('Choose an existing '+kind+' for '+label+'.')
        return str(path)
    if f.get('key')=='molBlock' or (f.get('key')=='query' and 'M  END' in s):
        s=str(v).replace('\r\n','\n')  # The first MDL title line may be blank.
    if len(s)>f.get('maxLength',4096) or '\x00' in s:
        raise ValueError('Invalid value for '+label+'.')
    return s


def validate(spec,values):
    host=None
    if spec['id']=='analysis_boltz' and 'pairHost' in values:
        values=dict(values)
        host=values.pop('pairHost')
        if not isinstance(host,str) or not host:
            raise ValueError('Select the SSH CPU explicitly.')
    fields=spec['fields']
    p={f['key']:f['default'] for f in fields}
    if set(values)-set(p):
        raise ValueError('Unexpected parameter. Reopen the task form.')
    # Evaluate parents before dependent fields, including forward references.
    done=set()
    while len(done)<len(fields):
        before=len(done)
        for f in fields:
            k=f['key']
            if k in done or not set(f.get('when',{}))<=done:
                continue
            if matches(f,p):
                p[k]=parse(f,values.get(k,p[k]))
            done.add(k)
        if len(done)==before:
            raise ValueError('Invalid parameter dependencies.')
    if not PY[spec['env']].is_file():
        raise ValueError('The computing environment is unavailable.')
    module=importlib.import_module(spec['module'])
    if host:
        import studio_paired_remote
        studio_paired_remote.validate(spec['id'],p,host)
    elif hasattr(module,'validate'):
        module.validate(spec['id'],p)
    return p


@contextlib.contextmanager
def db(write=False):
    HOME.mkdir(parents=True,exist_ok=True)
    con=sqlite3.connect(HOME/'tasks.sqlite3',timeout=6)
    con.row_factory=sqlite3.Row
    try:
        con.execute("""CREATE TABLE IF NOT EXISTS jobs (
            id TEXT PRIMARY KEY, seq INTEGER, kind TEXT, title TEXT, name TEXT, params TEXT, device TEXT,
            pausable INTEGER, state TEXT, message TEXT, pct REAL, created REAL, updated REAL)""")
        con.execute('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)')
        con.execute("""CREATE TABLE IF NOT EXISTS routes (
            id TEXT PRIMARY KEY, target TEXT NOT NULL, assigned TEXT NOT NULL DEFAULT '', idle INTEGER NOT NULL DEFAULT 0)""")
        import studio_link
        studio_link.install(con)
        import studio_fleet
        studio_fleet.install(con)
        studio_campaigns.install(con)
        con.execute('BEGIN IMMEDIATE' if write else 'BEGIN')
        yield con
        con.commit()
    finally:
        con.close()


def setting(c,k):
    r=c.execute('SELECT value FROM settings WHERE key=?',(k,)).fetchone()
    return r[0] if r else ''


def put(c,k,v):
    c.execute('INSERT OR REPLACE INTO settings VALUES (?,?)',(k,str(v)))


def setstate(c,key,state,message):
    c.execute('UPDATE jobs SET state=?, message=?, updated=? WHERE id=?',(state,message,time.time(),key))


def folder(row):
    return HOME/'jobs'/row['id']



def view():
    import studio_devices as devices
    if not (HOME/'tasks.sqlite3').exists():
        return dict(items=[],paused=False,waiting=0,status='Ready')
    with db() as c:
        rows=c.execute(ROWS+'ORDER BY j.seq').fetchall()
        frozen={r[0] for r in c.execute('SELECT id FROM designer_links')}
        planned={r[0] for r in c.execute('SELECT task FROM plan_stages WHERE task IS NOT NULL')}
        config=devices.registry(c)
        monitor=False
        paused=setting(c,'pause')=='1'
        monitor=monitor or (not paused and studio_campaigns.active(c))
        heart=float(setting(c,'heartbeat') or 0)
    now=time.time()
    running={(r['assigned'] or r['target'],r['device']) for r in rows if r['state'] in ACTIVE}
    pending=[r for r in rows if r['state']=='Queued']
    stale=bool(running or (pending and not paused) or monitor) and now-heart>30
    items=[]
    engines=catalog()
    for r in rows:
        row=dict(r,designer=r['id'] in frozen,planned=r['id'] in planned)
        row['taskType']=protocols.family(row['kind'])
        row['title']=engines.get(row['taskType'],{}).get('title',row['title'])
        row['caption']=devices.label(row,config)
        row['params']=json.loads(r['params'])
        if r['kind']=='analysis_boltz' and row['params'].get('planKey'):
            row['planned']=True
            if row['params'].get('pairHost'):
                row['caption']='SSH CPU · '+row['params']['pairHost'].split('@')[-1]
        row['finished']=r['state'] in TERMINAL
        row['stamp']=time.strftime('%b %d, %I:%M %p',time.localtime(r['updated']))
        row['folder']=str(folder(r))
        row['log']=str(folder(r)/'task.log')
        selected=str(row['params'].get('peptide','') or row['params'].get('model',''))
        if selected in ('Prepared receptor file','Receptor folder'):
            selected=row['params'].get('receptor','') or row['params'].get('receptors','')
        row['peptide']=Path(selected).stem
        if selected.lower().endswith('.pdb') and Path(selected).parent==studio_pdb.CACHE:
            row['peptide']=row['peptide'].rsplit('-',1)[0]+' · PDB'
        if r['state']=='Queued':
            row['message']=('Queue paused' if paused else
                            'Waiting for the preceding task on this device.' if (r['assigned'] or r['target'],r['device']) in running else
                            r['message'] or 'Ready to start.')
        if stale and r['state'] in ACTIVE:
            row['message']='Checking background worker…'
        items.append(row)
    return dict(items=items,paused=paused,waiting=len(pending),stale=stale,
                status='Dispatch paused' if paused else 'Checking worker' if stale else 'Ready')


def wake():
    # No console and no dependency on an open app window. The byte lock elects one scheduler.
    HOME.mkdir(parents=True,exist_ok=True)
    with (HOME/'dispatcher.log').open('ab') as log:
        sp.Popen([str(PY['main']),'-X','utf8','-u','-B',str(ROOT/'studio_dispatch.py')],cwd=ROOT,
                 stdin=sp.DEVNULL,stdout=log,stderr=log,creationflags=sp.CREATE_NO_WINDOW)


def _paired_attempt(c,p):
    # The read and insert must share the same BEGIN IMMEDIATE transaction.
    # The slot remains spent even if the first attempt failed or was canceled.
    tag=p['planKey']
    slot=tag.rsplit('.',1)[0]+'.'
    if not 1<=int(slot.split('.')[1])<=32:
        raise ValueError('Choose a registered evaluation row from 1 to 32.')
    for item in c.execute("SELECT id,state,params FROM jobs WHERE kind='analysis_boltz' AND params LIKE ? ORDER BY created,seq",
                          ('%'+slot+'%',)):
        saved=json.loads(item['params'])
        prior=saved.get('planKey','')
        if not prior.startswith(slot):
            continue
        if prior!=tag or any(saved.get(k)!=p[k] for k in ('platform','seed','physics','samples')):
            raise ValueError('This evaluation row already has different inputs or settings. Review the first attempt.')
        return dict(id=item['id'],created=False,state=item['state'])


def submit(req, *, designer=None, campaign=None):
    import studio_link
    import studio_devices as devices
    engines=catalog()
    spec=engines[req['kind']]
    task=engines[protocols.family(req['kind'])]
    p=validate(spec,req['params'])
    paired=spec['id']=='analysis_boltz' and bool(p.get('planKey'))
    if paired and (req.get('hold') is not True or req.get('target','local')!='local' or req.get('edit')
                   or req.get('fastest') or designer is not None or campaign is not None):
        raise ValueError('Submit paired evaluations as new held local tasks from the frozen plan.')
    device='cpu' if p.get('platform')=='CPU' else spec['resource']
    if spec['id']=='analysis_boltz' and p.get('platform')!='CUDA':
        device='cpu'
    name=req.get('name','').strip()[:100] or spec['title']
    if not name.isprintable():
        raise ValueError('Enter a one-line task name.')
    now=time.time()
    key=uuid.uuid4().hex
    state='Held' if req.get('hold') else 'Queued'
    target=req.get('target','local')
    with db(True) as c:
        devices.check_target(target,spec['id'],p,c)
        if paired:
            previous=_paired_attempt(c,p)
            if previous:
                return previous
        if designer is not None:
            if state!='Held' or req.get('edit'):
                raise ValueError('Designer jobs require a held submission.')
            existing=studio_link.find(c,designer['key'])
            if existing and existing['state'] not in studio_link.RETRY:
                return {'id':existing['id'],'created':False}
        seq=c.execute('SELECT COALESCE(MAX(seq),0)+1 FROM jobs').fetchone()[0]
        if req.get('edit'):
            if studio_campaigns.owned(c,req['edit']):
                raise ValueError('This campaign stage is frozen. Duplicate the plan to change settings.')
            if studio_link.one(c,req['edit']):
                raise ValueError('Designer snapshots are frozen. Change settings in Designer or duplicate as a standalone task.')
            old=c.execute('SELECT * FROM jobs WHERE id=?',(req['edit'],)).fetchone()
            if not old or old['state'] not in ('Held','Queued') or folder(old).exists():
                raise ValueError('The job has already started. Use Duplicate for a new run.')
            if old['kind']=='analysis_boltz' and json.loads(old['params']).get('planKey'):
                raise ValueError('This paired evaluation is frozen. Duplicate it for a separate prediction.')
            key,seq=old['id'],old['seq']
        c.execute('INSERT OR REPLACE INTO jobs VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
            (key,seq,spec['id'],task['title'],name,json.dumps(p),device,int(spec.get('pausable',False)),
             state,'Release to queue this task.' if state=='Held' else '',0,now,now))
        c.execute('INSERT OR REPLACE INTO routes(id,target) VALUES(?,?)',(key,target))
        import studio_fleet
        studio_fleet.set_policy(c,key,spec['id'],p,target,req.get('fastest',False))
        if designer is not None:
            studio_link.link(c,key,designer,p)
        if campaign is not None:
            studio_campaigns.attach(c,key,campaign)
        if p.get('peptide') and p.get('peptide') not in ('Prepared receptor file','Receptor folder'):
            recent=json.loads(setting(c,'recent') or '[]')
            put(c,'recent',json.dumps(([p['peptide']]+[x for x in recent if x!=p['peptide']])[:12]))
    # A submission receipt is the only authority for undo. A matched snapshot
    # or an edit belongs to the original submitter, even while still held.
    receipt={'id':key}
    if paired or designer is not None or req.get('receipt') is True:
        receipt['created']=not bool(req.get('edit'))
    if state=='Queued' and campaign is None:
        try:
            wake()
        except OSError as exc:
            receipt['warning']=f'Task saved. Background startup failed ({exc}). The scheduler will retry automatically.'
    return receipt


def change(action,key,confirm=False):
    with db(True) as c:
        if action in ('pauseQueue','startQueue'):
            put(c,'pause',int(action=='pauseQueue'))
        else:
            r=c.execute(ROWS+'WHERE j.id=?',(key,)).fetchone()
            if not r:
                raise ValueError('Select a task.')
            state=r['state']
            if action=='release':
                reason=studio_campaigns.blocked(c,key)
                if reason:
                    raise ValueError(reason)
            if action=='hold' and state=='Queued':
                setstate(c,key,'Held','Release to queue this task.')
            elif action=='release' and state in ('Held','Paused'):
                setstate(c,key,'Queued','')
            elif action=='pause' and state=='Running' and r['pausable']:
                setstate(c,key,'Pausing','Waiting for a saved checkpoint.')
            elif action=='cancel' and state in ('Running','Pausing'):
                setstate(c,key,'Cancelling','Stopping this job. Existing files are retained.')
            elif action=='cancel' and state in ('Held','Queued','Paused'):
                setstate(c,key,'Cancelled','Cancelled by user.')
            elif action in ('up','down') and state in ('Queued','Held','Paused'):
                direction='< ? ORDER BY seq DESC' if action=='up' else '> ? ORDER BY seq ASC'
                other=c.execute("SELECT seq,id FROM jobs WHERE state IN ('Queued','Held','Paused') AND seq "+direction+" LIMIT 1",(r['seq'],)).fetchone()
                if other:
                    c.executemany('UPDATE jobs SET seq=? WHERE id=?',[(r['seq'],other['id']),(other['seq'],key)])
            else:
                raise ValueError('This task has changed state. Refresh and try again.')
            if action in ('hold','cancel','release','pause'):
                c.execute('UPDATE routes SET idle=0 WHERE id=?',(key,))
    if action in ('release','startQueue','pause','cancel'):
        wake()
    return {'id':key}


def request(req):
    import studio_devices as devices
    action=req['action']
    if action.startswith(('device',)):
        return devices.request(req)
    if action=='chemistry':
        import studio_artifacts
        return studio_artifacts.local_request(sys.modules[__name__],req)
    if action=='plans':
        return studio_campaigns.request(sys.modules[__name__],req)
    if action=='catalog':
        engines=catalog()
        selection=None
        source=req.get('saved') or ''
        with db() as c:
            recent=json.loads(setting(c,'recent') or '[]')
            if source.startswith('job:'):
                item=c.execute(ROWS+'WHERE j.id=?',(source[4:],)).fetchone()
                if item is None:
                    raise ValueError('This task is no longer in the queue history.')
                selection=dict(id=item['id'],kind=item['kind'],name=item['name'],params=json.loads(item['params']),
                               target=item['target'],state=item['state'])
        if source and not selection:
            raise ValueError('Choose a saved task in Task history.')
        cached=sorted(studio_pdb.CACHE.glob('*.pdb'),key=lambda p:p.stat().st_mtime,reverse=True)
        recent.extend(str(p) for p in cached[:10] if str(p) not in recent)
        if selection and selection['kind']=='dock_vina' and not req.get('adapt') and source.startswith('job:'):
            import studio_ligand
            studio_ligand.standalone(sys.modules[__name__],selection)
        if selection and selection['kind']=='analysis_boltz' and selection['params'].get('planKey'):
            # Repeat, copy and template are ordinary predictions outside the register.
            selection['params']=dict(selection['params'],planKey='')
            selection['params'].pop('pairHost',None)
        result=protocols.catalog_reply(engines,selection,req.get('adapt') is True)
        import studio_ensemble
        studio_ensemble.populate(result,sys.modules[__name__])
        import studio_motion
        studio_motion.populate(result,sys.modules[__name__])
        import studio_artifacts
        result['artifacts']=studio_artifacts.contract({t['id']:t for t in result['types']})
        return dict(result,recent=recent,devices=devices.list_devices())
    if action in ('siteRefine','siteResult'):
        import studio_site_refine
        fn=studio_site_refine.submit if action=='siteRefine' else studio_site_refine.result
        return fn(sys.modules[__name__],req)
    if action=='foldResult':
        import studio_variant_fold
        return studio_variant_fold.result(sys.modules[__name__],req)
    if action=='search':
        return studio_pdb.search(req.get('query',''),req.get('start',0),req.get('filters'))
    if action=='structurePreview':
        return studio_pdb.preview(req['code'])
    if action=='fetch':
        return dict(path=studio_pdb.download(req['code']))
    if action=='import':
        return dict(path=studio_pdb.import_local(req['path']))
    if action=='submit':
        return submit(req)
    if action=='recover':
        if view().get('stale'):
            wake()
        return {}
    return change(action,req.get('id',''),req.get('confirm') is True)


if __name__=='__main__':
    try:
        req=json.loads(base64.b64decode(sys.stdin.readline()))
        print(json.dumps(request(req),allow_nan=False))
    except Exception as exc:
        print(json.dumps({'error':str(exc) or 'Task request failed.'}))
        sys.exit(1)
