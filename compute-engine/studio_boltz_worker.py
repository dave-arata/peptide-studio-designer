"""Isolated structure-only worker for a trusted Linux CPU or GPU. Data on stdin only."""
import argparse, base64, json, os, subprocess, sys, tempfile, time
from pathlib import Path
from hashlib import sha256


def top(directory):
    models=list(Path(directory).glob('boltz_results_*/predictions/*/*_model_0.cif'))
    if len(models)!=1 or not 0<models[0].stat().st_size<=8000000:
        raise ValueError('The model did not return one top-ranked structure. Check the prediction log.')
    return models[0].read_bytes()


def predict(python, cli, source, dest, arm, seed, samples, backend, log, offline):
    argv=[str(python),'-B',str(cli),str(source),str(dest),'--accelerator',backend,
          '--seed',str(seed),'--samples',str(samples)]
    if arm=='potentials':
        argv.append('--potentials')
    if offline:
        argv.append('--offline')
    env={**os.environ,'WANDB_MODE':'offline','PYTHONUNBUFFERED':'1'}
    for name in ('MKL_NUM_THREADS','OMP_NUM_THREADS','OPENBLAS_NUM_THREADS','NUMBA_NUM_THREADS'):
        env[name]=str(min(os.cpu_count() or 1,4))
    if backend=='cpu':
        env['CUDA_VISIBLE_DEVICES']=''
    with Path(log).open('wb') as fp:
        p=subprocess.run(argv,env=env,cwd=Path(source).parent,stdout=fp,stderr=subprocess.STDOUT,
                         timeout=43200,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    if p.returncode:
        raise RuntimeError('Boltz-2 stopped. Review '+Path(log).name+' on the inference host.')
    return top(dest)


def serve():
    import fcntl
    home=Path(__file__).resolve().parent
    cli=home/'studio_boltz_cli.py'
    req=json.loads(sys.stdin.buffer.read(90000))
    if req.get('cli')!=sha256(cli.read_bytes()).hexdigest():
        raise ValueError('Reinstall the matching prediction worker.')
    if (req['backend'] not in ('cpu','gpu') or req['arm'] not in ('plain','potentials')
        or type(req['seed']) is not int or not 1<=req['seed']<=2147483647
        or type(req['samples']) is not int or not 1<=req['samples']<=5):
        raise ValueError('Unexpected worker arguments.')
    data=base64.b64decode(req['input'],validate=True)
    # Allow only the two fixed chain structures emitted by this version of the suite.
    import yaml,re
    entry=yaml.safe_load(data)
    if set(entry)!={'version','sequences'} or entry['version']!=1: raise ValueError('Invalid version')
    r,l=entry['sequences']
    if set(r)!={'protein'} or set(l)!={'ligand'}:raise ValueError('Unsupported complex')
    r,l=r['protein'],l['ligand']
    if (r.get('id')!='A' or r.get('msa')!='empty' or set(r)!={'id','sequence','msa'}
        or not re.fullmatch('[A-Z]{4,5000}',r['sequence']) or l.get('id')!='B'
        or set(l) not in ({'id','ccd'},{'id','smiles'})):
        raise ValueError('Unsupported input fields')
    if 'ccd' in l and not re.fullmatch('[A-Z0-9]{3}',l['ccd']):raise ValueError('Invalid ligand ID')
    if 'smiles' in l and not (isinstance(l['smiles'],str) and 1<=len(l['smiles'])<=4096):raise ValueError('Invalid SMILES')
    with (home/'inference.lock').open('a') as lock, tempfile.TemporaryDirectory(dir=home) as d:
        fcntl.flock(lock,fcntl.LOCK_EX)
        path=Path(d)
        source=path/'complex.yaml'
        source.write_text(yaml.safe_dump(entry),encoding='utf8')
        cache=Path('/tmp')/('ps-boltz-'+str(os.getuid()))
        offline=(cache/'boltz2_conf.ckpt').exists() and (cache/'mols').is_dir()
        if offline:os.environ['BOLTZ_CACHE']=str(cache)
        result=predict(sys.executable,cli,source,path/'predicted',req['arm'],req['seed'],req['samples'],
                       req['backend'],home/'prediction.log',offline)
        sys.stdout.buffer.write(result)


if __name__=='__main__':
    if sys.argv[1:]==['--serve']:serve()
    else:sys.exit('Run this helper through Scheduler.')
