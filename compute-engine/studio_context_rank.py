"""Receptor ensemble experiment. This module never reads bound coordinates."""
from pathlib import Path
import math
import re
import tempfile

from studio_recovery import require, sha
import studio_geometry_study as geom
import studio_vina_compare as vina

EXHAUSTIVENESS = 2
SEED_OFFSET = 100003
BOX = 22
RANKS = ('vina', 'vinardo', 'consensus')
POOLS = ('apo', 'mixed')


def center(source, alternate=False):
    import numpy as np
    anchors = source['altAnchors' if alternate else 'anchors']
    chains = source.get('anchorChains', ['A'])
    records = source['altPdb' if alternate else 'pdb'].splitlines()
    points = {(l[21],int(l[22:26])): [float(l[i:i+8]) for i in (30,38,46)]
              for l in records if l.startswith('ATOM  ') and l[12:16].strip() == 'CA'
              and l[21] in chains and int(l[22:26]) in anchors and l[26] == ' '}
    require(len(points) == len(anchors)*len(chains) and len(points)>=3, 'Missing site landmarks.')
    return np.mean(list(points.values()),axis=0).round(5).tolist()


def ligand(mol, names):
    from rdkit import Chem
    from meeko import MoleculePreparation, PDBQTWriterLegacy
    require(len(names)==mol.GetNumAtoms() and mol.GetNumConformers()==1 and
            mol.GetConformer().Is3D() and len(Chem.GetMolFrags(mol))==1)
    require(all(name.upper().startswith(atom.GetSymbol().upper())
                for name,atom in zip(names,mol.GetAtoms())), 'CCD atom identity changed.')
    templates=MoleculePreparation().prepare(Chem.AddHs(Chem.Mol(mol),addCoords=True))
    require(len(templates)==1)
    raw,ok,_=PDBQTWriterLegacy.write_string(templates[0],add_index_map=True)
    require(ok,'Ligand preparation failed.')
    index=vina._index(raw,len(names))
    atoms=vina._atoms(raw)
    for i,serial in enumerate(index[0]):
        require(math.dist(atoms[serial][1],mol.GetConformer().GetAtomPosition(i))<.002)
    return raw,index


def quality_check(pdb,mol):
    """Heavy-atom geometry screen, not a complete physical validation suite."""
    import numpy as np
    from scipy.spatial import cKDTree
    from rdkit import Chem
    rows=[l for l in pdb.splitlines() if l.startswith('ATOM  ')]
    rec=np.array([[float(l[i:i+8]) for i in (30,38,46)] for l in rows])
    tree=cKDTree(rec)
    radii=Chem.GetPeriodicTable()
    rr=np.array([radii.GetRvdw(l[76:78].strip().title()) for l in rows])
    lr=np.array([radii.GetRvdw(a.GetAtomicNum()) for a in mol.GetAtoms()])
    xyz=mol.GetConformer().GetPositions()
    edges=Chem.GetDistanceMatrix(mol)
    local=np.triu((edges>=1)&(edges<=2))
    distant=np.triu(edges>3)
    ideal=np.linalg.norm(xyz[:,None]-xyz[None,:],axis=2)
    chiral=[(a.GetIdx(),*[n.GetIdx() for n in a.GetNeighbors()][:3]) for a in mol.GetAtoms()
            if a.GetChiralTag() in (Chem.ChiralType.CHI_TETRAHEDRAL_CCW,Chem.ChiralType.CHI_TETRAHEDRAL_CW)
            and a.GetDegree()>=3]
    def signed(coords,sites):
        c,*rest=sites
        return np.linalg.det(coords[rest]-coords[c])
    def measure(points):
        x=np.array(points)
        require(x.shape==xyz.shape and np.isfinite(x).all())
        d=np.linalg.norm(x[:,None]-x[None,:],axis=2)
        internal=int(np.count_nonzero(distant&(d < .7*(lr[:,None]+lr[None,:]))))
        inversions=sum(int(signed(x,s)*signed(xyz,s)<=0) for s in chiral)
        distortion=float(np.max(np.abs(d-ideal)[local]))
        clashes=0
        partners=set()
        for i,js in enumerate(tree.query_ball_point(x,5.0)):
            dist=np.linalg.norm(rec[js]-x[i],axis=1)
            clashes+=int(np.count_nonzero(dist < .75*(lr[i]+rr[js])))
            partners.update(rows[j][21] for j in js)
        return dict(clashes=clashes,internal=internal,inversions=inversions,distortion=round(distortion,6),
                    chains=sorted(partners),valid=not (clashes or internal or inversions) and round(distortion,6)<=.10)
    return measure


