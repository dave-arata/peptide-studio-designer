"""Single-pair ligand comparisons in the input frame and a separate fitted copy.

All public atom numbers are one-based positions in heavy-only V2000 files.
Neither RDKit atom-map tags nor a reordered canonical graph define the indices.
"""
import math
import re

MAX_ATOMS = 96
MAX_MATCHES = 1024
METHODS = ('fixed', 'fit', 'map', 'symmetry', 'tfd', 'o3a')


def _check(condition, message):
    if not condition:
        raise ValueError(message)


def read_pose(text, label='Pose'):
    """Read one ligand, preserving atom order and the supplied frame."""
    from rdkit import Chem
    import numpy as np
    _check(isinstance(text, str) and 0 < len(text.encode()) <= 64000 and '\0' not in text,
           f'{label} needs a single 3D MOL record up to 64 kB.')
    lines = text.replace('\r\n', '\n').replace('\r', '\n').split('\n')
    _check(len(lines) >= 5 and lines[3].rstrip().endswith('V2000')
           and sum(line.strip() == 'M  END' for line in lines) == 1
           and all(line.strip() != '$$$$' for line in lines)
           and not lines[2].startswith('Peptide Studio (approximate PDB graph)'),
           f'{label} needs one V2000 MOL with verified bond orders.')
    _check(lines[3][:3].strip().isdigit() and 2 <= int(lines[3][:3]) <= MAX_ATOMS,
           f'{label} needs 2–{MAX_ATOMS} heavy atoms.')
    _check(lines[1][20:22].upper() != '2D' and not re.search(r'\b2D\b', lines[1], re.I),
           f'{label} is marked 2D. Supply a 3D conformer.')
    try:
        mol = Chem.MolFromMolBlock('\n'.join(lines), removeHs=False, strictParsing=True)
    except (RuntimeError, OverflowError, ValueError) as exc:
        raise ValueError(f'{label} could not be parsed. Check valence and stereochemistry.') from exc
    _check(mol is not None and len(Chem.GetMolFrags(mol)) == 1 and
           mol.GetNumConformers() == 1 and mol.GetConformer().Is3D(),
           f'{label} needs a connected molecule with 3D coordinates.')
    _check(not mol.HasQuery() and not mol.GetStereoGroups() and not Chem.GetMolSubstanceGroups(mol)
           and not mol.HasProp('_molLinkNodes') and not any(b.HasProp('_MolFileBondEndPts') for b in mol.GetBonds())
           and all(a.GetAtomicNum() > 1 and not a.GetNumRadicalElectrons() and a.GetChiralTag() in
                   (Chem.ChiralType.CHI_UNSPECIFIED, Chem.ChiralType.CHI_TETRAHEDRAL_CW,
                    Chem.ChiralType.CHI_TETRAHEDRAL_CCW) for a in mol.GetAtoms()),
           f'{label} requires a concrete heavy-atom graph without explicit hydrogen atoms, radicals or advanced stereo.')
    xyz = mol.GetConformer().GetPositions()
    _check(np.isfinite(xyz).all() and np.abs(xyz).max() < 999,
           f'{label} contains invalid coordinates or lies outside ±999 Å.')
    i, j = np.triu_indices(len(xyz), 1)
    _check(np.linalg.norm(xyz[i] - xyz[j], axis=1).min() > 1e-5,
           f'{label} contains overlapping atom coordinates.')
    return mol


def _graph(mol, numbering=None):
    """A strict graph identity, optionally fixing the submitted atom indices."""
    from rdkit import Chem
    copy = Chem.Mol(mol)
    for atom in copy.GetAtoms():
        atom.SetAtomMapNum(numbering[atom.GetIdx()] + 1 if numbering is not None else 0)
    return Chem.MolToSmiles(copy, isomericSmiles=True)


def _atom(atom):
    return atom.GetAtomicNum(), atom.GetIsotope(), atom.GetFormalCharge()


def _bond(mol, a, b):
    bond = mol.GetBondBetweenAtoms(a, b)
    return bond.GetBondType() if bond else None


