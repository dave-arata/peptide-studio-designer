"""Controlled reranking of the fixed 0.29 unbound ligand search.

All arms use exactly the same ligand placements. A larger score indicates
a better contact heuristic, not an energy or affinity. Receptor alternatives
are discrete chi1 changes relative to the input, not a full rotamer library.
Only heavy atoms, no explicit hydrogen directions, water, charge or metals.
"""
from dataclasses import dataclass
import numpy as np
from scipy.spatial import cKDTree
from scipy.spatial.distance import cdist
from scipy.spatial.transform import Rotation
import studio_ligand_audit as search

METHOD = 'local-chi1-v1'
ANGLES = (-15, 15, -30, 30, -120, 120)
MAX_SITES = 12
MAX_MOVES = 3
BACKBONE = {'CA', 'CB', 'N', 'C', 'O', 'OXT'}
# Require complete side chains. Exclude rings touching the backbone and
# possible covalent disulfides. Rotate the entire distal group together.
GROUPS = {
    'ARG':'CG CD NE CZ NH1 NH2', 'ASN':'CG OD1 ND2', 'ASP':'CG OD1 OD2',
    'GLN':'CG CD OE1 NE2', 'GLU':'CG CD OE1 OE2', 'HIS':'CG ND1 CD2 CE1 NE2',
    'ILE':'CG1 CG2 CD1', 'LEU':'CG CD1 CD2', 'LYS':'CG CD CE NZ', 'MET':'CG SD CE',
    'PHE':'CG CD1 CD2 CE1 CE2 CZ', 'SER':'OG', 'THR':'CG2 OG1',
    'TRP':'CG CD1 CD2 NE1 CE2 CE3 CZ2 CZ3 CH2',
    'TYR':'CG CD1 CD2 CE1 CE2 CZ OH', 'VAL':'CG1 CG2'
}


@dataclass
class State:
    coords: np.ndarray
    cost: float
    info: dict


def _floor(a, b):
    polar = np.isin(a, ['N','O'])[:,None].astype(int)+np.isin(b, ['N','O'])
    return np.choose(polar, (2.95, 2.75, 2.45))


def _states(source, xyz, center, atoms):
    """Filter intraprotein overlaps before any ligand is scored."""
    residues = {}
    for i, line in enumerate(source['pdb'].splitlines()):
        name = line[12:16].strip()
        key = line[17:20], line[21:27].strip()
        block = residues.setdefault(key,{})
        if name in block:
            raise ValueError('Duplicate atom name in unbound residue.')
        block[name] = i
    sites = []
    for (res, key), block in residues.items():
        if res not in GROUPS or not {'CA','CB','C','N','O'} <= block.keys():
            continue
        names = set(GROUPS[res].split())
        if block.keys()-BACKBONE != names:
            continue
        indices = np.array(sorted(block[k] for k in names))
        local = np.linalg.norm(xyz[indices]-center,axis=1).min()
        if local <= 7.5:
            sites.append((local, res+' '+key, block, indices))
    states = []
    for _, label, block, idx in sorted(sites, key=lambda s:s[:2])[:MAX_SITES]:
        pivot = xyz[block['CA']]
        axis = xyz[block['CB']]-pivot
        length = np.linalg.norm(axis)
        if not 1.35 <= length <= 1.75:
            continue
        # CA, CB and distal atoms are on the axis or part of its rigid group.
        env = np.ones(len(xyz), dtype=bool)
        env[np.r_[idx, block['CA'], block['CB']]] = False
        env &= np.linalg.norm(xyz-pivot,axis=1) < np.linalg.norm(xyz[idx]-pivot,axis=1).max()+5.5
        fixed = xyz[env]
        old = cdist(xyz[idx],fixed)
        floor = _floor(atoms[idx],atoms[env])
        # A close non-bonded contact in the input can remain, not worsen.
        minimum = np.minimum(floor,old-.03)
        native_polar = (floor==2.45)&(old>=2.5)&(old<=3.3)
        variants = []
        for degrees in ANGLES:
            q = Rotation.from_rotvec(np.radians(degrees)*axis/length)
            alt = q.apply(xyz[idx]-pivot)+pivot
            delta = np.linalg.norm(alt-xyz[idx],axis=1)
            if delta.max()>4.5:
                continue
            d = cdist(alt,fixed)
            if np.any(d < minimum):
                continue
            lost = np.count_nonzero(native_polar & (d>3.65))
            strain = .10+.08*np.mean(delta**2)+.25*lost+(.55 if abs(degrees)>60 else .13*(degrees/15)**2)
            variants.append(State(alt,float(strain),dict(
                residue=label, degrees=degrees, displacement=round(float(delta.max()),4))))
        if variants:
            states.append((idx,variants))
    return states


