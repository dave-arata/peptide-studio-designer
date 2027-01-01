"""C-alpha anisotropic network, unit springs and equal site masses.

Method background: Atilgan et al., Biophys J 80, 505-515 (2001).
https://doi.org/10.1016/S0006-3495(01)76033-X
Only positive directions are displayed. No physical frequency or time is inferred.
"""
import hashlib
import json
import math
from pathlib import Path
import re

KIND = 'analysis_normal_modes'
RESULT = 'motion-report.json'
MAX_SITES = 1000
MAX_BYTES = 12_000_000
ZERO = 1e-8  # absolute eigenvalue threshold for dimensionless, unit-spring Hessian
AMINO = set('ALA ARG ASN ASP CYS GLN GLU GLY HIS ILE LEU LYS MET PHE PRO SER THR TRP TYR VAL'.split())


def specs():
    return [dict(id=KIND, title='Normal modes', resource='cpu', env='main',
                 description='Illustrate collective Cα motions on the local CPU. Unit-spring model, no physical time scale.',
                 fields=[
                     dict(key='peptide', kind='peptide', label='Peptide or protein', options=[],
                          allowPdb=True, models=True, default='',
                          help='First PDB model, 4–1,000 standard protein Cα sites, up to 12 MB.'),
                     dict(key='cutoff', label='Spring cutoff (Å)', kind='float', default=12, min=6, max=20,
                          help='Link all observed Cα pairs at or below this distance, including other chains.'),
                     dict(key='count', label='Number of modes', kind='int', default=6, min=1, max=20,
                          help='Lowest positive modes. Underconstrained directions are omitted.')])]


def _settings(cutoff, count):
    if type(cutoff) not in (int, float) or not 6 <= cutoff <= 20 or type(count) is not int or not 1 <= count <= 20:
        raise ValueError('Choose a 6–20 Å cutoff and 1–20 modes.')


def _trace(raw):
    if not 0 < len(raw) <= MAX_BYTES:
        raise ValueError('Use a PDB file up to 12 MB.')
    seen, lines, sites, points = set(), [], [], []
    warnings = ['Illustrative Cα motion only. Unit springs and equal masses give no physical time scale.']
    segment = gaps = 0
    last = None
    models = 0
    for line in raw.decode('utf8', errors='replace').splitlines():
        tag = line[:6].strip()
        if tag == 'MODEL':
            models += 1
            if models > 1 or sites:
                break
        if tag in ('ENDMDL', 'END'):
            break
        if tag == 'TER':
            segment += 1
        if tag != 'ATOM' or line[12:16].strip() != 'CA' or line[17:20] not in AMINO:
            continue
        if len(line) < 54 or line[16] != ' ' or line[76:78].strip() not in ('', 'C'):
            raise ValueError('Resolve alternate Cα locations and check the PDB columns.')
        chain, number, code = line[21].strip(), line[22:26].strip(), line[26].strip()
        if not (re.fullmatch('[a-zA-Z0-9]?', chain) and re.fullmatch('-?[0-9]{1,4}', number)
                and re.fullmatch('[A-Za-z]?', code)):
            raise ValueError('Use standard PDB chain IDs, residue numbers and optional letter insertion codes.')
        number = int(number)
        position = str(number) + code
        if (chain, position) in seen:
            raise ValueError('Duplicate Cα site. Check alternate locations and author numbering.')
        seen.add((chain, position))
        if len(seen) > MAX_SITES:
            raise ValueError('Select at most 1,000 Cα sites for normal modes.')
        xyz = tuple(float(line[i:i+8]) for i in (30, 38, 46))
        occ = float(line[54:60].strip() or 1)
        if not all(math.isfinite(x) and len(f'{x:8.3f}') == 8 for x in xyz) or not 0 < occ <= 1:
            raise ValueError('Check finite Cα coordinates and positive occupancy.')
        # Use exactly the same precision for eigenvectors and portable playback.
        xyz = tuple(round(x, 3) for x in xyz)
        if last:
            c, n, insertion, seg = last
            sequential = number == n+1 or (number == n and code and code != insertion)
            if c != chain or seg != segment or not sequential or math.dist(xyz, points[-1]) > 4.5:
                lines.append('TER')
                gaps += int(c == chain)
        last = chain, number, code, segment
        name = line[17:20]
        lines.append(f'ATOM  {len(seen):5d}  CA  {name} {chain:1}{number:4d}{code:1}   '
                     + ''.join(f'{x:8.3f}' for x in xyz) + '  1.00  0.00           C')
        sites.append(dict(chain=chain, position=position, name=name))
        points.append(xyz)
    if len(points) < 4:
        raise ValueError('Normal modes need 4–1,000 observed standard protein Cα sites.')
    if models:
        warnings.append('Only the first coordinate model is used.')
    if gaps:
        warnings.append(f'{gaps} trace breaks. Numbering gaps, TER and distances over 4.5 Å break the display trace.')
    if gaps or len({s['chain'] for s in sites}) > 1:
        warnings.append('Springs follow spatial proximity, including across chains or trace breaks.')
    return sites, points, '\n'.join(lines+['TER', 'END', '']), warnings


