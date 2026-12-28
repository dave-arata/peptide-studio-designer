"""Run inside a private PeptideStudio/jobs/<uuid> folder. No server or listener."""
import builtins, hashlib, json, os, subprocess, sys, threading, time, traceback
from contextlib import ExitStack, redirect_stdout, redirect_stderr
from pathlib import Path

HOME=Path.home()
BASE=Path(__file__).resolve().parent
STUDIO=BASE.parent.parent
OUT=BASE/'out'
LOCK=threading.Lock()
RUN=sys.argv[1] if __name__=='__main__' else ''
STATUS={'run':RUN,'state':'running','progress':'PROGRESS 0 Remote worker starting','files':{}}


def publish(**changes):
    with LOCK:
        STATUS.update(changes,heartbeat=time.time(),pid=os.getpid())
        tmp=BASE/('status-'+RUN+'.tmp')
        tmp.write_text(json.dumps(STATUS),encoding='utf8')
        for i in range(20):
            try:
                tmp.replace(BASE/'status.json')
                break
            except PermissionError:
                if i==19:
                    raise
                time.sleep(.1)


def heartbeat():
    while True:
        time.sleep(15)
        publish()


def report(**changes):
    # A progress line follows every committed trajectory block. Keep hashes
    # of immutable files, drop entries for checkpoints retired by OpenMM.
    files={}
    for path in OUT.rglob('*'):
        if not path.is_file() or path.name in ('paused','pause.request') or path.suffix=='.tmp':
            continue
        key=path.relative_to(OUT).as_posix()
        if '/' in key and key.split('/',1)[0] not in ('runs','models'):
            continue  # Benchmark scratch checkpoints exist only during a timing block.
        stat=path.stat()
        stamp=[stat.st_size,stat.st_mtime_ns]
        old=STATUS['files'].get(key,[])
        files[key]=old if old[:2]==stamp else stamp+[hashlib.sha256(path.read_bytes()).hexdigest()]
    publish(files=files,**changes)


def acquire(stack,path):
    f=stack.enter_context(path.open('r+b' if path.is_file() else 'a+b'))
    f.seek(0)
    try:
        if os.name=='nt':
            import msvcrt
            msvcrt.locking(f.fileno(),msvcrt.LK_NBLCK,1)
        else:
            import fcntl
            fcntl.flock(f.fileno(),fcntl.LOCK_EX|fcntl.LOCK_NB)
    except OSError as exc:
        raise RuntimeError('Device already reserved by '+path.name+'. Leave this task queued.') from exc


def run():
    os.chdir(BASE)
    for key in ('OMP_NUM_THREADS','OPENBLAS_NUM_THREADS','MKL_NUM_THREADS'):
        os.environ[key]='1'
    temp=BASE/'tmp'
    temp.mkdir(exist_ok=True)
    for key in ('TMP','TEMP','TMPDIR'):
        os.environ[key]=str(temp)
    task=json.loads((BASE/'request.json').read_bytes())
    p=task['params']
    kind=task['kind']
    lane='gpu' if p.get('platform')=='CUDA' else 'cpu'
    with ExitStack() as stack:
        acquire(stack,STUDIO/(lane+'.lock'))
        if lane=='cpu' and os.name=='nt':
            import ctypes
            api=ctypes.windll.kernel32
            api.SetPriorityClass(api.GetCurrentProcess(),0x40)
        elif lane=='cpu':
            os.nice(15)
        class Paused(Exception):
            pass

        def boundary():
            if (OUT/'pause.request').exists():
                raise Paused()

        python_print=builtins.print
        def progress(*args,**kwargs):
            python_print(*args,**kwargs)
            if args and isinstance(args[0],str) and args[0].startswith('PROGRESS '):
                report(progress=args[0])
                if kind in ('md_prepare','md_benchmark') and not args[0].startswith('PROGRESS 100 '):
                    boundary()
            elif args and kind.startswith('md_') and args[0]=='Minimizing':
                boundary()
        builtins.print=progress
        if kind=='inspect':
            import studio_structure as engine
        elif kind=='analysis_cpu_panel':
            import studio_evaluation as engine
        elif kind=='analysis_volume':
            import studio_volume as engine
        elif kind=='analysis_loops':
            import studio_loops as engine
        elif kind=='analysis_variants':
            import studio_variants as engine
        elif kind=='analysis_surface':
            import studio_surface as engine
        elif kind=='analysis_replicas':
            import studio_ensemble as engine
        elif kind=='design_relax':
            import studio_designer as engine
        else:
            if task['prepare']:
                deps=STUDIO/'prep'
                sys.path.insert(0,str(deps))
                if not (deps/'ready').exists():
                    acquire(stack,STUDIO/'prep.lock')
                    publish(progress='PROGRESS 0 Installing isolated preparation dependencies')
                    subprocess.run([sys.executable,'-B','-m','pip','install','--target',str(deps),
                        '--no-deps','--disable-pip-version-check','--no-input','--no-cache-dir','--upgrade',
                        'pdbfixer==1.12.0','mdtraj==1.11.1.post2','scipy==1.17.1',
                        'packaging','pyparsing','legacy-cgi; python_version >= "3.13"'],check=True,timeout=900)
                    (deps/'ready').touch()
            if kind=='partner_search':
                import studio_partner_task as engine
            else:
                import studio_dynamics as engine
        try:
            boundary()
            engine.run(kind,p,OUT)
        except Paused:
            (OUT/'paused').touch()
        report(state='paused' if (OUT/'paused').exists() else 'done')


if __name__=='__main__':
    OUT.mkdir(exist_ok=True)
    with (BASE/'worker.log').open('a',encoding='utf8',buffering=1) as log,redirect_stdout(log),redirect_stderr(log):
        try:
            publish()
            threading.Thread(target=heartbeat,daemon=True).start()
            run()
        except Exception as exc:
            traceback.print_exc()
            publish(state='failed',error=str(exc) or type(exc).__name__)
            raise SystemExit(1)
