"""CPU predictions for a contiguous loop between two fixed peptide anchors.

The selected residues supply sequence and atom identities only. All positional
information used in sampling comes from the anchors, the fixed environment and
a separate ideal side-chain template per residue. No fit to the withheld loop.
"""
import math

import numpy as np

import studio_surface
from studio_variants import SIDE

RAD = math.pi / 180.
MULTI_METHOD = 'anchored-loop-v2'
LONG_METHOD = 'anchored-loop-v3'
MAIN = ('N', 'CA', 'C', 'O')
BASINS = np.array([[-63., -42.], [-125., 130.], [-73., 147.], [-79., -18.],
                   [-96., 8.], [63., 33.], [92., -6.], [-110., 85.]]) * RAD


def _unit(a):
    length = np.linalg.norm(a, axis=-1, keepdims=True)
    if np.any(length < 1e-8):
        raise ValueError('Degenerate anchor or side-chain template.')
    return a / length


def _basis(a, b, c):
    x = _unit(c - b)
    z = _unit(np.cross(b - a, x))
    return np.stack((x, np.cross(z, x), z), axis=-1)


def _inputs(raw, settings):
    ids = [s['ri'] for s in settings['sites']]
    n = len(ids)
    if not 2 <= n <= 18 or ids[0] < 1 or ids != list(range(ids[0], ids[0]+n)):
        raise ValueError('Choose 2 to 18 consecutive internal residues.')
    labels = []
    rows, xyz, _, owner, _, _ = studio_surface.structure(raw, labels=labels)
    by_id = {s['ri']: s for s in rows}
    start, end = ids[0]-1, ids[-1]+1
    spanning = [by_id.get(i) for i in range(start, end+1)]
    if any(not s or s['altloc'] or s['hetero'] or s['name'] not in SIDE for s in spanning) or \
            len({s['chain'] for s in spanning}) != 1:
        raise ValueError('Use a single standard chain with two unambiguous anchors.')
    atoms = {s['ri']: {} for s in spanning}
    static, names, anchors = [], [], []
    # Never access coordinates of held-out atoms in the solver or packing code.
    for i, k in enumerate(owner):
        ri = rows[k]['ri']
        name = labels[i][0]
        if start < ri < end:
            atoms[ri][name] = None
            continue
        if ri == start or ri == end:
            atoms[ri][name] = np.array(xyz[i])
        static.append(xyz[i])
        names.append(name)
        anchors.append(-1 if ri == start else n if ri == end else -3)
    if any(not set(MAIN).issubset(atoms[i]) for i in (start, end)):
        raise ValueError('An anchor is missing a main-chain atom.')
    templates = []
    for s in settings['sites']:
        ri = s['ri']
        res = by_id[ri]['name']
        template = {a['name']: np.array([a[d] for d in 'xyz']) for a in s['atoms']}
        if (set(template) != set(MAIN) | SIDE[res] or set(template) != set(atoms[ri])
                or len(template) != len(s['atoms'])):
            raise ValueError('The loop needs complete matching standard heavy-atom templates.')
        templates.append(_local_template(res, template))
    return (atoms[start], atoms[end], [s['name'] for s in spanning[1:-1]], templates,
            (np.array(static), np.array(names), np.array(anchors)))


