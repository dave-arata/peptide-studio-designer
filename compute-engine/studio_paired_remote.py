"""Pinned SSH CPU transport. Evaluation criteria and local reference comparison are unchanged."""
import base64, json, os, subprocess, time, re
from pathlib import Path
import studio_boltz as b
from studio_boltz import require, sha, encode, atomic

ROOT=Path(__file__).resolve().parent
HOST=ROOT/'studio_paired_host.py'
FILES=(HOST.name,'studio_boltz_worker.py','studio_boltz_profile.py','studio_boltz_cli.py')

def destination():
    argv=b.ssh_args()
    return argv[-1]+':'+argv[-2]

def validate(kind,p,host):
    import studio_queue as q
    require(kind==b.KIND and p.get('planKey') and p['platform']==b.CPU and host==destination(),
            'Check the frozen CPU plan and confirm the configured SSH host again.')
    # Use the standard input checks and normalization, then check the unchanged plan fingerprint.
    temp=dict(p,platform=b.SSH,planKey='')
    b.validate(kind,temp)
    temp.update(platform=b.CPU,planKey=p['planKey'],pairHost=host)
    b.check_plan(temp,b.preview(q,temp))
    p.update(temp)

def call(host,op,key='0'*32,token='0'*64,payload=None):
    argv=b.ssh_args()
    require(host==argv[-1]+':'+argv[-2],'SSH destination changed. Restore the selected host.')
    code=HOST.read_bytes().replace(b'\r\n',b'\n')
    body=encode([op,key,token,payload])
    script=code+b'\nprint(json.dumps(respond(*json.loads('+repr(body).encode()+b')),allow_nan=False))\n'
    proc=subprocess.run(argv+['cd ~/PeptideStudio/boltz-034 && exec runtime/bin/python -I -B -'],
        input=script,capture_output=True,timeout=100,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    if proc.returncode==255:raise ConnectionError('SSH connection unavailable.')
    if proc.returncode: raise RuntimeError('Linux CPU worker unavailable. Check user systemd, runtime and offline cache. '+proc.stderr.decode('utf8','replace').splitlines()[-1][:150] if proc.stderr else 'Linux CPU worker unavailable.')
    require(0<len(proc.stdout)<24000000,'Unexpected SSH response length.')
    data=json.loads(proc.stdout)
    require(isinstance(data,dict) and (op=='probe' or data.get('token')==token),'Unrecognized SSH response.')
    return data

def probe(host):
    report=call(host,'probe')
    require(report==dict(release=b.cli.ENGINE,weights=b.cli.WEIGHT_SHA,mols=True),
            'Installed release, offline weights or molecule cache differ from the plan.')
    return report

def package(src,seed):
    return dict(seed=seed,yaml=base64.b64encode(src).decode(),files={
        name:base64.b64encode((ROOT/name).read_bytes().replace(b'\r\n',b'\n')).decode() for name in FILES})

def collect(q,p,prepared,out,src,state):
    require(state.get('phase')=='complete' and set(state['records'])==set(b.panel.ARMS),'Incomplete remote pair.')
    blobs,errors={},{}
    for arm in b.panel.ARMS:
        item=state['records'][arm]
        tag='complex_'+arm
        if 'error' in item:
            blobs['complex',arm]=None
            errors[tag]='CPU prediction failed. See the diagnostic on the computing host.'
            continue
        raw=base64.b64decode(item['data'],validate=True)
        require(0<len(raw)<=b.panel.LIMIT and sha(raw)==item['sha']==state['results'][arm],'Prediction receipt mismatch.')
        blobs['complex',arm]=raw
        profile=item['profile']
        require(profile.get('completed') is True and len(encode(profile))<2048,'Invalid resource record.')
        atomic(out/(tag+'.profile.json'),encode(profile))
        if 'confidence' in item:
            dest=out/tag/'boltz_results_complex'/'predictions'/'complex'
            dest.mkdir(parents=True,exist_ok=True)
            atomic(dest/'confidence_complex_model_0.json',encode(dict(confidence_score=item['confidence'])))
    require(any(blobs.values()),'Both predictions failed. Review the logs on the CPU worker.')
    result=b.analyze(q,p,{'complex':src},b.panel.ARMS,blobs,out,errors,prepared,state['seconds'])
    result.update(transport='SSH CPU',workerReceipt=state['token'])
    atomic(out/'boltz.json',encode(result))
    print('PROGRESS 100 SSH CPU pair reviewed locally.',flush=True)

def quality(q,key,p):
    if not re.fullmatch('[0-9a-f]{32}',key) or not p.get('pairHost') or not p.get('planKey'):return {}
    out=q.HOME/'jobs'/key
    marker=out/'paired-ticket.json'
    if not marker.is_file():return {}
    token=json.loads(marker.read_bytes())['token']
    require(re.fullmatch('[0-9a-f]{64}',token),'Unexpected receipt.')
    data=call(p['pairHost'],'quality',key,token)
    checks={}
    for arm,item in data.get('checks',{}).items():
        if arm not in b.panel.ARMS:continue
        counts=item.get('counts')
        require(isinstance(counts,list) and len(counts)==5 and all(type(n) is int and 0<=n<=100000 for n in counts)
                and counts[1]+counts[2]<=counts[0] and counts[4]<=counts[3] and type(item['passed']) is bool
                and item['passed']==(counts[1]+counts[2]+counts[4]==0)
                and re.fullmatch('[0-9a-f]{64}',item['source']) and re.fullmatch('[0-9a-f]{64}',item['model'])
                and item['model']==data['results'][arm], 'Invalid structure diagnostics.')
        checks[arm]={k:item[k] for k in ('model','source','counts','passed')}
    if checks:
        with q.db(True) as db:q.put(db,'boltz-quality:'+key,encode(checks).decode())
    return checks


def run(kind,p,out):
    import studio_queue as q, studio_boltz_direct as direct
    out=Path(out).resolve()
    key=out.name
    host=p['pairHost']
    require(re.fullmatch('[a-f0-9]{32}',key) and kind==b.KIND and p['platform']==b.CPU and p['planKey'],'Invalid evaluation job.')
    prepared=direct.prepare(p)
    b.check_plan(p,prepared[0])
    src=direct.source(prepared[0])
    atomic(out/'complex.yaml',src)
    token=sha(encode([key,sha(src),p['seed'],p['planKey']]))
    print('PROGRESS 1 Checking Linux CPU cache and model identity over SSH.',flush=True)
    marker=out/'paired-ticket.json'
    launching=not marker.exists()
    if not launching:
        require(json.loads(marker.read_bytes())==dict(token=token),'Original SSH receipt changed.')
    retry=None
    while True:
        paused=(out/'pause.request').exists()
        if paused:
            with q.db() as db:
                row=db.execute('SELECT state FROM jobs WHERE id=?',(key,)).fetchone()
            cancel=bool(row and row[0]=='Cancelling')
            if not cancel:
                (out/'paused').touch()
                print('SSH monitoring paused. Remote CPU finishes the original pair.',flush=True)
                return False
        try:
            if paused:
                stop=call(host,'stop',key,token)
                require(stop['phase'] in ('absent','stopped','complete'),'Remote cancellation could not be confirmed.')
                return False
            if launching:
                probe(host)
                atomic(marker,encode(dict(token=token)))
            start_now=launching
            launching=False
            state=call(host,'start' if start_now else 'status',key,token,package(src,p['seed']) if start_now else None)
            phase=state['phase']
            require(phase!='absent','Original SSH ticket absent. Check the worker. No prediction was relaunched.')
            if phase=='complete':
                state=call(host,'fetch',key,token)
                collect(q,p,prepared,out,src,state)
                try:quality(q,key,p)
                except (OSError,ValueError,RuntimeError,subprocess.SubprocessError):
                    print('Additional chemistry diagnostics unavailable.',flush=True)
                return True
            require(phase in ('starting','waiting','plain','potentials'),'SSH CPU job stopped. Partial results retained.')
            pct,title={'starting':(3,'Starting'), 'waiting':(4,'Waiting for inference slot'),
                       'plain':(10,'1/2 · Without physics'), 'potentials':(52,'2/2 · With physics')}[phase]
            print('PROGRESS',pct,'SSH CPU ·',title,flush=True)
            retry=None
        except (ConnectionError,subprocess.TimeoutExpired):
            if retry is None:retry=time.monotonic()
            if time.monotonic()-retry>21600:raise RuntimeError('SSH disconnected for six hours. Check remote task before recovery.')
            print('PROGRESS 5 Waiting to reconnect to the original SSH ticket.',flush=True)
        for _ in range(15):
            if (out/'pause.request').exists() and retry is None:break
            time.sleep(1)
