"""Trajectory metrics on the immutable, one-based Designer playback map.

Distances use the supplied Cartesian coordinates in Å, without periodic wrapping.
A single proper rigid fit places mapped shape atoms, feature centroids and pocket
measurements into the submitted reference. No metric is fitted independently.
"""
import math

MAX_GROUP = 256
MAX_FIT = 4096
MAX_SHAPE = 256
MAX_FEATURES = 32
MAX_FEATURE_ATOMS = 32
MAX_FEATURE_ID = 1_000_000
MAX_TYPE = 40
_FIELDS = {'distance', 'torsion', 'groupA', 'groupB', 'cutoff', 'fit', 'shape', 'features'}


def _threshold(value, label):
    if type(value) not in (float, int) or not 0.01 <= value <= 30:
        raise ValueError(f'{label} must be between 0.01 and 30 Å.')
    return value


def _pocket_definition(p, lines, atoms):
    """Share the standalone pocket tool's element policy on the verified map."""
    from studio_measurements import Pocket
    if not isinstance(p, dict) or set(p) != {'atoms', 'xyz', 'mask', 'radius', 'grid', 'probe'}:
        raise ValueError('Expected a complete pocket definition.')
    center = atoms(p['atoms'], 'Pocket center', 1, MAX_FEATURE_ATOMS)
    mask = atoms(p['mask'], 'Pocket mask', 1, MAX_GROUP)
    xyz = p['xyz']
    if (not isinstance(xyz, list) or len(xyz) != (0 if center else 3) or
            any(type(x) not in (int, float) or not -1e6 <= x <= 1e6 for x in xyz)):
        raise ValueError('Choose either center atoms or three finite pocket coordinates in Å.')
    for key, lo, hi in (('radius', 0.5, 12), ('grid', 0.25, 2), ('probe', 0, 5)):
        if type(p[key]) not in (int, float) or not lo <= p[key] <= hi:
            raise ValueError(f'Pocket {key} must be between {lo} and {hi} Å.')
    for i, line in enumerate(lines, 1):
        if line[76:78].strip().upper() not in Pocket.radii:
            raise ValueError(f'No pocket exclusion radius for playback atom {i}.')
    return dict(p, atoms=center, mask=mask, xyz=list(xyz))


def validate(lines, definition):
    """Return a detached, validated definition. The queue needs only Python here."""
    if not lines or not isinstance(definition, dict) or set(definition) - {'pocket'} != _FIELDS:
        raise ValueError('Expected a complete trajectory measurement definition and playback map.')

    def atoms(values, label, least, most, optional=True):
        if not isinstance(values, list) or not (optional and not values or least <= len(values) <= most):
            count = str(least) if least == most else f'{least}–{most}'
            raise ValueError(f'{label} needs {count} atom numbers.')
        if (any(type(i) is not int or not 1 <= i <= len(lines) for i in values)
                or len(set(values)) != len(values)):
            raise ValueError(f'{label} needs distinct playback atom numbers from 1 to {len(lines)}.')
        return list(values)

    out = {k: atoms(definition[k], k, lo, hi) for k, lo, hi in (
        ('distance', 2, 2), ('torsion', 4, 4), ('groupA', 1, MAX_GROUP),
        ('groupB', 1, MAX_GROUP), ('fit', 3, MAX_FIT), ('shape', 1, MAX_SHAPE))}
    if bool(out['groupA']) != bool(out['groupB']) or set(out['groupA']).intersection(out['groupB']):
        raise ValueError('Choose two non-overlapping contact groups or leave both empty.')
    out['cutoff'] = _threshold(definition['cutoff'], 'Contact cutoff')
    features = definition['features']
    if not isinstance(features, list) or len(features) > MAX_FEATURES:
        raise ValueError(f'Choose up to {MAX_FEATURES} mapped features.')
    out['features'] = []
    ids = set()
    for f in features:
        if not isinstance(f, dict) or set(f) != {'id', 'type', 'atoms', 'tolerance'}:
            raise ValueError('Each feature needs an ID, type, atom list and tolerance.')
        fid, kind = f['id'], f['type']
        if type(fid) is not int or not 1 <= fid <= MAX_FEATURE_ID or fid in ids:
            raise ValueError(f'Feature IDs must be unique integers from 1 to {MAX_FEATURE_ID}.')
        ids.add(fid)
        if (not isinstance(kind, str) or len(kind) > MAX_TYPE or
                not kind.strip() or not kind.isprintable()):
            raise ValueError(f'Feature types must be printable names up to {MAX_TYPE} characters.')
        out['features'].append(dict(id=fid, type=kind,
                                    atoms=atoms(f['atoms'], f'Feature {fid}', 1, MAX_FEATURE_ATOMS, False),
                                    tolerance=_threshold(f['tolerance'], f'Feature {fid} tolerance')))
    if 'pocket' in definition:
        out['pocket'] = _pocket_definition(definition['pocket'], lines, atoms)
    if (out['shape'] or features or 'pocket' in out) and not out['fit']:
        raise ValueError('Choose at least three fit atoms for shape, feature or pocket tracking.')
    if not any(out.get(k) for k in ('distance', 'torsion', 'groupA', 'shape', 'features', 'pocket')):
        raise ValueError('Choose at least one trajectory measurement.')
    return out


