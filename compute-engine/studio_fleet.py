"""Device selection and job transitions. The dispatcher is the sole owner of active moves."""
import json
from pathlib import Path
import re
import time
import studio_devices as devices


def install(c):
    c.execute("""CREATE TABLE IF NOT EXISTS placement (
        id TEXT PRIMARY KEY, fastest INTEGER DEFAULT 0, pending TEXT DEFAULT '',
        since REAL DEFAULT 0, observed REAL DEFAULT 0, previous TEXT DEFAULT '')""")
    c.execute("""CREATE TABLE IF NOT EXISTS throughput (
        device TEXT, model TEXT, speed REAL, samples INTEGER, updated REAL,
        PRIMARY KEY(device,model))""")


def policy(c,key):
    r=c.execute('SELECT * FROM placement WHERE id=?',(key,)).fetchone()
    return dict(r) if r else dict(fastest=0,pending='',since=0,previous='',observed=0)


def has_cloud():
    return hasattr(devices,'COLAB_PY') and devices.COLAB_PY.is_file()


def cloud_ok(p):
    import studio_dynamics as md
    return (has_cloud() and p.get('platform')=='CUDA' and p.get('replicas')==1 and p.get('portable')
            and p.get('production_ns',1001)<=25 and p.get('interval')==20 and
            ((p.get('source')==md.SETUP and md._variants(p['peptide'])==['PDB']) or (p.get('source')==md.AUTO and p.get('peptide') in md.PEPTIDES)))


def movable(kind,p):
    import studio_dynamics as md
    return kind==md.MD and p.get('portable') and p.get('source') in (md.SETUP,md.AUTO,md.BUILD)


def checkpoint(folder):
    try:
        recent=sorted(folder.glob('runs/*/state_*.xml.gz'),key=lambda f:f.stat().st_mtime)
        if not recent:
            return ''
        f=recent[-1]
        end=int(f.name.split('_')[1].split('.')[0])
        return f'{end:,} ps · '+time.strftime('%H:%M:%S',time.localtime(f.stat().st_mtime))
    except (OSError,IndexError,ValueError):
        return ''


def targets(row,choices):
    if row['state'] not in ('Held','Queued','Running','Paused'):
        return []
    p=row['params'] if isinstance(row['params'],dict) else json.loads(row['params'])
    if row['state'] in ('Running','Paused') and not movable(row['kind'],p):
        return []
    fixed=devices.location(row['kind'],p)
    return [d['id'] for d in choices if row['kind'] in d['kinds']
            and (not fixed or d['id']==fixed)
            and (d['id']!='colab' or cloud_ok(p))]


def set_policy(c,key,kind,p,target,fastest):
    if type(fastest)!=bool or (fastest and
            (target not in ('auto','colab') or not movable(kind,p) or p.get('platform')!='CUDA')):
        raise ValueError('Fastest requires automatic CUDA dynamics with portable checkpoints.')
    c.execute('INSERT OR REPLACE INTO placement(id,fastest) VALUES(?,?)',(key,int(fastest)))


def set_target(c,key,target):
    c.execute("UPDATE routes SET target=?,assigned='',idle=0 WHERE id=?",(target,key))
    c.execute("UPDATE placement SET pending='' WHERE id=?",(key,))


def move(q,key,target,fastest=False):
    import studio_panel
    import studio_campaigns
    with q.db(True) as c:
        if studio_campaigns.owned(c,key):
            raise ValueError('The campaign fixes this destination. Duplicate the plan to choose another worker.')
        r=c.execute(q.ROWS+'WHERE j.id=?',(key,)).fetchone()
        if not r or target not in targets(r,studio_panel.sources(q,c)):
            raise ValueError('Choose an eligible destination. Running jobs need portable dynamics checkpoints.')
        p=json.loads(r['params'])
        out=q.folder(r)
        if ((out/'task.json').exists() and not movable(r['kind'],p)) or policy(c,key)['pending']:
            raise ValueError('This task cannot change device at this point.')
        live_cloud=r['state']=='Running' and r['assigned']=='colab'
        if r['state']!='Running' and (out/'task.json').exists() and not ((out/'transfer-ready.json').is_file() and (out/'paused').is_file()):
            raise ValueError('The current device has not saved a verified handoff yet.')
        if (out/'cloud-uncertain').exists() and not live_cloud:
            raise ValueError('Check the previous Colab session before transferring.')
        devices.check_target(target,r['kind'],dict(p),c)
        set_policy(c,key,r['kind'],p,target,fastest)
        state=r['state']
        if state=='Running':
            if target==r['assigned']:
                c.execute('UPDATE routes SET target=? WHERE id=?',(target,key))
                return dict(message='This task is already on that computer.')
            if target=='auto' and r['assigned']!='colab':
                c.execute("UPDATE routes SET target='auto' WHERE id=?",(key,))
                return dict(message='Automatic placement updated for this run.')
            message='Waiting for the next safe checkpoint before switching devices.'
            c.execute('UPDATE placement SET pending=? WHERE id=?',(target,key))
            q.setstate(c,key,'Pausing',message)
        else:
            set_target(c,key,target)
            if target=='colab':
                state='Held'
            message=('Release to confirm a free T4 session.' if target=='colab'
                     else 'Destination updated. Resume when ready.' if state=='Paused'
                     else 'Destination updated.')
            q.setstate(c,key,state,message)
    if state in ('Queued','Running'):
        q.wake()
    return dict(message=message)


