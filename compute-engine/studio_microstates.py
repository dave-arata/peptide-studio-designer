"""Bounded ligand hypotheses for docking. No pKa, pH or population inference."""
import math

VERSION='rdkit-state-1'
RULES=(
    ('carboxyl', '[O;H1;+0]-[C](=[O])-[#6]', -1),
    ('carboxylate', '[O-]-[C](=[O])-[#6]', 1),
    ('amine', '[N;X3;v3;+0;!$(N~[!#6]);!$(N-[C,S,P]=[O,S,N]);!$(N-a)]', 1),
    ('ammonium', '[N+;X4;!H0;!$(N~[!#6])]', -1),
    ('aromatic nitrogen', '[n;H0;X2;+0]', 1),
    ('protonated aromatic nitrogen', '[nH+]', -1),
    ('sulfonamide', '[N;H1,H2;+0]-S(=O)(=O)', -1),
    ('phenol', '[O;H1;+0]-[c]', -1),
    ('phenolate', '[O-]-[c]', 1),
)


def _accept(original,mol):
    """Reject rearranged heavy atoms, lost tetrahedral labels or changed E/Z bonds."""
    from rdkit import Chem
    if mol.GetNumAtoms()!=original.GetNumAtoms() or mol.GetNumBonds()!=original.GetNumBonds():
        return False
    for a,b in zip(original.GetAtoms(),mol.GetAtoms()):
        if a.GetAtomicNum()!=b.GetAtomicNum() or a.GetIsotope()!=b.GetIsotope():
            return False
        if a.GetChiralTag()!=Chem.ChiralType.CHI_UNSPECIFIED and a.GetChiralTag()!=b.GetChiralTag():
            return False
    for b in original.GetBonds():
        other=mol.GetBondBetweenAtoms(b.GetBeginAtomIdx(),b.GetEndAtomIdx())
        if not other or (b.GetStereo() not in (Chem.BondStereo.STEREONONE,Chem.BondStereo.STEREOANY)
                         and b.GetStereo()!=other.GetStereo()):
            return False
    return True


def _ionized(mol):
    from rdkit import Chem
    edits=[]
    for label,smarts,delta in RULES:
        query=Chem.MolFromSmarts(smarts)
        for hit in mol.GetSubstructMatches(query):
            edits.append((hit[0],delta,label))
    acids=[e for e in edits if e[2]=='carboxyl']
    bases=[e for e in edits if e[2]=='amine']
    for group in [[a,b] for a in acids[:2] for b in bases[:2]]+[[e] for e in edits[:16]]:
        variant=Chem.Mol(mol)
        reasons=[]
        for idx,delta,label in group:
            atom=variant.GetAtomWithIdx(idx)
            atom.SetNumExplicitHs(atom.GetTotalNumHs()+delta)
            atom.SetNoImplicit(True)
            atom.SetFormalCharge(atom.GetFormalCharge()+delta)
            reasons.append(('Add H to ' if delta>0 else 'Remove H from ')+label+' #'+str(idx+1))
        if Chem.SanitizeMol(variant,catchErrors=True)==Chem.SanitizeFlags.SANITIZE_NONE:
            Chem.AssignStereochemistry(variant,cleanIt=True,force=True)
            yield variant,', '.join(reasons)


def _hypotheses(original,limit):
    from rdkit import Chem
    from rdkit.Chem.MolStandardize.rdMolStandardize import TautomerEnumerator
    supplied=Chem.MolToSmiles(original)
    yield original,'input','Input connectivity and charge',supplied
    if limit==1:
        return
    enum=TautomerEnumerator()
    enum.SetMaxTautomers(32)
    enum.SetMaxTransforms(120)
    enum.SetRemoveBondStereo(False)
    enum.SetRemoveSp3Stereo(False)
    tautomers=sorted(enum.Enumerate(original),key=lambda m:(-enum.ScoreTautomer(m),Chem.MolToSmiles(m)))
    variants=[]
    seen={supplied}
    for kind,rows in [('protonation',_ionized(original)),
                      ('tautomer',[(m,'RDKit tautomer') for m in tautomers])]:
        candidates=[]
        for m,reason in rows:
            smi=Chem.MolToSmiles(m)
            if smi not in seen and _accept(original,m):
                seen.add(smi)
                candidates.append((m,kind,reason,smi))
        variants.append(candidates)
    count=1
    for rank in range(limit):
        for rows in variants:
            if rank<len(rows):
                yield rows[rank]
                count+=1
                if count>=limit:
                    return


