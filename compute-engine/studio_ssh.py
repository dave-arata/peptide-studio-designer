"""Optional SSH transport for explicitly registered computers."""
import base64
import hashlib
import io
import json
import os
from pathlib import Path
import re
import secrets
import shlex
import subprocess
import sys
import time
import zlib
from contextlib import closing

ROOT=Path(__file__).resolve().parent
HELPERS=ROOT
import paramiko
import pc_link


def descriptor(device):
    node=device['id']
    if not re.fullmatch(r'ssh-[\w-]{1,80}',node,re.ASCII):
        raise ValueError('Expected ssh- followed by a short unique device ID.')
    host,user,digest=(device[k].strip() for k in ('host','user','fingerprint'))
    port=int(device.get('port',22))
    if not (re.fullmatch(r'[a-zA-Z0-9:._-]{1,253}',host) and 1<=port<=65535 and
            user and user.isprintable() and device['os'] in ('Windows','Linux')):
        raise ValueError('Provide a valid SSH host, port, user and operating system.')
    if not re.fullmatch(r'SHA256:[a-zA-Z0-9+/]{43}',digest):
        raise ValueError('Provide the server ED25519 SHA256 fingerprint.')
    return dict(id=node,host=host,port=port,user=user,fingerprint=digest,os=device['os'],
                key=device.get('key','').strip())


class Pinned(paramiko.MissingHostKeyPolicy):
    def __init__(self,expected):
        self.expected=expected

    def missing_host_key(self,client,hostname,key):
        if key.get_name()!='ssh-ed25519' or key.fingerprint!=self.expected:
            raise paramiko.SSHException('Server ED25519 fingerprint mismatch. Verify on the remote PC.')


class Custom(pc_link.PC):
    def __init__(self,d):
        self.node='ubuntu' if d['os']=='Linux' else 'windows'
        key=Path(d['key']).expanduser() if d['key'] else pc_link.SSH/'id_ed25519'
        pkey=paramiko.Ed25519Key.from_private_key_file(str(key))
        c=self.client=paramiko.SSHClient()
        c.set_missing_host_key_policy(Pinned(d['fingerprint']))
        try:
            c.connect(d['host'],username=d['user'],port=d['port'],timeout=12,banner_timeout=15,
                auth_timeout=15,pkey=pkey,look_for_keys=False,allow_agent=False)
            c.get_transport().set_keepalive(25)
            self.sftp=c.open_sftp()
            self.sftp.get_channel().settimeout(60)
            self.home=self.sftp.normalize('.')
        except Exception:
            c.close()
            raise


def connect(device):
    d=descriptor(device)
    pc=Custom(d)
    pc.root=pc.home.rstrip('/')+'/PeptideStudio'
    pc.linux=pc.node=='ubuntu'
    pc.python='PeptideStudio/.venv/'+('bin/python' if pc.linux else 'Scripts/python.exe')
    return pc


def setup(pc):
    packages='"openmm[cuda12]==8.6.1" numpy==2.4.6 nvidia-cuda-runtime-cu12==12.4.127 nvidia-cuda-nvrtc-cu12==12.4.127 nvidia-cuda-nvcc-cu12==12.4.131 nvidia-cuda-cupti-cu12==12.4.127 nvidia-cufft-cu12==11.2.1.3'
    pc.mkdir('')
    opts=' -m pip install --disable-pip-version-check --no-cache-dir --no-input --quiet --only-binary=:all: '
    if pc.linux:
        pc.shell('nvidia-smi -i 0 --query-gpu=name --format=csv,noheader; '
                 'cd "$HOME/PeptideStudio"; test -x .venv/bin/python || python3 -m venv .venv; '
                 '.venv/bin/python'+opts+packages,timeout=1100)
    else:
        pc.powershell(r"""
nvidia-smi -i 0 --query-gpu=name --format=csv,noheader
if ($LASTEXITCODE) { throw 'NVIDIA GPU and driver required' }
Set-Location -LiteralPath "$HOME/PeptideStudio"
if (!(Test-Path .venv\Scripts\python.exe)) {
  python -m venv .venv
  if ($LASTEXITCODE) { throw 'Python 3 and venv required' }
}
& .venv\Scripts\python.exe"""+opts+packages+'\nif ($LASTEXITCODE) { throw "OpenMM installation failed" }',timeout=1100)
    # Check the exact DLL search path and plugin used by the staged worker.
    code="exec(__import__('base64').b64decode('"+base64.b64encode((ROOT/'gpu.py').read_bytes()).decode()+"'))"
    cmd=f'"$HOME/{pc.python}" -B -c '
    if pc.linux:
        pc.shell(cmd+shlex.quote(code),timeout=60)
    else:
        pc.powershell('& '+cmd+'"'+code+'"\nif ($LASTEXITCODE) { throw "OpenMM CUDA plugin unavailable" }',timeout=60)


