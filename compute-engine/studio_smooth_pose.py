"""Conformer-local geometric search. Larger values indicate packing preference.

The scoring function is a heuristic in arbitrary units. Reference coordinates,
solvent, ligand strain and metal coordination are not inputs to this search.
"""
from collections import Counter
from math import cos, sin
import numpy as np
from scipy.optimize import minimize
from scipy.spatial import cKDTree
from scipy.spatial.distance import cdist
from scipy.spatial.transform import Rotation
from scipy.stats import qmc

from studio_ligand_audit import geometry
from studio_flex_rank import _roles


METHOD = 'smooth-contact-v1'
BOUNDS = np.array([.65]*3 + [2.0]*3)
CUTOFF = 5.75
TOLERANCE = 1.e-3


def _starts(seed, body, center):
    # Reproduce 0.29's ordering, orientations and 10 Å cube exactly.
    u = qmc.Sobol(6, scramble=True, seed=seed).random_base2(12)
    r, s = np.sqrt(1-u[:,0]), np.sqrt(u[:,0])
    t, v = u[:,1]*2*np.pi, u[:,2]*2*np.pi
    rot = Rotation.from_quat(np.stack([r*np.sin(t), r*np.cos(t),
                                       s*np.sin(v), s*np.cos(v)], axis=1)).as_matrix()
    return body @ rot.transpose(0,2,1), center + (u[:,3:]*2-1)*5


class _Contacts:
    """Finite-support pair functions with a continuous first derivative.

    Include *every* pair inside a common cutoff. A change in the order of
    nearest neighbors therefore cannot change the sum or its derivative.
    """
    def __init__(self, source, xyz, center, ideal, atoms, elements):
        self.n = len(ideal)
        radius = np.linalg.norm(ideal-ideal.mean(0),axis=1).max()
        reach = radius + np.sqrt(3)*7 + CUTOFF
        local = np.linalg.norm(xyz-center,axis=1)<=reach
        self.receptor = xyz[local]
        if not self.receptor.size:
            raise ValueError('No receptor atoms near pocket.')
        self.tree = cKDTree(self.receptor)
        ld, la, rd, ra, _ = _roles(source['pdb'].splitlines(),ideal,atoms,elements)
        matched = (ld[:,None]&ra[local]) | (la[:,None]&rd[local])
        polar = np.isin(elements,['N','O'])[:,None].astype(int)+np.isin(atoms[local],['N','O'])
        kind = np.where(matched,3,polar)
        # Heavy atom proxies for interactions between exposed terminal
        # nitrogens and carboxylate residues or oxygens and basic residues.
        # No protonation assignment is made from geometry alone.
        lines = np.array([s[12:20] for s in source['pdb'].splitlines()])[local]
        acid = np.array([x[5:] in ('ASP','GLU') and x[:4].strip().startswith(('OD','OE')) for x in lines])
        basic = np.array([x[:4].strip() in ('NH1','NH2','NZ') for x in lines])
        degree = (cdist(ideal,ideal)<1.88).sum(axis=1)-1
        kind[((elements=='N')&ld&(degree==1))[:,None]&acid] = 4
        kind[((elements=='O')&la&(degree==1))[:,None]&basic] = 5
        # Optimum distance, inverse width, amplitude and clash radius.
        # Even at the broadest width, the attraction ends within CUTOFF.
        self.params = np.array([[3.94,1/1.72,.32,3.30],
                                [3.70,1/1.48,.15,3.05],
                                [3.48,1/1.31,.12,2.85],
                                [2.94,1/1.05,1.50,2.65],
                                [2.94,1/1.35,3.50,2.65],
                                [2.94,1/1.18,1.80,2.65]])[kind]

    def evaluate(self, points, gradient=False):
        xyz = points.reshape(-1,3)
        if gradient:
            dist2 = cdist(xyz,self.receptor,'sqeuclidean')
            pair = np.flatnonzero(dist2<CUTOFF*CUTOFF)
            atom, other = np.divmod(pair,len(self.receptor))
            d = np.sqrt(dist2.ravel()[pair]+1e-12)
        else:
            pairs = cKDTree(xyz).sparse_distance_matrix(self.tree,CUTOFF,output_type='coo_matrix')
            atom, other = pairs.row, pairs.col
            d = np.sqrt(pairs.data**2+1e-12)
        target, inv, amplitude, onset = self.params[atom%self.n,other].T
        delta = (d-target)*inv
        h = np.maximum(1-delta*delta,0)
        overlap = np.minimum(d-onset,0)
        reward = amplitude*h*h*h
        density = np.bincount(atom,weights=reward,minlength=len(xyz))
        factor = np.exp(-density/6)
        score = np.bincount(atom,weights=-7*overlap*overlap,minlength=len(xyz))+6*(1-factor)
        if not gradient:
            return score.reshape(-1,self.n).sum(axis=1)
        deriv = -6*factor[atom]*amplitude*delta*inv*h*h-14*overlap
        forces = (xyz[atom]-self.receptor[other])*(deriv/d)[:,None]
        grad = np.array([np.bincount(atom,weights=w,minlength=self.n) for w in forces.T]).T
        return score.sum(),grad