def model_key(p):
    # Preparation folders are immutable per system. Group repeated runs on the same system.
    import studio_dynamics as md
    system=p.get('previous') if p.get('source')==md.SETUP else p.get('peptide')
    return json.dumps([system,p.get('source'),p.get('chain'),p.get('dt'),p.get('mode'),
                       p.get('stride'),p.get('platform'),p.get('interval')],separators=(',',':'))


def record(c,r,detail):
    if r['kind']!='md_dynamics' or r['device']!='gpu' or not r['assigned']:
        return
    match=re.search(r'(\d+(?:\.\d+)?) ns/day',detail)
    if not match or not 0<float(match[1])<1e7:
        return
    speed=float(match[1])
    now=time.time()
    c.execute("""INSERT INTO throughput VALUES(?,?,?,1,?)
        ON CONFLICT(device,model) DO UPDATE SET speed=0.7*throughput.speed+0.3*excluded.speed,
        samples=throughput.samples+1,updated=excluded.updated""",
              (r['assigned'],model_key(json.loads(r['params'])),speed,now))
    c.execute('UPDATE placement SET observed=? WHERE id=?',(now,r['id']))


def speeds(c,r):
    return {v['device']:v['speed'] for v in c.execute(
        'SELECT * FROM throughput WHERE model=? AND updated>? AND samples>=2',
        (model_key(json.loads(r['params'])),time.time()-30*86400))}


def estimates(c,r):
    # Use relative rates from the same calibration workload only. Never compare
    # absolute ns/day between unrelated protein systems.
    score=speeds(c,r)
    if not hasattr(devices,'calibration'):
        return score
    profile=devices.calibration()
    common=set(profile).intersection(score)
    ref=r['assigned'] if r['assigned'] in common else next(iter(sorted(common)),None)
    if not ref:
        return score or profile
    ratio=score[ref]/profile[ref]
    return {**{k:ratio*v for k,v in profile.items()},**score}


def rank(c,r,order):
    if r['target']!='auto' or r['device']!='gpu' or not policy(c,r['id'])['fastest']:
        return order
    score=estimates(c,r)
    return sorted(order,key=lambda key:-score.get(key,0))


def consider(c,r,busy,config):
    """Change a live assignment only after measuring the current workload."""
    if r['state']!='Running' or r['device']!='gpu' or r['kind']!='md_dynamics':
        return False
    opts=policy(c,r['id'])
    if not opts['fastest'] or opts['pending'] or not r['assigned'] or r['pct']>=95:
        return False
    now=time.time()
    # Poll in the dispatcher, never through an open GUI. Idle or reserved devices are excluded.
    if now-opts['since']<120 or opts['observed']<opts['since']:
        return False
    score=estimates(c,r)
    current=speeds(c,r).get(r['assigned'])
    if not current:
        return False
    for key in sorted(config,key=lambda i:-score.get(i,0)):
        if not config[key]['auto'] or (key,'gpu') in busy or score.get(key,0)<current*1.20:
            continue
        candidate=dict(r,target=key,assigned='')
        chosen,_=devices.route(c,candidate,busy)
        if not chosen:
            continue
        # Retain automatic placement after the move. The scheduler rechecks availability.
        c.execute("UPDATE placement SET pending='auto' WHERE id=?",(r['id'],))
        c.execute('UPDATE routes SET idle=0 WHERE id=?',(r['id'],))
        import studio_queue as q
        q.setstate(c,r['id'],'Pausing','A faster GPU is free. Saving a transfer checkpoint.')
        return True
    return False


def stopped(q,c,r,code,host,out):
    """Only acknowledge relinquished workers. A failed or cancelled job is never relaunched."""
    opts=policy(c,r['id'])
    pending=opts['pending']
    if r['state']=='Cancelling':
        c.execute("UPDATE placement SET pending='' WHERE id=?",(r['id'],))
        return False
    if code==76 and host=='colab':
        if not (out/'transfer-ready.json').is_file() or not (out/'paused').is_file() or (out/'cloud-uncertain').exists():
            c.execute("UPDATE placement SET pending='' WHERE id=?",(r['id'],))
            q.setstate(c,r['id'],'Held','T4 interrupted without a confirmed handoff. Verify the local backup and session.')
            return True
        if r['state']=='Pausing':
            if not pending:
                q.setstate(c,r['id'],'Paused','T4 stopped. Verified local checkpoint saved.')
                return True
            code=0
    if code==76 and host=='colab' and r['state']=='Running':
        set_target(c,r['id'],'auto')
        c.execute('UPDATE placement SET fastest=1 WHERE id=?',(r['id'],))
        q.setstate(c,r['id'],'Queued','T4 interrupted. Continuing on a free computer from the last verified local copy.')
        return True
    if pending and not code and (out/'paused').is_file():
        if not (out/'transfer-ready.json').is_file() or (out/'cloud-uncertain').exists():
            c.execute("UPDATE placement SET pending='' WHERE id=?",(r['id'],))
            q.setstate(c,r['id'],'Held','Worker stopped without a verified handoff. Inspect the latest checkpoint.')
            return True
        set_target(c,r['id'],pending)
        state='Held' if pending=='colab' else 'Queued'
        q.setstate(c,r['id'],state,'Release to confirm a free T4 session.' if pending=='colab'
                   else 'Transfer checkpoint saved. Waiting for a compatible device.')
        return True
    if pending:
        c.execute("UPDATE placement SET pending='' WHERE id=?",(r['id'],))
    return False
