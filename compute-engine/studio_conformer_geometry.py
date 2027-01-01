"""Deterministic single-record conformers and restrained local minimization.

The validation path has no RDKit dependency. Atom references in settings are
one-based source heavy-atom indices, including position and fixed restraints.
"""
from collections import Counter
import math
import re


VERSION = 'conformer-geometry-1'
MAX_ATOMS = 128
MODES = ['Generate', 'Minimize supplied']
METHODS = ['ETKDGv3', 'ETKDGv2', 'srETKDGv3', 'Distance geometry']
FORCES = ['None', 'MMFF94', 'MMFF94s', 'UFF']


def defaults():
    return dict(mode=MODES[0], method=METHODS[0], count=8, seed=42, attempts=50,
                prune=0.5, cluster=1.0, smallRing=False, macrocycle=True,
                chirality=True, force='MMFF94s', steps=200, fixed='', restraints='')


def _check(condition, message):
    if not condition:
        raise ValueError(message)


def _ids(tokens, label):
    _check(all(re.fullmatch('[1-9][0-9]{0,2}', token) and int(token) <= MAX_ATOMS for token in tokens)
           and len(tokens) == len(set(tokens)), label+' requires distinct one-based atom numbers from 1 to 128.')
    return tuple(int(token)-1 for token in tokens)


def _restraints(settings):
    fixed = settings['fixed'].strip()
    anchors = _ids([s.strip() for s in fixed.split(',')], 'Fixed atoms') if fixed else ()
    definitions = []
    keys = set()
    sizes = {'position': 1, 'distance': 2, 'angle': 3, 'torsion': 4}
    for n, raw in enumerate(settings['restraints'].splitlines(), 1):
        tokens = raw.split()
        if not tokens:
            continue
        kind = tokens[0].lower()
        label = f'Restraint line {n}'
        size = sizes.get(kind)
        _check(size and len(tokens) == size+(3 if kind == 'position' else 4),
               label+' needs a kind, atom numbers, lower and upper bounds and strength. Position takes only a maximum and strength.')
        ids = _ids(tokens[1:size+1], label)
        key = kind, min(ids, ids[::-1])
        _check(key not in keys, label+' repeats a restraint for the same atoms.')
        keys.add(key)
        _check(not set(ids).issubset(anchors), label+' only includes fixed atoms.')
        try:
            numbers = tuple(float(s) for s in tokens[size+1:])
        except ValueError as exc:
            raise ValueError(label+' requires numeric limits and strength.') from exc
        _check(all(math.isfinite(x) for x in numbers) and 0 < numbers[-1] <= 100000,
               label+' needs finite limits and a positive strength up to 100,000.')
        if kind == 'position':
            _check(0 <= numbers[0] <= 100, label+' maximum displacement must be 0–100 Å.')
        else:
            low = -180 if kind == 'torsion' else 0
            high = 100 if kind == 'distance' else 180
            _check(low <= numbers[0] <= numbers[1] <= high, f'{label} bounds must be ordered within {low} to {high}.')
        definitions.append((kind, ids, numbers))
    _check(len(definitions) <= 32, 'Use up to 32 restraints.')
    return anchors, definitions


def validate(settings):
    """Return a complete settings copy or raise ValueError without loading RDKit."""
    p = defaults()
    _check(isinstance(settings, dict) and not settings.keys() - p.keys(), 'Unknown conformer settings.')
    p.update(settings)
    for key, choices in [('mode', MODES), ('method', METHODS), ('force', FORCES)]:
        _check(p[key] in choices, 'Choose a supported '+key+'.')
    for key, a, b in [('count', 1, 32), ('attempts', 1, 500), ('seed', 0, 2147483647), ('steps', 1, 2000)]:
        _check(type(p[key]) is int and a <= p[key] <= b, f'{key} requires an integer from {a} to {b}.')
    for key, start in [('prune', 0), ('cluster', 0.1)]:
        _check(type(p[key]) in (int, float) and start <= p[key] <= 5,
               f'{key} must be between {start} and 5 Å.')
    for key in ('smallRing', 'macrocycle', 'chirality'):
        _check(type(p[key]) is bool, 'Select a true or false setting for '+key+'.')
    for key, cap in [('fixed', 1024), ('restraints', 8192)]:
        _check(isinstance(p[key], str) and len(p[key]) <= cap and '\0' not in p[key],
               f'{key} requires up to {cap} characters of text.')
        p[key] = p[key].strip()
    _, terms = _restraints(p)
    _check(p['force'] != 'None' or (not terms and p['mode'] == 'Generate'),
           'Minimization and restraints require a force field.')
    return p