def _input(kind, p):
    if kind != KIND:
        raise ValueError('Unknown normal-mode task.')
    _settings(p.get('cutoff'), p.get('count'))
    with Path(p['peptide']).open('rb') as source:
        return source.read(MAX_BYTES+1)


def validate(kind, p):
    _trace(_input(kind, p))


def _hessian(points, cutoff):
    import numpy as np
    xyz = np.asarray(points, dtype=float)
    n = len(xyz)
    h = np.zeros((3*n, 3*n), dtype=float, order='F')
    roots = list(range(n))
    def root(i):
        while i != roots[i]:
            roots[i] = roots[roots[i]]
            i = roots[i]
        return i
    contacts = 0
    for i in range(n-1):
        vectors = xyz[i+1:] - xyz[i]
        d2 = np.einsum('ij,ij->i', vectors, vectors)
        if np.any(d2 < 1e-8):
            raise ValueError('Coincident Cα coordinates. Check for overlapping chains.')
        ids = np.flatnonzero(d2 <= cutoff**2)
        if not len(ids):
            continue
        contacts += len(ids)
        # For each spring the diagonal gains u u^T at both endpoints, and
        # both cross-blocks gain -u u^T, where u is its unit direction.
        v = vectors[ids]
        blocks = v[:, :, None] * v[:, None, :] / d2[ids, None, None]
        row = slice(i*3, i*3+3)
        h[row, row] += blocks.sum(axis=0)
        js = ids + i+1
        ix = 3*js[:, None]+np.arange(3)
        h[ix[:, :, None], ix[:, None, :]] += blocks
        h[ix, row] = -blocks
        h[row, ix] = -blocks.transpose(2, 0, 1)
        a = root(i)
        for j in js:
            roots[root(int(j))] = a
    if not contacts:
        raise ValueError('No Cα contacts at this cutoff. Check the model and distance setting.')
    return h, contacts, len({root(i) for i in range(n)})


def _solve(h, count):
    import numpy as np
    try:
        from scipy.linalg import eigh
    except ImportError:
        return np.linalg.eigh(h)
    # Typical connected networks have six rigid-body directions. Request extra
    # low eigenpairs, then fall back to the full spectrum for sparse networks.
    top = min(len(h)-1, count+15)
    w, v = eigh(h, subset_by_index=(0, top))
    if top+1 < len(h) and np.count_nonzero(w > ZERO) < count:
        return eigh(h, overwrite_a=True)
    return w, v


