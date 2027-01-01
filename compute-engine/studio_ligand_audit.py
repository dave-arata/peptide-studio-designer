"""Fixed, receptor-only sampling for the ligand diagnostic. Distances in Å."""
import math


def geometry(source):
    import numpy as np
    records=source['pdb'].splitlines()
    xyz=np.array([[float(l[i:i+8]) for i in (30,38,46)] for l in records])
    anchors=[i for i,l in enumerate(records) if l[12:16].strip()=='CA' and int(l[22:26]) in source['anchors']]
    names=sorted(source['ligand'])
    ideal=np.array([source['ligand'][k] for k in names])
    elements=[k[0] for k in names]
    if (len(anchors)!=len(source['anchors']) or len(anchors)<3 or not 5<=len(names)<=64 or
            set(elements)-set('CNOS') or not np.isfinite(ideal).all() or not np.isfinite(xyz).all()):
        raise ValueError('Invalid coordinates, atom types or pocket landmarks.')
    gaps=np.linalg.norm(ideal[:,None]-ideal[None,:],axis=2)+100*np.eye(len(ideal))
    if gaps.min()<.8 or gaps.min(axis=1).max()>2.1:
        raise ValueError('Check ideal ligand heavy-atom spacing.')
    return xyz,xyz[anchors].mean(0),ideal,np.array([l[76:78].strip() for l in records]),np.array(elements)


def sample(source,seed,enhanced=False):
    import numpy as np
    from scipy.spatial import cKDTree
    from scipy.spatial.transform import Rotation
    xyz,center,ideal,atoms,elements=geometry(source)
    n=4096 if enhanced else 512
    tree=cKDTree(xyz)
    origin=ideal.mean(0)
    body=ideal-origin
    if enhanced:
        from scipy.stats import qmc
        u=qmc.Sobol(6,scramble=True,seed=seed).random_base2(12)
        r,s=np.sqrt(1-u[:,0]),np.sqrt(u[:,0])
        t,v=u[:,1]*2*np.pi,u[:,2]*2*np.pi
        rotations=Rotation.from_quat(np.stack([r*np.sin(t),r*np.cos(t),s*np.sin(v),s*np.cos(v)],axis=1)).as_matrix()
        centers=center+(u[:,3:]*2-1)*5
    else:
        rng=np.random.default_rng(seed)
        rotations=Rotation.random(n,random_state=rng).as_matrix()
        centers=center+rng.uniform(-5.,5.,(n,3))
    offsets=centers-rotations@origin
    moved=ideal@rotations.transpose(0,2,1)+offsets[:,None,:]
    initial=rotations.copy(),offsets.copy()
    refined=set()
    warnings=[]
    if not enhanced:
        distances=tree.query(moved)[0]
        scores=(np.exp(-((distances-3.6)/0.8)**2)-4*np.maximum(0,2.8-distances)**2).sum(axis=1)
    else:
        from scipy.optimize import minimize
        # Fixed element-pair contact score. No charge model, waters or metal parameters.
        polar=np.isin(atoms,['O','N'])
        hetero=np.isin(elements,['O','N'])
        def evaluate(points,grad=False):
            dist,indices=tree.query(points,k=8)
            d=dist-np.where(polar[indices]&hetero[:,None],3.0,3.75)
            weight=np.where(polar[indices]&hetero[:,None],1.35,np.where(polar[indices]|hetero[:,None],.55,1.))
            overlap=np.minimum(0,d+.38)
            reward=np.exp(-.5*(d/.64)**2)*weight
            score=(reward-12*overlap**2).sum(axis=(-2,-1))
            if not grad:
                return score
            deriv=(-reward*d/.64**2-24*overlap)/np.maximum(dist,1e-9)
            force=(deriv[...,None]*(points[:,None,:]-xyz[indices])).sum(axis=1)
            return score,force
        scores=np.concatenate([evaluate(m) for m in np.array_split(moved,16)])
        chosen=[]
        for i in np.argsort(-scores,kind='stable').tolist():
            if all(((moved[i]-moved[k])**2).sum()>len(body)*1.5**2 for k in chosen):
                chosen.append(i)
            if len(chosen)==32:
                break
        unsettled=0
        for i in chosen:
            def objective(x):
                phi=x[:3]
                arm=body@(Rotation.from_rotvec(phi).as_matrix()@initial[0][i]).T
                score,force=evaluate(arm+x[3:]+centers[i],True)
                torque=np.cross(arm,force).sum(axis=0)
                a=np.linalg.norm(phi)
                if a>1e-6:
                    v=np.cross(phi,torque)
                    torque=torque-(1-math.cos(a))/a**2*v+(a-math.sin(a))/a**3*np.cross(phi,v)
                return -score,-np.r_[torque,force.sum(0)]
            fit=minimize(objective,np.zeros(6),jac=True,method='L-BFGS-B',
                         bounds=[(-.65,.65)]*3+[(-2.,2.)]*3,options={'maxiter':35,'ftol':1e-8})
            if not fit.success:
                unsettled+=1
            if -fit.fun>scores[i]:
                refined.add(i)
                rotations[i]=Rotation.from_rotvec(fit.x[:3]).as_matrix()@initial[0][i]
                offsets[i]=fit.x[3:]+centers[i]-rotations[i]@origin
                moved[i]=ideal@rotations[i].T+offsets[i]
                scores[i]=-fit.fun
        if unsettled:
            warnings.append(f'{unsettled} of {len(chosen)} local searches stopped without optimizer convergence.')
    chosen=[]
    for i in np.argsort(-scores,kind='stable').tolist():
        if all(((moved[i]-moved[j])**2).sum()>len(body)*4 for j in chosen):
            chosen.append(i)
        if len(chosen)==5:
            break
    def pose(r,t):
        return dict(rotation=r.tolist(),translation=t.tolist())
    return dict(picks=[i+1 for i in chosen],warnings=warnings,
                trials=[dict(id=i+1,score=float(scores[i]),refined=i in refined,
                        initial=pose(initial[0][i],initial[1][i]),**pose(rotations[i],offsets[i])) for i in range(n)])