def _kinematics(left, right, n):
    """Return a batch forward transform for omega, phi, psi, ..., final omega."""
    # The first nitrogen lies in the fixed left carbonyl plane opposite O.
    axis = _basis(left['O'], left['CA'], left['C'])
    theta = 116.2 * RAD
    first = left['C'] + 1.329 * (-math.cos(theta)*axis[:, 0] - math.sin(theta)*axis[:, 1])
    initial = _basis(left['CA'], left['C'], first)
    length = np.array([1.458, 1.525, 1.329] * n + [np.linalg.norm(right['CA']-right['N'])])
    if abs(length[-1]-1.458) > .12 or np.linalg.norm(left['CA']-right['CA']) > 3.9*(n+1):
        raise ValueError('Check the anchor geometry and available loop length.')
    angle = np.array([121.7, 111.2, 116.2] * n + [121.7]) * RAD
    c, s = -np.cos(angle), np.sin(angle)

    def build(q):
        # A rotation about the previous bond, followed by a fixed valence
        # angle. Accumulate the product of the small local frame rotations.
        a, b = np.cos(q), np.sin(q)
        a[:, ::3] *= -1
        b[:, ::3] *= -1
        rotations = np.empty((*q.shape, 3, 3))
        rotations[:, :, 0, 0], rotations[:, :, 0, 1], rotations[:, :, 0, 2] = c, -s, 0
        rotations[:, :, 1, 0], rotations[:, :, 1, 1], rotations[:, :, 1, 2] = a*s, a*c, -b
        rotations[:, :, 2, 0], rotations[:, :, 2, 1], rotations[:, :, 2, 2] = b*s, b*c, a
        frame = initial
        points = np.empty((len(q), q.shape[1]+2, 3))
        points[:, 0], points[:, 1] = left['C'], first
        for k, distance in enumerate(length):
            frame = frame @ rotations[:, k]
            points[:, k+2] = points[:, k+1] + distance * frame[:, :, 0]
        return points
    return build


def _close(build, target, seq, seeds, stem=None):
    """Batched damped least squares with analytical endpoint Jacobians."""
    q = seeds.copy()
    points = build(q)
    width = 2 if stem is None else 3
    if stem is not None:
        target = np.concatenate((stem[:, None, :], np.broadcast_to(target, (len(q), 2, 3))), axis=1)
    loss = np.sum((points[:, -width:] - target)**2, axis=(1, 2))
    damping = np.full(len(q), .15)
    weights = np.array([x for res in seq for x in (.028, 0 if res == 'PRO' else 1., 1.)] + [.028])
    if stem is not None:
        weights[:6] *= .18
        weights[-7:] *= .14
    for _ in range(56):
        idx = np.flatnonzero((loss > .00008) & (damping < 2000.))
        if not len(idx):
            break
        part = points[idx]
        end, axis = part[:, -width:], part[:, 1:-1]
        direction = _unit(axis - part[:, :-2])
        # d(endpoint)/d(torsion) is axis cross (endpoint - pivot).
        jac = np.cross(direction[:, :, None, :], end[:, None, :, :] - axis[:, :, None, :])
        jac = jac.reshape(len(idx), -1, 3*width)
        weighted = jac * weights[None, :, None]
        normal = jac.swapaxes(1, 2) @ weighted + np.eye(3*width)*damping[idx, None, None]
        goal = target if stem is None else target[idx]
        mult = np.linalg.solve(normal, (goal-end).reshape(len(idx), 3*width, 1))
        delta = (weighted @ mult).squeeze(-1)
        step = .48/np.maximum(.48, np.max(np.abs(delta), axis=1))
        trial = q[idx] + delta * step[:, None]
        trial[:, ::3] = np.clip(trial[:, ::3], -8*RAD, 8*RAD)
        proposed = build(trial)
        error = np.sum((proposed[:, -width:] - goal)**2, axis=(1, 2))
        better = error < loss[idx]
        accept = idx[better]
        points[accept], q[accept], loss[accept] = proposed[better], trial[better], error[better]
        damping[accept] = np.maximum(.0005, damping[accept]*.55)
        damping[idx[~better]] *= 4
    if stem is not None:
        loss = np.sum((points[:, -2:] - target[:, -2:])**2, axis=(1, 2))
    keep = loss <= 2 * .04**2
    return points[keep], q[keep], np.sqrt(loss[keep]/2)


