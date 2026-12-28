"""Explicit ATP4- or ADP3- cofactor and optional nonbonded Mg2+ preparation.

The heavy-atom graphs use the RCSB ATP and ADP chemical component dictionaries. Fixed
protonation and force parameters come from the installed CHARMM36 XML.
Connectivity sources https://files.rcsb.org/ligands/download/ATP.cif and
https://files.rcsb.org/ligands/download/ADP.cif. The neutral CCD formula does
not define the ionization state used by the simulation.
"""
import math
from pathlib import Path
import re
import xml.etree.ElementTree as ET
from studio_topology import atoms, _point, _assembly, sha

SCOPE='@ATP'
ADP='@ADP'
BONDS="""PG=O1G PG-O2G PG-O3G PG-O3B PB=O1B PB-O2B PB-O3B PB-O3A PA=O1A PA-O2A PA-O3A PA-O5'
O5'-C5' C5'-C4' C4'-O4' C4'-C3' O4'-C1' C3'-O3' C3'-C2' C2'-O2' C2'-C1' C1'-N9
N9-C8 N9-C4 C8=N7 N7-C5 C5-C6 C5=C4 C6-N6 C6=N1 N1-C2 C2=N3 N3-C4""".split()
EDGES=[(*re.split('[-=]',pair),2 if '=' in pair else 1) for pair in BONDS]
NAMES={s for a,b,_ in EDGES for s in (a,b)}
HYDROGENS=[('H61','N6'),('H62','N6'),("H2'","O2'"),('H3T',"O3'"),("H1'","C1'"),
           ("H2''","C2'"),("H3'","C3'"),("H4'","C4'"),("H5'","C5'"),("H5''","C5'"),('H8','C8'),('H2','C2')]


def _preset(scope):
    if scope not in (SCOPE,ADP):
        raise ValueError('Choose @ATP or @ADP for nucleotide preparation.')
    # The ADP CCD heavy graph has the same PB–O3B single bond but no gamma
    # phosphate. The terminal O3B is deprotonated in the CHARMM36 ADP template.
    start=4 if scope==ADP else 0
    edges=EDGES[start:]
    negative={'O2A','O2B','O3B'} if scope==ADP else {'O2A','O2B','O2G','O3G'}
    return dict(name=scope[1:],charge=-len(negative),negative=negative,bonds=BONDS[start:],
                edges=edges,names={s for a,b,_ in edges for s in (a,b)})


def _geometry(xyz,preset):
    ligand=preset['name']
    for a,b,_ in preset['edges']:
        if not 1.05<=math.dist(xyz[a],xyz[b])<=1.95:
            raise ValueError(f'Check {ligand} bond length {a}–{b}.')
    for seq,sign in [("C1' O4' C2' N9",1),("C2' C1' C3' O2'",-1),("C3' C2' C4' O3'",-1),("C4' C3' C5' O4'",-1)]:
        center,*s=seq.split()
        (a,b,c),(d,e,f),(g,h,i)=[[u-v for u,v in zip(xyz[name],xyz[center])] for name in s]
        if sign*(a*(e*i-f*h)-b*(d*i-f*g)+c*(d*h-e*g))<0.4:
            raise ValueError(ligand+' ribose stereochemistry does not match at '+center+'.')


