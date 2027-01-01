"""Frozen ligand-state benchmark. Search has no dependency on any reference ligand."""
from pathlib import Path
from functools import lru_cache
import math
import tempfile
import studio_microstates as states
import studio_context_rank as base
import studio_geometry_study as geom
import studio_vina_compare as vina
from studio_recovery import require, sha

SEEDS = {149:'protonation',401:'tautomer',613:'conformation'}
OFFSET = 100003
EXHAUSTIVENESS = 2
BOX = 22
POOLS = {'baseline':'repeat','diverse':'variant','prepared':'variant'}


def choose(rows, kind):
    require(rows and rows[0]['kind']=='input')
    order = [kind]+[v for v in SEEDS.values() if v!=kind]
    for actual in order:
        possible=[v for v in rows if v['kind']==actual or
                  actual=='conformation' and v['kind']=='input' and v['conformer']>1]
        if possible:
            if actual=='conformation':
                return max(possible,key=lambda r:(r['ringRms'],r['shapeRms'])),actual
            return possible[0],actual
    return rows[0],'unchanged'


def _force(mol, fragments=False):
    from rdkit.Chem import AllChem
    p=AllChem.MMFFGetMoleculeProperties(mol,mmffVariant='MMFF94s')
    require(p is not None,'No MMFF94s parameters.')
    f=AllChem.MMFFGetMoleculeForceField(mol,p,ignoreInterfragInteractions=not fragments)
    require(f is not None,'Cannot construct MMFF94s energy.')
    return f


def hydrogens(mol,coords):
    from rdkit import Chem
    x=Chem.Mol(mol)
    for i,point in enumerate(coords):
        x.GetConformer().SetAtomPosition(i,point)
    h=Chem.AddHs(x,addCoords=True)
    ff=_force(h)
    for i in range(x.GetNumAtoms()):
        ff.AddFixedPoint(i)
    ff.Initialize()
    if ff.Minimize(maxIts=600)!=0:
        return None,None
    return h,float(ff.CalcEnergy())


def environment(src):
    """Fixed crystallographic oxygen sites. Point first H towards nearest backbone O.
    The second H is placed in a deterministic plane. This is an orientation hypothesis.
    """
    from rdkit import Chem
    import numpy as np
    oxygens=np.array([[float(l[i:i+8]) for i in (30,38,46)] for l in src['pdb'].splitlines()
                      if l[12:16].strip()=='O'])
    result=[]
    for water in src.get('waters',[]):
        pos=np.array(water['xyz'])
        u=min(oxygens-pos,key=np.linalg.norm)
        u=u/np.linalg.norm(u)
        v=np.cross(u,np.eye(3)[np.argmin(abs(u))])
        v/=np.linalg.norm(v)
        angle=math.radians(104.52)
        water_mol=Chem.AddHs(Chem.MolFromSmiles('O'))
        conf=Chem.Conformer(3)
        for i,q in enumerate((pos,pos+.9572*u,pos+.9572*(math.cos(angle)*u+math.sin(angle)*v))):
            conf.SetAtomPosition(i,q.tolist())
        water_mol.AddConformer(conf)
        result.append(('water',water_mol,water['xyz']))
    for ion in src.get('ions',[]):
        require(ion['element']=='Zn','Unvalidated ion type in panel.')
        metal=Chem.MolFromSmiles('[Zn+2]')
        conf=Chem.Conformer(1)
        conf.SetAtomPosition(0,ion['xyz'])
        metal.AddConformer(conf)
        result.append(('zinc',metal,ion['xyz']))
    return result


def site_checks(mol,xyz,minimum,sites):
    """Intramolecular strain and isolated fixed-site interaction probes.
    These energies are not summed with a docking score or interpreted as affinity.
    """
    from rdkit import Chem
    ligand,energy=hydrogens(mol,xyz)
    strain=round(energy-minimum,5) if energy is not None else None
    terms=[]
    for kind,component,point in sites:
        distance=min(math.dist(p,point) for p in xyz)
        delta=None
        if ligand:
            pair=Chem.CombineMols(ligand,component)
            Chem.SanitizeMol(pair)
            # Same coordinates, same intramolecular terms, toggle fragment interactions only.
            delta=round(_force(pair,True).CalcEnergy()-_force(pair,False).CalcEnergy(),5)
            require(math.isfinite(delta))
        terms.append(dict(kind=kind,distance=round(distance,5),interaction=delta))
    return dict(strain=strain,sites=terms)