def score_only(exe,model,d,seed):
    """Rescore the actual Vina model, including its polar H atoms, without refinement."""
    (d/'pose.pdbqt').write_text(model,encoding='ascii')
    log=vina._execute(exe,['--receptor','r.pdbqt','--ligand','pose.pdbqt','--cpu','1','--seed',str(seed),
                           '--autobox','--score_only','--scoring','vinardo'],d,90)
    hit=re.findall(r'Estimated Free Energy of Binding\s*:\s*([-+.\d]+)',log)
    require(len(hit)==1 and math.isfinite(float(hit[0])),'Invalid Vinardo score.')
    return float(hit[0])


def search(exe,src,mol,seed,label,work):
    exe=Path(exe).resolve()
    alt=label=='alternate'
    pdb=src['altPdb' if alt else 'pdb']
    # Use the full-site center even when deliberately removing partners.
    ctr=center(src,alt)
    if label=='single':
        pdb=''.join(l+'\n' for l in pdb.splitlines() if l[21]=='A')
    receptor,ignored=vina._receptor(pdb)
    raw,index=ligand(mol,sorted(src['ligand']))
    check=quality_check(pdb,mol)
    with tempfile.TemporaryDirectory(dir=work) as folder:
        d=Path(folder)
        (d/'r.pdbqt').write_text(receptor,encoding='ascii')
        (d/'l.pdbqt').write_text(raw,encoding='ascii')
        args=['--receptor','r.pdbqt','--ligand','l.pdbqt','--cpu','1','--seed',str(seed),
              '--exhaustiveness',str(EXHAUSTIVENESS),'--num_modes','10','--energy_range','8',
              '--out','out.pdbqt','--scoring','vina']
        for a,n in zip('xyz',ctr):
            args.extend(['--size_'+a,str(BOX),'--center_'+a,str(n)])
        vina._execute(exe,args,d,360)
        text=(d/'out.pdbqt').read_text(encoding='ascii')
        poses=vina._parse(text,index)
        models=re.findall(r'^MODEL [^\n]*\n(.*?)^ENDMDL',text,re.S|re.M)
        require(len(models)==len(poses))
        for pose,model in zip(poses,models):
            stripped=''.join(l+'\n' for l in model.splitlines() if not l.startswith('REMARK'))
            atoms=vina._atoms(stripped)
            require([atoms[i][1] for i in index[0]]==pose['xyz'])
            pose.update(**check(pose['xyz']),origin=label,vina=-pose.pop('score'),
                        vinardo=score_only(exe,stripped,d,seed),key=label+'-'+str(pose['id']))
            del pose['converged']
    return dict(seed=seed,center=ctr,fallback=ignored,poses=poses,chains=sorted(set(l[21] for l in pdb.splitlines())),
                receptorHash=sha(receptor.encode()),ligandHash=sha(raw.encode()),failure='')


def rank(entries,method):
    """Stable, smaller-is-better ordering. Never add scores from different scales."""
    keys={x['key'] for x in entries}
    require(len(keys)==len(entries) and method in RANKS)
    def ordinal(x,k):
        return sum(y[k]<x[k] for y in entries)
    def key(x):
        if method=='consensus':
            return (not x['valid'],ordinal(x,'vina')+ordinal(x,'vinardo'),x['vina'],x['key'])
        return x[method],x['key']
    return [x['key'] for x in sorted(entries,key=key)]


def pools(searches,maps):
    """Choose a common set of unique coordinates before applying any rescoring."""
    result={}
    for name,second in (('apo','repeat'),('mixed','alternate')):
        a,b=searches['primary'],searches[second]
        if a['failure'] or b['failure']:
            result[name]=[]
            continue
        # Interleave original ranks. A pose within 1 Å of an earlier pose is redundant.
        keep=[]
        for j in range(10):
            for arm in (a,b):
                if j>=len(arm['poses']):continue
                x=arm['poses'][j]
                if all(geom.deviations(x['xyz'],y['xyz'],maps)[1]>=1 for y in keep):
                    keep.append(x)
        result[name]=[p['key'] for p in keep]
    return result


def predict(src,seed,exe,work):
    from rdkit import Chem
    mol=Chem.MolFromMolBlock(src['mol'])
    _,start,stats=geom.conformers(mol,seed)
    runs={}
    plan=[('primary',seed),('repeat',seed+SEED_OFFSET),('alternate',seed+SEED_OFFSET)]
    if any(l[21]!='A' for l in src['pdb'].splitlines()):
        plan.append(('single',seed))
    for label,s in plan:
        try:
            runs[label]=search(exe,src,start,s,label,work)
        except (ValueError,RuntimeError,OSError,ArithmeticError,TypeError,IndexError,KeyError) as e:
            print('Failed',label,s,str(e)[:180],flush=True)
            runs[label]=dict(seed=s,poses=[],failure=type(e).__name__+' during '+label)
    candidates=pools(runs,geom.symmetry(mol))
    lookup={p['key']:p for r in runs.values() for p in r['poses']}
    orders={pool:{method:rank([lookup[k] for k in keys],method) for method in RANKS}
            for pool,keys in candidates.items()}
    return dict(seed=seed,searches=runs,pools=candidates,orders=orders,conformer=stats)
