"""Local device registry, read-only telemetry and consent-based task placement."""
import ctypes
from ctypes import wintypes
import json
import os
from pathlib import Path
import re
import subprocess
import time
import uuid
from concurrent.futures import ThreadPoolExecutor

import studio_queue as q

SSH_PY=q.PY['main']
MD=('md_dynamics','md_prepare','md_benchmark')
REMOTE=(*MD,'analysis_cpu_panel','inspect','design_relax','analysis_replicas','analysis_surface','analysis_variants','analysis_loops','analysis_volume','partner_search')
REGISTRY='devices-v1'
POOL=ThreadPoolExecutor(max_workers=5,thread_name_prefix='device')
calls={}

def builtin():
    base=[('local','This computer','Local GPU','Windows','','')]
    return {i:dict(id=i,name=name,gpu=gpu,os=system,host=host,user=user,port=22,
                   auto=True,idleOnly=False,minutes=5,custom=False) for i,name,gpu,system,host,user in base}


def registry(c):
    return json.loads(q.setting(c,REGISTRY) or 'null') or builtin()


def idle_seconds():
    class LastInput(ctypes.Structure):
        _fields_=[('cbSize',wintypes.UINT),('dwTime',wintypes.DWORD)]
    mark=LastInput(ctypes.sizeof(LastInput),0)
    if not ctypes.windll.user32.GetLastInputInfo(ctypes.byref(mark)):
        return None
    return ((ctypes.windll.kernel32.GetTickCount()-mark.dwTime)&0xffffffff)//1000


def invoke(python,file,command,data,timeout):
    if not python.is_file():
        raise ValueError('Required runtime is missing. Check the Peptide Studio installation.')
    child=subprocess.run([str(python),'-B','-X','utf8',str(q.ROOT/file),command],
                         cwd=q.ROOT,input=json.dumps(data).encode(),capture_output=True,
                         creationflags=subprocess.CREATE_NO_WINDOW,timeout=timeout,
                         env=dict(os.environ,OPENBLAS_NUM_THREADS='1',OMP_NUM_THREADS='1',MKL_NUM_THREADS='1'))
    try:
        row=json.loads(child.stdout.decode('utf-8').strip().splitlines()[-1])
    except (ValueError,IndexError):
        raise RuntimeError('No valid response from '+file+'. Check the connection and installed runtime.') from None
    if child.returncode or row.get('error'):
        raise ValueError(row.get('error') or row.get('message') or 'Connection failed.')
    return row


def ssh(command,d):
    return invoke(SSH_PY,'studio_ssh.py',command,d,1200 if command=='add' else 55)


def safe_fields(d):
    return {k:d[k] for k in ('id','name','gpu','host','user','port','os','fingerprint','key') if k in d}


def _probe(d,light=False):
    if d['id']=='local':
        return dict(available=True,idle=idle_seconds(),message='This computer',checked=time.time())
    try:
        raw=ssh('idle' if light else 'probe',safe_fields(d))
        if not light and raw.get('idle') is None and d['idleOnly']:
            raw['idle']=ssh('idle',safe_fields(d)).get('idle')
        return dict(available=bool(raw.get('available',light)),idle=raw.get('idle'),
                    message=raw.get('message') or 'SSH connected',checked=time.time(),gpu=raw.get('gpu') or d['gpu'])
    except Exception as exc:
        return dict(available=False,idle=None,message=str(exc)[:230],checked=time.time())


def query(d,light=False):
    result=_probe(d,light)
    with q.db(True) as c:
        if light:
            old=sample(c,d['id'])
            old.update(idle=result.get('idle'),inputTime=result['checked'])
            result=old
        else:
            result['inputTime']=result['checked']
        q.put(c,'probe_'+d['id'],json.dumps(result))
    return result


def sample(c,key):
    return json.loads(q.setting(c,'probe_'+key) or '{}')