def _objective(x, arm, center, field):
    phi = x[:3]
    rotated = arm @ Rotation.from_rotvec(phi).as_matrix().T
    value, grad = field.evaluate(rotated+x[3:]+center,True)
    cross = rotated.T @ grad
    torque = np.array([cross[1,2]-cross[2,1],cross[2,0]-cross[0,2],cross[0,1]-cross[1,0]])
    a = np.linalg.norm(phi)
    # Transposed left Jacobian of the rotation exponential, including
    # its limiting series at the origin.
    i,j,k = phi
    u,w,z = torque
    v = np.array([j*z-k*w,k*u-i*z,i*w-j*u])
    b,c = ((1-cos(a))/a**2,(a-sin(a))/a**3) if a>1e-4 else (.5,1/6)
    torque = torque-b*v+c*(phi*phi.dot(torque)-a*a*torque)
    return -value,-np.concatenate([torque,grad.sum(0)])


def _diverse(points, scores, threshold, count):
    chosen = []
    for i in np.argsort(-scores,kind='stable').tolist():
        if all(((points[i]-points[k])**2).sum()>points.shape[1]*threshold**2 for k in chosen):
            chosen.append(i)
            if len(chosen)==count:
                break
    return chosen


def _refine(arm,center,field,initial):
    fit = minimize(_objective,np.zeros(6),args=(arm,center,field),jac=True,method='L-BFGS-B',
                   bounds=list(zip(-BOUNDS,BOUNDS)),
                   options=dict(maxiter=120,maxls=40,ftol=1e-15,gtol=1e-5))
    if not fit.success:
        return 'iteration limit' if fit.status==1 else 'solver stopped'
    x = fit.x
    if not np.isfinite(x).all() or np.any(abs(x)>BOUNDS+1e-9):
        return 'invalid step'
    value,grad = _objective(x,arm,center,field)
    # Project the gradient onto feasible directions at active bounds.
    projected = x-np.clip(x-grad,-BOUNDS,BOUNDS)
    residual = float(np.max(abs(projected)))
    if not np.isfinite(value+residual) or residual>TOLERANCE:
        return 'gradient check'
    if -value<initial:
        return 'score decreased'
    return -value,arm @ Rotation.from_rotvec(x[:3]).as_matrix().T + x[3:] + center,residual


def search(source,seed):
    """One rigid conformer, ordered by sorted ligand heavy atom names."""
    xyz,center,ideal,atoms,elements = geometry(source)
    field = _Contacts(source,xyz,center,ideal,atoms,elements)
    arms,origins = _starts(seed,ideal-ideal.mean(0),center)
    points = arms+origins[:,None,:]
    scores = np.concatenate([field.evaluate(batch) for batch in np.array_split(points,64)])
    selected = _diverse(points,scores,1.5,32)
    reasons,converged = Counter(),{}
    for i in selected:
        result = _refine(arms[i],origins[i],field,scores[i])
        if isinstance(result,str):
            reasons[result] += 1
        else:
            scores[i],points[i],converged[i] = result
    poses = [dict(id=i+1, xyz=points[i].tolist(), score=float(scores[i]),
                  converged=(i in converged) if i in selected else None)
             for i in _diverse(points,scores,2.,10)]
    return dict(poses=poses,attempted=len(selected),converged=len(converged),
                reasons=dict(reasons),maxResidual=max(converged.values(),default=None))
