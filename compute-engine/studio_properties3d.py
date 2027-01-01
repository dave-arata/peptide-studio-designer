"""Single-structure coordinate descriptors, solvent-accessible area and site charges.

All geometric measurements use the input heavy atoms. Only the charge calculations
add hydrogens, on a copy. An unavailable family never gets filled with zeros.
"""
from hashlib import sha256
import json
import math
from pathlib import Path
import subprocess
import sys

if __name__ == '__main__':
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from studio_pose_compare import read_pose


SCALARS = (
    ('PMI1', 'Principal moment 1', 'Da·Å²'),
    ('PMI2', 'Principal moment 2', 'Da·Å²'),
    ('PMI3', 'Principal moment 3', 'Da·Å²'),
    ('NPR1', 'Moment ratio I₁ / I₃', 'ratio'),
    ('NPR2', 'Moment ratio I₂ / I₃', 'ratio'),
    ('RadiusOfGyration', 'Radius of gyration', 'Å'),
    ('InertialShapeFactor', 'Inertial shape factor', '1/(Da·Å²)'),
    ('Asphericity', 'Asphericity', 'dimensionless'),
    ('Eccentricity', 'Eccentricity', 'dimensionless'),
    ('SpherocityIndex', 'Spherocity index', 'dimensionless'),
    ('PBF', 'Mean distance to best-fit plane', 'Å'),
)
VECTORS = (
    ('RDF', 'Radial distribution', 210),
    ('MORSE', '3D-MoRSE', 224),
    ('WHIM', 'WHIM', 114),
    ('GETAWAY', 'GETAWAY', 273),
    ('AUTOCORR3D', '3D autocorrelation', 80),
)
CHARGES = ('Gasteiger', 'MMFF94', 'MMFF94s')
METHOD = 'FreeSASA Lee–Richards'
RADII = 'RDKit periodic table van der Waals radii'
FAILURES = (ArithmeticError, AttributeError, IndexError, ImportError, KeyError, TypeError, ValueError, RuntimeError)


def _check(ok, reason):
    if not ok:
        raise ValueError(reason)


def _scalars(mol, rank):
    from rdkit.Chem import rdMolDescriptors as d
    rows = []
    for key, name, unit in SCALARS:
        row = dict(id=key, label=name, unit=unit, value=None, warning='')
        rows.append(row)
        if key == 'InertialShapeFactor' and rank < 2:
            row['warning'] = 'A linear point set has no defined inverse first moment.'
            continue
        if key == 'PBF' and mol.GetNumAtoms() < 4:
            row['warning'] = 'PBF needs at least four heavy atoms.'
            continue
        try:
            value = float(getattr(d, 'Calc'+key)(mol))
            _check(math.isfinite(value) and value >= -1.e-8, 'Undefined scalar.')
            if unit in ('ratio', 'dimensionless'):
                _check(value <= 1.00000001, 'Invalid shape ratio.')
                value = min(1., value)
            row['value'] = max(0., value)
        except FAILURES:
            row['warning'] = 'The installed RDKit could not resolve this measurement.'
    return rows


def _radii(mol):
    from rdkit import Chem
    table = Chem.GetPeriodicTable()
    values = [float(table.GetRvdw(atom.GetAtomicNum())) for atom in mol.GetAtoms()]
    _check(all(0 < v < 10 for v in values), 'Missing RDKit van der Waals radius.')
    return values


def _area(mol, probe, radii):
    from rdkit.Chem import rdFreeSASA
    opts = rdFreeSASA.SASAOpts()
    opts.algorithm = rdFreeSASA.SASAAlgorithm.LeeRichards
    opts.probeRadius = probe
    total = float(rdFreeSASA.CalcSASA(mol, radii, opts=opts))
    parts = [float(atom.GetDoubleProp('SASA')) for atom in mol.GetAtoms()]
    _check(all(0 <= x <= 4*math.pi*(r+probe)**2 + 1e-6 for x, r in zip(parts, radii))
           and total > 0 and abs(sum(parts)-total) < 1.e-6, 'Invalid FreeSASA area.')
    return dict(area=total, parts=parts)