def interactive_idle(pc):
    """On-demand fallback for a console where WTS reports zero last input.

    Run the sensor once as the logged-in SSH user with a limited token.
    No persistent trigger or password. Always unregister the temporary task.
    """
    token=secrets.token_hex(16)
    pc.mkdir('idle')
    name='idle/'+token
    try:
        pc.put(HELPERS/'interactive_idle.py',name+'.py')
        raw=pc.powershell(r"""
$n='PeptideStudioIdle-TOKEN'
$f=Join-Path $HOME 'PeptideStudio/idle/TOKEN.py'
$out=[IO.Path]::ChangeExtension($f,'txt')
$py=Join-Path $HOME 'PYTHON'
if (!(Test-Path -LiteralPath $py)) {exit 0}
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$act=New-ScheduledTaskAction -Execute $py -Argument ('-B "'+$f+'"')
$principal=New-ScheduledTaskPrincipal -UserId $sid -LogonType Interactive -RunLevel Limited
$settings=New-ScheduledTaskSettingsSet -Hidden -AllowStartIfOnBatteries -ExecutionTimeLimit (New-TimeSpan -Seconds 20)
Register-ScheduledTask -TaskName $n -Action $act -Principal $principal -Settings $settings | Out-Null
try {
    Start-ScheduledTask -TaskName $n
    for ($i=0; $i -lt 35; $i++) {
        Start-Sleep -Milliseconds 200
        if (Test-Path -LiteralPath $out) {
            Get-Content -LiteralPath $out
            break
        }
    }
} finally {
    Unregister-ScheduledTask -TaskName $n -Confirm:$false
}""".replace('TOKEN',token).replace('PYTHON',pc.python.replace('python.exe','pythonw.exe')),timeout=30)
        return next((int(s) for s in raw.splitlines() if s.isdecimal()),None)
    except (OSError,RuntimeError,paramiko.SSHException):
        return None
    finally:
        for ext in ('.py','.txt'):
            try:
                pc.sftp.remove(pc.root+'/'+name+ext)
            except OSError:
                pass


def probe(device,action='probe'):
    d=descriptor(device)
    with closing(connect(d)) as pc:
        if action=='add':
            setup(pc)
        source=(HELPERS/'probe.py').read_bytes()+f'\nprint(json.dumps(probe({action=="idle"})))\n'.encode()
        code="exec(__import__('zlib').decompress(__import__('base64').b64decode('"+base64.b64encode(zlib.compress(source)).decode()+"')))"
        command=f'"$HOME/{pc.python}" -B -X utf8 -c '
        if pc.linux:
            raw=pc.shell(command+shlex.quote(code),timeout=20)
        else:
            raw=pc.powershell('& '+command+'"'+code+'"',timeout=20)
        for line in raw.splitlines():
            if line.startswith('{'):
                result=json.loads(line)
                if action=='idle':
                    if result['idle'] is None and not pc.linux:
                        result['idle']=interactive_idle(pc)
                    return result
                return {**d,**result}
        raise RuntimeError('Could not query remote Python. '+raw[:300])