def _explicit(probe, ref, atom_map):
    n, m = probe.GetNumAtoms(), ref.GetNumAtoms()
    _check(3 <= len(atom_map) <= min(n, m) and all(
        type(pair) is list and len(pair) == 2 and all(type(i) is int for i in pair)
        and 1 <= pair[0] <= n and 1 <= pair[1] <= m for pair in atom_map),
        'Enter at least three one-based probe and reference atom pairs within both structures.')
    pairs = [(i - 1, j - 1) for i, j in atom_map]
    _check(all(len(set(column)) == len(pairs) for column in zip(*pairs)),
           'Each probe and reference atom can occur only once.')
    for k, (i, j) in enumerate(pairs):
        _check(_atom(probe.GetAtomWithIdx(i)) == _atom(ref.GetAtomWithIdx(j)),
               f'Pair {i+1} → {j+1} differs in element, isotope or formal charge.')
        _check(all(_bond(probe, i, a) == _bond(ref, j, b) for a, b in pairs[:k]),
               'Mapped atoms must retain their connections and bond orders.')
    if len(pairs) == n == m:
        _check(_graph(probe, dict(pairs)) == _graph(ref, range(m)),
               'The full atom map changes chemistry or stereochemistry.')
    return pairs


def _nonlinear(points):
    import numpy as np
    _check(len(points) >= 3 and np.linalg.matrix_rank(points - points.mean(axis=0), tol=1e-5) >= 2,
           'Choose at least three non-collinear atoms in each structure for a unique fit.')


def _apply(points, transform):
    return points @ transform[:3, :3].T + transform[:3, 3]


def _kabsch(p, r):
    """Unweighted least-squares fit. A negative determinant is never used."""
    import numpy as np
    a, b = p.mean(axis=0), r.mean(axis=0)
    u, singular, vt = np.linalg.svd((p - a).T @ (r - b))
    _check(singular[1] > 1e-10, 'This atom map cannot define a unique fit. Check the selected atoms.')
    transform = np.eye(4)
    if np.linalg.det(vt.T @ u.T) < 0:
        vt[-1] *= -1
    transform[:3, :3] = vt.T @ u.T
    transform[:3, 3] = b - transform[:3, :3] @ a
    return transform


def _rms(p, r):
    import numpy as np
    return float(np.linalg.norm(p - r) / math.sqrt(len(p)))


def _symmetry(probe, ref, p, r):
    """Reject an incomplete enumeration instead of calling a truncated minimum best."""
    _check(_graph(probe) == _graph(ref),
           'Symmetry matching needs the same bond orders, charge, isotopes and stereochemistry.')
    _nonlinear(p)
    _nonlinear(r)
    maps = ref.GetSubstructMatches(probe, useChirality=True, uniquify=False, maxMatches=MAX_MATCHES + 1)
    _check(0 < len(maps) <= MAX_MATCHES,
           f'No complete symmetry search within {MAX_MATCHES:,} maps. Specify an atom map instead.')
    # A substructure match can exchange aromatic n and [nH]. Require the
    # same fully labelled isomeric graph under every proposed permutation.
    target_graph = _graph(ref, range(len(r)))
    maps = [order for order in maps if _graph(probe, order) == target_graph]
    _check(maps, 'No graph map retained the complete chemistry and stereochemistry.')
    fitted, fixed = None, None
    for order in maps:
        target = r[list(order)]
        transform = _kabsch(p, target)
        before, after = _rms(p, target), _rms(_apply(p, transform), target)
        if fixed is None or before < fixed[0]:
            fixed = (before, order)
        rank = (round(after, 12), before, order)
        if fitted is None or rank < fitted[0]:
            fitted = (rank, transform, order)
    return (list(enumerate(fitted[2])), fitted[1], len(maps),
            fixed[0], [[i + 1, j + 1] for i, j in enumerate(fixed[1])])