def validate_indices(settings, atom_count):
    """Check atom references while reviewing a selected state, before dispatch."""
    anchors, terms = _restraints(validate(settings))
    _check(type(atom_count) is int and 1 <= atom_count <= MAX_ATOMS and
           all(i < atom_count for i in anchors) and all(i < atom_count for _, ids, _ in terms for i in ids),
           'A fixed atom or restraint lies beyond the last source atom.')
    return anchors, terms


def _source(mol, p):
    from rdkit import Chem
    _check(isinstance(mol, Chem.Mol) and 1 <= mol.GetNumAtoms() <= MAX_ATOMS
           and len(Chem.GetMolFrags(mol)) == 1 and all(a.GetAtomicNum() > 1 for a in mol.GetAtoms()),
           'Choose one connected molecule with 1–128 heavy atoms and no explicit hydrogen atoms.')
    src = Chem.Mol(mol)
    _check(not src.HasQuery() and not src.GetStereoGroups() and not Chem.GetMolSubstanceGroups(src)
           and not src.HasProp('_molLinkNodes') and not any(b.HasProp('_MolFileBondEndPts') for b in src.GetBonds()),
           'Use a single concrete structure without queries, variations or enhanced stereo groups.')
    _check(all(a.GetAtomMapNum() <= 999 and a.GetChiralTag() in
               (Chem.ChiralType.CHI_UNSPECIFIED, Chem.ChiralType.CHI_TETRAHEDRAL_CW,
                Chem.ChiralType.CHI_TETRAHEDRAL_CCW) for a in src.GetAtoms()),
           'V2000 requires map numbers below 1,000 and supported tetrahedral stereo.')
    if p['mode'] == 'Minimize supplied' or p['fixed']:
        _check(src.GetNumConformers() == 1 and src.GetConformer().Is3D(),
               'Supply exactly one 3D structure to minimize coordinates or fix atoms.')
        conf = src.GetConformer()
        _check(all(math.isfinite(v) and abs(v) < 999 for i in range(src.GetNumAtoms())
                   for v in conf.GetAtomPosition(i)), 'Supplied 3D coordinates are missing or exceed the V2000 range.')
        _check(all((conf.GetAtomPosition(i)-conf.GetAtomPosition(j)).Length() > 1e-5
                   for i in range(src.GetNumAtoms()) for j in range(i)), 'Overlapping supplied atom coordinates.')
    else:
        src.RemoveAllConformers()
    return src


def _parameters(prototype, p):
    from rdkit.Chem import AllChem as ff
    name = p['force']
    if name == 'None':
        return
    check = ff.UFFHasAllMoleculeParams if name == 'UFF' else ff.MMFFHasAllMoleculeParams
    _check(check(prototype), f'{name} lacks parameters for this molecule. No alternative force field was used.')
    if name != 'UFF':
        _check(ff.MMFFGetMoleculeProperties(prototype, mmffVariant=name) is not None,
               f'{name} parameter assignment failed. No alternative force field was used.')


def _embed(work, src, p, seed, anchors, errors):
    from rdkit.Chem import rdDistGeom as dg
    method = p['method']
    params = dg.EmbedParameters() if method == 'Distance geometry' else getattr(dg, method)()
    params.numThreads = 1
    params.randomSeed = seed
    params.maxIterations = p['attempts']
    params.enforceChirality = p['chirality']
    params.trackFailures = True
    if method != 'Distance geometry':
        params.useSmallRingTorsions = method == 'srETKDGv3' or p['smallRing']
        params.useMacrocycleTorsions = params.useMacrocycle14config = p['macrocycle']
    if anchors:
        # Random-coordinate embedding honors absolute coordinates. The default
        # eigenvector initialization would preserve only inter-anchor distances.
        params.useRandomCoords = True
        conf = src.GetConformer()
        params.SetCoordMap({i: conf.GetAtomPosition(i) for i in anchors})
    status = dg.EmbedMolecule(work, params)
    names = {int(v): k for k, v in dg.EmbedFailureCauses.names.items()}
    for i, n in enumerate(params.GetFailureCounts()):
        if n:
            errors[names.get(i, f'RDKit failure {i}')] += int(n)
    return status >= 0