def _vector(mol, key, n):
    from rdkit.Chem import rdMolDescriptors as d
    vals = list(map(float, getattr(d, 'Calc'+key)(mol)))
    _check(len(vals) == n and all(math.isfinite(v) for v in vals), 'Incomplete or nonfinite vector.')
    return vals


def _components(mol, probe, rank):
    """Stream completed native families so a failed C++ call cannot discard them."""
    from rdkit import Chem

    def emit(key, result, warning):
        print(json.dumps(dict(key=key, result=result, warning=warning), allow_nan=False), flush=True)

    try:
        emit('SASA', _area(Chem.Mol(mol), probe, _radii(mol)), '')
    except FAILURES:
        emit('SASA', None, 'FreeSASA could not calculate a consistent total and atomic areas.')

    common = all(a.GetAtomicNum() in (6, 7, 8, 9, 15, 16, 17, 35, 53) for a in mol.GetAtoms())
    # Keep the rank-sensitive matrix calculations last in the native worker.
    for key, _, n in sorted(VECTORS, key=lambda x: x[0] in ('WHIM', 'GETAWAY')):
        if not common:
            emit(key, [], 'Vector weights are supported here for C, N, O, F, P, S, Cl, Br and I only.')
        elif key in ('WHIM', 'GETAWAY') and rank < 3:
            emit(key, [], 'The heavy-atom coordinates do not span three resolved axes.')
        else:
            try:
                emit(key, _vector(Chem.Mol(mol), key, n), '')
            except FAILURES:
                emit(key, [], 'The installed RDKit returned no complete finite vector.')


