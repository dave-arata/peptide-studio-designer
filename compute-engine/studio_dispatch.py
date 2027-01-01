"""Dispatch per-host CPU and GPU work, retaining ownership of local process trees."""
import ctypes as ct
from ctypes import wintypes as wt
import json
import msvcrt
import os
from pathlib import Path
import re
import shutil
import subprocess as sp
import sys
import time
import traceback
import uuid

import studio_queue as q
import studio_devices as devices
kernel=ct.WinDLL('kernel32',use_last_error=True)


def api(name,ret,*args):
    fn=getattr(kernel,name)
    fn.argtypes=args
    fn.restype=ret
    return fn


create=api('CreateJobObjectW',wt.HANDLE,wt.LPVOID,wt.LPCWSTR)
open_job=api('OpenJobObjectW',wt.HANDLE,wt.DWORD,wt.BOOL,wt.LPCWSTR)
join=api('AssignProcessToJobObject',wt.BOOL,wt.HANDLE,wt.HANDLE)
close=api('CloseHandle',wt.BOOL,wt.HANDLE)
limit=api('SetInformationJobObject',wt.BOOL,wt.HANDLE,ct.c_int,wt.LPVOID,wt.DWORD)
terminate=api('TerminateJobObject',wt.BOOL,wt.HANDLE,wt.UINT)


def new_job(name):
    handle=create(None,name)
    if not handle:
        raise ct.WinError(ct.get_last_error())
    # JOBOBJECT_EXTENDED_LIMIT_INFORMATION on Win64, KILL_ON_JOB_CLOSE.
    data=ct.create_string_buffer(144)
    wt.DWORD.from_buffer(data,16).value=0x2000
    if ct.sizeof(ct.c_void_p)!=8 or not limit(handle,9,data,len(data)):
        close(handle)
        raise ct.WinError(ct.get_last_error())
    return handle


import studio_fleet as fleet


def own_process(name):
    handle=open_job(1,False,name)
    if not handle or not join(handle,wt.HANDLE(-1)):
        raise ct.WinError(ct.get_last_error())
    close(handle)


def worker(key,name):
    own_process(name)
    out=q.HOME/'jobs'/key
    ticket=json.loads((out/'task.json').read_bytes())
    spec=q.catalog()[ticket['kind']]
    if not Path(sys.executable).samefile(q.PY[spec['env']]):
        raise RuntimeError('Task environment mismatch.')
    p=q.validate(spec,ticket['params'])
    import studio_transfer
    studio_transfer.arrive(out,ticket)
    print(time.strftime('%Y-%m-%d %H:%M:%S'),spec['title'],flush=True)
    module=q.importlib.import_module(spec['module'])
    import studio_link
    frozen=studio_link.before(q,key,p)
    if ticket['kind']=='analysis_boltz' and p.get('pairHost'):
        import studio_paired_remote
        if not studio_paired_remote.run(ticket['kind'],p,out):
            return
    else:
        module.run(ticket['kind'],p,out)
    if ticket['kind']=='analysis_boltz':
        module.seal(q,key,out)
    if ticket['kind']=='analysis_state_study':
        import studio_state_study
        studio_state_study.seal(q,key,out)
    if ticket['kind']=='analysis_context_study':
        import studio_context_study
        studio_context_study.seal(q,key,out)
    if ticket['kind']=='analysis_geometry_study':
        import studio_geometry_study
        studio_geometry_study.seal(q,key,out)
    if ticket['kind']=='analysis_flex_validation':
        import studio_flex_validation
        studio_flex_validation.seal(q,key,out)
    if ticket['kind']=='analysis_docking_audit':
        import studio_docking_audit
        studio_docking_audit.seal(q,key,out)
    if ticket['kind']=='analysis_blind_recovery':
        import studio_recovery
        studio_recovery.seal(q,key,out)
    if ticket['kind'] in ('analysis_normal_modes','analysis_helicity'):
        import studio_motion
        studio_motion.seal(q,key,ticket['kind'],p,out)
    studio_link.after(q,frozen,p,out)
    studio_transfer.finish(out,ticket)
    print('Saved in',out,flush=True)