def parse(raw,scope=SCOPE):
    preset=_preset(scope)
    ligand=preset['name']
    rows=list(atoms(raw))
    nuc={}
    mg=None
    water=[]
    serials={}
    for i,(key,line) in enumerate(rows):
        chain,num,ic,res,name,element=key
        serial=int(line[6:11])
        if serial in serials:
            raise ValueError('Duplicate input serial.')
        serials[serial]=i
        if line.startswith('ATOM  '):
            continue
        if res in ('HOH','WAT') and element in ('O','D','H'):
            if element=='O':
                water.append(i)
            continue
        if (line[16]!=' ' or float(line[54:60])!=1 or not all(map(math.isfinite,_point(line)))
                or not chain):
            raise ValueError(ligand+' and magnesium require one named, fully occupied position per atom without alternates.')
        charge=line[78:80].strip()
        if res==ligand and name in preset['names'] and name[0]==element and name not in nuc:
            if charge and (charge!='1-' or name not in preset['negative']):
                raise ValueError('Unexpected formal charge for the declared '+ligand+' state.')
            nuc[name]=i
        elif res==name==element=='MG' and mg is None and charge in ('','2+'):
            mg=i
        else:
            raise ValueError(f'The {ligand} preset requires one heavy-atom {ligand}, up to one Mg2+, protein and optional water.')
    if set(nuc)!=preset['names'] or len({rows[i][0][:3] for i in nuc.values()})!=1:
        raise ValueError(f"Choose a single complete {ligand} with all {len(preset['names'])} expected heavy atoms.")
    charged=sum(bool(rows[i][1][78:80].strip()) for i in nuc.values())
    if charged not in (0,-preset['charge']):
        raise ValueError('Partial formal charges on '+ligand+'. Resolve the input first.')
    _geometry({name:_point(rows[i][1]) for name,i in nuc.items()},preset)
    group=set(nuc.values())
    pairs={frozenset((nuc[a],nuc[b])):order for a,b,order in preset['edges']}
    coord={}
    shell=[]
    if mg is not None:
        location=_point(rows[mg][1])
        for j,(key,line) in enumerate(rows):
            if j==mg or key[-1] in ('H','D'):
                continue
            d=math.dist(location,_point(line))
            if d<1.65:
                raise ValueError('Severe overlap at Mg2+.')
            if d<=2.55:
                if key[-1]!='O' or line[16]!=' ' or float(line[54:60])!=1:
                    raise ValueError('Only unambiguous oxygen neighbors are supported in the Mg2+ coordination shell.')
                coord[j]=d
                if j in water:shell.append(j)
        if not group.intersection(coord) or not 2<=len(coord)<=6:
            raise ValueError('Require a resolved Mg2+ shell of 2–6 oxygen donors including '+ligand+'.')
    selected=group|set(shell)
    if mg is not None:selected.add(mg)
    protein=[]
    counts={}
    for line in raw.splitlines():
        if line.startswith('HETATM'):
            continue
        if line.startswith('CONECT'):
            ids=[serials.get(int(line[i:i+5])) for i in range(6,len(line),5) if line[i:i+5].strip()]
            if not ids or None in ids:raise ValueError('Unresolved CONECT record.')
            if selected.intersection(ids):
                for end in ids[1:]:
                    pair=frozenset((ids[0],end))
                    if mg in pair and pair.intersection(coord):continue
                    counts[ids[0],end]=counts.get((ids[0],end),0)+1
                    if pair not in pairs or counts[ids[0],end]>pairs[pair]:
                        raise ValueError('Unexpected '+ligand+' connectivity or bond order.')
                continue
        if line.startswith('LINK  '):
            ends=[]
            for pos in (12,42):
                ident=(line[pos+9].strip(),int(line[pos+10:pos+14]),line[pos+14].strip(),
                       line[pos+5:pos+8].strip(),line[pos:pos+4].strip())
                hits=[i for i,(key,_) in enumerate(rows) if key[:5]==ident]
                if len(hits)!=1:raise ValueError('Ambiguous LINK record.')
                ends.extend(hits)
            if (mg not in ends or not set(ends).intersection(coord)
                    or any(line[j:j+6].strip() not in ('','1555') for j in (59,66))):
                raise ValueError('Unsupported covalent, symmetry or coordination link.')
            continue
        protein.append(line)
    stripped='\n'.join(protein)+'\n'
    _assembly(stripped,list(atoms(stripped)),single=True)
    return dict(raw=stripped,rows=rows,nuc=nuc,mg=mg,shell=shell,coord=coord,selected=sorted(selected),preset=preset)