def ask(d,light=False):
    tag=d['id']
    if tag not in calls or calls[tag].done():
        calls[tag]=POOL.submit(query,d,light)


def idle_block(c,d):
    if not d['idleOnly']:
        return ''
    if d['id']=='local':
        elapsed=idle_seconds()
    else:
        row=sample(c,d['id'])
        age=time.time()-row.get('inputTime',0)
        if age>8:
            ask(d,True)
        elapsed=row.get('idle') if 0<=age<35 else None
    if not isinstance(elapsed,(int,float)) or elapsed<0:
        return 'Waiting for reliable idle information.'
    if elapsed<d['minutes']*60:
        return f"Waiting for {d['minutes']} min without keyboard or mouse activity."
    return ''


def supported(d):
    if d['id']=='local':
        return list(q.catalog())
    return list(REMOTE)


def list_devices():
    with q.db() as c:
        config=registry(c)
        result=[]
        for key,d in config.items():
            if key=='local':
                row=_probe(d)
                row['inputTime']=row['checked']
            else:
                row=sample(c,key)
            res=''
            age=time.time()-row.get('checked',0)
            text=row.get('message','Click Test connection to check this device.')
            if age>180 and 'checked' in row:
                text='Last check at '+time.strftime('%I:%M %p',time.localtime(row['checked']))+' · '+text
            seconds=row.get('idle') if time.time()-row.get('inputTime',0)<40 else None
            result.append(dict({k:v for k,v in d.items() if k not in ('key','fingerprint')},
                idle=seconds if seconds is not None else -1,available=bool(row.get('available') and age<=180),
                reserved=res,checked=row.get('checked'),info=text,types=supported(d),idleStatus=q.setting(c,'activity_'+key)))
        return result


def request(req):
    action=req['action']
    key=req.get('id')
    message=''
    if action=='deviceProbe':
        with q.db() as c:
            d=registry(c)[key]
        result=query(d)
        message=result['message']
    elif action=='deviceAdd':
        key='ssh-'+uuid.uuid4().hex[:12]
        d=dict(id=key,host=req['host'].strip(),user=req['user'].strip(),port=int(req['port']),
               key=req.get('key','').strip(),fingerprint=req['fingerprint'].strip(),os=req['os'])
        if not d['host'] or not d['user'] or not 0<d['port']<65536 or d['os'] not in ('Windows','Linux'):
            raise ValueError('Enter a host, SSH user, operating system and port.')
        if not re.fullmatch(r'SHA256:[a-zA-Z0-9+/]{43}',d['fingerprint']):
            raise ValueError('Enter the ED25519 host fingerprint from the new machine.')
        if d['key'] and not Path(d['key']).is_file():
            raise ValueError('Choose an existing local SSH key.')
        verify_unique(d)
        result=ssh('add',d)
        if not result.get('available'):
            raise ValueError(result.get('message') or 'Could not verify the remote compute environment.')
        d.update(name=req.get('name','').strip()[:60] or result['name'],gpu=result['gpu'],
                 auto=True,idleOnly=False,minutes=5,custom=True)
        with q.db(True) as c:
            all_devices=registry(c)
            unique(d,all_devices)
            all_devices[key]=d
            q.put(c,REGISTRY,json.dumps(all_devices))
            q.put(c,'probe_'+key,json.dumps(dict(available=True,checked=time.time(),inputTime=time.time(),
                  idle=result.get('idle'),message=result.get('message') or 'SSH connected')))
        message='Device verified and added.'
    elif action in ('deviceSave','deviceRemove'):
        with q.db(True) as c:
            config=registry(c)
            d=config[key]
            if action=='deviceRemove':
                if not d.get('custom'):
                    raise ValueError('Local devices cannot be removed. Disable automatic placement instead.')
                if c.execute("""SELECT 1 FROM jobs j JOIN routes r ON j.id=r.id
                     WHERE (r.assigned=? OR r.target=?) AND j.state NOT IN ('Complete','Failed','Cancelled')""",(key,key)).fetchone():
                    raise ValueError('Resolve queued and paused tasks on that device first.')
                del config[key]
                message='Device removed from this scheduler.'
            else:
                if not 1<=int(req['minutes'])<=240:
                    raise ValueError('Choose between 1 and 240 idle minutes.')
                if type(req['auto']) is not bool or type(req['idleOnly']) is not bool:
                    raise ValueError('Invalid device settings.')
                d.update(auto=req['auto'],idleOnly=req['idleOnly'],minutes=int(req['minutes']))
                message='Saved settings for '+d['name']+'.'
            q.put(c,REGISTRY,json.dumps(config))
        q.wake()
    elif action!='deviceList':
        raise ValueError('Unknown device action.')
    return dict(devices=list_devices(),message=message,id=key)