def monitor(key,name,action):
    """Own the local monitor tree. The detached SSH worker survives a restart."""
    own_process(name)
    # Wait for the dispatch transaction to commit. Never launch from a rolled-back claim.
    with q.db(True) as c:
        row=c.execute(q.ROWS+"WHERE j.id=?",(key,)).fetchone()
        if not row or row['state'] not in q.ACTIVE:
            raise ValueError('The original SSH job is no longer active.')
        check_target(row,devices.registry(c))
    out=q.folder(row).resolve()
    if row['kind'] in ('md_benchmark','analysis_cpu_panel'):
        return sp.run([str(devices.SSH_PY),'-X','utf8','-B','-u',str(q.ROOT/'studio_ssh.py'),action,str(out)],
                      cwd=q.ROOT,stdin=sp.DEVNULL,creationflags=sp.CREATE_NO_WINDOW).returncode
    import studio_transfer
    return studio_transfer.remote_run(out,attach=action=='attach')


def check_target(r,config):
    out=q.folder(r)
    host=r['assigned']
    if host in ('','local','colab') or host not in config or r['kind'] not in devices.REMOTE:
        raise ValueError('Missing original SSH device.')
    saved=json.loads((out/'target.json').read_bytes())
    if any(saved.get(k)!=config[host].get(k) for k in ('id','host','port','os','user','key','fingerprint')):
        raise ValueError('The registered SSH device changed.')
    ticket=json.loads((out/'task.json').read_bytes())
    if (ticket.get('target')!=host or ticket.get('params')!=json.loads(r['params']) or
            any(ticket.get(k)!=r[k] for k in ('id','kind','device','created'))):
        raise ValueError('The saved SSH ticket changed.')


def spawn_monitor(r,action):
    name='Local\\StudioMonitor-'+uuid.uuid4().hex
    handle=new_job(name)
    try:
        with (q.folder(r)/'task.log').open('ab') as log:
            if action=='attach':
                log.write(b'\nSSH_WAIT Coordinator restarted. Reconnecting to the original SSH worker.\n')
                log.flush()
            env=dict(os.environ,PYTHONIOENCODING='utf-8',OMP_NUM_THREADS='1',OPENBLAS_NUM_THREADS='1',MKL_NUM_THREADS='1')
            proc=sp.Popen([str(q.PY['main']),'-X','utf8','-B','-u',str(Path(__file__).resolve()),'monitor',
                           r['id'],name,action],cwd=q.ROOT,env=env,stdout=log,stderr=log,stdin=sp.DEVNULL,
                          creationflags=sp.CREATE_NO_WINDOW|sp.BELOW_NORMAL_PRIORITY_CLASS)
        return proc,handle
    except BaseException:
        close(handle)
        raise


def reattach(c,r,config,active):
    """A new monitor may observe one saved run. It must never create a new remote launch."""
    key=r['id']
    try:
        check_target(r,config)
        out=q.folder(r)
        session=json.loads((out/'ssh-session.json').read_bytes())
        if session.get('monitor')!=1 or not (session.get('active') or (out/'paused').exists()):
            raise ValueError('No recoverable SSH monitor lease.')
        if r['state'] in ('Pausing','Cancelling'):
            (out/'pause.request').touch(exist_ok=True)
            if r['state']=='Cancelling':
                (out/'cancel.request').touch(exist_ok=True)
        active[key]=spawn_monitor(r,'attach')
    except Exception as exc:
        q.setstate(c,key,'Interrupted','SSH identity not verified. No relaunch. '+str(exc)[:220])
        return
    q.setstate(c,key,r['state'],'Reconnecting to the same SSH job. Checkpoints retained.')