def main():
    try:
        action=sys.argv[1]
        if action in ('probe','add','idle'):
            print(json.dumps(probe(json.loads(sys.stdin.buffer.read()),action)))
        elif action in ('run','attach'):
            run(Path(sys.argv[2]).resolve(),action)
        else:
            raise ValueError('Expected probe, idle, add or run.')
    except Unconfirmed as exc:
        print(str(exc)+' No automatic relaunch. Local checkpoints retained.',flush=True)
        raise SystemExit(78)
    except Exception as exc:
        print(json.dumps(dict(error=str(exc) or type(exc).__name__)),flush=True)
        raise SystemExit(1)


def upload(pc,path,data):
    pc.sftp.putfo(io.BytesIO(data),pc.root+'/'+path,file_size=len(data))

def launch(pc,folder,token):
    if not re.fullmatch('jobs/[a-f0-9]{32}',folder) or not re.fullmatch('[a-f0-9]{32}',token):
        raise ValueError('Invalid remote session.')
    if pc.linux:
        pc.shell(f'cd "$HOME/PeptideStudio/{folder}"\n'
            f'nohup setsid "$HOME/{pc.python}" -B -X utf8 -u worker.py {token} </dev/null >>boot.log 2>&1 & echo "$!"')
    else:
        pc.powershell(r"""
$dir=Join-Path $HOME 'PeptideStudio/FOLDER'
$python=Join-Path $HOME 'INTERPRETER'
$startup=New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ShowWindow=[uint16]0}
$cmd='"'+$python+'" -B -X utf8 -u worker.py TOKEN'
$result=Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
   CommandLine=$cmd
   CurrentDirectory=$dir
   ProcessStartupInformation=$startup
}
if($result.ReturnValue -ne 0){throw "Launch failed $($result.ReturnValue)"}
$result.ProcessId
""".replace('FOLDER',folder).replace('INTERPRETER',pc.python).replace('TOKEN',token))


def payload(task):
    import studio_dynamics as md
    typ=task['kind']
    p=task['params'].copy()
    files={'worker.py':HELPERS/'worker.py'}
    if typ=='analysis_cpu_panel':
        import studio_evaluation
        return studio_evaluation.payload(files['worker.py'],p)
    if typ=='analysis_volume':
        files.update({'studio_volume.py':ROOT/'studio_volume.py','volume.bin':Path(p['volume'])})
        p['volume']='volume.bin'
        return dict(kind=typ,params=p,prepare=False),files
    if typ in ('analysis_loops','analysis_variants'):
        if typ=='analysis_loops':
            files.update({'studio_loops.py':ROOT/'studio_loops.py','studio_loop_model.py':ROOT/'studio_loop_model.py'})
            if 'ranking' in json.loads(Path(p['batch']).read_bytes())['settings']:
                files['studio_loop_rank.py']=ROOT/'studio_loop_rank.py'
        files.update({'studio_variants.py':ROOT/'studio_variants.py','studio_surface.py':ROOT/'studio_surface.py',
                      'input.pdb':Path(p['peptide']),'batch.json':Path(p['batch'])})
        p.update(peptide='input.pdb',batch='batch.json')
        return dict(kind=typ,params=p,prepare=False),files
    if typ=='analysis_surface':
        files.update({'studio_surface.py':ROOT/'studio_surface.py','input.pdb':Path(p['peptide'])})
        p['peptide']='input.pdb'
        return dict(kind=typ,params=p,prepare=False),files
    if typ=='partner_search':
        files.update({'studio_partner.py':ROOT/'studio_partner.py','studio_partner_task.py':ROOT/'studio_partner_task.py',
                      'input.pdb':Path(p['peptide'])})
        p['peptide']='input.pdb'
        return dict(kind=typ,params=p,prepare=True),files
    if typ=='analysis_replicas':
        import studio_ensemble
        return studio_ensemble.worker_payload(files['worker.py'])
    if typ=='design_relax':
        files.update({'studio_designer.py':ROOT/'studio_designer.py','studio_relax.py':ROOT/'studio_relax.py',
                      'input.pdb':Path(p['peptide'])})
        p['peptide']='input.pdb'
        return dict(kind=typ,params=p,prepare=False),files
    if typ not in ('inspect',md.MD,md.PREP,md.BENCH):
        raise ValueError('Unsupported SSH task type.')
    if typ!='inspect':
        p.setdefault('platform',md._defaults(typ)['platform'])
        if p['platform'] not in ('CUDA','CPU'):
            raise ValueError('Only CUDA and CPU are supported on SSH nodes.')
    files['studio_structure.py']=ROOT/'studio_structure.py'
    variants=md._variants(p['peptide'])
    source=p.get('source',md.AUTO)
    prepare=typ==md.PREP or source==md.BUILD or ('PDB' in variants and source==md.AUTO and typ!='inspect')
    if 'PDB' in variants:
        src=Path(p['peptide'])
        if src.suffix.lower()!='.pdb':
            raise ValueError('Expected a PDB input.')
        files['input.pdb']=src
        p['peptide']='input.pdb'
    if typ!='inspect':
        for name in ('gpu.py','studio_dynamics.py','studio_topology.py','studio_cofactor.py'):
            files[name]=ROOT/name
        if not prepare:
            previous=source in (md.SETUP,md.EXTEND)
            origin=Path(p['previous']) if previous else ROOT
            names=['protein.pdb','system.xml','start_nm.npy','model.json']
            if previous:
                p['previous']='previous'
                files['previous/protocol.json']=origin/'protocol.json'
                names.append('integrity.json')
            for v in variants:
                for name in names:
                    rel=f'models/{v}/{name}'
                    files[('previous/' if previous else '')+rel]=origin/rel
                if source==md.EXTEND:
                    for r in range(int(p['first']),int(p['first'])+int(p['replicas'])):
                        sub=origin/'runs'/f'{v}_{r}'
                        for path in sub.iterdir():
                            if re.fullmatch(r'(part_\d+\.npz|state_\d+\.chk)',path.name):
                                files['previous/'+path.relative_to(origin).as_posix()]=path
    return dict(kind=typ,params=p,prepare=prepare),files


