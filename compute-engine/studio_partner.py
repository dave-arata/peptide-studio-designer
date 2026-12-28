"""CPU rigid-body comparison of two protein chain groups in one coordinate frame.

Only the standard library is needed for input validation. The worker imports
NumPy and SciPy on demand. All transforms use column vectors, x' = R x + t,
with positions in Å. Search scores are dimensionless geometric heuristics.
"""
from collections import Counter, defaultdict
from dataclasses import dataclass, field
import math
import re


_REQUIRED = {'fixed', 'mobile', 'kind', 'mode', 'samples', 'seed', 'modes'}
_OPTIONAL = {'fixedSites', 'mobileSites', 'restraints', 'mask'}
_CYCLIC = {'c2': 2, 'c3': 3}
_HEAVY = dict(zip(
    'ALA CYS ASP GLU PHE GLY HIS ILE LYS LEU MET ASN PRO GLN ARG SER THR VAL TRP TYR'.split(),
    (5, 6, 8, 9, 11, 4, 10, 8, 9, 8, 8, 8, 7, 9, 11, 6, 7, 7, 14, 12)))
_BACKBONE = {'N': 'N', 'CA': 'C', 'C': 'C', 'O': 'O'}
_ELEMENTS = 'CNOS'
_CONTACT = 5.0
_CLASH = 2.2


@dataclass
class _Group:
    coordinates: list = field(default_factory=list)
    elements: list = field(default_factory=list)
    residues: list = field(default_factory=list)
    index: dict = field(default_factory=lambda: defaultdict(list))
    ca: list = field(default_factory=list)
    names: list = field(default_factory=list)

    def append(self, position, element, site, atom):
        j = len(self.coordinates)
        self.coordinates.append(position)
        self.elements.append(_ELEMENTS.index(element))
        self.residues.append(site)
        self.index[site].append(j)
        self.names.append(atom)
        if atom == 'CA':
            self.ca.append(j)


def _settings(p):
    if (type(p) is not dict or not _REQUIRED <= p.keys()
            or p.keys() - _REQUIRED - _OPTIONAL):
        raise ValueError('Use the current Designer partner docking form.')
    if p['kind'] not in ('antibody', 'protein', 'peptide'):
        raise ValueError('Select an antibody, protein or peptide complex.')
    if p['mode'] not in ('guided', 'local', 'recovery', 'global', 'c2', 'c3'):
        raise ValueError('Select local, site-guided, recovery, global, C2 or C3 docking.')
    if p.get('mask', 'none') not in ('none', 'cdr'):
        raise ValueError('Choose no mask or a CDR-only fixed surface.')
    for key, least, most in [('samples', 16, 4096), ('seed', 1, 2147483647), ('modes', 1, 20)]:
        if type(p[key]) is not int or not least <= p[key] <= most:
            raise ValueError(f'Choose an integer {key} value between {least} and {most}.')
    for label in ('fixed', 'mobile'):
        group = p[label]
        if not (type(group) is list and 1 <= len(group) <= 62 and
                all(type(s) is str and re.fullmatch('[a-zA-Z0-9]?', s) for s in group)
                and len(group) == len(set(group))):
            raise ValueError(f'Choose distinct single-character {label} chain IDs.')
        sites = p.get(label+'Sites', [])
        if (type(sites) is not list or len(sites) > 256 or
                any(type(k) is not str or len(k) > 12 for k in sites) or len(sites) != len(set(sites))):
            raise ValueError('Choose up to 256 distinct site labels per partner.')
        if p['mode'] == 'guided' and not sites:
            raise ValueError('Guided docking needs sites on both partners.')
    if set(p['fixed']) & set(p['mobile']):
        raise ValueError('A chain cannot be both fixed and mobile.')
    if p['mode'] in _CYCLIC:
        n = _CYCLIC[p['mode']]
        if len(p['fixed']) != 1 or len(p['mobile']) != n-1:
            raise ValueError(f'C{n} requires one fixed chain and {n-1} matching moving chain(s).')
    allowed = p.get('mask') == 'cdr'
    if allowed and (p['kind'] != 'antibody' or not p.get('fixedSites')):
        raise ValueError('Choose antibody mode and list the verified CDR sites on the fixed side.')
    restraints = p.get('restraints', [])
    if type(restraints) is not list or len(restraints) > 32:
        raise ValueError('Use at most 32 contact restraints.')
    seen = set()
    for r in restraints:
        if not (type(r) is dict and set(r) == {'fixed', 'mobile', 'distance'}
                and type(r['fixed']) is str and type(r['mobile']) is str
                and type(r['distance']) in (float, int) and 2 <= r['distance'] <= 20):
            raise ValueError('Use a fixed site, a mobile site and a 2–20 Å upper distance for each restraint.')
        pair = r['fixed'], r['mobile']
        if allowed and r['fixed'] not in p['fixedSites']:
            raise ValueError('Each fixed restraint site must lie inside the supplied CDR mask.')
        if pair in seen:
            raise ValueError('Use each restraint pair once.')
        seen.add(pair)