def _seeds(rng, count, seq):
    # Sample common extended and turn basins, with glycine-specific left-handed
    # states. Keep proline phi fixed. Include runs and alternating beta turns.
    n = len(seq)
    q = np.zeros((count, 3*n+1))
    pair = q[:, :-1].reshape(count, n, 3)[:, :, 1:]
    for i, aa in enumerate(seq):
        probs = ([.08, .13, .11, .09, .09, .25, .20, .05] if aa == 'GLY' else
                 [.17, .24, .23, .14, .12, .04, .01, .05])
        pair[:, i] = BASINS[rng.choice(len(BASINS), size=count, p=probs)]
    pair[:4] = BASINS[[0, 1, 2, 3]][:min(count, 4), None, :]
    for i in range(4, count, 3):
        j = rng.integers(0, n-1)
        pair[i, j:j+2] = BASINS[[0, 4] if i % 2 else [2, 6]]
    pair += rng.normal(0., [13*RAD, 16*RAD], size=pair.shape)
    for i, aa in enumerate(seq):
        if aa == 'PRO':
            pair[:, i, 0] = -65*RAD
    return q


def _backbones(points, q, seq):
    n = len(seq)
    # The final reconstructed N and CA are used only to measure closure.
    main = points[:, 1:-2].reshape(len(q), n, 3, 3)
    origin = main[:, :, 2]
    frame = _basis(main[:, :, 0], main[:, :, 1], origin)
    psi = q[:, 2::3] + math.pi
    oxy = origin + 1.231*(-math.cos(120.8*RAD)*frame[..., 0] +
                         math.sin(120.8*RAD)*(np.cos(psi)[..., None]*frame[..., 1] +
                                              np.sin(psi)[..., None]*frame[..., 2]))
    return np.concatenate((main, oxy[:, :, None, :]), axis=2)


def _prior(q, seq):
    pairs = q[:, :-1].reshape(len(q), len(seq), 3)[:, :, 1:]
    diff = pairs[:, :, None, :] - BASINS
    distance = np.sum((np.arctan2(np.sin(diff), np.cos(diff)) / (.42, .49))**2, axis=-1)
    for i, aa in enumerate(seq):
        if aa != 'GLY':
            distance[:, i, 5:7] += 5.
    return np.min(distance, axis=2).sum(axis=1) + np.sum((q[:, ::3]/(.105))**2, axis=1)


def _anchor_carbon(right, phi):
    """Reverse the peptide geometry at the right fixed N, CA and C."""
    x, y, z = _basis(right['C'], right['CA'], right['N']).T
    return right['N'] + 1.329*(-math.cos(121.7*RAD)*x + math.sin(121.7*RAD)*(
        np.cos(phi)[..., None]*y + np.sin(phi)[..., None]*z))


