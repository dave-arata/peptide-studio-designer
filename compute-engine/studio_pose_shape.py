"""One ligand pair, evaluated on a shared heavy-atom occupancy grid.

The alignment objective, grid scores and feature matching are deliberately
separate. No metric here estimates affinity or checks a receiving receptor.
"""
from functools import lru_cache
import math
from pathlib import Path

from studio_pose_compare import read_pose


SPACING = 0.25
MAX_CELLS = 8_000_000
MAX_FEATURES = 320
METHODS = ('current', 'shape', 'feature')


def _bounds(mol):
    import numpy as np
    xyz = mol.GetConformer().GetPositions()
    # Keep the reference on exactly the same lattice across alignments.
    return (np.floor((xyz.min(axis=0)-3.5)/SPACING).astype(int),
            np.ceil((xyz.max(axis=0)+3.5)/SPACING).astype(int))


def _grid(mol, lo, hi):
    from rdkit import Geometry
    from rdkit.Chem import rdShapeHelpers
    size = hi-lo+1
    if math.prod(map(int, size)) > MAX_CELLS:
        raise ValueError('The molecular span exceeds the shape grid limit. Check coordinates and units.')
    grid = Geometry.UniformGrid3D(*(size*SPACING), spacing=SPACING,
                                  offSet=Geometry.Point3D(*(lo*SPACING)))
    rdShapeHelpers.EncodeShape(mol, grid, vdwScale=0.8, stepSize=0.25, maxLayers=3, ignoreHs=True)
    return grid


def _volume(reference, probe):
    """Soft overlap is voxelwise minimum. Occupancy ranges from 0 to 3."""
    import numpy as np
    rl, rh = _bounds(reference)
    pl, ph = _bounds(probe)
    if (rl > ph).any() or (pl > rh).any():
        # No overlapping boxes. Never allocate the empty space between them.
        rg, pg = _grid(reference, rl, rh), _grid(probe, pl, ph)
        common = 0
    else:
        lo, hi = np.minimum(rl, pl), np.maximum(rh, ph)
        rg, pg = _grid(reference, lo, hi), _grid(probe, lo, hi)
        common = (rg.GetOccupancyVect() & pg.GetOccupancyVect()).GetTotalVal()
    r, p = rg.GetOccupancyVect().GetTotalVal(), pg.GetOccupancyVect().GetTotalVal()
    if min(r, p) <= 0:
        raise ValueError('Could not encode the heavy-atom volume for this pair.')
    unit = SPACING**3/3
    return dict(referenceVolume=r*unit, probeVolume=p*unit, overlap=common*unit,
                tanimoto=common/(r+p-common), probeProtrusion=1-common/p,
                referenceProtrusion=1-common/r)


def _usr(reference, probe, warnings):
    from rdkit.Chem import rdMolDescriptors as desc
    scores = dict(usr=None, usrcat=None)
    if min(reference.GetNumAtoms(), probe.GetNumAtoms()) < 3:
        warnings.append('USR and USRCAT require at least three heavy atoms in both structures.')
        return scores
    for key, descriptor in [('usr', desc.GetUSR), ('usrcat', desc.GetUSRCAT)]:
        try:
            score = desc.GetUSRScore(descriptor(reference), descriptor(probe))
            if not math.isfinite(score):
                raise ValueError()
            scores[key] = score
        except (RuntimeError, ValueError, OverflowError):
            warnings.append(f'{key.upper()} is unavailable for this geometry.')
    return scores


@lru_cache(maxsize=1)
def _factory():
    from rdkit import RDConfig
    from rdkit.Chem import ChemicalFeatures
    return ChemicalFeatures.BuildFeatureFactory(str(Path(RDConfig.RDDataDir)/'BaseFeatures.fdef'))


def _features(mol):
    """One-based file atom numbers. Angles describe geometry, not H-bond tests."""
    import numpy as np
    from rdkit.Chem import Lipinski
    xyz = mol.GetConformer().GetPositions()
    points = []

    def add(kind, ids, center, direction=None):
        if len(points) >= MAX_FEATURES:
            raise ValueError('Too many feature centers. Choose a smaller ligand.')
        points.append(dict(type=kind, id=len(points)+1, position=list(map(float, center)),
                           atoms=[i+1 for i in ids], axial=kind == 'Aromatic',
                           direction=direction.tolist() if direction is not None else None))

    for kind, query in [('Donor', Lipinski.HDonorSmarts), ('Acceptor', Lipinski.HAcceptorSmarts)]:
        for (idx,) in mol.GetSubstructMatches(query):
            # Outward bisector from heavy neighbours. Hydrogens and rotations
            # around a single bond cannot be resolved from these coordinates.
            neighbors = [a.GetIdx() for a in mol.GetAtomWithIdx(idx).GetNeighbors()]
            vecs = xyz[idx]-xyz[neighbors]
            axis = (vecs/np.linalg.norm(vecs, axis=1)[:, None]).sum(axis=0)
            length = np.linalg.norm(axis)
            add(kind, [idx], xyz[idx], axis/length if length > 1e-3 else None)
    for atom in mol.GetAtoms():
        if atom.GetFormalCharge():
            i = atom.GetIdx()
            add('Positive' if atom.GetFormalCharge() > 0 else 'Negative', [i], xyz[i])
    for feature in _factory().GetFeaturesForMol(mol):
        family = feature.GetFamily()
        ids = list(feature.GetAtomIds())
        if family == 'Aromatic':
            center = xyz[ids].mean(axis=0)
            _, singular, axes = np.linalg.svd(xyz[ids]-center, full_matrices=False)
            normal = axes[-1] if singular[1] > 1e-4 else None
            add('Aromatic', ids, center, normal)
        elif family in ('Hydrophobe', 'LumpedHydrophobe') and feature.GetType() != 'Nitro2':
            add('Hydrophobic', ids, feature.GetPos())
    return points