def stage(pc,folder,task,out=None):
    request,files=payload(task)
    if task['kind']=='analysis_replicas':
        import studio_queue as q
        import studio_ensemble
        files.update(studio_ensemble.remote_files(q,task['params'],out))
    if out and task['kind']=='md_dynamics' and (out/'transfers').is_dir():
        # A T4 prefix may have many archived backup pairs. Only stage the latest pair per replica.
        latest=max((out/'transfers').glob('*/handoff.json'))
        receipt=json.loads(latest.with_name('transfer-ready.json').read_bytes())
        change=json.loads(latest.read_bytes())
        if change['destination']!=task['target'] or set(receipt['runs'])!=set(change['runs']):
            raise ValueError('Unexpected handoff destination or replica list.')
        for rel,digest in receipt['files'].items():
            if not rel.startswith(('models/','runs/')):
                continue
            path=artifact(out,rel)
            if hashlib.sha256(path.read_bytes()).hexdigest()!=digest:
                raise ValueError('Changed SSH transfer file '+rel)
            files['out/'+rel]=path
        for key,info in change['runs'].items():
            rel='runs/'+key+'/arrival.json'
            path=artifact(out,rel)
            if json.loads(path.read_bytes())!=info:
                raise ValueError('Changed SSH transfer marker.')
            files['out/'+rel]=path
    pc.mkdir(folder+'/out')
    directories=set()
    for name,path in files.items():
        dest=folder+'/'+name
        d=dest.rsplit('/',1)[0]
        if d!=folder and d not in directories:
            pc.mkdir(d)
            directories.add(d)
        if name=='previous/protocol.json':
            meta=json.loads(path.read_bytes())
            params=meta['parameters']
            if 'input.pdb' in files:
                params['peptide']='input.pdb'
            params['previous']=''
            upload(pc,dest,json.dumps(meta).encode())
        else:
            pc.put(path,dest)
    upload(pc,folder+'/request.json',json.dumps(request).encode())


def artifact(out,name):
    if not re.fullmatch(r'evaluation\.json|volume-profile\.json|intensities\.csv|loops\.csv|variants\.csv|surface\.csv|replicas\.csv|design-result\.json|protocol\.json|benchmark\.json|contacts\.csv|report\.txt|vina\.log|result\.pdbqt|'
         r'models/(?:(?:PDB)/)?[A-Za-z0-9_-]+\.(?:xml|pdb|json|npy)|'
         r'runs/(?:PDB)_\d+/(?:part_\d+\.npz|state_\d+\.(?:xml\.gz|chk)|imported\.json|arrival\.json)',name):
        raise ValueError('Unexpected worker output '+name)
    path=out/name
    if not path.resolve().is_relative_to(out.resolve()):
        raise ValueError('Invalid output location.')
    return path