def start(r,d):
    target=d['id']
    name='Local\\StudioCompute-'+uuid.uuid4().hex
    out=q.folder(r)
    spec=q.catalog()[r['kind']]
    p=json.loads(r['params'])
    out.mkdir(parents=True,exist_ok=True)
    ticket=out/'task.json'
    if ticket.exists():
        prior=json.loads(ticket.read_bytes())
        recover_pair=(r['kind']=='analysis_boltz' and p.get('pairHost') and (out/'paired-ticket.json').is_file())
        restartable=r['pausable'] or recover_pair or (target!='local' and (out/'paused').is_file())
        if not restartable or prior['params']!=p or prior['id']!=r['id'] or prior['kind']!=r['kind']:
            raise RuntimeError('Task parameters changed. Duplicate the job to get a new folder.')
        if prior.get('target','local')!=target:
            if not fleet.movable(r['kind'],p) or not (out/'transfer-ready.json').exists():
                raise RuntimeError('No verified portable handoff. Resume on the original device.')
            import studio_dynamics
            studio_dynamics._write(ticket,dict(prior,target=target))
    else:
        ticket.write_text(json.dumps(dict(id=r['id'],name=r['name'],kind=r['kind'],device=r['device'],
                                          taskType=q.protocols.family(r['kind']),
                                          target=target,params=p,created=r['created']),indent=2),encoding='utf-8')
    for f in ('pause.request','cancel.request','paused'):
        (out/f).unlink(missing_ok=True)
    env=dict(os.environ,MPLBACKEND='Agg',OMP_NUM_THREADS='1',OPENBLAS_NUM_THREADS='1',MKL_NUM_THREADS='1',
             NUMEXPR_NUM_THREADS='1',OPENMM_CPU_THREADS=str(p.get('threads',1)),PYTHONIOENCODING='utf-8')
    if r['device']=='cpu':
        env['CUDA_VISIBLE_DEVICES']='-1'
    with (out/'task.log').open('ab') as log:
        # A previous owner's last reported rate must not be counted for the new device.
        log.write(('\nPROGRESS '+str(r['pct'])+' Starting worker\n').encode())
    if target!='local':
        python,script=devices.SSH_PY,'studio_ssh.py'
        (out/'target.json').write_text(json.dumps(devices.safe_fields(d)),encoding='utf-8')
        if target!='colab' and r['kind'] in devices.REMOTE:
            return spawn_monitor(r,'run')
        with (out/'task.log').open('ab') as log:
            if r['kind'] in ('inspect','design_relax','analysis_replicas','analysis_surface','analysis_variants','analysis_loops','analysis_volume','partner_search','md_prepare','md_dynamics'):
                python,script=q.PY['main'],'studio_transfer.py'
            proc=sp.Popen([str(python),'-X','utf8','-B','-u',str(q.ROOT/script),'run',str(out.resolve())],
                          cwd=q.ROOT,env=env,stdout=log,stderr=log,stdin=sp.DEVNULL,
                          creationflags=sp.CREATE_NO_WINDOW | sp.BELOW_NORMAL_PRIORITY_CLASS)
        return proc,None
    handle=new_job(name)
    try:
        with (out/'task.log').open('ab') as log:
            proc=sp.Popen([str(q.PY[spec['env']]),'-X','utf8','-B','-u',str(Path(__file__).resolve()),'run',r['id'],name],
                       cwd=q.ROOT,env=env,stdout=log,stderr=log,stdin=sp.DEVNULL,
                       creationflags=sp.CREATE_NO_WINDOW | sp.BELOW_NORMAL_PRIORITY_CLASS)
        return proc,handle
    except BaseException:
        close(handle)
        raise


def suspend_local(proc,waiting):
    """Limit suspension to this live worker and the child processes we stopped."""
    sys.path.insert(0,str(q.HOME/'deps'))
    try:
        import psutil
    finally:
        sys.path.pop(0)
    paused=getattr(proc,'_studio_stopped',[])
    if waiting:
        try:
            parent=psutil.Process(proc.pid)
            if proc.poll() is not None:
                return
            parent.suspend()
            paused=[parent]
            for child in parent.children(recursive=True):
                try:
                    child.suspend()
                    paused.append(child)
                except psutil.NoSuchProcess:
                    pass
        except psutil.Error:
            for child in reversed(paused):
                try:
                    child.resume()
                except psutil.NoSuchProcess:
                    pass
            raise
        proc._studio_stopped=paused
    else:
        for child in reversed(paused):
            try:
                child.resume()
            except psutil.NoSuchProcess:
                pass
        proc._studio_stopped=[]