def _points(xyz, count):
    import numpy as np
    points = np.asarray(xyz)
    if points.shape != (count, 3) or points.dtype.kind not in 'fiu':
        raise ValueError('Expected one numeric XYZ triplet per playback atom.')
    return points.astype(np.float64, copy=False)


def _valid(points):
    import numpy as np
    # Bound even finite inputs before squaring, fitting or indexing a voxel grid.
    return bool(np.all(np.abs(points) <= 1e6))


def _fit(points, target):
    """Row-vector Kabsch, rejecting underdetermined rotations and mirror fits."""
    import numpy as np
    center = points.mean(axis=0)
    u, s, vh = np.linalg.svd((points-center).T @ target)
    eps = max(1e-14, 1e-12*s[0])
    if s[1] <= eps:
        raise ValueError('Fit atoms must span at least two independent directions.')
    if np.linalg.det(u @ vh) < 0:
        if s[1] - s[2] <= eps:
            raise ValueError('Fit atoms do not determine a unique proper rotation.')
        u[:, -1] *= -1.
    return center, u @ vh


def _shape_scorer(lines, numbers, reference):
    """Use the same RDKit weighted grid and limits as the single-pose tool."""
    import numpy as np
    from rdkit import Chem
    from studio_pose_shape import _volume

    elements = {Chem.GetPeriodicTable().GetElementSymbol(i).upper(): i for i in range(2, 119)}
    mol = Chem.RWMol()
    for number in numbers:
        element = lines[number-1][76:78].strip().upper()
        if element not in elements:
            raise ValueError(f'Shape atom {number} needs a known heavy element in the playback PDB.')
        mol.AddAtom(Chem.Atom(elements[element]))
    mol.AddConformer(Chem.Conformer(len(numbers)))
    mol.GetConformer().SetPositions(reference)
    _volume(mol, mol)  # Reject an oversized reference grid before processing frames.
    probe = Chem.Mol(mol)

    def score(fitted):
        # Prevent rigid-motion roundoff from flipping voxels at sphere boundaries.
        probe.GetConformer().SetPositions(np.where(np.abs(fitted-reference) < 1e-10, reference, fitted))
        return float(_volume(mol, probe)['tanimoto'])

    return score


def _pocket_scorer(lines, p, reference):
    """Build a fixed sphere on the input coordinates, using all mapped heavy atoms.

    Each atom updates only its intersecting subgrid. The dense scratch array is
    at most 97 cubed booleans, independent of the number of atoms or frames.
    """
    import numpy as np
    from studio_measurements import Pocket
    center = (np.asarray(p['xyz'], dtype=np.float64) if p['xyz'] else
              reference[np.asarray(p['atoms'])-1].mean(axis=0))
    radius, spacing = p['radius'], p['grid']
    voxel = float(spacing)**3
    n = math.floor(radius/spacing)
    axis = np.arange(-n, n+1, dtype=np.float64)*spacing
    sq = axis*axis
    # Mirror the browser's multiplication on both sides of the boundary.
    sphere = sq[:, None, None]+sq[None, :, None]+sq[None, None, :] <= radius*radius
    exclude = np.array([Pocket.radii[line[76:78].strip().upper()] for line in lines])+p['probe']
    mask = np.zeros(len(lines), dtype=bool)
    mask[np.asarray(p['mask'], dtype=np.intp)-1] = True
    info = dict(center=center.tolist(), voxels=int(sphere.sum()), voxelA3=voxel,
                sites=len(lines), radii=Pocket.radii.copy())

    def score(placed):
        # Snap numerical noise after rigid fitting so exact boundary contacts
        # with the reference occupy the same voxels under a rigid transform.
        delta = np.where(np.abs(placed-reference) < 1e-10, reference, placed)-center
        nearby = np.einsum('ij,ij->i', delta, delta) <= (radius+exclude)**2
        free = sphere.copy()
        without = None
        for masked in (False, True):
            if masked:
                if not p['mask']:
                    break
                without = int(free.sum())
            selected = nearby & (mask == masked)
            loc = delta[selected]
            r = exclude[selected, None]
            lower = axis.searchsorted(loc-r, side='left')
            upper = axis.searchsorted(loc+r, side='right')
            for (x, y, z), lo, hi, r2 in zip(loc, lower, upper, r[:, 0]**2):
                a, b, c = (slice(i, j) for i, j in zip(lo, hi))
                box = free[a, b, c]
                if not box.any():
                    continue
                xx, yy, zz = (axis[a]-x)**2, (axis[b]-y)**2, (axis[c]-z)**2
                box &= (xx[:, None, None]+yy[None, :, None]+zz[None, None, :]) > r2
        count = int(free.sum())
        result = dict(freeA3=count*voxel)
        if without is not None:
            result.update(maskedA3=without*voxel, obstructionA3=(without-count)*voxel)
        return result

    return info, score


