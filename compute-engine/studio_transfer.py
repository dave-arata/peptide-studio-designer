"""Scheduler-side portable handoff. Never deserialize a native checkpoint on a different device."""
import hashlib
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import time
import studio_dynamics as md
from studio_fleet import movable

def signature(task):
    return hashlib.sha256(json.dumps([task['id'],task['kind'],task['params']],sort_keys=True).encode()).hexdigest()


def inventory(out,task):
    """Hash the complete local prefix before changing owners. A gap is fatal."""
    import numpy as np
    p=task['params']
    files={}
    runs={}
    def save(file):
        if file.is_symlink() or not file.resolve().is_relative_to(out.resolve()):
            raise ValueError('Unexpected transfer path.')
        files[file.relative_to(out).as_posix()]=md._sha(file)
    for v in md._variants(p['peptide']):
        model=out/'models'/v
        meta=model/'integrity.json'
        if meta.exists():
            pins=md._json(meta)
            if set(pins)!={'system.xml','model.json','start_nm.npy','protein.pdb'}:
                raise ValueError('Invalid prepared model inventory.')
            for name,digest in pins.items():
                save(model/name)
                if files[f'models/{v}/{name}']!=digest:
                    raise ValueError('Changed simulation input '+name)
            save(meta)
            info=md._json(model/'model.json')
            if pins['system.xml']!=info['system_sha256']:
                raise ValueError('System identity mismatch.')
        for r in range(p['first'],p['first']+p['replicas']):
            key=f'{v}_{r}'
            run=out/'runs'/key
            parts=sorted(run.glob('part_*.npz'))
            if not parts:
                continue
            if not meta.is_file():
                raise ValueError('Missing system for '+key)
            for i,part in enumerate(parts,1):
                end=i*p['interval']
                if part.name!=f'part_{end:07d}.npz' or end>p['eq_ps']+md._ps(p['production_ns']):
                    raise ValueError('Gap or excess frames in '+key)
                save(part)
                with np.load(part,allow_pickle=False) as data:
                    stride=p['eq_stride'] if end<=p['eq_ps'] else p['stride']
                    expected=np.arange(end-p['interval']+stride,end+stride,stride)
                    if (str(data['system'])!=info['system_sha256'] or not np.array_equal(data['time_ps'],expected)
                            or not np.isfinite(data['xyz_nm']).all() or data['xyz_nm'].shape!=(len(expected),info['nprotein'],3)):
                        raise ValueError('Wrong system, frame count or time in '+part.name)
            for ext in ('xml.gz','chk'):
                save(run/f'state_{end:07d}.{ext}')
            runs[key]=dict(end=end,xml=files[f'runs/{key}/state_{end:07d}.xml.gz'],
                           part=files[f'runs/{key}/part_{end:07d}.npz'])
    if (out/'protocol.json').is_file():
        save(out/'protocol.json')
    return dict(version=1,signature=signature(task),origin=task['target'],runs=runs,files=files)


def finish(out,task):
    if (out/'paused').exists() and movable(task['kind'],task['params']):
        record=inventory(out,task)
        md._write(out/'transfer-ready.json',record)
        print('Paused and verified portable progress:',{k:v['end'] for k,v in record['runs'].items()},flush=True)


def arrive(out,task):
    ready=out/'transfer-ready.json'
    if not ready.is_file():
        return
    receipt=md._json(ready)
    origin=receipt['origin']
    if receipt!=inventory(out,dict(task,target=origin)):
        raise ValueError('Saved parameters, trajectory or checkpoint changed. Transfer blocked.')
    if (out/'cloud-uncertain').exists():
        raise ValueError('Resolve the existing Colab session first.')
    target=task['target']
    if origin==target:
        ready.unlink()
        return
    if (out/'ssh-session.json').exists() and md._json(out/'ssh-session.json').get('active'):
        raise ValueError('The source SSH worker has not acknowledged stopping.')
    root=out/'transfers'
    dest=root/(f'{time.time_ns()}-'+secrets.token_hex(4))
    dest.mkdir(parents=True)
    arrivals={}
    for key,info in receipt['runs'].items():
        # No native state will be loaded at this time. Record new stochastic seeds, not a new replicate.
        seed=secrets.randbelow(2147483643)+1
        arrivals[key]=dict(info,seed=seed)
        md._write(out/'runs'/key/'arrival.json',arrivals[key])
    for name in ('ssh-session.json','checkpoints','colab-account.json'):
        if (out/name).exists():
            (out/name).rename(dest/name)
    md._write(dest/'handoff.json',dict(source=origin,destination=target,when=time.time(),
              runs=arrivals,method='OpenMM portable State',random_streams_restarted=True))
    ready.replace(dest/ready.name)
    print(f'Transfer {origin} to {target}. Portable State. New stochastic streams.',flush=True)


def normalize(out,ticket):
    """SSH uses relative inputs. Compare the returned protocol before restoring local paths."""
    path=out/'protocol.json'
    if not path.exists() or ticket['kind'] not in (md.MD,md.PREP):
        return
    p=ticket['params']
    record=md._json(path)
    if record['task']!=ticket['kind']:
        raise ValueError('Unexpected remote task.')
    fields=record['parameters']
    for key,val in p.items():
        if fields.get(key)==val:
            continue
        if key=='peptide' and fields[key]=='input.pdb' and md._sha(Path(val))==record.get('pdb_sha256'):
            fields[key]=val
        elif key=='previous' and fields[key]=='previous' and p['source'] in (md.SETUP,md.EXTEND):
            fields[key]=val
        else:
            raise ValueError('Remote settings changed: '+key)
    md._write(path,record)


def remote_run(out,attach=False):
    import studio_queue as q
    import studio_devices as devices
    import studio_link
    task=md._json(out/'task.json')
    if q.folder(task).resolve()!=out:
        raise ValueError('Unexpected work folder.')
    p=q.validate(q.catalog()[task['kind']],task['params'])
    frozen=studio_link.before(q,task['id'],p)
    cloud=task['target']=='colab'
    if attach and cloud:
        raise ValueError('SSH recovery needs the original SSH target.')
    if not attach and not (cloud and (out/'cloud-uncertain').exists()):
        arrive(out,task)
    (out/'colab-held-verified').unlink(missing_ok=True)
    python,script=(devices.COLAB_PY,'studio_colab.py') if cloud else (devices.SSH_PY,'studio_ssh.py')
    code=subprocess.run([str(python),'-X','utf8','-B','-u',str(q.ROOT/script),'attach' if attach else 'run',str(out)],
                        cwd=q.ROOT,stdin=subprocess.DEVNULL,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0)).returncode
    if code==75 and cloud and (out/'colab-held-verified').is_file() and not (out/'cloud-uncertain').exists():
        (out/'paused').touch()
        finish(out,task)
        print((out/'colab-held-verified').read_text(encoding='utf8'),flush=True)
        return code
    if code not in (0,76):
        return code
    if code==76:
        if not cloud or (out/'cloud-uncertain').exists():
            return 75
        (out/'paused').touch()
    if not cloud:
        normalize(out,task)
    studio_link.after(q,frozen,p,out)
    finish(out,task)
    return code


if __name__=='__main__':
    sys.exit(remote_run(Path(sys.argv[2]).resolve(strict=True)))