def forcefield():
    from openmm import app
    return app.ForceField('charmm36.xml','charmm36/water.xml')


def attach(model,data,ff,platform):
    from openmm import app,unit as u,Vec3
    top=app.Topology()
    coords=[]
    variants=[]
    def residue(i):
        key=data['rows'][i][0]
        chain=top.addChain(key[0])
        return top.addResidue(key[3] if key[3]!='WAT' else 'HOH',chain,str(key[1]),key[2] or ' ')
    def atom(i,r):
        key,line=data['rows'][i]
        coords.append(Vec3(*_point(line)))
        return top.addAtom(key[4],app.Element.getBySymbol(key[-1].title()),r)
    ligand=residue(data['nuc']['PA'])
    mapping={name:atom(i,ligand) for name,i in data['nuc'].items()}
    for a,b,order in data['preset']['edges']:top.addBond(mapping[a],mapping[b],order=order)
    variants.append(HYDROGENS)
    if data['mg'] is not None:
        i=data['mg']
        atom(i,residue(i))
        variants.append(None)
    for i in data['shell']:
        atom(i,residue(i))
        variants.append([('H1','O'),('H2','O')])
    # Add the cofactor separately so no protein particle or trajectory index changes.
    cofactor=app.Modeller(top,coords*u.angstrom)
    cofactor.addHydrogens(ff,variants=variants,platform=platform)
    model.add(cofactor.topology,cofactor.positions)
    data['size']=cofactor.topology.getNumAtoms()