def _roles(lines, ideal, atoms, elements):
    """Heavy-atom donor/acceptor proxies. Alcohols can play both roles."""
    d = cdist(ideal,ideal)
    nonself = d>.1
    degree = ((d<1.88)&nonself).sum(axis=1)
    nearest = np.min(np.where(nonself,d,np.inf),axis=1)
    ligand_d = ((elements=='N')&(degree<=2)) | ((elements=='O')&(degree==1)&(nearest>1.33))
    ligand_a = (elements=='O') | ((elements=='N')&(degree>=2))
    names = np.array([l[12:16].strip() for l in lines])
    res = np.array([l[17:20] for l in lines])
    receptor_d = ((atoms=='N')&~((names=='N')&(res=='PRO'))) | np.isin(names,['OG','OG1','OH'])
    receptor_a = (atoms=='O') | ((atoms=='N')&(res=='HIS')&(names!='N'))
    # Neighbor axis points toward the accessible half-space. Suppress
    # polar rewards approaching through covalently attached heavy atoms.
    edges = (d<1.88)&nonself
    axis = (edges.sum(axis=1)[:,None]*ideal-edges.astype(float)@ideal)
    norm = np.linalg.norm(axis,axis=1)
    axis[norm<.3] = 0.
    return ligand_d, ligand_a, receptor_d, receptor_a, axis/np.maximum(norm[:,None],.3)


def _terms(d, ligand_polar, receptor_polar, compatible):
    both = ligand_polar & receptor_polar
    apolar = ~(ligand_polar | receptor_polar)
    overlap = np.minimum(0.,d-np.where(both,2.70,np.where(apolar,3.30,3.05)))
    contact = np.where(apolar,.53,.14)*np.exp(-.5*((d-3.8)/.67)**2)
    match = compatible*np.exp(-.5*((d-2.93)/.39)**2)
    return contact, match, 4.5*overlap**2, d<2.2


def _fixed(points, receptor, keep, polar, rp, roles):
    """Use sparse local pairs for the immobile part, in bounded batches."""
    ld,la,rd,ra,directions = roles
    tree = cKDTree(receptor[keep])
    valid = np.flatnonzero(keep)
    result = np.empty((5,*points.shape[:2]))
    for start in range(0,len(points),128):
        batch = points[start:start+128]
        flat = batch.reshape(-1,3)
        near = cKDTree(flat).sparse_distance_matrix(tree,5.5,output_type='coo_matrix')
        i,j = near.row % points.shape[1], valid[near.col]
        comp = (ld[i]&ra[j]) | (la[i]&rd[j])
        weight = comp.astype(float)
        idx = np.flatnonzero(comp & (near.data<4.5))
        axis = directions[start:start+len(batch)].reshape(-1,3)[near.row[idx]]
        projection = np.einsum('ij,ij->i',axis,receptor[j[idx]]-flat[near.row[idx]])
        weight[idx] = np.clip(.85+.3*projection,.15,1.)
        values = _terms(near.data,polar[i],rp[j],weight)
        dest = result[:,start:start+len(batch)]
        for slot, data in enumerate(values):
            dest[slot] = np.bincount(near.row,weights=data,minlength=len(flat)).reshape(batch.shape[:2])
        dest[4] = tree.query(flat)[0].reshape(batch.shape[:2])
    return result


def _group(points, coords, idx, polar, rp, roles):
    ld,la,rd,ra,directions = roles
    d = cdist(points.reshape(-1,3),coords).reshape(*points.shape[:2],len(idx))
    comp = (ld[:,None]&ra[idx])|(la[:,None]&rd[idx])
    projection = np.einsum('ijk,ak->ija',directions,coords)-np.sum(directions*points,axis=2)[:,:,None]
    weight = comp*np.where(d<4.5,np.clip(.85+.3*projection,.15,1.),1.)
    values = _terms(d,polar[:,None],rp[idx],weight)
    return np.array([*(np.where(d<=5.5,t,0.).sum(axis=2) for t in values),d.min(axis=2)])


def _score(terms):
    # Saturation prevents one atom making many weak contacts from dominating.
    contact, polar, clash = terms[:3]
    return (1.35*(1-np.exp(-contact/1.35))+1.55*(1-np.exp(-1.9*polar))-clash).sum(axis=1)


