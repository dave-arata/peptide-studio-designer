"""Fixed local Vina comparison for the public known-site study only.

Use the CCD-indexed graph, never read an answer or align the returned poses.
Receptor coordinates are the observed protein heavy atoms in the input.
"""
from collections import Counter
from functools import lru_cache
from hashlib import sha256
import math
from pathlib import Path
import subprocess
import tempfile

SIZE = 22
MODES = 10
EXHAUSTIVENESS = 4
ENERGY_RANGE = 8
CPU = 1
METHOD = 'vina-ccd-1'
H_TYPES = {'H', 'HD', 'HS'}


def _check(value, message):
    if not value:
        raise ValueError(message)


def _atoms(raw):
    records = {}
    for line in raw.splitlines():
        if line.startswith(('ATOM  ', 'HETATM')):
            serial = int(line[6:11])
            coords = [float(line[i:i+8]) for i in (30, 38, 46)]
            _check(serial > 0 and serial not in records and all(map(math.isfinite, coords)),
                   'Invalid PDBQT serials or coordinates.')
            records[serial] = (line[77:].strip() or line.split()[-1], coords)
    return records


def _index(raw, n):
    """Invert Meeko's source atom -> PDBQT serial map. Hydrogens are appended."""
    prepared = _atoms(raw)
    index = {}
    used = set()
    for line in raw.splitlines():
        if line.startswith('REMARK INDEX MAP '):
            values = list(map(int, line.split()[3:]))
            _check(len(values) % 2 == 0, 'Truncated index map.')
            for i, serial in zip(values[::2], values[1::2]):
                _check(i > 0 and i not in index and serial in prepared and serial not in used,
                       'Invalid or duplicate atom identity.')
                index[i] = serial
                used.add(serial)
    order = [index.get(i+1) for i in range(n)]
    _check(set(order) == {s for s, (t, _) in prepared.items() if t not in H_TYPES},
           'Missing atom or unsupported ligand pseudoatom.')
    return order, {s:t for s, (t, _) in prepared.items()}


def _parse(raw, index):
    order, types = index
    poses = []
    lines = None
    for line in raw.splitlines():
        if line.startswith('MODEL '):
            _check(lines is None and int(line.split()[1]) == len(poses)+1, 'Invalid mode order.')
            lines = []
        elif line.strip() == 'ENDMDL':
            _check(lines is not None, 'Unmatched Vina model terminator.')
            energies = [float(l.split()[3]) for l in lines if l.startswith('REMARK VINA RESULT:')]
            _check(len(energies) == 1 and math.isfinite(energies[0]), 'Invalid Vina result.')
            rows = _atoms('\n'.join(lines))
            _check({s:t for s, (t, _) in rows.items()} == types, 'Vina changed the prepared atom map.')
            poses.append(dict(id=len(poses)+1, xyz=[rows[i][1] for i in order],
                              score=-energies[0], converged=None))
            lines = None
        elif lines is not None:
            lines.append(line)
    _check(lines is None and 0 < len(poses) <= MODES, 'No complete Vina modes.')
    _check(all(a['score'] >= b['score'] for a,b in zip(poses, poses[1:])), 'Invalid Vina ranking.')
    return poses


def _ligand(mol, names):
    from meeko import MoleculePreparation, PDBQTWriterLegacy
    from rdkit import Chem
    _check(mol.GetNumConformers() == 1 and mol.GetConformer().Is3D() and
           len(Chem.GetMolFrags(mol)) == 1 and mol.GetNumAtoms() == len(names) and
           [a.GetSymbol() for a in mol.GetAtoms()] == [n[0] for n in names],
           'Expected one 3D heavy-atom graph in sorted CCD order.')
    setup = MoleculePreparation().prepare(Chem.AddHs(Chem.Mol(mol), addCoords=True))
    _check(len(setup) == 1, 'Expected a single Meeko ligand.')
    raw, ok, _ = PDBQTWriterLegacy.write_string(setup[0], add_index_map=True)
    _check(ok, 'Failed to prepare ligand.')
    index = _index(raw, len(names))
    prepared = _atoms(raw)
    for i, serial in enumerate(index[0]):
        _check(math.dist(prepared[serial][1], mol.GetConformer().GetAtomPosition(i)) < .002,
               'Prepared ligand differs from the indexed conformer.')
    return raw, index


def _residue(line):
    return line[21]+':'+str(int(line[22:26]))+line[26].strip()