def _native(params, rank):
    # Isolate C++ routines in an offline calculation process with a fixed command.
    # A module crash or timeout should not be mistaken for a numeric result.
    raw = b''
    try:
        result = subprocess.run([sys.executable, '-I', '-B', '-X', 'utf8', str(Path(__file__).resolve()), '--components'],
                                input=json.dumps(dict(params, rank=rank)).encode(), capture_output=True,
                                timeout=12, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        raw = result.stdout
    except subprocess.TimeoutExpired as exc:
        raw = exc.stdout or b''
    except OSError:
        pass
    values = {}
    for line in raw.splitlines():
        try:
            data = json.loads(line)
            values[data['key']] = data['result'], data['warning']
        except (ValueError, KeyError, TypeError):
            continue
    return values


def _charge_values(with_h, method):
    from rdkit import Chem
    m = Chem.Mol(with_h)
    if method == 'Gasteiger':
        from rdkit.Chem import rdPartialCharges
        rdPartialCharges.ComputeGasteigerCharges(m, nIter=12, throwOnParamFailure=True)
        return [float(a.GetDoubleProp('_GasteigerCharge')) for a in m.GetAtoms()]
    from rdkit.Chem import rdForceFieldHelpers as ff
    _check(ff.MMFFHasAllMoleculeParams(m), 'Missing MMFF parameters.')
    props = ff.MMFFGetMoleculeProperties(m, mmffVariant=method)
    _check(props is not None, 'MMFF atom typing unavailable.')
    return [float(props.GetMMFFPartialCharge(i)) for i in range(m.GetNumAtoms())]


def _charges(mol, atoms, formal):
    from rdkit import Chem
    reports = {}
    n = len(atoms)
    try:
        with_h = Chem.AddHs(Chem.Mol(mol))
        groups = [[i] for i in range(n)]
        for i, a in enumerate(with_h.GetAtoms()):
            if i < n:
                _check(a.GetAtomicNum() == mol.GetAtomWithIdx(i).GetAtomicNum(), 'Atom order changed.')
                continue
            _check(a.GetAtomicNum() == 1 and a.GetDegree() == 1, 'Unknown added atom.')
            parent = a.GetNeighbors()[0].GetIdx()
            _check(parent < n, 'Unassigned hydrogen.')
            groups[parent].append(i)
        _check(all(len(g) == row['hydrogens']+1 for g, row in zip(groups, atoms)), 'Hydrogen count changed.')
    except FAILURES:
        with_h = None

    for method in CHARGES:
        key = method.lower()
        info = dict(total=None, unit='e', warning='')
        reports[key] = info
        for row in atoms:
            row[key] = row[key+'Atom'] = None
        if with_h is None:
            info['warning'] = 'Could not add and map ordinary hydrogens.'
            continue
        try:
            raw = _charge_values(with_h, method)
            _check(len(raw) == with_h.GetNumAtoms() and all(math.isfinite(x) for x in raw), 'Undefined charge.')
            totals = [math.fsum(raw[i] for i in group) for group in groups]
            total = math.fsum(totals)
            _check(abs(total-formal) < 1.e-6, 'Charge sum differs from formal charge.')
        except FAILURES:
            info['warning'] = 'Parameters missing or calculated charges failed the finite-value or charge-sum check.'
            continue
        info['total'] = total
        for row, value, bare in zip(atoms, totals, raw):
            row[key] = value
            row[key+'Atom'] = bare
    return reports


def review(params):
    import numpy as np
    from rdkit import Chem, rdBase
    _check(type(params) is dict and params.keys() <= {'mol', 'probeRadius'}, 'Choose one 3D MOL and probe radius.')
    probe = params.get('probeRadius', 1.4)
    _check(type(probe) in (int, float) and 0.1 <= probe <= 5., 'Choose a solvent probe from 0.1 to 5 Å.')
    mol = read_pose(params.get('mol'), '3D properties')
    xyz = mol.GetConformer().GetPositions()
    # V2000 writes four decimal places. Treat unresolved axes conservatively.
    rank = int(np.linalg.matrix_rank(xyz-xyz.mean(axis=0), tol=1e-4*math.sqrt(len(xyz))))
    scalars = _scalars(mol, rank)
    native = _native(params, rank)
    unavailable = 'Native calculation failed or exceeded the local time limit.'
    result, warning = native.get('SASA', (None, unavailable))
    total = result['area'] if result else None
    areas = result['parts'] if result else [None]*len(xyz)
    sasa = dict(area=total, probeRadius=probe, method=METHOD, radii=RADII, unit='Å²', warning=warning)
    scalars.append(dict(id='SASA', label='Solvent-accessible area', value=total, unit='Å²', warning=warning))
    families = []
    for key, label, n in VECTORS:
        vals, warning = native.get(key, ([], unavailable))
        families.append(dict(id=key, label=label, values=vals, unit='RDKit index', length=n, warning=warning))
    atoms = [dict(id=a.GetIdx()+1, element=a.GetSymbol().upper(), radius=r, hydrogens=a.GetTotalNumHs(),
                  area=area) for a, r, area in zip(mol.GetAtoms(), _radii(mol), areas)]
    formal = Chem.GetFormalCharge(mol)
    charges = _charges(mol, atoms, formal)
    warnings = [r['id']+' · '+r['warning'] for r in scalars+families if r['warning']]
    warnings.extend(k+' · '+charges[k.lower()]['warning'] for k in CHARGES if charges[k.lower()]['warning'])
    return dict(version='ps-properties3d/1', rdkit=rdBase.rdkitVersion, probeRadius=probe,
                sha256=sha256(params['mol'].encode()).hexdigest(), scalars=scalars, families=families,
                atoms=atoms, sasa=sasa, formalCharge=formal, hydrogenCount=sum(a['hydrogens'] for a in atoms),
                charges=charges, warnings=warnings, coordinateRank=rank)


if __name__ == '__main__' and sys.argv[1:] == ['--components']:
    request = json.load(sys.stdin)
    _components(read_pose(request['mol']), request.get('probeRadius', 1.4), request['rank'])