def _prepare(p, text):
    _settings(p)
    if type(text) is not str or not text or len(text) > 12_000_000:
        raise ValueError('Supply one PDB coordinate model up to 12 MB.')
    groups = {'fixed': _Group(), 'mobile': _Group()}
    sides = {c: k for k in groups for c in p[k]}
    # C3 moves B and C independently, so a bond between them is also
    # a covalent boundary even though both are on the mobile side.
    bodies = {c: c for c in sides} if p['mode'] in _CYCLIC else sides
    serials, sites, bins = {}, {}, Counter()
    disulfides, warnings = [], []
    excluded, heterogens = set(), 0
    seen = set()
    last, previous = None, None
    lines = text.splitlines()
    if sum(s.startswith('MODEL ') for s in lines) > 1:
        raise ValueError('Open a single coordinate model before docking.')
    for line in lines:
        if line.startswith('TER'):
            last = previous = None
        if not line.startswith(('ATOM  ', 'HETATM')):
            continue
        if len(line) < 54:
            raise ValueError('Incomplete PDB atom line.')
        chain = line[21].strip()
        serial = int(line[6:11])
        if serial in serials:
            raise ValueError('Resolve repeated PDB atom serial numbers.')
        side = sides.get(chain) if line.startswith('ATOM') else None
        serials[serial] = bodies[chain] if side else None
        if not side:
            if line.startswith('ATOM'):
                excluded.add(chain or '(blank)')
            else:
                heterogens += 1
            continue
        if chain != last:
            if chain in seen:
                raise ValueError('Resolve repeated, noncontiguous protein chain IDs.')
            seen.add(chain)
            last = chain
        atom, residue = line[12:16].strip(), line[17:20].strip()
        element = line[76:78].strip().upper() or atom.lstrip('0123456789')[:1]
        if element in ('H', 'D', 'T'):
            continue
        if (residue not in _HEAVY or len(element) != 1 or element not in _ELEMENTS
                or not atom or atom[0] != element or _BACKBONE.get(atom, element) != element):
            raise ValueError('Use standard amino acids and unambiguous protein elements.')
        if line[16] != ' ' or not 0 < float(line[54:60].strip() or 1) <= 1:
            raise ValueError('Resolve alternate or unoccupied positions before docking.')
        position = tuple(float(line[k:k+8]) for k in (30, 38, 46))
        if not all(abs(x) <= 10000 for x in position):
            raise ValueError('Use finite protein coordinates within the PDB range.')
        if len(groups[side].coordinates) >= 16000:
            raise ValueError('Select at most 16,000 heavy atoms per chain group.')
        cell = side, tuple(math.floor(x/6) for x in position)
        bins[cell] += 1
        if bins[cell] > 64:
            raise ValueError('Unphysical atom density. Check units and overlapping coordinates.')
        number, insertion = int(line[22:26]), line[26].strip()
        site = f'{chain}:{number}{insertion}'
        if site in sites and previous != site:
            raise ValueError('Resolve repeated protein residue positions.')
        previous = site
        identity = residue, number, insertion
        original, names = sites.setdefault(site, (identity, set()))
        if identity != original or atom in names or len(names) >= 24:
            raise ValueError(f'Check atom names and residue identity at {site}.')
        names.add(atom)
        groups[side].append(position, element, site, atom)
        if atom == 'SG' and residue == 'CYS':
            disulfides.append((bodies[chain], position))

    if seen != set(sides) or any(not g.ca for g in groups.values()):
        raise ValueError('Both chain groups must exist and have protein coordinates.')
    incomplete = 0
    for key, ((residue, _, _), names) in sites.items():
        if not names >= _BACKBONE.keys():
            raise ValueError(f'{key} needs complete N, CA, C and O atoms.')
        if len(names - {'OXT'}) < _HEAVY[residue]:
            incomplete += 1

    for line in lines:
        if line.startswith('CONECT'):
            ids = [int(line[i:i+5]) for i in range(6, len(line), 5) if line[i:i+5].strip()]
            if len({serials.get(i) for i in ids}) > 1:
                raise ValueError('A covalent link crosses a partner or omitted-component boundary.')
        if line.startswith('SSBOND') and bodies.get(line[15:16].strip()) != bodies.get(line[29:30].strip()):
            raise ValueError('A disulfide links different partners or an omitted chain.')
        if line.startswith('LINK  ') and any(line[k:k+1].strip() in sides for k in (21, 51)):
            raise ValueError('Resolve LINK records on the selected chains first.')
        if line.startswith('MODRES') and line[16:17].strip() in sides:
            raise ValueError('Resolve modified residues before docking.')
    if any(i != j and math.dist(a, b) < 2.4
           for k, (i, a) in enumerate(disulfides) for j, b in disulfides[k+1:]):
        raise ValueError('Check for a disulfide between the proposed partners.')
    if excluded:
        warnings.append('Excluded chains: ' + ', '.join(sorted(excluded)) + '.')
    if heterogens:
        warnings.append(f'Excluded {heterogens} HETATM entries including waters and cofactors.')
    if incomplete:
        warnings.append(f'{incomplete} residues may lack side-chain atoms. Check the interface.')
    if p['mode'] in _CYCLIC:
        def signature(group, chain):
            return [(sites[key][0][0], sites[key][1])
                    for key in group.index if key.split(':')[0] == chain]
        template = signature(groups['fixed'], p['fixed'][0])
        if any(signature(groups['mobile'], c) != template for c in p['mobile']):
            raise ValueError('Cyclic symmetry requires identical sequences and matching heavy atom names.')
        warnings.append('Symmetric poses use exact copies of the fixed chain. Original moving-chain '
                        'coordinates are used only for comparison.')
    if p.get('mask') == 'cdr':
        warnings.append('The CDR mask uses your fixed site list. Excluded contacts receive no reward '
                        'but count toward clashes. CDR membership was not inferred.')
    for label, group in groups.items():
        selected = p.get(label+'Sites', []) + [r[label] for r in p.get('restraints', [])]
        if any(site not in group.index for site in selected):
            raise ValueError(f'Check {label} site labels against chain and author numbering, including insertions.')
    return groups['fixed'], groups['mobile'], warnings


