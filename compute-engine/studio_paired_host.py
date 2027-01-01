"""One durable CPU pair on a trusted Linux Boltz installation. No assay or reference inputs."""
import os, sys, json, time, base64, hashlib, re, subprocess, importlib.metadata
from pathlib import Path

def digest(blob):
    return hashlib.sha256(blob).hexdigest()

def save(dest, data):
    tmp=dest.with_suffix('.writing')
    tmp.write_text(json.dumps(data,allow_nan=False), encoding='utf8')
    os.replace(tmp,dest)

def environment():
    os.environ.update(CUDA_VISIBLE_DEVICES='',HF_HUB_OFFLINE='1',WANDB_MODE='offline')
    for key in ('OMP_NUM_THREADS','OPENBLAS_NUM_THREADS','MKL_NUM_THREADS','NUMBA_NUM_THREADS'):
        os.environ[key]='4'
    root=Path.cwd()
    cache=Path(os.environ.get('BOLTZ_CACHE',f'/tmp/ps-boltz-{os.getuid()}'))
    if not (cache/'mols').is_dir(): cache=Path.home()/'.boltz'
    os.environ['BOLTZ_CACHE']=str(cache)
    return cache

def process():
    import fcntl
    here=Path(__file__).parent.resolve()
    sys.path.insert(0,str(here))
    import studio_boltz_worker as w
    environment()
    req=json.loads((here/'receipt.json').read_bytes())
    state=dict(token=req['token'],phase='waiting',results={})
    target=here/'status.json'
    save(target,state)
    with (here.parents[1]/'inference.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        start=time.monotonic()
        for arm in ('plain','potentials'):
            tag='complex_'+arm
            state['phase']=arm
            save(target,state)
            try:
                raw=w.predict(Path(sys.executable),here/'studio_boltz_profile.py',here/'complex.yaml',
                              here/tag,arm,req['seed'],1,'cpu',here/(tag+'.log'),True)
                profile=json.loads((here/(tag+'.profile.json')).read_bytes())
                if profile.get('completed') is not True: raise ValueError('Invalid runtime profile')
                item=dict(sha=digest(raw),data=base64.b64encode(raw).decode(),profile=profile)
                files=list((here/tag).glob('boltz_results_*/predictions/*/confidence_complex_model_0.json'))
                if len(files)==1 and files[0].stat().st_size<1000000:
                    try:
                        score=json.loads(files[0].read_bytes())['confidence_score']
                        if type(score) in (float,int) and 0<=score<=1:item['confidence']=score
                    except (ValueError,KeyError,TypeError):pass
            except Exception as exc:
                item={'error':type(exc).__name__}
            save(here/(tag+'.result'),item)
            state['results'][arm]=item.get('sha')
            save(target,state)
        state.update(phase='complete',seconds=round(time.monotonic()-start,3))
        save(target,state)

def respond(op,key,token,payload):
    os.umask(0o077)
    if not re.fullmatch('[a-f0-9]{32}',key) or not re.fullmatch('[a-f0-9]{64}',token):
        raise ValueError('Invalid ticket identity.')
    root=Path.cwd()
    cache=environment()
    if op=='probe':
        ckpt=cache/'boltz2_conf.ckpt'
        with ckpt.open('rb') as f:sha=hashlib.file_digest(f,'sha256').hexdigest()
        subprocess.run(['systemctl','--user','show-environment'],stdout=subprocess.DEVNULL,check=True)
        return dict(release=importlib.metadata.version('boltz-community'),weights=sha,
                    mols=(cache/'mols').is_dir() and any((cache/'mols').iterdir()))
    unit='ps-pair-'+key
    dest=root/'paired-v1'/key
    target=dest/'status.json'
    if op=='start' and not dest.exists():
        names={'studio_boltz_profile.py','studio_boltz_worker.py','studio_boltz_cli.py','studio_paired_host.py'}
        if set(payload['files'])!=names or type(payload['seed'])!=int or not 1<=payload['seed']<=2147483647:
            raise ValueError('Invalid worker package')
        src=base64.b64decode(payload['yaml'],validate=True)
        if not 0<len(src)<=64000: raise ValueError('Invalid input length')
        dest.mkdir(mode=0o700,parents=True)
        for name,data in payload['files'].items():
            (dest/name).write_bytes(base64.b64decode(data,validate=True))
        (dest/'complex.yaml').write_bytes(src)
        save(dest/'receipt.json',dict(token=token,seed=payload['seed'],source=digest(src)))
        save(target,dict(token=token,phase='starting',results={}))
        subprocess.run(['systemd-run','--user','--quiet','--collect','--unit='+unit,
            '--property=Nice=10','--property=UMask=0077','--working-directory='+str(dest),
            '--setenv=BOLTZ_CACHE='+str(cache),'--setenv=CUDA_VISIBLE_DEVICES=',
            str(root/'runtime/bin/python'),'-I','-B',str(dest/'studio_paired_host.py')],check=True)
    if not target.is_file():return dict(token=token,phase='absent')
    state=json.loads(target.read_bytes())
    if state['token']!=token: raise ValueError('Ticket changed')
    if state['phase']!='complete':
        if op=='stop':
            subprocess.run(['systemctl','--user','stop',unit],stdout=subprocess.DEVNULL)
        active=subprocess.run(['systemctl','--user','is-active','--quiet',unit]).returncode==0
        if not active:
            state=json.loads(target.read_bytes())
            if state['phase']!='complete':state['phase']='stopped'
    if op=='quality':
        state['checks']={}
        for arm in state['results']:
            models=dest/('complex_'+arm)
            matches=list(models.glob('boltz_results_*/predictions/*/confidence_complex_model_0.json'))
            if len(matches)!=1 or matches[0].stat().st_size>1000000:continue
            cif=matches[0].with_name('complex_model_0.cif')
            if not cif.is_file() or cif.stat().st_size>8000000 or digest(cif.read_bytes())!=state['results'][arm]:continue
            raw=matches[0].read_bytes()
            data=json.loads(raw)
            counts=[data.get(k) for k in ('chiral_centers_checked','chiral_centers_inverted','chiral_centers_flattened','bonds_checked','bonds_out_of_range')]
            if all(type(n) is int and 0<=n<=100000 for n in counts) and type(data.get('structure_checks_passed')) is bool:
                state['checks'][arm]=dict(model=state['results'][arm],source=digest(raw),counts=counts,passed=data['structure_checks_passed'])
    if op=='fetch':
        state['records']={arm:json.loads((dest/('complex_'+arm+'.result')).read_bytes()) for arm in state['results']}
    return state

if __name__=='__main__' and __file__!='<stdin>':
    process()