def synchronize(pc,folder,out,status,known):
    current=status['files']
    # Publish trajectories after their matching native checkpoint.
    for name in sorted(current,key=lambda n:'/part_' in n):
        size,_,digest=current[name]
        target=artifact(out,name)
        if known.get(name)==digest and target.is_file():
            continue
        if not known.get(name) and target.is_file() and hashlib.sha256(target.read_bytes()).hexdigest()==digest:
            known[name]=digest
            continue
        try:
            blob=pc.read(folder+'/out/'+name)
        except FileNotFoundError:
            if status['state']=='running' and '/state_' in name:
                # A newer block superseded this checkpoint while it was being read.
                # Keep the verified local prefix until a fresh manifest can be copied.
                return False
            raise
        if len(blob)!=size or hashlib.sha256(blob).hexdigest()!=digest:
            raise ValueError('Corrupt download '+name)
        target.parent.mkdir(parents=True,exist_ok=True)
        pc_link.commit(target,blob)
        known[name]=digest
    for name in list(known):
        if name not in current and '/state_' in name:
            artifact(out,name).unlink(missing_ok=True)
            del known[name]
    return True


def paused(out):
    return any((out/name).exists() for name in ('pause.request','cancel.request'))


class Unconfirmed(RuntimeError):
    """The host responded, but the original worker could not be verified."""


def identity(stamp,folder,token):
    return hashlib.sha256(json.dumps([stamp,folder,token]).encode()).hexdigest()