def validate(params, pdb_text):
    """Check input roles, sites, atom identities and link boundaries before queuing."""
    _prepare(params, pdb_text)


class _Paused(Exception):
    pass


def run(pdb_text, params, progress=None, paused=None):
    """Search the fixed frame. Return a JSON-ready report or None on pause."""
    fixed, mobile, warnings = _prepare(params, pdb_text)
    if paused and paused():
        return None
    try:
        import numpy as np
        from scipy.optimize import minimize
        from scipy.spatial import cKDTree
        from scipy.spatial.transform import Rotation
    except ImportError as exc:
        raise ValueError('Install the full Scheduler with NumPy and SciPy to run partner docking.') from exc

    p = params
    mode, samples, modes = p['mode'], p['samples'], p['modes']
    order = _CYCLIC.get(mode, 1)
    cyclic = order > 1
    masked = p.get('mask') == 'cdr'
    rng = np.random.default_rng(p['seed'])
    fixed_xyz, submitted = np.asarray(fixed.coordinates), np.asarray(mobile.coordinates)
    tree = cKDTree(fixed_xyz)
    original_center = submitted.mean(axis=0)
    start_rot, start_center = np.eye(3), original_center
    if mode == 'recovery':
        # Distinct stream. The local search gets a displaced body, never the
        # inverse transform, experimental RMSD or any reference contact mask.
        noise = np.random.default_rng([p['seed'], 1])
        r, t = noise.normal(size=(2, 3))
        start_rot = Rotation.from_rotvec(r / np.linalg.norm(r) * math.radians(20)).as_matrix()
        start_center = original_center + t / np.linalg.norm(t) * 5.
    body = (submitted-original_center) @ start_rot.T
    ca = body[mobile.ca]
    fixed_center = fixed_xyz.mean(axis=0)
    copies = []
    if cyclic:
        # Pair residues by order, heavy atoms by name. Keep the submitted
        # moving labels (including any distinct author numbering) in reports.
        for chain in p['mobile']:
            dst, src = [], []
            keys = [key for key in mobile.index if key.split(':')[0] == chain]
            for first, other in zip(fixed.index, keys):
                atoms = {fixed.names[i]: i for i in fixed.index[first]}
                for k in mobile.index[other]:
                    dst.append(k)
                    src.append(atoms[mobile.names[k]])
            copies.append((np.asarray(dst), fixed_xyz[src]))

    def transforms(rotation, origin):
        # Rotations with the same axis line guarantee closure after n steps.
        for i, chain in enumerate(p['mobile'], 1):
            r = np.linalg.matrix_power(rotation, i)
            yield chain, r, origin-r @ origin

    def place(rotation, center):
        if not cyclic:
            return body @ rotation.T + center
        xyz = np.empty_like(submitted)
        for (dst, template), (_, r, shift) in zip(copies, transforms(rotation, center)):
            xyz[dst] = template @ r.T + shift
        return xyz
    f_ids, m_ids = (np.asarray(g.elements) for g in (fixed, mobile))
    patches = []
    for label, group in (('fixed', fixed), ('mobile', mobile)):
        keys = set(p.get(label+'Sites', []))
        patches.append(np.array([k in keys for k in group.residues]))
    rules = [(fixed.index[r['fixed']], mobile.index[r['mobile']], r['distance'])
             for r in p.get('restraints', [])]
    # Approximate preferred separations by element in C, N, O, S order.
    shell = np.asarray([[3.9, 3.6, 3.6, 3.9], [3.6, 3.3, 2.95, 3.6],
                        [3.6, 2.95, 3.25, 3.5], [3.9, 3.6, 3.5, 3.9]])
    weight = np.asarray([[1., .62, .62, .85], [.62, .65, 1.4, .62],
                         [.62, 1.4, .6, .62], [.85, .62, .62, .8]])

    def neighbors(xyz):
        mobile_tree = cKDTree(xyz)
        if len(xyz)*len(fixed_xyz) > 10_000_000 and tree.count_neighbors(mobile_tree, 6.) > 600_000:
            raise ValueError('Excessive overlapping atoms. Separate the groups or choose a smaller structure.')
        rows = tree.sparse_distance_matrix(mobile_tree, 6., output_type='ndarray')
        return rows['i'], rows['j'], rows['v']

    def evaluate(rotation, center, gradient=False, original=False):
        xyz = submitted if original else place(rotation, center)
        if gradient:
            arm = body @ rotation.T
        fi, mi, d = neighbors(xyz)
        a, b = f_ids[fi], m_ids[mi]
        delta = d-shell[a, b]
        bonus = 1. + .5 * (patches[0][fi].astype(float) + patches[1][mi])
        core = weight[a, b]*bonus*np.exp(-.5*(delta/.62)**2)
        if masked:
            core *= patches[0][fi]
        # Smoothly vanish from 5 to 6 Å. Penalize compressed contacts.
        t = np.maximum(d-5., 0.)
        smooth = 1. - t*t*(3.-2.*t)
        overlap = np.maximum(-.35-delta, 0.)
        score = float((core*smooth-9.*overlap**2).sum())
        if gradient:
            deriv = core*(-delta/.62**2 * smooth-6.*t*(1.-t))+18.*overlap
            forces = (xyz[mi]-fixed_xyz[fi])*(deriv/np.maximum(d, 1.e-10))[:, None]
            force = forces.sum(axis=0)
            torque = np.cross(arm[mi], forces).sum(axis=0)
        for f, m, limit in rules:
            offsets = xyz[m][None, :, :]-fixed_xyz[f][:, None, :]
            distances = (offsets**2).sum(axis=2)
            k, l = np.unravel_index(np.argmin(distances), distances.shape)
            distance = math.sqrt(distances[k, l])
            excess = max(0., distance-limit)
            score -= 3.*excess**2
            if gradient and excess > 0:
                push = -6.*excess*offsets[k, l]/distance
                force += push
                torque += np.cross(arm[m[l]], push)
        if gradient:
            return score, torque, force
        return score

    def check():
        if paused and paused():
            raise _Paused()

    def refine(candidate):
        _, r0, c0 = candidate
        if cyclic:
            # A rigid six-parameter update would destroy symmetry. Only
            # adjust the distance from the fixed centroid to the axis.
            from scipy.optimize import minimize_scalar
            vector = c0-fixed_center
            radius = np.linalg.norm(vector)
            if radius < 1.e-6:
                return candidate
            radial = vector/radius
            result = minimize_scalar(lambda dr: -evaluate(r0, c0+radial*dr),
                                     bounds=(-min(1.5, radius), 1.5), method='bounded',
                                     options={'maxiter': 16, 'xatol': 1.e-4})
            if -result.fun > candidate[0]:
                return float(-result.fun), r0, c0+radial*result.x
            return candidate
        # Scale angular variables by radius. The left Jacobian maps
        # exponential-coordinate increments to lab-frame rotations.
        radius = max(3., float(np.sqrt((body**2).sum()/len(body))))
        calls = 0

        def objective(x):
            nonlocal calls
            calls += 1
            if calls % 8 == 0:
                check()
            phi, dt = x[:3]/radius, x[3:]
            matrix = Rotation.from_rotvec(phi).as_matrix() @ r0
            score, torque, force = evaluate(matrix, c0+dt, gradient=True)
            angle = np.linalg.norm(phi)
            if angle > 1.e-6:
                first = np.cross(phi, torque)
                torque = (torque - (1.-math.cos(angle))/angle**2*first
                          + (angle-math.sin(angle))/angle**3*np.cross(phi, first))
            return -score, -np.concatenate((torque/radius, force))

        result = minimize(objective, np.zeros(6), method='L-BFGS-B', jac=True,
                          bounds=[(-.5*radius, .5*radius)]*3+[(-6., 6.)]*3,
                          options={'maxiter': 40, 'maxfun': 72, 'ftol': 1.e-8})
        if not np.isfinite(result.fun) or -result.fun <= candidate[0]:
            return candidate
        r = Rotation.from_rotvec(result.x[:3]/radius).as_matrix() @ r0
        center = c0+result.x[3:]
        # A failed line search can return a score for a different trial.
        measured = evaluate(r, center)
        return (measured, r, center) if measured > candidate[0] else candidate

    def guided_samples():
        def outward(points, mask):
            patch = points[mask].mean(axis=0)
            vector = patch-points.mean(axis=0)
            if np.linalg.norm(vector) < 1.e-5:
                raise ValueError('Choose a localized surface patch on each partner.')
            return patch, vector/np.linalg.norm(vector)

        anchor, normal = outward(fixed_xyz, patches[0])
        partner, direction = outward(body, patches[1])
        align, _ = Rotation.align_vectors(-normal, direction)
        # Project along the fixed patch normal until the outermost pair
        # first reaches 3.0 Å. This also handles partners far apart at input.
        first = np.cross(normal, np.eye(3)[np.argmin(np.abs(normal))])
        first /= np.linalg.norm(first)
        plane = np.stack((first, np.cross(normal, first)), axis=1)
        support = cKDTree(fixed_xyz @ plane)
        phase = rng.uniform(0., math.tau)
        for i in range(samples):
            twist = Rotation.from_rotvec(normal*(phase + i*math.tau/samples))
            tilt = Rotation.from_rotvec(plane @ rng.normal(0., .24, 2))
            r = (tilt * twist * align).as_matrix()
            center = anchor-r @ partner + plane @ rng.normal(0., 2., 2)
            xyz = body @ r.T + center
            projected = cKDTree(xyz @ plane)
            if len(xyz)*len(fixed_xyz) > 10_000_000 and support.count_neighbors(projected, 3.) > 750_000:
                raise ValueError('Too many atoms project onto the patch. Choose a smaller complex.')
            pairs = support.sparse_distance_matrix(projected, 3., output_type='ndarray')
            if len(pairs):
                dz = (fixed_xyz[pairs['i']]-xyz[pairs['j']]) @ normal
                shift = float(np.max(dz+np.sqrt(np.maximum(0., 9.-pairs['v']**2))))
                center = center + shift*normal
            yield r, center

    def local_samples():
        yield np.eye(3), start_center
        for _ in range(samples-1):
            scale = rng.uniform(.35, 1.)
            r = Rotation.from_rotvec(rng.normal(0., scale*.3, 3)).as_matrix()
            center = start_center+rng.normal(0., scale*4., 3)
            yield r, center

    def global_samples():
        # Each start uses an independent sphere direction and a uniform
        # rotation. Neither depends on the submitted inter-body translation.
        template = fixed_xyz-fixed_center
        for _ in range(samples):
            for _attempt in range(16):
                frame = Rotation.random(random_state=rng).as_matrix()
                if cyclic:
                    axis, radial = frame[:, 2], frame[:, 0]
                    r = Rotation.from_rotvec(axis*(math.tau/order)).as_matrix()
                    displacement = radial-r @ radial
                    length = np.linalg.norm(displacement)
                    normal = displacement/length
                    xyz = template @ r.T
                else:
                    normal = frame[:, 0]
                    r = Rotation.random(random_state=rng).as_matrix()
                    xyz = body @ r.T
                first = np.cross(normal, np.eye(3)[np.argmin(np.abs(normal))])
                first /= np.linalg.norm(first)
                plane = np.stack((first, np.cross(normal, first)), axis=1)
                a, b = cKDTree(template @ plane), cKDTree(xyz @ plane)
                if len(xyz)*len(template) > 10_000_000 and a.count_neighbors(b, 3.) > 750_000:
                    raise ValueError('Too many projected pairs. Choose a smaller partner group.')
                pairs = a.sparse_distance_matrix(b, 3., output_type='ndarray')
                if not len(pairs):
                    continue
                diff = template[pairs['i']]-xyz[pairs['j']]
                depth = np.einsum('ij,j->i', diff, normal)
                offset = float(np.max(depth+np.sqrt(np.maximum(0., 9.-pairs['v']**2))))
                if offset <= 0.:
                    continue
                # For C2 and C3, adjacent copies are congruent pairwise.
                # Solving first contact for one pair solves it for all pairs.
                center = fixed_center+(radial*(offset/length) if cyclic else normal*offset)
                yield r, center
                break
            else:
                raise ValueError('Cannot find an approach direction. Check the chain groups.')

    def ca_xyz(row):
        return place(row[1], row[2])[mobile.ca] if cyclic else ca @ row[1].T + row[2]

    def diverse(trials, count, distance):
        references = []
        for row in sorted(trials, key=lambda item: -item[0]):
            xyz = ca_xyz(row)
            if any(((xyz-old)**2).sum() < distance**2*len(ca) for old in references):
                continue
            references.append(xyz)
            yield row
            if len(references) >= count:
                return

    refine_limit = min(samples, max(8, modes+3))
    total = samples + refine_limit
    trials = []
    try:
        if cyclic or mode == 'global':
            sequence = global_samples()
        elif mode == 'guided':
            sequence = guided_samples()
        else:
            sequence = local_samples()
        for n, (r, center) in enumerate(sequence):
            if n % 8 == 0:
                check()
            if progress and n % max(1, samples//40) == 0:
                progress(n, total, 'Sampling rigid partner orientations')
            trials.append((evaluate(r, center), r, center))
        initial = list(diverse(trials, refine_limit, 2.))
        refined = {}
        for n, row in enumerate(initial):
            check()
            if progress:
                progress(samples+n, total, 'Refining distinct partner placements')
            refined[id(row)] = refine(row)
        check()
    except _Paused:
        return None

    # Read original contact and displacement references only after search.
    def metrics(xyz):
        fi, mi, d = neighbors(xyz)
        closest = {}
        for i, j, distance in zip(fi, mi, d):
            if distance <= _CONTACT:
                key = fixed.residues[i], mobile.residues[j]
                closest[key] = min(closest.get(key, _CONTACT), float(distance))
        return closest, int((d < _CLASH).sum())

    reference, _ = metrics(submitted)

    def mapping(row, original=False):
        _, r, center = row
        if cyclic and not original:
            images = [dict(chain=c, rotation=m.tolist(), translation=t.tolist())
                      for c, m, t in transforms(r, center)]
            axis = Rotation.from_matrix(r).as_rotvec()
            return dict(rotation=images[0]['rotation'], translation=images[0]['translation'],
                        transforms=images, symmetry=dict(order=order, axis=(axis/np.linalg.norm(axis)).tolist(),
                                                       origin=center.tolist()))
        matrix = r @ start_rot
        return dict(rotation=matrix.tolist(), translation=(center-matrix @ original_center).tolist())

    allowed = set(p.get('fixedSites', []))

    def report(row, original=False):
        score, r, center = row
        xyz = submitted if original else place(r, center)
        contacts, clashes = metrics(xyz)
        external = 0
        if order == 3:
            first, second = [cKDTree(xyz[dst]) for dst, _ in copies]
            external = int(first.count_neighbors(second, np.nextafter(_CLASH, 0.)))
        rmsd = math.sqrt(((submitted[mobile.ca]-xyz[mobile.ca])**2).sum()/len(mobile.ca))
        distances = []
        for f, m, limit in rules:
            sep = fixed_xyz[f][:, None, :]-xyz[m][None, :, :]
            dist = math.sqrt((sep**2).sum(axis=2).min())
            distances.append(dict(fixed=fixed.residues[f[0]], mobile=mobile.residues[m[0]],
                                  distance=dist, limit=limit, violated=dist>limit))
        pairs = [dict(fixed=f, mobile=m, distance=value) for (f, m), value in
                 sorted(contacts.items(), key=lambda item: (item[1], item[0]))[:500]]
        return dict(**mapping(row, original), score=score, interMobileClashes=external,
                    maskContacts=sum(f not in allowed for f, _ in contacts) if masked else 0,
                    contacts=len(contacts), clashes=clashes, rmsd=rmsd,
                    fnat=len(reference.keys() & contacts.keys())/len(reference) if reference else None,
                    violations=sum(item['violated'] for item in distances), restraints=distances, pairs=pairs)

    # Count each seed orientation exactly once. A refined endpoint replaces
    # its parent, so optimization cannot inflate that cluster's population.
    endpoints = [refined.get(id(t), t) for t in trials]
    members = [dict(id=k+1, score=t[0], refined=id(trials[k]) in refined, rank=0,
                    **mapping(t)) for k, t in enumerate(endpoints)]
    poses, references = [], []
    cutoff = 2. if cyclic or mode == 'global' else 1.
    for seq, k in enumerate(sorted(range(samples), key=lambda i: -endpoints[i][0])):
        if seq % 16 == 0 and paused and paused():
            return None
        row = endpoints[k]
        coords = ca_xyz(row)
        distances = [float(np.sqrt(((coords-old)**2).sum()/len(ca))) for old in references]
        within = bool(distances and min(distances) < cutoff)
        if not within and len(poses) >= modes:
            continue
        if within:
            i = distances.index(min(distances))
            rank = i+1
            # An orientation without contact is not a member of a binding pose.
            if not np.isfinite(tree.query(place(row[1], row[2]), distance_upper_bound=_CONTACT+1.e-9)[0]).any():
                continue
            poses[i]['members'].append(k+1)
            poses[i]['population'] += 1
            deviation = distances[i]
        else:
            item = report(row)
            if not item['contacts']:
                continue
            rank = len(poses)+1
            poses.append(dict(rank=rank, representative=k+1, population=1, members=[k+1], **item))
            references.append(coords)
            deviation = 0.
        members[k].update(rank=rank, rmsdToRepresentative=deviation)
    lost = [m['id'] for m in members if not m['rank']]
    if paused and paused():
        return None
    if not poses:
        raise ValueError('No partner contacts within 5 Å. Select surface patches and try guided docking.')
    start = report((evaluate(np.eye(3), start_center, original=cyclic), np.eye(3), start_center),
                   original=cyclic)
    if poses[0]['clashes']:
        warnings.append('The top placement contains heavy-atom pairs closer than 2.2 Å.')
    if poses[0]['violations']:
        warnings.append('The top placement exceeds one or more soft restraint distances.')
    if poses[0]['maskContacts']:
        warnings.append('The top placement also contacts fixed residues outside the supplied CDR list.')
    if masked and poses[0]['maskContacts'] == poses[0]['contacts']:
        warnings.append('The top placement has no contact within 5 Å of the supplied CDR list.')
    if poses[0]['interMobileClashes']:
        warnings.append('The two moving chains clash in the top placement.')
    if any(row['contacts'] > 500 for row in [start]+poses):
        warnings.append('Only the 500 closest residue pairs are listed for each placement.')
    if mode == 'recovery' and not reference:
        raise ValueError('Recovery requires a bound input with contacts within 5 Å.')
    if progress:
        progress(total, total, 'Partner docking complete')
    return dict(poses=poses, start=start, warnings=warnings, samples=samples, trials=members,
                clustering=dict(cutoff=cutoff, sampled=samples, assigned=samples-len(lost),
                                unassigned=lost, method='Score-ordered mobile Cα RMSD in the fixed frame'),
                refined=len(refined), referenceContacts=len(reference),
                contactCutoff=_CONTACT, clashCutoff=_CLASH, kind=p['kind'], mode=mode,
                scoring='Rigid geometric fit in arbitrary units, higher is better. No affinity estimate.',
                comparison='Mobile Cα RMSD in Å in the fixed frame and retained input contact fraction.')