def screened(pose):
    # Conservative exclusion flags only. Never interpret Zn energies as coordination strength.
    return bool(pose['valid'] and pose['strain'] is not None and pose['strain']<=10 and
                all(t['distance']>=(2.35 if t['kind']=='water' else 1.75) for t in pose['sites']))


def order(poses,prepared):
    return [x['key'] for x in sorted(poses,key=lambda x:(
        prepared and not screened(x),x['vina'],x['key']))]


def run_search(src,seed,entry,label,work,exe):
    from rdkit import Chem
    mol=Chem.MolFromMolBlock(entry['mol'])
    require(mol is not None and entry['atomMap']==list(range(1,mol.GetNumAtoms()+1)))
    pdb=src['pdb']
    center=base.center(src)
    text,fallback=vina._receptor(pdb)
    ligand,index=base.ligand(mol,sorted(src['ligand']))
    check=base.quality_check(pdb,mol)
    sites=environment(src)
    with tempfile.TemporaryDirectory(dir=work) as folder:
        d=Path(folder)
        (d/'r.pdbqt').write_text(text,encoding='ascii')
        (d/'l.pdbqt').write_text(ligand,encoding='ascii')
        args=['--receptor','r.pdbqt','--ligand','l.pdbqt','--cpu','1','--seed',str(seed),
              '--exhaustiveness',str(EXHAUSTIVENESS),'--num_modes','10','--energy_range','8',
              '--out','out.pdbqt','--scoring','vina']
        for a,n in zip('xyz',center):
            args.extend(['--size_'+a,str(BOX),'--center_'+a,str(n)])
        vina._execute(Path(exe).resolve(),args,d,300)
        poses=vina._parse((d/'out.pdbqt').read_text(encoding='ascii'),index)
    for pose in poses:
        xyz=pose['xyz']
        pose.update(**check(xyz),**site_checks(mol,xyz,entry['energy']-entry['delta'],sites),
                    vina=-pose.pop('score'),origin=label,key=label+'-'+str(pose['id']))
        pose['pass']=screened(pose)
        del pose['converged']
    state={k:v for k,v in entry.items() if k!='mol'}
    return dict(seed=seed,poses=poses,failure='',state=state,center=center,fallback=fallback,
                ligandHash=sha(ligand.encode()),receptorHash=sha(text.encode()))


def predict(src,seed,exe,work):
    from rdkit import Chem
    mol=Chem.MolFromMolBlock(src['mol'])
    rows=states.enumerate_states(mol,seed,limit=4,conformers=3)
    alternative,choice=choose(rows,SEEDS[seed])
    runs={}
    for label,s,row in (('primary',seed,rows[0]),('repeat',seed+OFFSET,rows[0]),('variant',seed+OFFSET,alternative)):
        try:
            runs[label]=run_search(src,s,row,label,work,exe)
        except (ValueError,RuntimeError,OSError,ArithmeticError,IndexError,KeyError,TypeError) as e:
            print('Failed',label,s,str(e)[:160],flush=True)
            runs[label]=dict(seed=s,failure=type(e).__name__+' during '+label,poses=[])
    maps=geom.symmetry(mol)
    pools={}
    orders={}
    for name,second in POOLS.items():
        chosen=[]
        for j in range(10):
            for run in (runs['primary'],runs[second]):
                if j>=len(run['poses']):continue
                pose=run['poses'][j]
                if all(geom.deviations(pose['xyz'],other['xyz'],maps)[1]>=1 for other in chosen):
                    chosen.append(pose)
        if runs['primary']['failure'] or runs[second]['failure']:
            chosen=[]
        pools[name]=[x['key'] for x in chosen]
        orders[name]=order(chosen,name=='prepared')
    return dict(seed=seed,requested=SEEDS[seed],choice=choice,generated=len(rows),
                searches=runs,pools=pools,orders=orders)