def _missing_type(line):
    # Keep observed atoms of residues rejected by Meeko. No speculative
    # side-chain building. Vina and Vinardo do not use partial charges.
    element, res, name = line[76:78].strip(), line[17:20], line[12:16].strip()
    _check(element in ('C','N','O','S'), 'Unsupported receptor element.')
    if element == 'O':
        return 'OA'
    if element == 'C' and name not in ('CA','CB','C') and res in ('PHE','TYR','TRP','HIS'):
        return 'A'
    return element


@lru_cache(maxsize=12)
def _receptor(pdb):
    import meeko
    lines = [l for l in pdb.splitlines() if l.startswith('ATOM  ')]
    _check(lines and all(l[76:78].strip() in ('C','N','O','S') for l in lines),
           'Expected protein heavy atoms only.')
    model = meeko.Polymer.from_pdb_string(pdb, meeko.ResidueChemTemplates.create_from_defaults(),
                                         meeko.MoleculePreparation(), allow_bad_res=True)
    raw, flex = meeko.PDBQTWriterLegacy.write_from_polymer(model)
    ignored = set(model.get_ignored_monomers())
    _check(not flex and raw and len(ignored) <= len(model.monomers)*.25,
           'Receptor template coverage below 75%.')
    serial = max(_atoms(raw))
    pieces = [raw.rstrip()+'\n']
    for line in lines:
        if _residue(line) in ignored:
            serial += 1
            pieces.append('ATOM  %5d'%serial + line[11:66] + '    +0.000 ' + _missing_type(line)+'\n')
    text = ''.join(pieces)
    observed = Counter(tuple(float(l[i:i+8]) for i in (30,38,46)) for l in lines)
    prepared = Counter(tuple(x) for t,x in _atoms(text).values() if t not in H_TYPES)
    _check(observed == prepared, 'Receptor preparation changed heavy-atom coordinates or count.')
    return text, sorted(ignored)


def _execute(exe,args,cwd,timeout):
    try:
        proc = subprocess.run([str(exe),*args],cwd=cwd,timeout=timeout,capture_output=True,
                              stdin=subprocess.DEVNULL,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    except (OSError,subprocess.SubprocessError) as e:
        raise ValueError('Vina failed to launch or timed out.') from e
    _check(proc.returncode == 0, 'Vina rejected the prepared input.')
    return (proc.stdout+b'\n'+proc.stderr).decode('utf8',errors='replace')


def search(source, seed, mol, vina, work, scoring='vina'):
    """Score descending, negative Vina/Vinardo energy. No convergence flag in CLI output."""
    import meeko
    from studio_ligand_audit import geometry
    exe = Path(vina).resolve()
    _check(exe.is_file(), 'Local Vina installation required.')
    _check(scoring in ('vina','vinardo'), 'Unsupported scoring method.')
    _check(type(seed) is int and 0 < seed < 2147483648, 'Invalid Vina seed.')
    receptor, fallback = _receptor(source['pdb'])
    ligand, index = _ligand(mol, sorted(source['ligand']))
    center = geometry(source)[1]
    work=Path(work)
    work.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=work) as folder:
        d = Path(folder)
        version = _execute(exe,['--version'],d,15).strip()
        _check(version.startswith('AutoDock Vina v1.2.'), 'The comparison requires AutoDock Vina 1.2.')
        (d/'receptor.pdbqt').write_text(receptor,encoding='ascii')
        (d/'ligand.pdbqt').write_text(ligand,encoding='ascii')
        args = ['--receptor','receptor.pdbqt','--ligand','ligand.pdbqt','--cpu',str(CPU),
                '--seed',str(seed),'--exhaustiveness',str(EXHAUSTIVENESS),'--num_modes',str(MODES),
                '--energy_range',str(ENERGY_RANGE),'--out','result.pdbqt','--scoring',scoring]
        for axis, coord in zip('xyz',center):
            args.extend(['--center_'+axis,format(float(coord),'.5f'),'--size_'+axis,str(SIZE)])
        _execute(exe,args,d,300)
        _check((d/'result.pdbqt').is_file(),'Vina returned no poses.')
        poses = _parse((d/'result.pdbqt').read_text(encoding='ascii'),index)
    warnings = []
    if fallback:
        warnings.append(f'{len(fallback)} incomplete residues retained with observed heavy atoms only and approximate atom types.')
    return dict(poses=poses,version=version,meeko=meeko.__version__,modes=len(poses),warnings=warnings,
                fallback=fallback,attempted=None,converged=None,seed=seed,box=SIZE,cpu=CPU,scoring=scoring,
                exhaustiveness=EXHAUSTIVENESS,energyRange=ENERGY_RANGE,method=METHOD,
                receptorHash=sha256(receptor.encode('ascii')).hexdigest(),
                ligandHash=sha256(ligand.encode('ascii')).hexdigest())
