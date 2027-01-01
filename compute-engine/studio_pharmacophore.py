"""Single-pose pharmacophore review. Coordinates are in Å, feature IDs start at one.

The supplied conformer (or a rigid copy of it) is the sole pose tested here.
Conformer generation and failures stay with the separate conformer task.
"""
from hashlib import sha256
import heapq
import math

from studio_pose_compare import read_pose
from studio_pose_shape import _align, _features


KINDS = ('Donor', 'Acceptor', 'Aromatic', 'Positive', 'Negative', 'Hydrophobic')
SEARCH_LIMIT = 2048
FP_SITE_LIMIT = 64


def _check(ok, reason):
    if not ok:
        raise ValueError(reason)


def _number(value, low, high):
    return type(value) in (int, float) and low <= value <= high


def _xyz(value):
    return type(value) is list and len(value) == 3 and all(_number(x, -999, 999) for x in value)


def _validate(pattern):
    _check(type(pattern) is dict and pattern.keys() == {'features', 'distances', 'excluded'},
           'Supply features, distance limits and excluded volumes.')
    features, distances, excluded = (pattern[key] for key in ('features', 'distances', 'excluded'))
    _check(type(features) is list and 1 <= len(features) <= 32, 'Select 1–32 feature centers.')
    _check(type(distances) is list and len(distances) <= 96, 'Use up to 96 pair distances.')
    _check(type(excluded) is list and len(excluded) <= 32, 'Use up to 32 excluded spheres.')
    ids, edges = set(), set()
    for site in features:
        _check(type(site) is dict and site.keys() == {'id', 'type', 'position', 'required', 'tolerance'}
               and type(site['id']) is int and 1 <= site['id'] <= 1_000_000 and site['id'] not in ids
               and site['type'] in KINDS and _xyz(site['position']) and type(site['required']) is bool
               and _number(site['tolerance'], 0.01, 30),
               'Check feature IDs, types, coordinates, required flags and tolerances (0.01–30 Å).')
        ids.add(site['id'])
    for item in distances:
        _check(type(item) is dict and item.keys() == {'a', 'b', 'min', 'max'}
               and all(type(item[k]) is int and item[k] in ids for k in ('a', 'b'))
               and item['a'] != item['b'] and _number(item['min'], 0, 4000)
               and _number(item['max'], item['min'], 4000),
               'Choose two distinct pattern sites and ordered bounds between 0 and 4,000 Å.')
        edge = frozenset((item['a'], item['b']))
        _check(edge not in edges, 'Use a single distance interval for each site pair.')
        edges.add(edge)
    for sphere in excluded:
        _check(type(sphere) is dict and sphere.keys() == {'position', 'radius'}
               and _xyz(sphere['position']) and _number(sphere['radius'], 0.01, 30),
               'Check excluded centers and radii (0.01–30 Å).')


def _fingerprint(reference, probe, warnings):
    """Gobbi Pharm2D uses whole-graph paths, independent of the 3D query."""
    from rdkit.Chem.Pharm2D import Generate, Gobbi_Pharm2D
    factory = Gobbi_Pharm2D.factory
    fields = dict(name='RDKit Gobbi Pharm2D', size=factory.GetSigSize(),
                  reference=[], probe=[], shared=[], tanimoto=None)
    ready = []
    for key, mol in (('reference', reference), ('probe', probe)):
        if mol is None:
            continue
        try:
            # Enumerating feature triples becomes expensive for large molecules.
            if sum(map(len, factory.GetMolFeats(mol))) > FP_SITE_LIMIT:
                warnings.append(f'{key.title()} exceeds the {FP_SITE_LIMIT}-site 2D fingerprint limit.')
                continue
            fp = Generate.Gen2DFingerprint(mol, factory)
            fields[key] = sorted(map(int, fp.GetOnBits()))
            ready.append(key)
        except (ValueError, RuntimeError, IndexError, OverflowError):
            warnings.append(f'{key.title()} 2D fingerprint unavailable for this graph.')
    fields['available'] = ready
    if len(ready) == 2:
        left, right = set(fields['reference']), set(fields['probe'])
        fields['shared'] = sorted(left & right)
        if left or right:
            fields['tanimoto'] = len(left & right) / len(left | right)
        else:
            warnings.append('Neither 2D fingerprint has an active bit. Similarity is undefined.')
    return fields


def _gap(a, b):
    return math.dist(a['position'], b['position'])


