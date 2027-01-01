"""Paired Boltz-2 study. Freeze input choices before opening experimental coordinates."""
import gzip
import json
from pathlib import Path

from studio_recovery import require, rms, sha, superpose

STUDY = Path(__file__).resolve().parent / 'boltz-study'
PANEL = 'd13aec08bcf813d00e0aac6d0ade0ff4df17b9e46f41ff96cb632a8cf44318c1'
CASES = ('8Z3J', '9EHA', '9ZU4', '8ZCI', '9KH4')
ARMS = ('plain', 'potentials')
LIMIT = 8_000_000


def protocol():
    raw = (STUDY/'panel.json').read_bytes().replace(b'\r\n', b'\n')
    require(sha(raw)==PANEL, 'The frozen validation protocol changed.')
    p = json.loads(raw)
    require(tuple(c['code'] for c in p['cases'])==CASES and tuple(p['arms'])==ARMS)
    return p


def input_bytes(code):
    require(code in CASES, 'Choose a frozen validation target.')
    row = protocol()['cases'][CASES.index(code)]
    raw = (STUDY/(code+'.yaml')).read_bytes().replace(b'\r\n', b'\n')
    require(sha(raw)==row['yaml'], 'Validation input changed.')
    return raw


def _references(p):
    raw = gzip.decompress((STUDY/'references.json.gz').read_bytes())
    require(sha(raw)==p['references'], 'Experimental reference archive changed.')
    return json.loads(raw)


def _coordinates(blob, seq, ccd, source):
    import gemmi
    import numpy as np
    require(0 < len(blob) <= LIMIT and b'\0' not in blob, 'Invalid mmCIF size or encoding.')
    doc = gemmi.cif.read_string(blob.decode('utf-8'))
    require(len(doc)==1, 'Expected one mmCIF block.')
    table = doc.sole_block().find_mmcif_category('_atom_site.')
    keys = [k.split('.')[-1].lower() for k in table.tags]
    need = {'label_atom_id','label_comp_id','label_seq_id','label_asym_id','type_symbol',
            'cartn_x','cartn_y','cartn_z'}
    require(need.issubset(keys), 'Missing atom identifiers or coordinates.')
    ca, lig, names, residues = {}, {}, set(), set()
    expected = dict(zip(source['names'], source['elements']))
    for raw in table:
        atom = dict(zip(keys, map(gemmi.cif.as_string, raw)))
        chain, name, element = atom['label_asym_id'], atom['label_atom_id'], atom['type_symbol'].upper()
        pos, comp = atom['label_seq_id'], atom['label_comp_id']
        require(atom.get('pdbx_pdb_model_num','1')=='1' and not atom.get('label_alt_id')
                and not atom.get('pdbx_pdb_ins_code'), 'Ambiguous model or alternate location.')
        require(chain in ('A','B'), 'Expected only receptor A and ligand B.')
        key = (chain, pos, name)
        require(name and key not in names, 'Duplicate or missing atom name.')
        names.add(key)
        point = np.array([float(atom['cartn_'+d]) for d in 'xyz'])
        require(np.isfinite(point).all() and np.max(np.abs(point)) < 1e5, 'Invalid coordinate.')
        if chain=='A':
            require(pos.isdigit() and 1 <= int(pos) <= len(seq) and str(int(pos))==pos and
                    gemmi.find_tabulated_residue(comp).one_letter_code==seq[int(pos)-1],
                    'Unexpected receptor sequence or residue numbering.')
            if name=='CA':
                require(element=='C' and float(atom.get('occupancy','1'))==1, 'Invalid alpha carbon.')
                ca[int(pos)] = point
        else:
            residues.add((pos,atom.get('auth_seq_id'),atom.get('auth_asym_id')))
            require(len(residues)==1 and comp==ccd, 'Expected one matching ligand on chain B.')
            if element in ('D','H'):
                continue
            require(expected.get(name)==element and float(atom.get('occupancy','1'))==1,
                    'Ligand atom identities or occupancy do not match.')
            lig[name] = point
    require(len(ca)==len(seq) and set(lig)==set(expected), 'Missing predicted alpha carbon or ligand atom.')
    return ca, np.array([lig[n] for n in source['names']])


