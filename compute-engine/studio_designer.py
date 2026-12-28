"""Local CPU tasks. Only the Scheduler runs engines and owns their lifetime."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys

HERE = Path(__file__).resolve().parent
AMINO = dict(zip('ALA CYS ASP GLU PHE GLY HIS ILE LYS LEU MET ASN PRO GLN ARG SER THR VAL TRP TYR'.split(),
                 'ACDEFGHIKLMNPQRSTVWY'))


def specs():
    protein = dict(key='peptide', label='Peptide or protein', kind='peptide', default='',
                   options=[], allowPdb=True, models=True, help='First model of a protein PDB file.')
    return [
        dict(id='design_numbering', title='Antibody numbering', resource='cpu', env='main',
             description='Number observed antibody variable domains with ANARCII. Requires the optional CPU numbering environment.',
             fields=[protein.copy()]),
        dict(id='design_relax', title='Side-chain minimization', resource='cpu', env='main',
             description='Minimize one side chain using OpenMM. Requires one complete, standard heavy-atom chain.',
             fields=[protein.copy(),
                     dict(key='site', label='Residue', kind='text', default='',
                          help='PDB number and optional insertion code. For example, 42 or 42A.')])
    ]


def sites(pdb):
    """Ordered ATOM residues. Reject ambiguous repeats instead of shifting indices."""
    rows = []
    seen = set()
    previous = None
    for line in pdb.splitlines():
        if line.startswith('ENDMDL'):
            break
        if line.startswith('TER'):
            previous = None
        if not line.startswith('ATOM  '):
            continue
        site = (line[21:22].strip(), line[22:27].strip(), line[17:20].strip())
        if previous != site:
            if site[:2] in seen:
                raise ValueError('Resolve repeated residue identifiers before computing.')
            seen.add(site[:2])
            rows.append(site)
            previous = site
    if not rows:
        raise ValueError('No protein residues found.')
    return rows


def inputs(task, p, raw):
    pdb = raw.decode('utf-8')
    rows = sites(pdb)
    if task == 'design_numbering':
        chains = {}
        for chain, _, name in rows:
            chains.setdefault(chain, []).append(AMINO.get(name, 'X'))
        if len(chains) > 32:
            raise ValueError('Select a structure with up to 32 chains.')
        return dict(chains=[dict(id=k, sequence=''.join(v)) for k, v in chains.items()])
    if task != 'design_relax':
        raise ValueError('Unknown design task.')
    matches = [i for i, row in enumerate(rows) if row[1] == p['site']]
    if (len(matches) != 1 or len({r[0] for r in rows}) != 1 or len(rows)>250
            or any(r[2] not in AMINO for r in rows)):
        raise ValueError('Choose one existing site on one standard chain of up to 250 residues.')
    if any(line.startswith(('HETATM','LINK  ','SSBOND','CONECT')) for line in pdb.splitlines()):
        raise ValueError('Minimization requires one standard chain without ligands, waters or crosslinks.')
    return dict(pdb=pdb, ri=matches[0])


def number_python():
    return Path(os.environ.get('LOCALAPPDATA','')) / 'Peptide Studio Designer/tools/Scripts/python.exe'


def require_openmm(preparation=False):
    modules=['openmm','numpy']+(['pdbfixer'] if preparation else [])
    for m in modules:
        if importlib.util.find_spec(m) is None:
            raise ValueError(f'{m} is missing. Run the full Compute Scheduler setup.ps1 before submitting this task.')


def validate(task, p):
    if task=='design_relax':
        require_openmm()
    inputs(task, p, Path(p['peptide']).read_bytes())
    if task=='design_numbering' and not number_python().is_file():
        raise ValueError('Install the optional CPU numbering environment with setup-numbering.ps1 first.')


def run(task, p, out):
    raw = Path(p['peptide']).read_bytes()
    data = inputs(task, p, raw)
    print('PROGRESS 5 Input sites verified', flush=True)
    numbering = task == 'design_numbering'
    engine = 'studio_numbering.py' if numbering else 'studio_relax.py'
    python = number_python() if numbering else sys.executable
    env = dict(os.environ, CUDA_VISIBLE_DEVICES='', OPENMM_CPU_THREADS='1', OMP_NUM_THREADS='1', MKL_NUM_THREADS='1')
    print('PROGRESS 15 Running '+('ANARCII' if numbering else 'OpenMM')+' on CPU', flush=True)
    proc = subprocess.run([str(python),'-I','-B','-X','utf8',str(HERE/engine)],
                          input=json.dumps(data).encode(), capture_output=True, env=env,
                          creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    try:
        result = json.loads(proc.stdout.strip().splitlines()[-1])
    except (ValueError, IndexError):
        raise ValueError('CPU engine failed to return a result. Check the installation.') from None
    if proc.returncode or 'error' in result:
        raise ValueError(str(result.get('error','Calculation failed.'))[:350])
    print('PROGRESS 95 Saving result', flush=True)
    record = dict(kind=task, digest=hashlib.sha256(raw).hexdigest(), site=p.get('site'), payload=result)
    path = Path(out)/'design-result.json'
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(record,allow_nan=False),encoding='utf-8')
    temp.replace(path)
    print('PROGRESS 100 Saved '+path.name,flush=True)
