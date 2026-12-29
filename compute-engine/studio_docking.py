"""Local Vina subprocess, validated file inputs and output helpers."""
from hashlib import sha256
import csv
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parent
VINA = ROOT/'.dockenv/Scripts/vina.exe'

def field(key,label,kind,default,**kw):
    return dict(key=key,label=label,kind=kind,default=default,**kw)


def pick(key,label,options,**kw):
    return field(key,label,'choice',options[0],options=options,**kw)


def spec(key,title,description,fields,**kw):
    return dict(id='dock_'+key,title=title,description=description,env='dock',resource='cpu',fields=fields,
                pausable=False,**kw)


def search(seeds='23011'):
    return [field('seeds','Search seeds','text',seeds,help='One seed or a comma-separated list.'),
            field('exhaustiveness','Exhaustiveness','int',12,min=1,max=64),
            field('modes','Maximum poses','int',15,min=1,max=15),
            field('energy_range','Energy range (kcal/mol)','float',7,min=0.1,max=50)]

def conformer_fields():
    return [field('conformers','Conformers','int',12,min=1,max=100),
            field('embed_seed','Embedding seed','int',73291,min=1,max=2147483647),
            field('iterations','MMFF94s iterations','int',1200,min=100,max=5000)]


def numbers(value,cast):
    return [cast(s) for s in re.split(r'[,\s]+',str(value).strip())]


def check_file(name,extension):
    path=Path(name)
    if not path.is_file() or path.suffix.lower()!=extension or path.stat().st_size>100*1024*1024:
        raise ValueError(f'Choose an existing {extension} file under 100 MB.')
    return path.resolve()


def progress(done,total,label):
    print(f'PROGRESS {int(100*done/total)} {label}',flush=True)


def paused(out):
    if (out/'pause.request').is_file():
        (out/'paused').write_text('Paused between completed searches.',encoding='utf-8')
        return True
    return False


def dump(path,data):
    path.write_text(json.dumps(data,indent=2,allow_nan=False),encoding='utf-8')


def child(args,out):
    subprocess.run([str(x) for x in args],cwd=out,check=True,stdin=subprocess.DEVNULL,
                   creationflags=subprocess.CREATE_NO_WINDOW|subprocess.IDLE_PRIORITY_CLASS)


def scoring_args(pro):
    method=pro.get('scoring','vina')
    if method not in ('vina','vinardo'):
        raise ValueError('Unknown docking scoring function.')
    return [] if method=='vina' else ['--scoring',method]


def execute(out,pro,tag,variant,seed,rec,lig,custom=False):
    def sha(path):
        return sha256(Path(path).read_bytes()).hexdigest()
    import studio_flex as flex
    files=dict(engine=VINA,receptor=rec,ligand=lig)
    moving=flex.staged(out,pro)
    if moving:
        files['flex']=moving
    hashes={k:sha(path) for k,path in files.items()}
    if hashes['engine']!=pro['vina_sha256']:
        raise ValueError('The Vina executable differs from the recorded project version.')
    key=f'{variant}_{tag}_{seed}'
    if not re.fullmatch('[A-Za-z0-9_]+',key):
        raise ValueError('Invalid job identifier.')
    req=dict(id=key,worker='local',seed=seed,protocol=pro,min_mb=2100,
             paths={k:str(v) for k,v in files.items()},hashes=hashes)
    work=out/'jobs'/key
    path=work/'result.pdbqt'
    import psutil
    while psutil.virtual_memory().available<2100*1024**2:
        if paused(out):
            return None
        time.sleep(10)
    work.mkdir(exist_ok=True,parents=True)
    for label,src in [('ligand',lig),('receptor',rec)]:
        shutil.copyfile(src,work/(label+'.pdbqt'))
    args=['--receptor','receptor.pdbqt','--ligand','ligand.pdbqt','--cpu','1','--seed',str(seed),
          '--exhaustiveness',str(pro['exhaustiveness']),'--num_modes',str(pro['modes']),
          '--energy_range',str(pro['energy_range']),'--out','building.pdbqt']
    args.extend(scoring_args(pro))
    if moving:
        shutil.copyfile(moving,work/'flex.pdbqt')
        if sha(work/'flex.pdbqt')!=pro['flex_sha256']:
            raise ValueError('Flexible receptor changed during staging.')
        args.extend(['--flex','flex.pdbqt'])
    for k in ['center','size']:
        for axis,v in zip('xyz',pro[k+'_A']):
            args += ['--'+k+'_'+axis,str(v)]
    with (work/'vina.log').open('wb') as log:
        subprocess.run([str(VINA),*args],cwd=work,check=True,stdout=log,stderr=subprocess.STDOUT,
                       creationflags=subprocess.CREATE_NO_WINDOW|subprocess.IDLE_PRIORITY_CLASS,timeout=7200)
    def count(txt):
        return sum(line.startswith(('ATOM  ','HETATM')) for line in txt.splitlines())
    temp=work/'building.pdbqt'
    n=count((work/'ligand.pdbqt').read_text())
    if moving:
        n+=count((work/'flex.pdbqt').read_text())
    blocks=temp.read_text().split('MODEL ')[1:]
    if n<1 or not 1<=len(blocks)<=pro['modes'] or any(
            count(b)!=n or not b.strip().endswith('ENDMDL') for b in blocks):
        raise ValueError('Vina returned an incomplete custom pose set.')
    temp.replace(path)
    dump(path.with_suffix('.json'),dict(inputs=dict(args=args,**hashes),output=sha(path)))
    return path


def setup():
    for k in ('OPENMM_CPU_THREADS','OPENBLAS_NUM_THREADS','MKL_NUM_THREADS','OMP_NUM_THREADS','NUMEXPR_NUM_THREADS'):
        os.environ[k]='1'
    os.environ['CUDA_VISIBLE_DEVICES']='-1'
