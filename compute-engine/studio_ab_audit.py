"""Replay the 0.28 Fab panel and compare a variable-domain geometric prior.

Inputs contain the unbound light (L), heavy (H) and mobile (Y) chains. Neither
path accepts bound structures, masks from the crystal, experimental distances,
or answer-derived alignments. Trial IDs count orientations, never optimizer steps.
"""
import math

BASELINE_COUNT = 64
TIP_COUNT = 512
KEEP = 5
REFINE = 16


def _mapping(matrix, offset):
    return dict(rotation=matrix.tolist(), translation=offset.tolist())


def _original_starts(fixed, mobile, seed):
    """Reconstruct unrefined transforms using the exact 0.28 global RNG stream."""
    import numpy as np
    from scipy.spatial import cKDTree
    from scipy.spatial.transform import Rotation
    rng = np.random.default_rng(seed)
    a, b = np.asarray(fixed.coordinates), np.asarray(mobile.coordinates)
    ac, bc = a.mean(0), b.mean(0)
    a, b = a-ac, b-bc
    for _ in range(BASELINE_COUNT):
        for _retry in range(16):
            normal = Rotation.random(random_state=rng).as_matrix()[:, 0]
            r = Rotation.random(random_state=rng).as_matrix()
            y = b @ r.T
            xaxis = np.cross(normal, np.eye(3)[np.argmin(np.abs(normal))])
            xaxis /= np.linalg.norm(xaxis)
            plane = np.stack((xaxis, np.cross(normal, xaxis)), axis=1)
            x2, y2 = cKDTree(a @ plane), cKDTree(y @ plane)
            pairs = x2.sparse_distance_matrix(y2, 3., output_type='ndarray')
            if not len(pairs):
                continue
            depth = np.einsum('ij,j->i', a[pairs['i']]-y[pairs['j']], normal)
            shift = float(np.max(depth+np.sqrt(np.maximum(0., 9.-pairs['v']**2))))
            if shift > 0:
                yield _mapping(r, (ac+normal*shift)-r @ bc)
                break
        else:
            raise ValueError('Global starting orientation unavailable.')


def _baseline(source, params, fixed, mobile):
    import studio_partner
    # Call the original worker unchanged. The extra reconstruction only
    # supplies pre-refinement geometry and detects any RNG drift.
    old = studio_partner.run(source['pdb'], params)
    for t, start in zip(old['trials'], _original_starts(fixed, mobile, params['seed']), strict=True):
        if not t['refined'] and any(start[k] != t[k] for k in start):
            raise ValueError('Original orientation stream differs from the 0.28 worker.')
        t['initial'] = start
    return dict(trials=old['trials'], picks=[p['representative'] for p in old['poses']],
                warnings=old['warnings'])


def _axes(group):
    """Construct a frame from the paired N-terminal domains only.

    Approximate sequence windows are an orientation prior specific to the
    frozen Fab inputs, not sequence numbering or an experimental CDR mask.
    """
    import numpy as np
    xyz = np.asarray(group.coordinates)
    tips, centers = [], []
    for chain in ('L', 'H'):
        ca = xyz[[k for k in group.ca if group.residues[k].startswith(chain+':')]]
        if len(ca) < 110:
            raise ValueError('Expected complete paired variable domains.')
        centers.append(ca[:110].mean(0))
        windows = ((24,34),(50,56),(89,97)) if chain=='L' else ((26,35),(50,65),(97,106))
        tips.extend(ca[i-1:j].mean(0) for i,j in windows)
    tip = np.mean(tips, axis=0)
    normal = tip - np.mean(centers, axis=0)
    side = np.cross(normal, centers[0]-centers[1])
    if np.linalg.norm(normal)<1e-6 or np.linalg.norm(side)<1e-6:
        raise ValueError('Unresolved Fab variable-domain axis.')
    normal /= np.linalg.norm(normal)
    side /= np.linalg.norm(side)
    frame = np.column_stack((side, np.cross(normal, side), normal))
    return tip, frame