def _report(base, points, terms, strain, moves):
    # Use 0.29 packing as a modest prior to resolve nearly tied scores.
    # Limit its influence to one score unit so very negative rigid overlaps
    # cannot automatically veto a side-chain rescue. The 0.10 slope was
    # chosen on 3PTB and 3HS4 development runs, before independent testing.
    previous = np.array([t['score'] for t in base['trials']],dtype=float)
    prior = .10*np.clip(previous-previous.max(),-10.,0.)
    scores = _score(terms)-strain+prior
    if not np.isfinite(scores).all():
        raise ValueError('Nonfinite ligand score.')
    order = np.argsort(-scores,kind='stable')
    picks = []
    for i in order:
        if all(((points[i]-points[j])**2).sum()>len(points[i])*4 for j in picks):
            picks.append(int(i))
        if len(picks)==5:
            break
    trials = []
    for i,t in enumerate(base['trials']):
        details = dict(clashes=int(round(terms[3,i].sum())), minDistance=round(float(terms[4,i].min()),4),
                       contacts=int((terms[0,i]>.15).sum()), polar=int((terms[1,i]>.5).sum()),
                       strain=round(float(strain[i]),5), moves=moves[i].copy())
        trials.append(dict(t,score=float(scores[i]),details=details))
    return dict(trials=trials,picks=[i+1 for i in picks],warnings=list(base['warnings']))


def compare(source, seed):
    """Return identical ligand placements scored under the three protocols.

    The two new arms report ligand atom counts with contact terms >0.15
    and polar match >0.5, ligand-receptor pairs under 2.2 A, closest distance
    in A, and receptor movement cost in arbitrary score units. Moves use the
    right-hand convention about CA -> CB and report largest displacement.
    """
    return rerank(source,search.sample(source,seed,enhanced=True))


def rerank(source, base):
    xyz, center, ideal, atoms, elements = search.geometry(source)
    sites = _states(source,xyz,center,atoms)
    raw = base['trials']
    if not raw or any(t['id']!=i for i,t in enumerate(raw,1)):
        raise ValueError('Expected sequential ligand trial indices.')
    rotations = np.array([t['rotation'] for t in raw])
    offsets = np.array([t['translation'] for t in raw])
    points = ideal@rotations.transpose(0,2,1)+offsets[:,None,:]
    roles = _roles(source['pdb'].splitlines(),ideal,atoms,elements)
    axes = roles[-1]@rotations.transpose(0,2,1)
    args = (np.isin(elements,['N','O']),np.isin(atoms,['N','O']),(*roles[:4],axes))
    keep = np.ones(len(xyz),dtype=bool)
    for idx,_ in sites:
        keep[idx] = False
    terms = _fixed(points,xyz,keep,*args)
    distances = [terms[4].copy()]
    native = []
    for idx,_ in sites:
        contribution = _group(points,xyz[idx],idx,*args)
        terms[:4] += contribution[:4]
        distances.append(contribution[4].copy())
        native.append(contribution)
    terms[4] = np.minimum.reduce(distances)
    n = len(raw)
    costs = np.zeros(n)
    moves = [[] for i in range(n)]
    counts = np.zeros(n,dtype=int)
    rigid = _report(base,points,terms,costs,moves)
    locked = []
    # One greedy pass nearest the landmarks first. Test each state against
    # the actual earlier side-chain choices, in addition to the initial guard.
    for site,(idx,states) in enumerate(sites):
        best = _score(terms)
        pick = np.full(n,-1)
        updates = terms[:4].copy()
        before = terms[:4]-native[site][:4]
        for j,alt in enumerate(states):
            avail = counts < MAX_MOVES
            for other,coords,mask in locked:
                floor = _floor(atoms[idx],atoms[other])
                if np.any(cdist(alt.coords,coords)<np.minimum(floor,cdist(xyz[idx],xyz[other])-.03)):
                    avail &= ~mask
            current = _group(points,alt.coords,idx,*args)
            current[:4] += before
            score = _score(current)-alt.cost
            improve = avail & (score>best+1e-8)
            pick[improve] = j
            best[improve] = score[improve]
            updates[:,improve] = current[:4,improve]
            distances[site+1][improve] = current[4,improve]
        terms[:4] = updates
        for j,alt in enumerate(states):
            mask = pick==j
            if mask.any():
                counts[mask] += 1
                costs[mask] += alt.cost
                locked.append((idx,alt.coords,mask))
                for i in np.flatnonzero(mask):
                    moves[i].append(alt.info.copy())
    terms[4] = np.minimum.reduce(distances)
    flexible = _report(base,points,terms,costs,moves)
    if not sites:
        flexible['warnings'].append('No admissible side-chain changes. Rigid receptor retained.')
    return dict(rigid=base,reranked=rigid,flexible=flexible)