def _minimize(work, p, anchors, terms):
    if p['force'] == 'None':
        return dict(steps=0, converged=None, energy=None, before=None)
    # Importing rdtrajectory registers Snapshot conversion for Python builds.
    from rdkit.Chem import AllChem as ff, rdtrajectory  # noqa: F401
    variant = p['force']
    prefix = 'UFF' if variant == 'UFF' else 'MMFF'
    if prefix == 'UFF':
        field = ff.UFFGetMoleculeForceField(work)
    else:
        props = ff.MMFFGetMoleculeProperties(work, mmffVariant=variant)
        _check(props is not None, f'{variant} parameter assignment failed.')
        field = ff.MMFFGetMoleculeForceField(work, props)
    _check(field is not None, f'{variant} force field construction failed.')
    for i in anchors:
        field.AddFixedPoint(i)
    for name, ids, args in terms:
        constraint = getattr(field, prefix+'Add'+name.title()+'Constraint')
        if name == 'position':
            constraint(*ids, *args)
        else:
            constraint(*ids, False, *args)
    field.Initialize()
    start = field.CalcEnergy()
    # One bounded trajectory at a time. Only the count and final coordinates
    # survive the call. A max-iteration setting is not an observed step count.
    status, frames = field.MinimizeTrajectory(1, maxIts=p['steps'])
    stop, steps = field.CalcEnergy(), len(frames)
    _check(status in (0, 1) and 0 < steps <= p['steps'] and (not status or steps == p['steps'])
           and math.isfinite(start) and math.isfinite(stop)
           and math.isclose(frames[-1].GetEnergy(), stop, rel_tol=1e-7, abs_tol=1e-7),
           'The optimizer returned an incomplete trajectory or nonfinite energy.')
    return dict(before=start, energy=stop, converged=status == 0, steps=steps)


def _heavy(src, work, anchors):
    from rdkit import Chem
    out = Chem.Mol(src)
    out.RemoveAllConformers()
    conf = Chem.Conformer(src.GetNumAtoms())
    conf.Set3D(True)
    positions = work.GetConformer()
    for i in range(src.GetNumAtoms()):
        point = positions.GetAtomPosition(i)
        _check(all(math.isfinite(x) and abs(x) < 999 for x in point), 'Invalid coordinates.')
        if i in anchors:
            _check((point-src.GetConformer().GetAtomPosition(i)).Length() < 1e-5,
                   'An anchored atom moved beyond the permitted tolerance.')
        conf.SetAtomPosition(i, point)
    out.AddConformer(conf)
    return out


def _export(m):
    from rdkit import Chem
    # Never serialize a source title, labels or other unrelated annotations.
    clone = Chem.Mol(m)
    for key in clone.GetPropNames(includePrivate=True, includeComputed=False):
        clone.ClearProp(key)
    for a in clone.GetAtoms():
        for key in ('molFileAlias', 'molFileValue', 'atomLabel', 'atomNote'):
            a.ClearProp(key)
    data = Chem.MolToMolBlock(clone, includeStereo=True, forceV3000=False)
    back = Chem.MolFromMolBlock(data, removeHs=False, strictParsing=True)
    _check('V2000' in data and back is not None and back.GetNumAtoms() == m.GetNumAtoms()
           and back.GetConformer().Is3D(), 'V2000 geometry could not be reloaded.')
    for a, b in zip(m.GetAtoms(), back.GetAtoms()):
        _check((a.GetAtomicNum(), a.GetAtomMapNum(), a.GetIsotope(), a.GetFormalCharge()) ==
               (b.GetAtomicNum(), b.GetAtomMapNum(), b.GetIsotope(), b.GetFormalCharge()),
               'Export changed atom order or identity.')
        _check(not a.GetChiralTag() or a.GetChiralTag() == b.GetChiralTag(),
               'Coordinates disagree with specified tetrahedral stereo.')
    _check(m.GetNumBonds() == back.GetNumBonds(), 'Export changed the bond count.')
    for bond in m.GetBonds():
        saved = back.GetBondBetweenAtoms(bond.GetBeginAtomIdx(), bond.GetEndAtomIdx())
        _check(saved and saved.GetBondType() == bond.GetBondType(), 'Export changed a bond.')
        _check(not bond.GetStereo() or bond.GetStereo() == saved.GetStereo(),
               'Coordinates disagree with specified bond stereo.')
    return data