def check(model,system,start,data):
    from openmm import app,unit as u,NonbondedForce,HarmonicBondForce,HarmonicAngleForce,PeriodicTorsionForce
    root=Path(app.__file__).parent/'data'
    xml=(root/'charmm36.xml').read_bytes()
    preset=data['preset']
    name=preset['name']
    template=ET.fromstring(xml).find(f"./Residues/Residue[@name='{name}']")
    if template is None:
        raise ValueError('Installed CHARMM36 has no '+name+' template.')
    charges={a.get('name'):float(a.get('charge')) for a in template.findall('Atom')}
    # Check the terminal and bridging phosphate charges independently of the
    # system-to-XML comparison below. ADP is not ATP with PG simply deleted.
    expected={'PA':1.5,'O1A':-.82,'O2A':-.82,'O3A':-.74}
    if name=='ATP':
        expected.update(PB=1.5,O1B=-.82,O2B=-.82,O3B=-.86,PG=1.1,O1G=-.9,O2G=-.9,O3G=-.9)
    else:
        expected.update(PB=1.1,O1B=-.9,O2B=-.9,O3B=-.9)
    if any(charges.get(k)!=v for k,v in expected.items()):
        raise ValueError('Unexpected CHARMM36 phosphate state for '+name+'.')
    links={frozenset((b.get('atomName1'),b.get('atomName2'))) for b in template.findall('Bond')}
    if (links!={frozenset((a,b)) for a,b,_ in preset['edges']}|{frozenset(b) for b in HYDROGENS}
            or set(charges)!=preset['names']|{h for h,p in HYDROGENS}):
        raise ValueError('Installed '+name+' topology differs from the reviewed CHARMM36 template.')
    forces=system.getForces()
    nb,=[f for f in forces if isinstance(f,NonbondedForce)]
    selected=list(model.topology.atoms())[start:start+data['size']]
    ligand={a.name:a.index for a in selected if a.residue.name==name}
    if set(charges)!=set(ligand):
        raise ValueError('Prepared '+name+' has unexpected hydrogens or missing atoms.')
    def charge(i):return nb.getParticleParameters(i)[0].value_in_unit(u.elementary_charge)
    # Resonance-equivalent oxygen labels can be exchanged by a graph matcher.
    if (any(not math.isfinite(charge(i)) or abs(charge(i)-charges[k])>1e-6 for k,i in ligand.items())
            or abs(sum(charge(i) for i in ligand.values())-preset['charge'])>1e-6):
        raise ValueError(name+' charge verification failed.')
    positions=model.positions.value_in_unit(u.angstrom)
    available={a.index for a in selected}
    particles={}
    for i in data['selected']:
        key,line=data['rows'][i]
        matches=[a.index for a in selected if a.index in available and a.name==key[4] and
                 a.element.symbol.upper()==key[5] and math.dist(positions[a.index],_point(line))<1e-4]
        if len(matches)!=1:raise ValueError('Missing or ambiguous input-to-system atom map.')
        particles[i]=matches[0]
        available.remove(matches[0])
    mg=particles.get(data['mg'])
    if mg is not None and (not math.isfinite(charge(mg)) or abs(charge(mg)-2)>1e-6 or
            any(mg in (a.index,b.index) for a,b in model.topology.bonds())):
        raise ValueError('Only nonbonded Mg2+ is supported.')
    bonded=set()
    counts={}
    ids=set(ligand.values())
    for kind,n in [(HarmonicBondForce,2),(HarmonicAngleForce,3),(PeriodicTorsionForce,4)]:
        count=0
        for f in forces:
            if not isinstance(f,kind):continue
            total,get={2:('getNumBonds','getBondParameters'),3:('getNumAngles','getAngleParameters'),
                       4:('getNumTorsions','getTorsionParameters')}[n]
            for j in range(getattr(f,total)()):
                params=getattr(f,get)(j)
                if not ids.issuperset(params[:n]):continue
                if not all(math.isfinite(float(getattr(v,'_value',v))) for v in params[n:]):
                    raise ValueError('Nonfinite '+name+' parameter.')
                if n==2:bonded.add(frozenset(params[:2]))
                count+=1
        counts[kind.__name__]=count
        if not count:raise ValueError('Missing '+name+' bonded terms.')
    if any(frozenset((ligand[a],ligand[b])) not in bonded for a,b,_ in preset['edges']):
        raise ValueError('Unparameterized '+name+' heavy-atom bond.')
    return dict(template=f"CHARMM36 {name}{-preset['charge']}-",charge=preset['charge'],parameters=counts,xml=sha(xml),
                waterXml=sha((root/'charmm36/water.xml').read_bytes()),bondOrders=preset['bonds'],
                mapping=sorted([i,j] for i,j in particles.items()),magnesium=mg,waters=len(data['shell']),
                hydrogens=sorted(h for h,_ in HYDROGENS),phosphateCharges=expected)


def _distances(xyz,index,box):
    """Nearest Mg distances for the short 2.55 Å shell in reduced OpenMM cells."""
    import numpy as np
    delta=np.asarray(xyz)-xyz[index]
    if box is not None:
        # OpenMM stores the reduced box vectors in rows. Wrap the final axis
        # first, so shear is removed before checking the shorter axes.
        for axis in (2,1,0):
            delta-=np.rint(delta[:,axis:axis+1]/box[axis][axis])*np.asarray(box[axis])
    return np.linalg.norm(delta,axis=1)*10


def _label(key):
    return key[0]+':'+str(key[1])+key[2]+' '+key[3]+' '+key[4]

