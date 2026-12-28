"""Local CPU tasks. Only the Scheduler runs engines and owns their lifetime."""
import csv
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import re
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
             description='Number observed antibody variable domains with ANARCII and export author sites, IMGT regions and alternate labels to numbering-map.csv. Requires the optional CPU numbering environment.',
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


def numbering_map(raw, submitted, result):
    """Verify the numbered domain against the first observed model before publishing either output."""
    from studio_numbering import region
    observed = {}
    for key, author, name in sites(raw.decode('utf-8')):
        if not re.fullmatch(r'-?[0-9]{1,4}[a-zA-Z0-9]?', author):
            raise ValueError('Invalid PDB author number or insertion code.')
        observed.setdefault(key, []).append((author, AMINO.get(name, 'X')))
    expected = [dict(id=key, sequence=''.join(letter for _, letter in rows))
                for key, rows in observed.items()]
    if expected != submitted.get('chains'):
        raise ValueError('Submitted sequences differ from the input structure.')
    chains = result.get('chains')
    version = result.get('version')
    if (result.get('engine') != 'ANARCII' or not isinstance(version, str) or not version.strip()
            or not isinstance(chains, list) or len(chains) != len(expected)):
        raise ValueError('Incomplete numbering results or missing engine provenance.')
    digest = hashlib.sha256(raw).hexdigest()
    output = io.StringIO(newline='')
    writer = csv.writer(output)
    writer.writerow(('status', 'chain', 'role', 'chain_type', 'observed_index', 'author_position',
                     'residue', 'imgt', 'imgt_region', 'kabat', 'chothia', 'warnings',
                     'engine', 'version', 'input_sha256'))

    def write(*values):
        def text(value):
            s = re.sub(r'[\x00-\x1f]', ' ', str(value))
            return "'" + s if re.match(r'^[\s\u200b]*[=+\-@＝＋－＠]', s) else s
        writer.writerow([text(v) for v in (*values, result['engine'], version, digest)])

    for original, chain in zip(expected, chains):
        key, sequence = original['id'], original['sequence']
        if (not isinstance(chain, dict) or chain.get('id') != key or type(chain.get('ok')) is not bool
                or chain.get('sequence', sequence) != sequence):
            raise ValueError('Numbering chain or sequence differs from the submitted record.')
        warnings = chain.get('warnings', [])
        if not isinstance(warnings, list) or not all(isinstance(w, str) for w in warnings):
            raise ValueError('Invalid numbering warning.')
        if not chain['ok']:
            error = chain.get('error')
            if not isinstance(error, str) or not error.strip() or chain.get('positions'):
                raise ValueError('Invalid failed-chain record.')
            write('failed', key, '', '', '', '', '', '', '', '', '', ' | '.join([error, *warnings]))
            continue
        kind, role, positions = chain.get('chainType'), chain.get('role'), chain.get('positions')
        if (kind not in ('H', 'K', 'L') or role != ('Heavy' if kind == 'H' else 'Light')
                or not isinstance(positions, list) or not positions or len(positions) > len(sequence)
                or any(not isinstance(p, dict) for p in positions)):
            raise ValueError('Invalid antibody chain role or missing variable domain.')
        schemes = ['imgt']
        notices = list(warnings)
        for name in ('kabat', 'chothia'):
            if all(p.get(name, '') == '' for p in positions):
                if not any(name in w.lower() for w in warnings):
                    notices.append(name.title() + ' numbering unavailable.')
            else:
                schemes.append(name)
        seen = {name: set() for name in schemes}
        previous = {name: 0 for name in schemes}
        prior = None
        cdrs = {name: [] for name in ('CDR1', 'CDR2', 'CDR3')}
        for pos in positions:
            i = pos.get('index')
            if type(i) is not int or not 0 <= i < len(sequence) or (prior is not None and i != prior + 1):
                raise ValueError('Domain positions must follow consecutive observed residues.')
            prior = i
            author, letter = observed[key][i]
            if (letter == 'X' or pos.get('letter', letter) != letter or pos.get('author', author) != author):
                raise ValueError('Numbered residue differs from its observed author site.')
            for name in schemes:
                tag = pos.get(name)
                match = isinstance(tag, str) and re.fullmatch(r'([1-9][0-9]{0,2})[A-Z]*', tag)
                # Numeric order only. IMGT insertions can descend (112B, 112A, 112).
                if not match or tag in seen[name] or int(match[1]) < previous[name]:
                    raise ValueError('Invalid, duplicate or out-of-order '+name+' label.')
                seen[name].add(tag)
                previous[name] = int(match[1])
            area = region(previous['imgt'])
            if area != pos.get('region'):
                raise ValueError('IMGT position and region disagree.')
            if area in cdrs:
                cdrs[area].append(i)
            write('numbered', key, role, kind, i+1, author, letter, pos['imgt'], area,
                  pos.get('kabat', ''), pos.get('chothia', ''), ' | '.join(notices))
        boundaries = [dict(name=name, start=indices[0], end=indices[-1])
                      for name, indices in cdrs.items() if indices]
        if len(boundaries) != 3 or chain.get('cdrs') != boundaries:
            raise ValueError('CDR boundaries differ from the observed IMGT regions.')
    return output.getvalue()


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
    payload = json.dumps(record, allow_nan=False)
    if numbering:
        mapping = numbering_map(raw, data, result)
        sidecar = path.with_name('numbering-map.csv')
        pending = sidecar.with_suffix('.tmp')
        pending.write_bytes(mapping.encode('utf-8'))
        pending.replace(sidecar)
    temp.write_text(payload,encoding='utf-8')
    temp.replace(path)
    print('PROGRESS 100 Saved '+path.name+(' and numbering-map.csv' if numbering else ''),flush=True)