def progress(c,r,proc,handle,config):
    key,state=r['id'],r['state']
    out=q.folder(r)
    code=proc.poll()
    host=r['assigned'] or 'local'
    if state=='Running' and code is None and host in config:
        blocked=devices.idle_block(c,config[host])
        if host=='local' and handle and not r['pausable']:
            if bool(blocked)!=bool(r['idle']):
                try:
                    suspend_local(proc,bool(blocked))
                except Exception as exc:
                    q.setstate(c,key,state,'Idle control failed. Retrying. '+str(exc)[:130])
                    return False
                c.execute('UPDATE routes SET idle=? WHERE id=?',(int(bool(blocked)),key))
                q.setstate(c,key,state,blocked or 'Resumed after idle pause.')
            if blocked:
                return False
        elif blocked:
            state='Pausing'
            c.execute('UPDATE routes SET idle=1 WHERE id=?',(key,))
            q.setstate(c,key,state,'Idle policy · Waiting for a safe stopping point.')
    if state in ('Pausing','Cancelling') and code is None:
        if host!='local' or r['pausable'] or not handle or (r['kind']=='analysis_boltz' and json.loads(r['params']).get('pairHost')):
            (out/'pause.request').touch(exist_ok=True)
            if state=='Cancelling' and host!='local':
                (out/'cancel.request').touch(exist_ok=True)
        else:
            terminate(handle,100)
        if host in ('local','colab'):
            return False
    text=''
    try:
        with (out/'task.log').open('rb') as log:
            log.seek(max(0,log.seek(0,2)-16384))
            text=log.read().decode('utf-8','replace').strip()
    except OSError:
        pass
    if code is not None:
        if not (r['idle'] and state=='Pausing' and not code and (out/'paused').exists()):
            c.execute('UPDATE routes SET idle=0 WHERE id=?',(key,))
        if code==78 and host not in ('local','colab'):
            c.execute("UPDATE placement SET pending='' WHERE id=?",(key,))
            q.setstate(c,key,'Interrupted',text.splitlines()[-1][:320] if text else 'SSH worker no longer confirmed. No relaunch.')
            return True
        if fleet.stopped(q,c,r,code,host,out):
            return True
        if state=='Cancelling':
            q.setstate(c,key,'Cancelled','Stopped by user. Partial files retained.')
        elif code:
            q.setstate(c,key,'Failed',text.splitlines()[-1][:350] if text else 'Worker stopped. See task log.')
        elif (out/'paused').exists() and r['idle']:
            q.setstate(c,key,'Queued','Paused until the assigned computer is idle.')
        elif (out/'paused').exists():
            q.setstate(c,key,'Paused','Checkpoint saved. Resume continues in this folder.')
        else:
            c.execute('UPDATE jobs SET pct=100 WHERE id=?',(key,))
            q.setstate(c,key,'Complete','Results saved in the output folder.')
        return True
    if host not in ('local','colab'):
        markers=re.findall(r'^SSH_(WAIT|OK) ([^\n]*)',text,re.M)
        if markers and markers[-1][0]=='WAIT':
            message=(('' if state=='Running' else state+' · ')+markers[-1][1])[:300]
            if r['message']!=message:
                q.setstate(c,key,state,message)
            return False
        if state in ('Pausing','Cancelling'):
            if 'SSH disconnected' in r['message'] or 'Reconnecting' in r['message']:
                q.setstate(c,key,state,state+' · Waiting for the original worker to acknowledge stop.')
            return False
    matches=re.findall(r'^PROGRESS ([0-9.]+)[ \t]*([^\n]*)',text,re.M)
    if matches:
        n,detail=matches[-1]
        try:
            pct=min(99.99,max(0,float(n)))
        except ValueError:
            return False
        if detail!=r['message'] or pct!=r['pct']:
            fleet.record(c,r,detail)
            c.execute('UPDATE jobs SET pct=?,message=?,updated=? WHERE id=?',(pct,detail[:300],time.time(),key))
    return False