def _guided_seeds(rng, count, seq, kink):
    """Seed possible beta-hairpin stems, with a mobile nonperiodic tip."""
    n = len(seq)
    q = _seeds(rng, count, seq)
    pairs = q[:, :-1].reshape(count, n, 3)[:, :, 1:]
    for i, pair in enumerate(pairs):
        # Variable arm lengths let the turn shift along the mobile sequence.
        depth = max(2, (n-2)//2)
        left, right = rng.integers(2, depth+1, size=2)
        for k in [*range(left), *range(n-right, n)]:
            pair[k] = BASINS[rng.choice([1, 2], p=[.7, .3])] + rng.normal(0, (.22, .25))
        if n >= 8 and i % 2 == 0:
            tip = rng.integers(2, n-3)
            pair[tip:tip+2] = BASINS[[[0, 4], [2, 6], [5, 6]][i % 3]] + rng.normal(0, .15, (2, 2))
        if kink and i % 5:
            # Sample a bend before the terminal strand. Preserve alternatives.
            pair[-2] = np.array([-88., -28.])*RAD + rng.normal(0, (.22, .23))
            pair[-1] = BASINS[1] + rng.normal(0, (.20, .21))
            if i % 3:
                pair[-3] = BASINS[rng.choice([1, 3, 4])] + rng.normal(0, .21, 2)
    for i, res in enumerate(seq):
        if res == 'PRO':
            pairs[:, i, 0] = -65*RAD
    return q


def _stem_penalty(main, right, kink):
    # A mild preference for strand entry. The final C covalently attached to
    # the fixed N is inferred from the flanking plane, never the held-out loop.
    error = main[-1, 2] - _anchor_carbon(right, -115*RAD)
    penalty = min(10., 8.*float(error @ error))
    if kink:
        # Soft C-alpha pseudo-angle and dihedral preferences from Weitzner
        # et al. (PMCID PMC4318709). Truncate for extended conformations.
        a, b, c = main[-3:, 1]
        axis = _unit(c-b)
        u, v = _unit(np.cross(axis, a-b)), _unit(np.cross(axis, right['CA']-c))
        tau = np.arccos(np.clip(_unit(a-b) @ axis, -1, 1))
        alpha = np.arctan2(np.cross(u, v) @ axis, u @ v)
        diff = alpha-39*RAD
        penalty += min(16., ((tau-101*RAD)/(.20))**2 +
                       (math.atan2(math.sin(diff), math.cos(diff))/.43)**2)
        # The tryptophan indole can donate to the loop's backbone carbonyl.
        penalty += min(8., 2.*(np.linalg.norm(right['NE1']-main[-3, 3])-2.95)**2)
    return float(penalty)


# Rounded empirical stem and reach priors, derived from the nine 0.15
# development H3 loops. Coordinates are in a frame attached to the two
# fixed C-alpha atoms and the left carbonyl, not in the parent PDB frame.
_LONG_BASINS = np.array([[-149., 142.], [-90., 139.], [-104., 135.],
                         [-101., 99.], [-93., -23.], [-130., 132.]]) * RAD


def _long_frame(left, right):
    across = _unit(right['CA'] - left['CA'])
    normal = _unit(np.cross(across, left['C'] - left['CA']))
    return np.stack([across, np.cross(normal, across), normal])


def _long_starts(rng, q, seq, build, left, right, carbon):
    """Steer a batch of trans-peptide starts towards sampled hairpin traces.

    Keep both stems close to likely H3 basins. The apex is sampled, not
    fixed, and can bend in either direction. Leave some guided and ordinary
    starts to model extended or atypical stems. Final closure and packing
    remain mandatory for every start.
    """
    n, count = len(seq), len(q)
    pairs = q[:, :-1].reshape(count, n, 3)[:, :, 1:]
    pairs[:, [0, 1, 2, -3, -2, -1]] = _LONG_BASINS + rng.normal(
        0., np.array([6., 9., 23., 15., 9., 10.])[:, None]*RAD, (count, 6, 2))
    pairs[:, np.asarray(seq) == 'PRO', 0] = -65*RAD
    # Three tip targets span the outward and returning arms. Shared
    # lateral offsets permit an off-axis loop while keeping it compact.
    mid = n//2
    indices = np.array([2, mid-2, mid, min(mid+2, n-5), n-4, n-2])*3 + 2
    reach = min(21., n*1.2)
    target = np.broadcast_to(np.array([
        [4., 9., 1.], [4., reach-3., 3.], [6., reach, 1.],
        [8., reach-3., -1.], [7., 10., -3.], [9., 6., -.5]
    ]), (count, 6, 3)).copy()
    target[:, 1:4] += rng.normal(0., (3., 2., 3.), (count, 1, 3))
    target[:, 1:4] += rng.normal(0., 1.2, (count, 3, 3))
    target = left['CA'] + target @ _long_frame(left, right)
    end = np.broadcast_to(np.stack((right['N'], right['CA'])), (count, 2, 3))
    target = np.concatenate([target, carbon[:, None], end], axis=1)
    indices = np.r_[indices, 3*n, 3*n+1, 3*n+2]
    # Damped updates along torsional degrees of freedom. During this
    # stage tip errors matter less than the two stem and endpoint errors.
    precision = np.array([1.2, .38, .48, .38, .86, 1.2, 2., 3., 3.])
    var = np.broadcast_to([.025, 1., 1.], (n, 3)).copy()
    var[[0, 1, -2, -1], 1:] *= .055
    var[[2, -3], 1:] *= .24
    var[np.asarray(seq) == 'PRO', 1] = 0.
    var = np.r_[var.ravel(), .025]
    affects = indices[None, :] >= np.arange(len(var))[:, None]+2
    weights = (precision*affects)[None, :, :, None]
    damping = 2.*np.eye(target.shape[1]*3)
    for _ in range(12):
        points = build(q)
        goal = points[:, indices]
        pivot = points[:, 1:-1]
        axis = _unit(pivot - points[:, :-2])
        jac = np.cross(axis[:, :, None], goal[:, None]-pivot[:, :, None])
        jac *= weights
        jac = jac.reshape(count, len(var), -1)
        weighted = jac * var[None, :, None]
        normal = jac.swapaxes(1, 2) @ weighted + damping
        rhs = ((target-goal)*precision[None, :, None]).reshape(count, -1, 1)
        step = (weighted @ np.linalg.solve(normal, rhs)).squeeze(-1)
        q += step * (.4/np.maximum(.4, np.max(np.abs(step), axis=1)))[:, None]
        q[:, ::3] = np.clip(q[:, ::3], -8*RAD, 8*RAD)


def _long_penalty(main, left, right):
    n = len(main)
    ca = (main[:, 1]-left['CA']) @ _long_frame(left, right).T
    # Soft, capped restraints avoid forcing the kink in every conformer.
    outer = ca[[1, 2, -4, -3, -2, -1]]
    target = np.array([[3.5, 5.7, 2.2], [4., 9., 1.], [7., 10., -3.],
                       [6.3, 6.7, -2.6], [9., 6., -.5], [8., 2.8, 1.4]])
    diff = (outer-target)/np.array([.65, 1.1, 2., 1.3, .8, .7])[:, None]
    middle = ca[n//2-2:n//2+3].mean(axis=0)
    apex = (middle-[6., min(19., n*1.12), 1.])/[3.7, 2.8, 3.7]
    return float(np.minimum(12., np.sum(diff*diff, axis=1)).sum() + 4.*np.minimum(20., apex @ apex))



def _local_template(res, template):
    # Express all side-chain atoms in an N/CA/C-based residue frame. Chi1
    # rotations preserve branching, terminal groups and the given distal chis.
    names = list(MAIN) + sorted(SIDE[res])
    frame = _basis(template['N'], template['CA'], template['C'])
    local = (np.array([template[x] for x in names])-template['CA']) @ frame
    if not np.isfinite(local).all() or np.max(np.abs(local)) > 10:
        raise ValueError('Invalid local heavy-atom template.')
    variants = [local]
    if res not in ('GLY', 'ALA', 'PRO'):
        axis = _unit(local[names.index('CB')])
        side = local[4:]
        for sign in (-1, 1):
            turn = local.copy()
            turn[4:] = (-.5*side + sign*math.sqrt(.75)*np.cross(axis, side) +
                        1.5*(side @ axis)[:, None]*axis)
            variants.append(turn)
    return np.array(names), np.stack(variants)


def _map(template, backbone):
    names, variants = template
    points = variants @ _basis(*backbone[:3]).T + backbone[1]
    points[:, :4] = backbone
    return names, points


def _near_bond(prev, nex):
    # Number of bonds from C(i) / N(i+1) in an ordinary peptide. Exclude a
    # cross-link pair when the shortest path is one, two or three bonds.
    c = np.select([prev == 'C', (prev == 'CA') | (prev == 'O'),
                   (prev == 'N') | (prev == 'CB')], [0, 1, 2], 3)
    pro = set(nex) == set(MAIN) | SIDE['PRO']
    n = np.select([nex == 'N', (nex == 'CA') | (pro & (nex == 'CD')),
                   (nex == 'C') | (nex == 'CB') | (pro & (nex == 'CG'))], [0, 1, 2], 3)
    return c[:, None]+n <= 2


def _terms(a, b, exclude=None):
    # Shape is (choices at i, choices at j, atoms i, atoms j).
    delta = a[:, None, :, None] - b[None, :, None, :]
    dist2 = np.einsum('...i,...i->...', delta, delta)
    if exclude is not None:
        dist2[:, :, exclude] = np.inf
    d = np.sqrt(dist2)
    close = np.count_nonzero(d < 2., axis=(2, 3))
    overlaps = np.sum(np.maximum(2.85-d, 0.)**2, axis=(2, 3))
    return 18.*overlaps + 80.*close, close


def _pack(main, templates, static):
    """Jointly choose side chains using unary and pairwise steric costs."""
    coords, fixed_names, owner = static
    variable = [_map(t, b) for t, b in zip(templates, main)]
    state = np.empty((1, 0), dtype=int)
    cost, clashes = np.zeros(1), np.zeros(1, dtype=int)
    # Keep the lowest-cost partial assignments. Exhaustive up to six
    # rotatable residues, then beam-prune at 729 complete prefixes.
    for i, (names, options) in enumerate(variable):
        count = len(options)
        radius = np.linalg.norm(options[0]-main[i, 1], axis=1).max() + 2.86
        delta = coords-main[i, 1]
        near = np.einsum('ij,ij->i', delta, delta) < radius*radius
        exclude = None
        if i == 0:
            exclude = _near_bond(fixed_names[near], names).T & (owner[near] == -1)
        if i == len(main)-1:
            exclude = _near_bond(names, fixed_names[near]) & (owner[near] == len(main))
        e, c = _terms(options, coords[near][None, :, :], exclude)
        combined, counts = cost[:, None]+e.T, clashes[:, None]+c.T
        for j, (prev_names, prev) in enumerate(variable[:i]):
            skip = _near_bond(prev_names, names) if i == j+1 else None
            e, c = _terms(prev, options, skip)
            combined += e[state[:, j]]
            counts += c[state[:, j]]
        best = np.argsort(combined.ravel(), kind='stable')[:729]
        cost, clashes = combined.ravel()[best], counts.ravel()[best]
        state = np.column_stack((state[best//count], best % count))
    sites = [{name: xyz.tolist() for name, xyz in zip(names.tolist(), options[k])}
             for (names, options), k in zip(variable, state[0])]
    return float(cost[0]), int(clashes[0]), sites, state[0]


def _refine(q, packed, templates, seq, static, build, target):
    """Relieve soft overlaps by restrained torsional Gauss-Newton steps.

    Differentiate only the active contacts. Keep the packed side-chain
    assignment fixed during this step, then solve closure again and repack.
    """
    local = [t[1][i] for t, i in zip(templates, packed)]
    count = np.array([len(t) for t in local])
    sites = np.repeat(np.arange(len(seq)), count)
    names = np.concatenate([t[0] for t in templates])
    # O follows psi. Side chains follow phi in this local residue frame.
    moving = ((3*sites + 1 + (names == 'O'))[:, None] >= np.arange(len(q)))
    mask = sites[:, None] < sites
    for i in range(len(seq)-1):
        pair = np.ix_(sites == i, sites == i+1)
        mask[pair] = ~_near_bond(templates[i][0], templates[i+1][0])
    ii, jj = np.nonzero(mask)
    coords, fixed, owner = static
    first = _backbones(build(q[None]), q[None], seq)[0]
    choices = np.zeros(len(coords), dtype=bool)
    for ca in first[:, 1]:
        diff = coords-ca
        choices |= np.einsum('ij,ij->i', diff, diff) < 11.**2
    reference = coords[choices]
    allowed = np.ones((len(names), len(reference)), dtype=bool)
    for k, pin in [(0, -1), (len(seq)-1, len(seq))]:
        end = owner[choices] == pin
        labels = fixed[choices][end]
        ids = np.ix_(sites == k, end)
        if k == 0:
            allowed[ids] = ~_near_bond(labels, templates[k][0]).T
        else:
            allowed[ids] = ~_near_bond(templates[k][0], labels)
    # Keep proline constrained and trans peptide bonds close to planar.
    movable = np.ones(len(q), dtype=bool)
    movable[1::3] = np.asarray(seq) != 'PRO'
    scale = np.array([.105, .42, .49]*len(seq)+[.105])
    q = q.copy()
    for _ in range(10):
        chain = build(q[None])[0]
        bb = _backbones(chain[None], q[None], seq)[0]
        frames = _basis(bb[:, 0], bb[:, 1], bb[:, 2])
        xyz = np.concatenate(local)
        xyz = np.einsum('ijk,ik->ij', frames[sites], xyz) + bb[sites, 1]
        xyz[np.isin(names, MAIN)] = bb.reshape(-1, 3)
        diff = xyz[:, None] - reference
        close = np.einsum('ijk,ijk->ij', diff, diff) < 2.85**2
        a, b = np.nonzero(close & allowed)
        other = xyz[ii]-xyz[jj]
        overlap = np.einsum('ij,ij->i', other, other) < 2.85**2
        v = np.concatenate((diff[a, b], other[overlap]))
        length = np.maximum(np.linalg.norm(v, axis=1), 1e-6)
        p = np.concatenate((a, ii[overlap]))
        pivot = chain[1:-1]
        axis = _unit(pivot-chain[:-2])
        jac = np.cross(axis, xyz[p, None, :]-pivot) * moving[p, :, None]
        if np.any(overlap):
            z = jj[overlap]
            jac[len(a):] -= np.cross(axis, xyz[z, None, :]-pivot) * moving[z, :, None]
        jac = np.einsum('ijk,ik->ij', jac, v/length[:, None])
        # Project torsions towards a nearby populated Ramachandran basin.
        target_angles = np.zeros_like(q)
        pairs = q[:-1].reshape(-1, 3)[:, 1:]
        d = pairs[:, None]-BASINS
        angle_penalty = np.sum((np.arctan2(np.sin(d), np.cos(d)) / (.42, .49))**2, axis=-1)
        angle_penalty[np.asarray(seq) != 'GLY', 5:7] += 5
        target_angles[:-1].reshape(-1, 3)[:, 1:] = BASINS[angle_penalty.argmin(axis=1)]
        torsion = target_angles-q
        endpoint = np.cross(axis, chain[-2:, None]-pivot).transpose(0, 2, 1).reshape(6, -1)
        matrix = np.concatenate((120*endpoint, math.sqrt(18.)*jac, np.diag(1/scale)))[:, movable]
        residual = np.concatenate((120*(target-chain[-2:]).ravel(), math.sqrt(18.)*(2.85-length),
                                   np.arctan2(np.sin(torsion), np.cos(torsion))/scale))
        delta = np.linalg.solve(matrix.T @ matrix + 20*np.eye(matrix.shape[1]), matrix.T @ residual)
        maximum = np.max(np.abs(delta))
        if maximum < 1e-5:
            break
        q[movable] += delta * min(.74, .14/maximum)
        q[::3] = np.clip(q[::3], -8*RAD, 8*RAD)
    return _close(build, target, seq, q[None])



def predict(raw, settings, progress=None):
    """Produce ranked, diverse predictions in the fixed parent frame."""
    left, right, seq, templates, static = _inputs(raw, settings)
    count, keep, seed = (settings[k] for k in ('attempts', 'keep', 'seed'))
    if (any(type(i) is not int for i in (count, keep, seed)) or not 16 <= count <= 4096
            or not 1 <= keep <= min(count, 20) or not 0 <= seed < 2**31):
        raise ValueError('Invalid prediction budget or random seed.')
    target = np.array([right['N'], right['CA']])
    build = _kinematics(left, right, len(seq))
    rng = np.random.default_rng(seed)
    modern = settings.get('method') in (MULTI_METHOD, LONG_METHOD)
    guided = modern and len(seq) >= 7 and np.linalg.norm(left['CA']-right['CA']) < 9.
    kink = guided and 'SG' in left and 'NE1' in right and 'CH2' in right
    long_loop = (kink and settings.get('method') == LONG_METHOD and len(seq) >= 12
                 and 4.5 <= np.linalg.norm(left['CA']-right['CA']) <= 7.5
                 and np.linalg.norm(np.cross(right['CA']-left['CA'], left['C']-left['CA'])) > 1e-5)
    seeds = _seeds(rng, count, seq)
    num = 0
    if guided:
        num = count * (4 if kink else 3) // 5
        seeds[:num] = _guided_seeds(rng, num, seq, kink)
        carbons = _anchor_carbon(right, rng.normal(-115*RAD, 13*RAD, num))
        if long_loop:
            # Keep the remaining guided and unguided starts unchanged.
            directed = count * 7 // 10
            for start in range(0, directed, 64):
                if progress:
                    progress(1+int(4*start/directed), 'Sampling long hairpin traces')
                batch = slice(start, min(directed, start+64))
                _long_starts(rng, seeds[batch], seq, build, left, right, carbons[batch])
    candidates = []
    for start in range(0, count, 64):
        offset, stop = start, min(start+64, count)
        while offset < stop:
            end = min(num, stop) if offset < num else stop
            stem = carbons[offset:end] if offset < num else None
            points, q, rms = _close(build, target, seq, seeds[offset:end], stem)
            if len(q):
                for frame, error, prior, angles in zip(_backbones(points, q, seq), rms, _prior(q, seq), q):
                    value = float(prior + 200*error**2)
                    if guided:
                        value += _stem_penalty(frame, right, kink)
                    if long_loop:
                        value += _long_penalty(frame, left, right)
                    candidates.append((value, float(error), frame, angles))
            offset = end
        if progress:
            progress(5+int(34*offset/count), 'Closing trans-peptide backbones')
    candidates.sort(key=lambda c: c[0])
    pool = []
    for j, (base, error, frame, angles) in enumerate(candidates):
        if progress and j % max(1, len(candidates)//50) == 0:
            progress(40+int(38*j/len(candidates)), 'Packing loop side chains')
        energy, clashes, mapped, packed = _pack(frame, templates, static)
        pool.append((base+energy, error, clashes, mapped, frame[:, 1], packed, angles))
    pool.sort(key=lambda entry:entry[0])
    refine = pool[:max(16, keep*3) if modern else max(8, keep*2)]
    for j, (_, _, _, _, _, packed, angles) in enumerate(refine):
        if progress:
            progress(78+int(18*j/len(refine)), 'Refining torsions and repacking')
        # A change in rotamer assignments can reveal new contacts. Allow a
        # second refinement after repacking only if a hard overlap remains.
        for _ in range(2 if modern else 1):
            points, improved, rms = _refine(angles, packed, templates, seq, static, build, target)
            if not len(improved):
                break
            frame = _backbones(points, improved, seq)[0]
            energy, clashes, mapped, packed = _pack(frame, templates, static)
            value = float(_prior(improved, seq)[0] + 200*rms[0]**2 + energy)
            if guided:
                value += _stem_penalty(frame, right, kink)
            if long_loop:
                value += _long_penalty(frame, left, right)
            pool.append((value, float(rms[0]), clashes, mapped, frame[:, 1], packed, improved[0]))
            if not clashes:
                break
            angles = improved[0]
    ranked = []
    min_rms = 1.2 if long_loop else .5
    for score, error, clashes, mapped, ca, _, _ in sorted(pool, key=lambda entry:entry[0]):
        neighbors = [i for i, (_, other, _) in enumerate(ranked)
                     if np.sum((other-ca)**2) < min_rms**2*len(seq)]
        if neighbors:
            continue
        sites = [dict(ri=s['ri'], positions=pos) for s, pos in zip(settings['sites'], mapped)]
        model = dict(score=score, closure=error, clashes=clashes, sites=sites)
        ranked.append((score, ca, model))
        if len(ranked) == keep:
            break
    if not ranked:
        raise ValueError('No loop closed within tolerance. Increase attempts or inspect the anchors.')
    return [entry[2] for entry in ranked]