def _matches(reference, probe, tolerance):
    """Maximum one-to-one match count, then minimum sum of center distances."""
    from scipy.optimize import linear_sum_assignment
    from scipy.spatial.distance import cdist
    found = []
    for kind in sorted({f['type'] for f in reference} & {f['type'] for f in probe}):
        r = [f for f in reference if f['type'] == kind]
        p = [f for f in probe if f['type'] == kind]
        distances = cdist([f['position'] for f in r], [f['position'] for f in p])
        costs = distances.copy()
        costs[distances > tolerance] = (min(len(r), len(p))+1)*tolerance
        for i, j in zip(*linear_sum_assignment(costs)):
            if distances[i, j] > tolerance:
                continue
            a, b = r[i]['direction'], p[j]['direction']
            angle = None
            if a is not None and b is not None:
                dot = sum(x*y for x, y in zip(a, b))
                # Either face of an aromatic plane gives the same axis.
                angle = math.degrees(math.acos(max(-1., min(1., abs(dot) if r[i]['axial'] else dot))))
            found.append(dict(type=kind, reference=r[i]['id'], probe=p[j]['id'],
                              distance=float(distances[i, j]), angle=angle))
    return found


def _align(reference, probe, colors, warnings):
    import numpy as np
    from rdkit import Chem
    from rdkit.Chem import rdShapeAlign
    moved = Chem.Mol(probe)
    try:
        scores = rdShapeAlign.AlignMol(Chem.Mol(reference), moved, useColors=colors,
                                       opt_param=0.5 if colors else 1.0)
    except (ValueError, RuntimeError, OverflowError) as exc:
        raise ValueError('RDKit could not align these shapes. Inspect their supplied coordinates.') from exc
    if colors and (not math.isfinite(scores[1]) or scores[1] <= 0):
        warnings.append('No shared RDKit color score. The feature-aware fit has no demonstrated chemical overlap.')
    # Validate that all atoms underwent one proper rigid transform and report
    # that transform in the original coordinate frame (column vectors).
    src = probe.GetConformer().GetPositions()
    dst = moved.GetConformer().GetPositions()
    if not np.isfinite(dst).all() or not math.isfinite(scores[0]):
        raise ValueError('The shape alignment is undefined for these coordinates.')
    u, _, vt = np.linalg.svd((dst-dst.mean(0)).T @ (src-src.mean(0)))
    rotation = u @ np.diag([1., 1., np.sign(np.linalg.det(u @ vt))]) @ vt
    transform = np.eye(4)
    transform[:3, :3] = rotation
    transform[:3, 3] = dst.mean(0)-rotation @ src.mean(0)
    fitted = src @ rotation.T + transform[:3, 3]
    if np.abs(fitted-dst).max() > 0.001 or np.abs(fitted).max() >= 999:
        raise ValueError('The rigid shape fit could not be saved reliably. Check the coordinate range.')
    # Score the actual V2000 precision seen by the viewer and later imports.
    for i, point in enumerate(fitted):
        moved.GetConformer().SetAtomPosition(i, point)
    block = Chem.MolToMolBlock(moved)
    return read_pose(block, 'Aligned copy'), block, transform.tolist()


def shape(params):
    """Evaluate a supplied or aligned copy. The reference is always stationary."""
    from rdkit import rdBase
    if not isinstance(params, dict) or params.keys()-{'method','probe','reference','tolerance'}:
        raise ValueError('Supply two 3D structures, one shape method and a feature tolerance.')
    method = params.get('method')
    if method not in METHODS:
        raise ValueError('Choose supplied coordinates, shape alignment or feature-aware alignment.')
    tolerance = params.get('tolerance', 1.5)
    if type(tolerance) not in (int, float) or not 0.1 <= tolerance <= 5.0:
        raise ValueError('Choose a feature tolerance from 0.1 to 5 Å.')
    reference = read_pose(params.get('reference'), 'Reference')
    probe = read_pose(params.get('probe'), 'Probe')
    warnings = []
    usr = _usr(reference, probe, warnings)
    ref = _features(reference)
    original = _features(probe)
    original_matches = _matches(ref, original, tolerance)
    before = dict(**_volume(reference, probe), **usr, matched=len(original_matches))
    points, matches, after, aligned, transform = original, original_matches, before.copy(), '', None
    if method != 'current':
        moved, aligned, transform = _align(reference, probe, method == 'feature', warnings)
        points = _features(moved)
        matches = _matches(ref, points, tolerance)
        after = dict(**_volume(reference, moved), **usr, matched=len(matches))
    if not ref or not points:
        warnings.append('No display features on one or both structures. An empty feature list is not a match.')
    if any(f['type'] in ('Donor', 'Acceptor') for f in ref+points):
        warnings.append('Donor and acceptor arrows estimate outward directions from heavy atoms. Only center distances determine matches.')
    if method == 'feature':
        warnings.append('The fit uses RDKit native colors. Displayed chemical features are scored separately.')
    return dict(method=method, rdkit=rdBase.rdkitVersion, tolerance=tolerance, warnings=warnings,
                counts=dict(reference=reference.GetNumAtoms(), probe=probe.GetNumAtoms()),
                alignedMol=aligned, transform=transform, before=before, after=after,
                referenceFeatures=ref, originalProbeFeatures=original, probeFeatures=points,
                originalMatches=original_matches, matches=matches,
                grid=dict(spacing=SPACING, vdwScale=0.8, stepSize=0.25, maxLayers=3, ignoreHs=True))