def _starts(a, b, seed):
    """Scrambled Sobol points give Haar rotations and points on an 8 Å disk.

    Project each rotated mobile body onto an upper envelope of 3 Å spheres
    about fixed atoms. The grid sets the initial height only. Refinement and
    scoring use unsnapped 3D coordinates.
    """
    import numpy as np
    from scipy.spatial.transform import Rotation
    from scipy.stats import qmc
    from scipy.spatial import cKDTree
    h = .5
    margin = 10.
    extent = int(math.ceil((np.max(np.linalg.norm(b, axis=1))+margin)/h))
    if extent > 400:
        raise ValueError('Mobile domain too large for the frozen audit.')
    axis = np.arange(-extent, extent+1)*h
    plane = np.stack(np.meshgrid(axis,axis,indexing='ij'),axis=-1).reshape(-1,2)
    height = np.full(len(plane), -np.inf)
    # At each grid point keep the highest sphere intersection.
    # Chunking by fixed atoms caps scratch storage.
    grid = cKDTree(plane)
    for start in range(0,len(a),400):
        chunk = a[start:start+400]
        pairs = grid.sparse_distance_matrix(cKDTree(chunk[:,:2]), 3., output_type='ndarray')
        z = chunk[pairs['j'],2] + np.sqrt(np.maximum(0.,9.-pairs['v']**2))
        np.maximum.at(height,pairs['i'],z)
    height = height.reshape(len(axis),len(axis))
    u,v,w,d,t = qmc.Sobol(5,scramble=True,seed=seed).random_base2(9).T
    s1,s2 = np.sqrt(1-u),np.sqrt(u)
    quat = np.column_stack((s1*np.sin(math.tau*v),s1*np.cos(math.tau*v),
                            s2*np.sin(math.tau*w),s2*np.cos(math.tau*w)))
    offsets = np.column_stack((np.cos(math.tau*t),np.sin(math.tau*t))) * (8.*np.sqrt(d))[:,None]
    for r,xy in zip(Rotation.from_quat(quat).as_matrix(),offsets):
        placed = b @ r.T
        i,j = (np.rint((placed[:,:2]+xy)/h).astype(int)+extent).T
        z = np.max(height[i,j]-placed[:,2])
        if not np.isfinite(z):
            raise ValueError('No projected Fab surface for a trial.')
        yield r,np.array([xy[0],xy[1],z])


