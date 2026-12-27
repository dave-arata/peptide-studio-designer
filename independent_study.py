"""Offline structural recovery checks using a pinned panel and the installed engines.

Reads fixed inputs beside this script. Results go only to --out.
"""
import argparse
from hashlib import sha256
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

BASE = Path(__file__).resolve().parent
DATA = BASE / 'independent-study'
PANEL_HASH = 'e6c9e150e5e5bb27c114cc88827e14b45d1bebc63de3dc93718321fa1ebea185'
FLAGS = getattr(subprocess, 'CREATE_NO_WINDOW', 0)


def require(valid, reason):
    if not valid:
        raise ValueError(reason)


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def load_panel():
    raw = (DATA/'panel.json').read_bytes()
    require(sha256(raw).hexdigest() == PANEL_HASH, 'Restore the frozen panel before evaluation.')
    panel = json.loads(raw)
    require(len({e['code'] for e in panel['entries']}) == len(panel['entries']), 'Duplicate input.')
    require(all(e['partition'] == 'test' for e in panel['entries']), 'Unexpected split.')
    return panel


def coordinates(entry):
    path = DATA / (entry['code']+'.pdb')
    require(digest(path) == entry['sha256'], 'The reference digest differs from the frozen panel.')
    return path.read_text('ascii')


def cases(panel):
    for entry in panel['entries']:
        group = entry['group']
        if entry['code'] == panel['ligand']['code']:
            for seed in panel['ligand']['seeds']:
                yield dict(id=f'{group}-ligand-{seed}', group=group, method='Docking',
                           metric='Ligand RMSD', seed=seed, unit='Å', threshold=panel['ligand']['cutoff_A'])
            continue
        for method in ['Assembly', 'Docking']:
            for seed in panel['partner']['seeds']:
                yield dict(id=f'{group}-{method.lower()}-{seed}', group=group, method=method,
                           metric='Mobile Cα RMSD', seed=seed, unit='Å', threshold=panel['partner']['cutoff_A'])
        for site in panel['packing']['sites']:
            chain = panel['packing']['chain']
            yield dict(id=f'{group}-{chain}{site}', group=group, method='Packing', metric='χ1 error',
                       site=site, unit='°', threshold=panel['packing']['cutoff_deg'])


def measured(case, initial, observed, **detail):
    require((initial is None or math.isfinite(initial) and initial >= 0)
            and math.isfinite(observed) and observed >= 0, 'Nonfinite or negative measurement.')
    return dict(case, status='ok', initial=initial, observed=observed,
                passed=observed <= case['threshold'], reason='', **detail)


def failed(case, exc):
    if isinstance(exc, FileNotFoundError):
        explanation = 'Required file or engine unavailable.'
    elif isinstance(exc, (ValueError, ImportError)):
        explanation = str(exc).splitlines()[0][:180]
    else:
        explanation = 'Evaluation stopped. Check the local engines and input files.'
    return dict(case, status='failed', initial=None, observed=None, passed=False,
                reason=type(exc).__name__+' · '+explanation)


def partner(case, pdb, rules):
    import studio_partner
    h, l, antigen = rules['fixedHeavy'], rules['light'], rules['antigen']
    assembly = case['method'] == 'Assembly'
    settings = dict(kind='protein' if assembly else 'antibody', fixed=[h] if assembly else [h,l],
                    mobile=[l] if assembly else [antigen], mode='recovery',
                    samples=rules['samples'], seed=case['seed'], modes=rules['modes'])
    result = studio_partner.run(pdb, settings)
    first = result['poses'][0]
    return measured(case, result['start']['rmsd'], first['rmsd'], clashes=first['clashes'],
                    best5=min(p['rmsd'] for p in result['poses']), retained=first['fnat'],
                    warnings=result['warnings'])


def pack(code):
    node = shutil.which('node')
    require(node, 'Install Node.js 22 or later to run the Designer side-chain checks.')
    reply = subprocess.run([node, BASE/'independent_study.mjs', code], stdout=subprocess.PIPE,
                           stderr=subprocess.PIPE, creationflags=FLAGS, timeout=120, check=True)
    return json.loads(reply.stdout)