def _assign(sites, points, limits):
    """Find the best feasible one-to-one partial map.

    A rectangular assignment with private missing-site columns gives a lower
    bound. For a failed distance rule every feasible solution must omit at
    least one of the two conflicting assignments. Branch on just that pair
    and visit the lowest-cost bound first. Never call a truncated search a miss.
    """
    import numpy as np
    from scipy.optimize import linear_sum_assignment

    rows, cols = len(sites), len(points)
    indices = {s['id']: i for i, s in enumerate(sites)}
    edges = [(indices[e['a']], indices[e['b']], e['min'], e['max']) for e in limits]
    # Missing one optional site costs more than every distance combined.
    # Missing a required site costs more than every optional penalty as well.
    optional = 1 + sum(s['tolerance'] for s in sites)
    required = optional * (rows + 1)
    cost = np.full((rows, cols + rows), np.inf)
    for i, s in enumerate(sites):
        cost[i, cols+i] = required if s['required'] else optional
        for j, p in enumerate(points):
            if s['type'] == p['type']:
                d = _gap(s, p)
                if d <= s['tolerance']:
                    cost[i, j] = d
    pending, visited = [], set()
    width = (rows * cols + 7) // 8

    def enqueue(mask):
        if mask in visited:
            return True
        if len(visited) >= SEARCH_LIMIT:
            return False
        visited.add(mask)
        matrix = cost.copy()
        if mask:
            packed = np.frombuffer(mask.to_bytes(width, 'little'), dtype=np.uint8)
            removed = np.unpackbits(packed, bitorder='little', count=rows * cols).reshape(rows, cols)
            matrix[:, :cols][removed != 0] = np.inf
        row_ids, col_ids = linear_sum_assignment(matrix)
        total = float(matrix[row_ids, col_ids].sum())
        heapq.heappush(pending, (total, len(visited), mask, col_ids.tolist()))
        return True

    enqueue(0)
    while pending:
        _, _, mask, choice = heapq.heappop(pending)
        for a, b, low, high in edges:
            j, k = choice[a], choice[b]
            if j >= cols or k >= cols or low <= _gap(points[j], points[k]) <= high:
                continue
            if not all(enqueue(mask | (1 << (i * cols + pick))) for i, pick in ((a, j), (b, k))):
                return None, len(visited)
            break
        else:
            return {s['id']: points[j] for s, j in zip(sites, choice) if j < cols}, len(visited)
    raise RuntimeError('The feature assignment could not be completed.')


def _match(pattern, points, xyz):
    sites, limits = pattern['features'], pattern['distances']
    conflicts = []
    for k, sphere in enumerate(pattern['excluded'], 1):
        for atom, position in enumerate(xyz, 1):
            d = math.dist(sphere['position'], position)
            if d <= sphere['radius']:
                conflicts.append(dict(atom=atom, excluded=k, distance=d))
    mapping, examined = _assign(sites, points, limits)
    out = dict(status='inconclusive', matches=[], missing=[], reasons=[], violations=[], checks=[],
               clashes=conflicts, search=dict(examined=examined, limit=SEARCH_LIMIT, complete=mapping is not None))
    if mapping is None:
        out['violations'].append('Assignment search limit reached. Reduce the site count or narrow tolerances.')
        return out
    for site in sites:
        sid = site['id']
        if sid in mapping:
            point = mapping[sid]
            out['matches'].append(dict(reference=sid, probe=point['id'], distance=_gap(site, point), type=site['type']))
            continue
        candidates = [p for p in points if p['type'] == site['type']]
        nearby = [p for p in candidates if _gap(site, p) <= site['tolerance']]
        if not candidates:
            why = 'No probe feature of this type.'
        elif not nearby:
            nearest = min(_gap(site, p) for p in candidates)
            why = f'Nearest center is {nearest:.3f} Å away, outside the tolerance.'
        elif all(p in mapping.values() for p in nearby):
            why = 'Nearby features are already assigned to other sites.'
        else:
            why = 'Nearby features conflict with a pair distance limit.'
        out['missing'].append(sid)
        out['reasons'].append(dict(id=sid, required=site['required'], reason=why))
        if site['required']:
            out['violations'].append(f"Required {site['type']} {sid} missing. {why}")

    for edge in limits:
        a, b = mapping.get(edge['a']), mapping.get(edge['b'])
        d = _gap(a, b) if a and b else None
        out['checks'].append(dict(edge, distance=d, passed=None if d is None else edge['min'] <= d <= edge['max']))
    if not mapping and not any(s['required'] for s in sites):
        out['violations'].append('An optional-only pattern must match at least one feature.')
    if conflicts:
        out['violations'].append(f'{len(conflicts)} heavy-atom center contacts with excluded spheres.')
    out['status'] = 'mismatch' if out['violations'] else 'match'
    return out


def review(params):
    """Inspect one or both ligands, or check a query against one supplied probe."""
    from rdkit import rdBase
    _check(type(params) is dict and params.get('mode') in ('inspect', 'match')
           and params.keys() <= {'mode', 'reference', 'probe', 'alignment', 'pattern'},
           'Choose inspect or match with one reference and/or probe.')
    mode, alignment = params['mode'], params.get('alignment', 'current')
    raw = {key: params.get(key, '') for key in ('reference', 'probe')}
    _check(all(isinstance(mol, str) for mol in raw.values()) and any(raw.values()),
           'Choose a reference or probe with 3D coordinates.')
    _check(alignment in ('current', 'shape', 'feature') and (alignment == 'current' or all(raw.values())),
           'A shape or feature fit needs both a reference and a probe.')
    if mode == 'match':
        _check(raw['probe'], 'Choose a 3D probe before testing the pattern.')
        _validate(params.get('pattern'))
    else:
        _check('pattern' not in params, 'Use match to check a pattern.')
    reference, probe = (read_pose(text, key.title()) if text else None for key, text in raw.items())
    warnings = []
    fp = _fingerprint(reference, probe, warnings)
    aligned, transform = '', None
    if alignment != 'current':
        probe, aligned, transform = _align(reference, probe, alignment == 'feature', warnings)
        warnings.append('Testing one rigid overlay in the reference frame. The fit does not optimize the pattern.')
    result = dict(version='ps-pharmacophore/1', mode=mode, rdkit=rdBase.rdkitVersion, alignment=alignment,
                  referenceFeatures=_features(reference) if reference is not None else [],
                  probeFeatures=_features(probe) if probe is not None else [],
                  sha256={k:sha256(v.encode()).hexdigest() for k, v in raw.items() if v},
                  warnings=warnings, alignedMol=aligned, transform=transform, fingerprint=fp)
    if mode == 'match':
        result.update(_match(params['pattern'], result['probeFeatures'], probe.GetConformer().GetPositions()))
    return result