def _rmsd(a, b, mapping):
    from rdkit.Chem import rdMolAlign
    return rdMolAlign.GetAlignmentTransform(a, b, atomMap=mapping, reflect=False)[0]


def generate(mol, settings):
    """Compute an ordered ensemble on one CPU. Source molecules are never modified."""
    p = validate(settings)
    from rdkit import Chem, rdBase
    src = _source(mol, p)
    anchors, terms = validate_indices(p, src.GetNumAtoms())
    generate_new = p['mode'] == 'Generate'
    attempts = p['count'] if generate_new else 1
    warnings = []
    if generate_new:
        warnings.append('Pruning compares fitted heavy-atom RMSD before minimization. Greedy cluster leaders use final coordinates and the same atom order.')
        if p['method'] == 'Distance geometry' and (p['smallRing'] or p['macrocycle']):
            warnings.append('Plain distance geometry ignores ETKDG ring torsion options.')
        if p['method'] == 'srETKDGv3' and not p['smallRing']:
            warnings.append('The srETKDGv3 preset enables small-ring torsions.')
        if not p['chirality']:
            warnings.append('Embedding chirality enforcement is off. Exports still reject changes to declared stereochemistry.')
    else:
        warnings.append('One supplied conformer was used. Embedding, seed and pruning settings do not apply.')
    if p['force'] != 'None':
        warnings.append('Energies in kcal/mol include added hydrogens and any restraint penalties. Compare only identical molecules with compatible settings.')
    if any(name == 'position' for name, _, _ in terms):
        warnings.append('Position penalties use each starting conformer as its own reference. Absolute energies across these references need separate review.')
    if terms:
        warnings.append('Soft restraints apply during minimization. Check the resulting geometry for residual deviations.')
    rows, initial, leaders = [], [], []
    failed, embedding = Counter(), Counter()
    mapping = [(i, i) for i in range(src.GetNumAtoms())]
    with rdBase.BlockLogs():
        template = Chem.AddHs(src, addCoords=not generate_new)
        _check(template.GetNumAtoms() <= 512, 'Use at most 512 atoms including hydrogens.')
        if generate_new:
            template.RemoveAllConformers()
        _parameters(Chem.Mol(template), p)
        for n in range(attempts):
            seed = (p['seed']+n) % 2147483648 if generate_new else None
            work = Chem.Mol(template)
            phase = 'Embedding'
            try:
                if generate_new and not _embed(work, src, p, seed, anchors, embedding):
                    failed[phase] += 1
                    continue
                phase = 'Initial geometry'
                start = _heavy(src, work, anchors)
                if p['prune'] and any(_rmsd(start, ref, mapping) < p['prune'] for ref in initial):
                    failed['Pruned'] += 1
                    continue
                before = _export(start)
                phase = 'Minimization'
                energy = _minimize(work, p, anchors, terms)
                phase = 'Final geometry'
                final = _heavy(src, work, anchors)
                data = _export(final)
                cluster = next((i for i, leader in enumerate(leaders, 1)
                                if _rmsd(final, leader, mapping) <= p['cluster']), None)
                if cluster is None:
                    leaders.append(final)
                    cluster = len(leaders)
                initial.append(start)
                rows.append(dict(mol=data, beforeMol=before, cluster=cluster, index=n+1, seed=seed, **energy))
            except (ValueError, RuntimeError, OverflowError) as exc:
                failed[phase] += 1
                message = str(exc)[:180] if isinstance(exc, ValueError) else f'RDKit failed during {phase.lower()}.'
                if message not in warnings:
                    warnings.append(message)
    if any(r['converged'] is False for r in rows):
        warnings.append('One or more conformers reached the step limit without convergence.')
    if not rows:
        warnings.append('No conformer passed geometry checks.')
    return dict(rows=rows, attempts=attempts, failures=dict(failed), embedFailures=dict(embedding), warnings=warnings)