def _torsions(probe, ref):
    from rdkit.Chem import TorsionFingerprints as t
    # Compute both lists on one topology to avoid remapping equivalent atoms.
    torsions = t.CalculateTorsionLists(ref, maxDev='equal', symmRadius=2, ignoreColinearBonds=True)
    _check(any(torsions), 'No supported torsions for TFD. Choose an RMSD comparison.')
    a, b = (t.CalculateTorsionAngles(mol, *torsions) for mol in (probe, ref))
    _check(all(math.isfinite(v) for angles, _ in a + b for v in angles),
           'Undefined torsion in one of the structures. Check for collinear atoms.')
    try:
        weights = t.CalculateTorsionWeights(ref, ignoreColinearBonds=True)
        _check(sum(weights) > 0, 'No weighted torsions for TFD.')
        result = t.CalculateTFD(a, b, weights=weights)
    except (IndexError, ArithmeticError, RuntimeError) as exc:
        raise ValueError('Cannot assign torsion weights for this graph. Choose an RMSD comparison.') from exc
    _check(math.isfinite(result), 'No finite TFD for this pair.')
    return float(result), len(a)


def _o3a(probe, ref):
    from rdkit import Chem
    from rdkit.Chem import rdMolAlign, rdForceFieldHelpers as ff
    # Only the MMFF copies get hydrogen atoms. Heavy atom indices stay in place.
    a, b = (Chem.AddHs(mol, addCoords=True) for mol in (probe, ref))
    _check(all(ff.MMFFHasAllMoleculeParams(mol) for mol in (a, b)),
           'MMFF94 lacks parameters for O3A. No alternative alignment was used.')
    ap, bp = (ff.MMFFGetMoleculeProperties(mol, mmffVariant='MMFF94') for mol in (a, b))
    _check(ap is not None and bp is not None, 'MMFF94 atom typing failed for O3A.')
    overlay = rdMolAlign.GetO3A(a, b, ap, bp, reflect=False, maxIters=50)
    pairs = [(i, j) for i, j in overlay.Matches()]
    _check(len(pairs) >= 3 and all(0 <= i < probe.GetNumAtoms() and 0 <= j < ref.GetNumAtoms()
                                  for i, j in pairs)
           and all(len(set(ends)) == len(pairs) for ends in zip(*pairs)),
           'O3A could not match at least three distinct heavy atoms. Choose a different pair.')
    score = float(overlay.Score())
    _check(math.isfinite(score), 'O3A did not produce a finite score.')
    return pairs, overlay.Trans()[1], score


def _aligned(block, points):
    """Change only the coordinates. Keep original V2000 ordering and chemistry."""
    import numpy as np
    _check(np.isfinite(points).all() and np.abs(points).max() < 999,
           'Aligned copy is outside the supported V2000 coordinate range.')
    lines = block.replace('\r\n', '\n').replace('\r', '\n').split('\n')
    for index, point in enumerate(points, 4):
        lines[index] = ''.join(f'{x:10.4f}' for x in point) + lines[index][30:]
    end = next(i for i, line in enumerate(lines) if line.strip() == 'M  END')
    return '\n'.join(lines[:end+1]) + '\n'