def calculate(raw, cutoff=12, count=6):
    import numpy as np
    _settings(cutoff, count)
    sites, xyz, pdb, warnings = _trace(raw)
    h, edges, components = _hessian(xyz, cutoff)
    w, v = _solve(h, count)
    if not np.isfinite(w).all() or w[0] < -ZERO:
        raise ValueError('The normal-mode eigensolver returned an invalid spectrum.')
    zero = int(np.count_nonzero(w <= ZERO))
    if zero == len(w):
        raise ValueError('No positive normal modes at this cutoff.')
    if components > 1:
        warnings.append(f'{components} disconnected components. Motions do not couple between them.')
    if zero > 6:
        warnings.append(f'{zero} zero or near-zero directions omitted. This network is underconstrained.')
    if len(w)-zero < count:
        warnings.append(f'Only {len(w)-zero} positive modes available.')
    modes = []
    for i in range(zero, min(zero+count, len(w))):
        a = v[:, i]
        # Fix sign for playback. Repeated eigenvalues can still change basis.
        scale = math.copysign(math.sqrt(len(sites)), a[np.argmax(abs(a))])
        modes.append(dict(eigenvalue=float(w[i]), vector=(scale*a).reshape(-1, 3).tolist()))
    if np.any(np.diff(w[zero:zero+count+1]) < 1e-9):
        warnings.append('Nearly equal eigenvalues can mix directions when recalculated. Replay the saved vectors.')
    return dict(version=1, kind='modes', name='Cα normal modes', digest=hashlib.sha256(raw).hexdigest(),
                pdb=pdb, cutoff=cutoff, count=count, zeroModes=zero, contacts=edges,
                components=components, sites=sites, modes=modes, warnings=warnings)


def verify(report):
    if not isinstance(report, dict) or report.get('version') != 1 or report.get('kind') != 'modes':
        raise ValueError('Unsupported normal-mode report.')
    _settings(report.get('cutoff'), report.get('count'))
    if not isinstance(report.get('pdb'), str) or len(report['pdb']) > 100_000:
        raise ValueError('Missing or oversized Cα coordinate trace.')
    sites, _, pdb, _ = _trace(report['pdb'].encode('utf8'))
    n = len(sites)
    zero = report.get('zeroModes')
    modes = report.get('modes')
    if (pdb != report['pdb'] or sites != report.get('sites') or report.get('name') != 'Cα normal modes'
            or not isinstance(report.get('digest'), str) or not re.fullmatch('[0-9a-f]{64}', report['digest'])
            or type(zero) is not int or not 6 <= zero < 3*n
            or type(report.get('contacts')) is not int or not 1 <= report['contacts'] <= n*(n-1)//2
            or type(report.get('components')) is not int or not 1 <= report['components'] < n
            or not isinstance(modes, list) or len(modes) != min(report['count'], 3*n-zero)
            or not isinstance(report.get('warnings'), list) or not all(isinstance(s, str) for s in report['warnings'])):
        raise ValueError('The normal-mode report is inconsistent.')
    prior = ZERO
    for mode in modes:
        if not isinstance(mode, dict):
            raise ValueError('Missing normal mode.')
        value = mode.get('eigenvalue')
        vec = mode.get('vector')
        if (type(value) not in (int, float) or not prior <= value <= 2*n or value <= ZERO
                or not isinstance(vec, list) or len(vec) != n
                or not all(isinstance(row, list) and len(row) == 3 and
                           all(type(x) in (float, int) and -n <= x <= n for x in row) for row in vec)
                or abs(math.fsum(x*x for row in vec for x in row)/n-1) > 1e-7):
            raise ValueError('Invalid normal mode, eigenvalue or displacement scale.')
        prior = value
    return report


def run(kind, p, out):
    print('PROGRESS 5 Checking C-alpha trace', flush=True)
    raw = _input(kind, p)
    print('PROGRESS 15 Calculating positive normal modes on CPU', flush=True)
    report = verify(calculate(raw, p['cutoff'], p['count']))
    print('PROGRESS 95 Validating displacement scale and recording results', flush=True)
    folder = Path(out)
    folder.mkdir(parents=True, exist_ok=True)
    tmp = folder / (RESULT + '.tmp')
    tmp.write_text(json.dumps(report, allow_nan=False, separators=(',', ':')), encoding='utf8')
    tmp.replace(folder / RESULT)
    print('PROGRESS 100 Saved normal-mode report', flush=True)