def unique(d,devices):
    if any(d['host'].lower()==r['host'].lower() or d['fingerprint']==r.get('fingerprint') for r in devices.values()):
        raise ValueError('This device is already registered.')


def verify_unique(d):
    with q.db() as c:
        unique(d,registry(c))


def location(kind,params):
    """Native restart only works on the original host and platform."""
    source=params.get('source','')
    if kind!='md_dynamics':
        return ''
    if source=='Extend a Studio dynamics job':
        file=Path(params['previous'])/'task.json'
        return json.loads(file.read_bytes()).get('target','local') if file.is_file() else 'local'
    return ''


def check_target(target,kind,p,c):
    devices=registry(c)
    fixed=location(kind,p)
    if fixed and target not in ('auto',fixed):
        raise ValueError('Choose Automatic to use the required device for this task.')
    if target=='auto':
        if fixed and fixed not in devices:
            raise ValueError('The previous run’s device is unavailable.')
        if not any(kind in supported(d) and (d['auto'] or d['id']==fixed) for d in devices.values()):
            raise ValueError('No compatible computer has automatic assignment enabled. Select one explicitly.')
        return
    if target not in devices or kind not in supported(devices[target]):
        raise ValueError('Select a device that supports this task type.')


def route(c,r,busy):
    """Resolve without blocking the SQLite transaction on SSH."""
    config=registry(c)
    requested=r['assigned'] or r['target'] or 'local'
    forced=location(r['kind'],json.loads(r['params']))
    if forced:
        requested=forced
    reasons=[]
    order=['local']
    import studio_fleet
    for key in studio_fleet.rank(c,r,list(dict.fromkeys(order+list(config)))):
        d=config.get(key)
        if not d or requested not in ('auto',key) or (requested=='auto' and not d['auto']):
            continue
        if key!='local' and r['kind'] not in supported(d):
            continue
        if (key,r['device']) in busy:
            reasons.append('Waiting for the preceding task on this device.')
            continue
        if key!='local':
            probe=sample(c,key)
            age=time.time()-probe.get('checked',0)
            if not 0<=age<90:
                ask(d)
                reasons.append('Checking connection to '+d['name']+'…')
                continue
            if not probe.get('available'):
                if age>=20:
                    ask(d)
                reasons.append(probe.get('message') or 'Device unavailable. Retrying.')
                continue
        blocked=idle_block(c,d)
        if blocked:
            reasons.append(blocked)
            continue
        return d,''
    if requested=='auto' and len(reasons)>1:
        return None,'Waiting for the next available compatible '+('GPU.' if r['device']=='gpu' else 'CPU.')
    return None,reasons[0] if reasons else 'No eligible device. Check the assignment in Settings.'


def label(r,devices):
    key=r.get('assigned') or r.get('target') or 'local'
    if key=='auto':
        return 'Auto '+r['device'].upper()
    if key=='local' and r['device']=='cpu':
        return 'Local CPU'
    device=devices.get(key,{})
    if r['device']=='gpu':
        return device.get('gpu',key).removeprefix('NVIDIA GeForce ')
    return device.get('name',key)+' · CPU'