def tick(active):
    # Plan validation runs outside the dispatch transaction so it can enqueue
    # a ready job and its stage association in one independent commit.
    import studio_campaigns
    try:
        watch_plans=studio_campaigns.advance(q)
    except Exception:
        traceback.print_exc()
        watch_plans=False
    with q.db(True) as c:
        q.put(c,'heartbeat',time.time())
        config=devices.registry(c)
        watching=False
        rows=c.execute(q.ROWS+"WHERE j.state IN ('Running','Pausing','Cancelling','Queued') ORDER BY j.seq").fetchall()
        busy={(r['assigned'] or 'local',r['device']) for r in rows if r['id'] in active}
        for r in rows:
            key=r['id']
            if r['state'] in q.ACTIVE:
                if key not in active:
                    if r['assigned'] not in ('','local','colab') and r['kind'] in devices.REMOTE:
                        reattach(c,r,config,active)
                    elif (r['state']=='Running' and r['kind']=='analysis_boltz' and
                          json.loads(r['params']).get('pairHost') and (q.folder(r)/'paired-ticket.json').is_file()):
                        q.setstate(c,key,'Queued','Reconnecting to the original SSH CPU ticket.')
                    else:
                        q.setstate(c,key,'Interrupted','Monitor stopped. Check the original device and files before restarting.')
                elif q.setting(c,'pause')!='1' and active[key][0].poll() is None and fleet.consider(c,r,busy,config):
                    continue
                elif progress(c,r,*active[key],config):
                    handle=active.pop(key)[1]
                    if handle:
                        close(handle)
        if q.setting(c,'pause')=='1':
            return bool(active or watching)
        busy={(r['assigned'] or 'local',r['device']) for r in rows if r['id'] in active}
        pending=c.execute(q.ROWS+"WHERE j.state='Queued' ORDER BY j.seq").fetchall()
        for r in pending:
            device=r['device']
            try:
                reason=''
                if shutil.disk_usage(q.HOME).free<6*1024**3:
                    reason='Waiting for 6 GiB of free disk space.'
                if not reason:
                    reason=studio_campaigns.blocked(c,r['id'])
                if not reason:
                    d,reason=devices.route(c,r,busy)
                if reason:
                    if reason!=r['message']:
                        q.setstate(c,r['id'],'Queued',reason)
                    continue
                active[r['id']]=start(r,d)
                c.execute("UPDATE placement SET since=?,observed=0 WHERE id=?",(time.time(),r['id']))
                c.execute('UPDATE routes SET assigned=?,idle=0 WHERE id=?',(d['id'],r['id']))
                q.setstate(c,r['id'],'Running','Starting on '+d['name']+'…')
                busy.add((d['id'],device))
            except Exception as exc:
                traceback.print_exc()
                q.setstate(c,r['id'],'Failed',str(exc)[:240])
        return bool(active or pending or watching or watch_plans)


def dispatch():
    q.HOME.mkdir(parents=True,exist_ok=True)
    with (q.HOME/'scheduler.lock').open('a+b') as lock:
        for delay in (0,0.35,1.0):
            time.sleep(delay)
            try:
                lock.seek(0)
                msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
                break
            except OSError:
                continue
        else:
            return
        active={}
        try:
            while tick(active):
                time.sleep(1.5 if active else 5)
        finally:
            for proc,handle in active.values():
                if handle:
                    close(handle)


if __name__=='__main__':
    if sys.argv[1:2]==['monitor']:
        raise SystemExit(monitor(*sys.argv[2:]))
    if sys.argv[1:2]==['run']:
        worker(*sys.argv[2:])
    else:
        dispatch()