def _deviation(x,y):
    import numpy as np
    a=x-x.mean(0)
    b=y-y.mean(0)
    u,_,v=np.linalg.svd(a.T@b)
    u[:,-1]*=np.sign(np.linalg.det(u@v))
    return float(np.sqrt(np.mean(np.sum((a@u@v-b)**2,axis=1))))


def _shapes(mol,seed,conformers):
    from rdkit import Chem
    from rdkit.Chem import AllChem as chem
    working=Chem.AddHs(mol)
    if not chem.MMFFHasAllMoleculeParams(working):
        return
    settings=chem.ETKDGv3()
    settings.randomSeed=seed
    settings.numThreads=1
    settings.enforceChirality=True
    settings.useSmallRingTorsions=True
    settings.maxIterations=100
    ids=list(chem.EmbedMultipleConfs(working,numConfs=16,params=settings))
    if not ids:
        return
    fits=chem.MMFFOptimizeMoleculeConfs(working,numThreads=1,mmffVariant='MMFF94s',maxIters=750)
    choices=sorted((e,i) for i,(s,e) in zip(ids,fits) if s==0 and math.isfinite(e))
    heavy=Chem.RemoveHs(working)
    rings=[list(r) for r in mol.GetRingInfo().AtomRings() if len(r)>=4]
    accepted=[]
    def ring_distance(a,b):
        return max((_deviation(a[r],b[r]) for r in rings),default=0.)
    while choices and len(accepted)<conformers:
        best=None
        for energy,i in choices:
            xyz=heavy.GetConformer(i).GetPositions()
            dr=min((ring_distance(xyz,b) for b in accepted),default=0.)
            dx=min((_deviation(xyz,b) for b in accepted),default=0.)
            if accepted and dr<.20 and dx<.60:
                continue
            if energy-choices[0][0]>8:
                continue
            # Favor new ring shapes, then new whole-molecule conformations, then energy.
            priority=(dr>=.20,dx>=.60,-energy,-i)
            if not best or priority>best[0]:
                best=(priority,energy,i,xyz,dr,dx)
        if not best:
            break
        _,energy,i,xyz,dr,dx=best
        accepted.append(xyz)
        copy=Chem.Mol(heavy,confId=i)
        copy.GetConformer().SetId(0)
        block=Chem.MolToMolBlock(copy)
        check=Chem.MolFromMolBlock(block)
        if check is None or not _accept(mol,check) or Chem.GetFormalCharge(check)!=Chem.GetFormalCharge(mol):
            continue
        yield dict(mol=block,energy=round(energy,6),delta=round(energy-choices[0][0],6),
                   ringRms=round(dr,6),shapeRms=round(dx,6))


def enumerate_states(mol,seed=149,limit=6,conformers=3):
    """Return input first and up to limit-1 alternatives. Atom maps are one-based."""
    from rdkit import Chem
    if not (type(seed)==int and 1<=seed<2**31 and type(limit)==int and 1<=limit<=8
            and type(conformers)==int and 1<=conformers<=5):
        raise ValueError('Check the conformer limit, state limit and random seed.')
    if mol is None or len(Chem.GetMolFrags(mol))!=1:
        raise ValueError('Supply one connected organic ligand, without salts.')
    indices=[a.GetIdx()+1 for a in mol.GetAtoms() if a.GetAtomicNum()!=1]
    parent=Chem.RemoveHs(mol)
    if (not 2<=len(indices)<=96 or len(indices)!=parent.GetNumAtoms() or
            any(a.GetAtomicNum() not in (6,7,8,9,15,16,17,35,53) or a.GetNumRadicalElectrons()
                for a in parent.GetAtoms())):
        raise ValueError('Use a closed-shell ligand with 2–96 heavy atoms (C, N, O, F, P, S, Cl, Br, I).')
    parent.RemoveAllConformers()
    for atom in parent.GetAtoms():
        atom.SetAtomMapNum(0)
    results=[]
    for state,(m,kind,reason,smi) in enumerate(_hypotheses(parent,limit),1):
        for i,shape in enumerate(_shapes(m,seed,conformers),1):
            results.append(dict(shape,state=state,conformer=i,kind=kind,reason=reason,smiles=smi,
                                charge=Chem.GetFormalCharge(m),atomMap=indices))
        if state==1 and not results:
            raise ValueError('Input geometry failed MMFF94s or stereochemistry checks. Inspect the ligand.')
    return results