def symmetry_rmsd(xyz, truth):
    """BNZ in C1–C6 ring order. Cyclic shifts and reversal only, no superposition."""
    require(len(xyz) == len(truth) == 6, 'Expected six benzene carbons.')
    return min(math.sqrt(sum(math.dist(xyz[i],truth[(k+i*step)%6])**2 for i in range(6))/6)
               for step in (1,-1) for k in range(6))


def xyz(line):
    return tuple(float(line[k:k+8]) for k in (30,38,46))


def redock(panel, sandbox):
    import studio_screening as screen
    import studio_docking as dock
    import studio_ligand as lig
    import meeko
    import rdkit
    from rdkit import Chem
    from rdkit.Chem import AllChem
    rules = panel['ligand']
    entry = next(e for e in panel['entries'] if e['code']==rules['code'])
    lines = coordinates(entry).splitlines()
    atoms = [l for l in lines if l.startswith('ATOM  ') and l[21]==rules['chain']]
    ca = [xyz(l) for l in atoms if l[12:16].strip()=='CA' and int(l[22:26]) in rules['center_ca']]
    require(len(ca)==len(rules['center_ca']), 'Missing protein center anchors.')
    center = [sum(x)/len(x) for x in zip(*ca)]
    source = sandbox/'protein.pdb'
    source.write_text('\n'.join(atoms+['TER','END','']),encoding='ascii')
    receptor = screen._prepare_receptor(source, rules['chain'], sandbox)
    structure = Chem.MolFromSmiles(rules['smiles'])
    AllChem.Compute2DCoords(structure)
    ligand = sandbox/'ligand.mol'
    Chem.MolToMolFile(structure, str(ligand))
    screen._ligands(dict(rules, ligand_file=str(ligand), geometry=screen.BUILD),sandbox,progress=False)
    ready = sandbox/'ready/ligand_00001.pdbqt'
    convert = lig._converter(ligand, ready)
    protocol = dict(rules, center_A=center, vina_sha256=digest(dock.VINA))
    rows = []
    for case in cases(panel):
        if case['group'] != entry['group']:
            continue
        try:
            result = dock.execute(sandbox, protocol, 'BNZ', rules['code'], case['seed'],
                                  receptor, ready, custom=True)
            conformers = []
            for block in result.read_text('ascii').split('MODEL ')[1:]:
                mol = Chem.MolFromMolBlock(convert(block))
                require(mol is not None, 'No returned ligand geometry.')
                conformers.append(mol.GetConformer().GetPositions().tolist())
            reference = {l[12:16].strip():xyz(l) for l in lines if l.startswith('HETATM')
                         and l[17:20]==rules['name'] and l[21]==rules['chain'] and
                         int(l[22:26])==rules['number'] and l[16]==' ' and float(l[54:60])==1}
            truth = [reference['C'+str(i)] for i in range(1,7)]
            errors = [symmetry_rmsd(conf, truth) for conf in conformers]
            rows.append(measured(case, None, errors[0], best5=min(errors[:5]), modes=len(errors)))
        except Exception as exc:
            rows.append(failed(case, exc))
    audit = dict(vina=protocol['vina_sha256'], meeko=meeko.__version__,
                 rdkit=rdkit.__version__, receptor=digest(receptor), ligand=digest(ready))
    (sandbox/'poses.json').write_bytes(json.dumps(dict(rows=rows, audit=audit)).encode('ascii'))


def poses(scheduler):
    exe = scheduler/'.dockenv/Scripts/python.exe'
    require(exe.is_file(), 'Install the optional Scheduler docking tools for the ligand checks.')
    with tempfile.TemporaryDirectory(prefix='studio-geometry-') as temp:
        result = subprocess.run(
            [exe, '-B', '-X', 'utf8', Path(__file__).resolve(), '--scheduler', scheduler,
             '--out', temp, '--pose-only'], cwd=scheduler, creationflags=FLAGS,
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=240)
        require(result.returncode==0 and (Path(temp)/'poses.json').is_file(),
                'Ligand preparation or docking failed. Check the Scheduler docking tools.')
        return json.loads((Path(temp)/'poses.json').read_bytes())