def compare(params):
    """Compare one pair. RMSD in Å, TFD and O3A dimensionless.

    The transform maps [probe x,y,z,1] column vectors into the reference
    frame. Input and fitted RMSD always use exactly the same atom pairs.
    Symmetry reports an independent optimal fixed map as a second result.
    """
    import numpy as np
    from rdkit import rdBase
    _check(type(params) is dict and set(params) <= {'method', 'probe', 'reference', 'atomMap'}
           and params.get('method') in METHODS, 'Choose a supported pose comparison method.')
    method, manual = params['method'], params.get('atomMap', [])
    _check(type(manual) is list and (method == 'map' or not manual),
           'Use the atom map only for an explicit map fit.')
    probe, ref = (read_pose(params.get(key), key.title()) for key in ('probe', 'reference'))
    p, r = (mol.GetConformer().GetPositions() for mol in (probe, ref))
    n, m = len(p), len(r)
    warnings = []
    if any(a.GetAtomMapNum() for mol in (probe, ref) for a in mol.GetAtoms()):
        warnings.append('Indices use file order. Embedded atom-map numbers were ignored.')
    transform, tfd, o3a, best_fixed, fixed_map = None, None, None, None, []
    torsions, matches = 0, 1
    stereo = 'Whole graph and stereochemistry checked as read from 3D coordinates.'
    if method in ('fixed', 'fit', 'tfd'):
        _check(n == m and _graph(probe, range(n)) == _graph(ref, range(m)),
               'These inputs differ in atom order, chemistry or stereochemistry. Try symmetry for reordered atoms.')
        mapping = 'Same atom numbers in both files'
        pairs = [(i, i) for i in range(n)]
        if method == 'tfd':
            tfd, torsions = _torsions(probe, ref)
            warnings.append('Weighted TFD compares internal torsions. It cannot detect rigid displacement.')
    elif method == 'map':
        pairs = _explicit(probe, ref, manual)
        mapping = 'User map in file order'
        if len(pairs) != n or len(pairs) != m:
            stereo = 'Partial map checks elements, isotopes, formal charges and mapped bonds only.'
            warnings.append('Only mapped atoms contribute. Partial fits cannot verify stereochemical equivalence.')
    elif method == 'symmetry':
        pairs, transform, matches, best_fixed, fixed_map = _symmetry(probe, ref, p, r)
        mapping = 'Lowest fitted RMSD over exact graph matches'
        warnings.append('Exact bond and charge matching excludes resonance swaps. The best input-frame map can differ.')
    else:
        _nonlinear(p)
        _nonlinear(r)
        pairs, transform, o3a = _o3a(probe, ref)
        mapping = 'MMFF94 O3A correspondence'
        stereo = 'O3A can pair different molecules or atom types. This does not establish identity.'
        warnings.append('O3A uses MMFF atom types and charges. RMSD uses its matched atoms without weights.')
    ip, ir = [list(x) for x in zip(*pairs)]
    a, b = p[ip], r[ir]
    if method in ('fit', 'map', 'o3a'):
        _nonlinear(a)
        _nonlinear(b)
        if transform is None:
            transform = _kabsch(a, b)
    after, fitted, aligned = None, None, ''
    if transform is not None:
        rotation = transform[:3, :3]
        _check(np.isfinite(transform).all() and np.allclose(rotation.T @ rotation, np.eye(3), atol=1e-7)
               and abs(float(np.linalg.det(rotation)) - 1) < 1e-6
               and np.allclose(transform[3], [0, 0, 0, 1]),
               'No valid rigid rotation was found. A reflected copy is not allowed.')
        moved = _apply(p, transform)
        after = np.linalg.norm(moved[ip] - b, axis=1)
        fitted = _rms(moved[ip], b)
        aligned = _aligned(params['probe'], moved)
        _check(_graph(probe, range(n)) == _graph(read_pose(aligned, 'Fitted pose'), range(n)),
               'V2000 rounding would change stereochemistry. No fitted copy was saved.')
    before = np.linalg.norm(a - b, axis=1)
    details = [dict(probe=i+1, reference=j+1, before=float(before[k]),
                    after=None if after is None else float(after[k])) for k, (i, j) in enumerate(pairs)]
    return dict(method=method, rdkit=rdBase.rdkitVersion, originalRmsd=_rms(a, b),
                alignedRmsd=fitted, alignedMol=aligned, pairs=details, warnings=warnings,
                tfd=tfd, torsions=torsions, o3a=o3a, mapping=mapping, stereo=stereo,
                bestFixedRmsd=best_fixed, bestFixedMap=fixed_map,
                transform=None if transform is None else transform.tolist(),
                counts=dict(probe=n, reference=m), coverage=dict(probe=len(pairs)/n, reference=len(pairs)/m),
                limits=dict(maxAtoms=MAX_ATOMS, maxMatches=MAX_MATCHES, matchesEvaluated=matches))