def prepare(lines, xyz, definition):
    """Freeze a reference and return a read-only, one-frame measurement function."""
    import numpy as np
    d = validate(lines, definition)
    count = len(lines)
    reference = _points(xyz, count).copy()
    if not _valid(reference):
        raise ValueError('Invalid reference atom coordinates.')

    def indices(numbers):
        return np.asarray(numbers, dtype=np.intp)-1

    pair, torsion, a, b, fit, shape = (indices(d[k]) for k in
                                      ('distance', 'torsion', 'groupA', 'groupB', 'fit', 'shape'))
    features = [(f['id'], indices(f['atoms']), f['tolerance']) for f in d['features']]
    aligned = bool(len(shape) or features or 'pocket' in d)
    if aligned:
        origin = reference[fit].mean(axis=0)
        target = reference[fit]-origin
        _fit(reference[fit], target)
    if len(shape):
        score = _shape_scorer(lines, d['shape'], reference[shape])
    if 'pocket' in d:
        pocket_info, volume = _pocket_scorer(lines, d['pocket'], reference)
    if len(torsion):
        from studio_helicity import _angles

    def measure(frame_xyz):
        rows = [dict(id=fid, distance=None, match=None) for fid, _, _ in features]
        issues = []
        out = dict(distance=None, torsion=None, contact=None, closest=None, shape=None,
                   rmsd=None, matched=None, features=rows, issues=issues)
        if 'pocket' in d:
            out.update(freeA3=None, maskedA3=None, obstructionA3=None)
        try:
            points = _points(frame_xyz, count)
        except (TypeError, ValueError, OverflowError):
            issues.append('Frame coordinates do not match the playback atom map.')
            return out

        def available(ids, label):
            if _valid(points[ids]):
                return True
            issues.append(f'{label} has invalid atom coordinates.')
            return False

        if len(pair) and available(pair, 'Distance'):
            out['distance'] = math.dist(*points[pair])
        if len(torsion) and available(torsion, 'Torsion'):
            angle = float(_angles(*points[torsion]))
            if math.isfinite(angle):
                out['torsion'] = angle
            else:
                issues.append('Torsion is undefined for coincident or collinear atoms.')
        if len(a) and available(a, 'Contact group A') and available(b, 'Contact group B'):
            delta = points[a, None, :] - points[b]
            out['closest'] = math.sqrt(float(np.einsum('ijk,ijk->ij', delta, delta).min()))
            out['contact'] = out['closest'] <= d['cutoff']
        if not aligned or not available(fit, 'Fit'):
            return out
        try:
            center, rotation = _fit(points[fit], target)
        except (ValueError, np.linalg.LinAlgError) as exc:
            issues.append(f'Alignment unavailable. {exc}')
            return out

        def fitted(ids):
            return (points[ids]-center) @ rotation + origin

        if 'pocket' in d and available(slice(None), 'Pocket'):
            out.update(volume(fitted(slice(None))))
        if len(shape) and available(shape, 'Shape'):
            placed = fitted(shape)
            out['rmsd'] = math.sqrt(float(np.sum((placed-reference[shape])**2))/len(shape))
            try:
                out['shape'] = score(placed)
            except (RuntimeError, ValueError, OverflowError) as exc:
                issues.append(f'Shape grid unavailable. {exc}')
        for row, (fid, ids, tolerance) in zip(rows, features):
            if available(ids, f'Feature {fid}'):
                distance = math.dist(fitted(ids).mean(axis=0), reference[ids].mean(axis=0))
                row.update(distance=distance, match=distance <= tolerance)
        if rows and all(row['match'] is not None for row in rows):
            out['matched'] = sum(row['match'] for row in rows)
        return out

    if 'pocket' in d:
        measure.pocket = pocket_info
    return measure