def validate(rows, panel):
    planned = list(cases(panel))
    require(len(rows)==len(planned) and len({r['id'] for r in rows})==len(rows), 'Incomplete panel.')
    for row, case in zip(rows, planned):
        require(all(row.get(k)==v for k,v in case.items()), 'Panel case or cutoff changed.')
        if row['status']=='ok':
            rebuilt = measured(case, row['initial'], row['observed'])
            require(row['passed'] is rebuilt['passed'] and not row['reason'], 'Incorrect success flag.')
            if row['method']=='Packing':
                require(abs(row['initial']-panel['packing']['perturb_deg'])<1e-4, 'Wrong perturbation.')
        else:
            require(row['status']=='failed' and row['observed'] is None and not row['passed']
                    and row['reason'], 'Missing failure reason.')


def evaluate(panel, scheduler, out):
    from importlib.metadata import version
    audit = {'python':sys.version.split()[0], 'numpy':version('numpy'), 'scipy':version('scipy')}
    audit['sources'] = {path.name:sha256(path.read_bytes().replace(b'\r\n',b'\n')).hexdigest()
                        for path in [scheduler/'studio_partner.py', BASE/'packing.js', BASE/'model.js',
                                     BASE/'independent_study.py', BASE/'independent_study.mjs'] if path.is_file()}
    rows = []
    planned = list(cases(panel))
    for entry in panel['entries']:
        code = entry['code']
        group_cases = [c for c in planned if c['group']==entry['group']]
        print('PROGRESS',round(100*len(rows)/len(planned)),code,flush=True)
        try:
            pdb = coordinates(entry)
        except Exception as exc:
            rows.extend(failed(c,exc) for c in group_cases)
            continue
        if code==panel['ligand']['code']:
            try:
                result = poses(scheduler)
                audit['redocking'] = result['audit']
                rows.extend(result['rows'])
            except Exception as exc:
                rows.extend(failed(c,exc) for c in group_cases)
            continue

        try:
            packing = pack(code)
            audit['node'] = packing['node']
            fault = None
        except Exception as exc:
            fault = exc
        for case in group_cases:
            print('PROGRESS',round(100*len(rows)/len(planned)),case['id'],flush=True)
            try:
                if case['method']=='Packing':
                    if fault:
                        raise fault
                    item = packing['measurements'][str(case['site'])]
                    require('error' not in item, item.get('error'))
                    rows.append(measured(case, **item))
                else:
                    rows.append(partner(case, pdb, panel['partner']))
            except Exception as exc:
                rows.append(failed(case, exc))

    validate(rows, panel)
    report = dict(version=1, panelHash=PANEL_HASH, rows=rows, audit=audit, notes=[
        'Binding geometry only. No energy, potency or affinity ranking.',
        'Each complex forms one group. Sites and seeds are repeated checks within that group.',
        'Assembly and partner docking start from perturbed bound structures. Both report mobile Cα RMSD in the fixed frame.',
        'Packing measures circular χ1 error after independent 120° displacements in a fixed environment.',
        'Ligand docking measures benzene heavy-atom RMSD, accounting for ring symmetry, in a known lysozyme cavity.',
        'A failed computation stays in the panel with a reason. A measured miss has a value above its cutoff.'
    ])
    out.mkdir(parents=True, exist_ok=True)
    partial = out/'results.json.partial'
    partial.write_bytes((json.dumps(report, indent=2, ensure_ascii=False, allow_nan=False)+'\n').encode())
    partial.replace(out/'results.json')
    print('PROGRESS 100',sum(r['status']=='ok' for r in rows),'of',len(rows),'checks measured',flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--scheduler', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--pose-only',action='store_true',help=argparse.SUPPRESS)
    args = parser.parse_args()
    scheduler = args.scheduler.resolve(strict=True)
    sys.path.insert(0,str(scheduler))
    for key in ('OPENBLAS_NUM_THREADS','OMP_NUM_THREADS','MKL_NUM_THREADS'):
        os.environ[key] = '1'
    panel = load_panel()
    if args.pose_only:
        # Older installations keep the local Vina worker in this subdirectory.
        if (scheduler/'docking/campaign/engine.py').is_file():
            sys.path.append(str(scheduler/'docking/campaign'))
        redock(panel,args.out.resolve(strict=True))
    else:
        evaluate(panel,scheduler,args.out.resolve())


if __name__=='__main__':
    main()