def _measure(blob, seq, ccd, source):
    import numpy as np
    ca, lig = _coordinates(blob, seq, ccd, source)
    fixed = np.array([row[1:] for row in source['ca']])
    mobile = np.array([ca[row[0]] for row in source['ca']])
    require(np.linalg.matrix_rank(mobile-mobile.mean(axis=0))==3, 'Degenerate receptor alignment.')
    transform = superpose(mobile, fixed)
    observed = np.array(source['ligand'])
    placed = transform(lig)
    deviation = min(rms(placed, observed[idx]) for idx in source['maps'])
    named = rms(placed, observed)
    fit = rms(transform(mobile), fixed)
    require(np.isfinite([fit,named,deviation]).all(), 'Nonfinite result.')
    # Separate plausibility diagnostic. Never use the reference to discard a pose.
    bonds = np.array(source['bonds'])
    distances = np.linalg.norm(lig[bonds[:,0]] - lig[bonds[:,1]], axis=1)
    flags = int(((distances < .8) | (distances > 2.3)).sum())
    return dict(fit=fit, rmsd=deviation, named=named, bondFlags=flags)


def _failure(digest, error):
    return dict(status='failed', sha256=digest, error=error, fit=None, rmsd=None, named=None,
                hit=False, bondFlags=None)


def _summary(rows):
    totals = {}
    for arm in ARMS:
        values = [r['arms'][arm] for r in rows]
        valid = [v['rmsd'] for v in values if v['status']=='ok']
        totals[arm] = dict(n=len(values), hits=sum(v['hit'] for v in values),
                           failed=len(values)-len(valid), mean=sum(valid)/len(valid) if valid else None)
    return totals


def evaluate(predictions):
    """Accept the complete two-arm ledger, including explicit None for failed runs."""
    p = protocol()
    keys = [(code,arm) for code in CASES for arm in ARMS]
    require(set(predictions)==set(keys), 'Supply every case and both arms. Record failures explicitly.')
    locked = {}
    for key in keys:
        blob = predictions[key]
        require(blob is None or type(blob) is bytes, 'Expected mmCIF bytes or a failed run.')
        locked[key] = (blob, sha(blob) if blob is not None else None)
    sequences = {code: input_bytes(code).decode().split('sequence: "')[1].split('"')[0] for code in CASES}
    refs = _references(p)
    rows, paired = [], dict(gained=0, lost=0, both=0, neither=0)
    for case in p['cases']:
        code, arms = case['code'], {}
        ccd = case['ligand'] if case['encoding']=='ccd' else 'LIG1'
        for arm in ARMS:
            blob, digest = locked[code,arm]
            if blob is None:
                arms[arm] = _failure(None,'No prediction returned.')
                continue
            try:
                metrics = _measure(blob, sequences[code], ccd, refs[code])
                arms[arm] = dict(status='ok', sha256=digest, error='', hit=bool(metrics['rmsd']<=p['threshold']),
                                 **metrics)
            except (ValueError, RuntimeError, KeyError, TypeError, IndexError, OverflowError):
                arms[arm] = _failure(digest,'Prediction could not be mapped uniquely to this target.')
        a, b = (arms[k]['hit'] for k in ARMS)
        paired[('both' if b else 'lost') if a else ('gained' if b else 'neither')] += 1
        rows.append(dict(**case, arms=arms))
    groups = {group:_summary([r for r in rows if r['group']==group]) for group in ('new','transfer')}
    return dict(version=1, panel=PANEL, rows=rows, summary=_summary(rows), paired=paired, groups=groups)