def _tip_search(fixed, mobile, seed, warnings):
    import numpy as np
    from scipy.optimize import minimize
    from scipy.spatial import cKDTree
    from scipy.spatial.transform import Rotation

    anchor, basis = _axes(fixed)
    a = (np.asarray(fixed.coordinates)-anchor) @ basis
    original = np.asarray(mobile.coordinates)
    origin = original.mean(0)
    b = original-origin
    ca = b[mobile.ca]
    radius = float(np.sqrt(np.mean(np.sum(b*b,axis=1))))
    tree = cKDTree(a)
    high = a[:,2].max()+6.
    fi,mi = np.asarray(fixed.elements), np.asarray(mobile.elements)
    # The prior limits favorable contacts away from the variable tip.
    # All fixed heavy atoms still participate in overlap penalties.
    prior = np.exp(-.5*np.sum(a*a,axis=1)/12.**2)
    shell = np.asarray([[3.9,3.6,3.6,3.9],[3.6,3.3,2.95,3.6],
                        [3.6,2.95,3.25,3.5],[3.9,3.6,3.5,3.9]])
    weight = np.asarray([[1.,.62,.62,.85],[.62,.65,1.4,.62],
                         [.62,1.4,.6,.62],[.85,.62,.62,.8]])

    def evaluate(r,c,gradient=False):
        arm = b @ r.T
        points = arm+c
        # Atoms beyond the highest possible interaction cannot contribute.
        active = np.nonzero(points[:,2]<=high)[0]
        data = tree.sparse_distance_matrix(cKDTree(points[active]),6.,output_type='ndarray')
        i,j,d = data['i'],active[data['j']],data['v']
        delta = d-shell[fi[i],mi[j]]
        attraction = weight[fi[i],mi[j]]*prior[i]*np.exp(-.5*(delta/.8)**2)
        t = np.maximum(0.,d-5.)
        smooth = 1.-t*t*(3.-2.*t)
        overlap = np.maximum(0.,-.35-delta)
        score = float((attraction*smooth-9.*overlap**2).sum())
        if not gradient:
            return score
        slope = attraction*(-delta/.8**2*smooth-6.*t*(1.-t))+18.*overlap
        forces = (points[j]-a[i])*(slope/np.maximum(d,1.e-10))[:,None]
        return score,np.cross(arm[j],forces).sum(0),forces.sum(0)

    def refine(trial):
        score0,r0,c0 = trial
        def objective(x):
            phi = x[:3]/radius
            r = Rotation.from_rotvec(phi).as_matrix() @ r0
            score,torque,force = evaluate(r,c0+x[3:],True)
            theta = np.linalg.norm(phi)
            if theta>1.e-6:
                k = np.cross(phi,torque)
                torque = (torque-(1.-math.cos(theta))/theta**2*k
                          +(theta-math.sin(theta))/theta**3*np.cross(phi,k))
            return -score,-np.concatenate((torque/radius,force))
        fit = minimize(objective,np.zeros(6),method='L-BFGS-B',jac=True,
                       bounds=[(-.5*radius,.5*radius)]*3+[(-6.,6.)]*3,
                       options={'maxiter':35,'maxfun':60,'ftol':1.e-8})
        if not np.isfinite(fit.x).all():
            return trial
        r = Rotation.from_rotvec(fit.x[:3]/radius).as_matrix() @ r0
        c = c0+fit.x[3:]
        score = evaluate(r,c)
        return (score,r,c) if score>score0 else trial

    def select(rows,count):
        picks,xyz = [],[]
        for i in sorted(range(len(rows)),key=lambda j:-rows[j][0]):
            score,r,c = rows[i]
            if score <= 0:
                break
            coords = ca @ r.T+c
            if any(np.sum((coords-old)**2) < 4.*len(ca) for old in xyz):
                continue
            if not np.isfinite(tree.query(b @ r.T+c,distance_upper_bound=5.+1.e-9)[0]).any():
                continue
            picks.append(i)
            xyz.append(coords)
            if len(picks)==count:
                break
        return picks

    def transform(row):
        _,r,c = row
        matrix = basis @ r
        return _mapping(matrix,anchor+basis@c-matrix@origin)

    starts = [(evaluate(r,c),r,c) for r,c in _starts(a,b,seed)]
    endpoints = list(starts)
    selected = select(starts,REFINE)
    for i in selected:
        endpoints[i] = refine(starts[i])
    picks = [i+1 for i in select(endpoints,KEEP)]
    if not picks:
        raise ValueError('No nonempty contact placement in the variable-domain audit.')
    trials = [dict(id=k+1,score=row[0],refined=k in selected,initial=transform(starts[k]),**transform(row))
              for k,row in enumerate(endpoints)]
    return dict(trials=trials,picks=picks,warnings=warnings+[
        'Variable tip inferred from unbound sequence windows. No epitope or bound pose supplied.',
        'Search budget and geometric score differ from the original. Scores are not comparable across methods.'])


def search(source,seed,enhanced=False):
    """Return every trial before and after refinement in the original input frame."""
    import studio_partner
    if set(source)!={'pdb'} or type(enhanced) is not bool:
        raise ValueError('Use only the frozen unbound Fab and partner coordinates.')
    params = dict(kind='antibody',mode='global',fixed=['L','H'],mobile=['Y'],
                  seed=seed,samples=BASELINE_COUNT,modes=KEEP)
    fixed,mobile,warnings = studio_partner._prepare(params,source['pdb'])
    if enhanced:
        return _tip_search(fixed,mobile,seed,warnings)
    return _baseline(source,params,fixed,mobile)