def remote(device,task,out,attach=False):
    session=out/'ssh-session.json'
    out.mkdir(exist_ok=True,parents=True)
    d=descriptor(device)
    stamp=hashlib.sha256(json.dumps([d,task],sort_keys=True).encode()).hexdigest()
    record=json.loads(session.read_bytes()) if session.exists() else {}
    if attach:
        # A restart cannot take the launch path, even if markers disappear mid-recovery.
        token=record.get('run','')
        if (record.get('monitor')!=1 or record.get('stamp')!=stamp or
                not re.fullmatch('[a-f0-9]{32}',token) or
                record.get('identity')!=identity(stamp,record.get('folder'),token)):
            raise Unconfirmed('SSH session identity changed or missing.')
        if record.get('active') is not True:
            if record.get('active') is False and (out/'paused').is_file():
                return  # Previously acknowledged stop. Complete any local verification.
            raise Unconfirmed('No active SSH run to monitor.')
    if record and record['stamp']!=stamp:
        raise ValueError('Resume with the original settings and SSH device.')
    folder=record.get('folder','jobs/'+secrets.token_hex(16))
    if not re.fullmatch('jobs/[a-f0-9]{32}',folder):
        raise ValueError('Invalid job folder.')
    known={}
    last=None
    pc=None
    try:
        if not record.get('active'):
            if paused(out):
                (out/'paused').touch()
                return
            pc=connect(d)
            if not record:
                if task['kind']!='vina':
                    print('PROGRESS 0 Staging files on '+d['host'],flush=True)
                stage(pc,folder,task,out)
            else:
                for item in ('paused','pause.request'):
                    try:
                        pc.sftp.remove(pc.root+'/'+folder+'/out/'+item)
                    except FileNotFoundError:
                        pass
            token=secrets.token_hex(16)
            record=dict(stamp=stamp,folder=folder,active=True,run=token,monitor=1,
                        identity=identity(stamp,folder,token))
            pc_link.commit(session,json.dumps(record).encode())
            try:
                launch(pc,folder,token)
            except (EOFError,OSError,paramiko.SSHException,RuntimeError) as exc:
                if isinstance(exc,RuntimeError) and not str(exc).startswith('PC process exited -1:'):
                    raise
                if isinstance(exc,(paramiko.AuthenticationException,paramiko.BadHostKeyException,PermissionError)) or 'fingerprint' in str(exc):
                    raise
                # The host may already have created the detached worker. Never retry launch.
                pc.close()
                pc=None
                print('SSH_WAIT Launch acknowledgement lost. Checking the original run.',flush=True)
        started=None
        previous=None
        requested=False
        disconnected=attach or pc is None
        while True:
            try:
                if not pc:
                    pc=connect(d)
                if not attach and paused(out) and not requested:
                    upload(pc,folder+'/out/pause.request',b'pause')
                    requested=True
                try:
                    data=json.loads(pc.read(folder+'/status.json'))
                except FileNotFoundError:
                    data={}
                now=time.monotonic()
                if data.get('run')!=record['run']:
                    if started is None or previous is not None:
                        started=now
                        previous=None
                        disconnected=True
                        print('SSH_WAIT Host online. Waiting for the original SSH worker identity.',flush=True)
                    if now-started>120:
                        raise Unconfirmed('SSH host online. Original worker missing or replaced.')
                    time.sleep(2)
                    continue
                if data.get('state') not in ('running','paused','done','failed') or data.get('heartbeat') is None:
                    raise Unconfirmed('SSH host returned an invalid worker status.')
                if attach and data['state']=='running' and paused(out) and not requested:
                    upload(pc,folder+'/out/pause.request',b'pause')
                    requested=True
                if data['heartbeat']!=previous:
                    started=now
                    previous=data['heartbeat']
                elif now-started>180 and data['state']=='running':
                    raise Unconfirmed('SSH host online. Worker heartbeat unchanged for over 3 minutes.')
                if disconnected or last is None:
                    print('SSH_OK Original SSH session confirmed.',flush=True)
                    disconnected=False
                if data['progress']!=last or data['state']!='running':
                    if not synchronize(pc,folder,out,data,known):
                        last=None
                        time.sleep(4)
                        continue
                    last=data['progress']
                    if task['kind']!='vina':
                        print(last,flush=True)
                if data['state']=='failed':
                    raise RuntimeError(data['error'])
                if data['state'] in ('paused','done'):
                    if data['state']=='paused':
                        (out/'paused').touch()
                        record['active']=False
                        pc_link.commit(session,json.dumps(record).encode())
                    return
                time.sleep(4)
            except (paramiko.AuthenticationException,paramiko.BadHostKeyException) as exc:
                raise Unconfirmed('SSH connection no longer verified. Check the registered device.') from exc
            except (FileNotFoundError,PermissionError):
                raise
            except (EOFError,OSError,paramiko.SSHException) as exc:
                if 'fingerprint' in str(exc):
                    raise Unconfirmed('SSH fingerprint mismatch. Verify the original device.') from exc
                if isinstance(exc,OSError) and exc.errno==28:
                    raise
                if pc:
                    pc.close()
                pc=None
                # Do not count time with no connection against the worker heartbeat.
                known.clear()  # Revalidate saved files against the next remote inventory.
                started=previous=last=None
                disconnected=True
                print('SSH_WAIT SSH disconnected. Retaining the original run and checkpoints. Retrying in 12 s.',flush=True)
                time.sleep(12)
    finally:
        if pc:
            pc.close()


def run(out,action):
    device=json.loads((out/'target.json').read_bytes())
    task=json.loads((out/'task.json').read_bytes())
    if task.get('target',device['id'])!=device['id']:
        raise ValueError('The saved job targets a different SSH node.')
    if task['kind'] not in ('analysis_cpu_panel','inspect','design_relax','analysis_replicas','analysis_surface','analysis_variants','analysis_loops','analysis_volume','partner_search','md_dynamics','md_prepare','md_benchmark'):
        raise ValueError('Unsupported remote job.')
    if task['kind'].startswith('md_') and 'device' in task:
        lane='gpu' if task['params'].get('platform','CUDA')=='CUDA' else 'cpu'
        if lane!=task['device']:
            raise ValueError('Selected device and remote OpenMM platform disagree.')
    remote(device,task,out,attach=action=='attach')


if __name__=='__main__':
    main()