def finish(data,record,model,xyz,protein):
    """Report original coordination contacts after minimization without inventing bonds."""
    positions={i:j for i,j in record['mapping']}
    if data['mg'] is not None:
        from openmm import unit as u
        vectors=model.topology.getPeriodicBoxVectors()
        distances=_distances(xyz,record['magnesium'],vectors.value_in_unit(u.nanometer) if vectors is not None else None)
        particles=list(model.topology.atoms())
        index={}
        for a in particles[:protein]:
            r=a.residue
            index[(r.chain.id,int(r.id),r.insertionCode.strip(),a.name)]=a.index
        details=[]
        for i,d in data['coord'].items():
            key=data['rows'][i][0]
            j=positions.get(i,index.get((*key[:3],key[4])))
            if j is None:raise ValueError('Missing coordination partner after minimization.')
            details.append(dict(label=_label(key),particle=j,input_A=d,minimized_A=float(distances[j])))
        record['coordination']=details
        nearby=[]
        known={entry['particle'] for entry in details}
        for j in (distances<=2.55).nonzero()[0].tolist():
            a=particles[j]
            if j==record['magnesium'] or j in known or a.element.symbol=='H':
                continue
            r=a.residue
            label=_label((r.chain.id,r.id,r.insertionCode.strip(),r.name,a.name))
            nearby.append(dict(label=label,particle=j,element=a.element.symbol,minimized_A=float(distances[j])))
        record['coordinationAdded']=nearby
    _geometry({name:[10*x for x in xyz[positions[i]]] for name,i in data['nuc'].items()},data['preset'])
    return record


def review(raw,model,mapping,info,scope=SCOPE):
    data=parse(raw,scope)
    preset=data['preset']
    state=preset['name']+str(-preset['charge'])
    record=model['complex'].get('cofactor',{})
    particles=dict(record.get('mapping',[]))
    if (record.get('template')!='CHARMM36 '+state+'-' or record.get('charge')!=preset['charge']
            or record.get('bondOrders')!=preset['bonds'] or record.get('waters')!=len(data['shell'])
            or sorted(particles)!=data['selected'] or len(set(particles.values()))!=len(particles)
            or any(not model['nprotein']<=i<model['atoms'] for i in particles.values())
            or record.get('magnesium')!=particles.get(data['mg'])
            or len(record.get('coordination',[]))!=len(data['coord'])):
        raise ValueError('Nucleotide or magnesium audit does not match the submitted system.')
    for i in particles:
        if mapping[i]!=[i,None,'excluded']:raise ValueError('Changed ligand map.')
        mapping[i]=[i,None,'retained-component']
    info['excluded']-=len(particles)
    waters='water' if record['waters']==1 else 'waters'
    info['summary']=info['summary'].rstrip()+f" {state}− retained with CHARMM36. {record['waters']} coordinating {waters} retained. Protein-only playback."
    if data['mg'] is not None:
        original=record['coordination']
        added=record.get('coordinationAdded',[])
        for (i,d),entry in zip(data['coord'].items(),original):
            if (entry['label']!=_label(data['rows'][i][0]) or abs(d-entry['input_A'])>1e-5
                    or not math.isfinite(entry['input_A']) or not math.isfinite(entry['minimized_A'])
                    or entry['particle']!=particles.get(i,mapping[i][1])):
                raise ValueError('Magnesium donor record differs from the input and system atom map.')
        if (any(not 0<=v['minimized_A']<=2.55 or not 0<=v['particle']<model['atoms'] for v in added)
                or len({v['particle'] for v in original+added})!=len(original)+len(added)):
            raise ValueError('Inconsistent minimized magnesium shell.')
        lost=sum(d['minimized_A']>2.55 for d in original)
        info['summary']+=f' Nonbonded Mg²⁺ · {lost} of {len(data["coord"])} input oxygen neighbors moved beyond 2.55 Å.'
        if added:
            nearby='neighbor' if len(added)==1 else 'neighbors'
            info['summary']+=f' {len(added)} new heavy-atom {nearby} entered the 2.55 Å shell.'
        if lost:
            info['issues'].append('Mg coordination changed on minimization. Review the contact distances and revise the input.')
        if any(v['minimized_A']<1.65 for v in original+added):
            info['issues'].append('Severe overlap in the minimized Mg²⁺ shell.')
        if any(v['element']!='O' for v in added) or len(original)-lost+len(added)>6:
            info['issues'].append('Unsupported non-oxygen neighbor or more than six donors at minimized Mg²⁺.')
        if info['issues']:info['ok']=False
