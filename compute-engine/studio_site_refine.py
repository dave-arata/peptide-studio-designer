"""Restrained local CPU refinement of a frozen, complete protein chain.

The score is a potential energy in a temporary, protonated ff14SB system.
It does not measure binding, folding or stability.
"""
import hashlib
import io
import json
import math
from pathlib import Path
import random
import re

import studio_pdb

KIND='design_site_refine'
BACKBONE={'N','CA','C','O','OXT'}
SIDE={
 'ALA':'CB','ARG':'CB CG CD NE CZ NH1 NH2','ASN':'CB CG OD1 ND2','ASP':'CB CG OD1 OD2',
 'CYS':'CB SG','GLN':'CB CG CD OE1 NE2','GLU':'CB CG CD OE1 OE2','GLY':'',
 'HIS':'CB CG ND1 CD2 CE1 NE2','ILE':'CB CG1 CG2 CD1','LEU':'CB CG CD1 CD2',
 'LYS':'CB CG CD CE NZ','MET':'CB CG SD CE','PHE':'CB CG CD1 CD2 CE1 CE2 CZ',
 'PRO':'CB CG CD','SER':'CB OG','THR':'CB OG1 CG2','TRP':'CB CG CD1 CD2 NE1 CE2 CE3 CZ2 CZ3 CH2',
 'TYR':'CB CG CD1 CD2 CE1 CE2 CZ OH','VAL':'CB CG1 CG2'}
RESTRAINT=1000.0  # kJ/(mol nm²)
MAX_BYTES=2_000_000


def specs():
    return [dict(id=KIND,title='Local residue refinement',resource='cpu',env='main',
        description='Restrained OpenMM minimization on local CPU. Use a complete standard heavy-atom chain with OXT. The original stays unchanged.',
        fields=[
            dict(key='peptide',kind='peptide',label='Peptide or protein',options=[],allowPdb=True,models=True,default=''),
            dict(key='sites',kind='text',label='Residue indices',default='',
                 help='Comma-separated, starting at zero in file order. Up to 32 side chains, or 1–12 consecutive internal loop residues.'),
            dict(key='backbone',kind='bool',label='Include loop backbone',default=False),
            dict(key='entryId',kind='text',label='Source entry ID',default='',optional=True,
                 help='Leave blank outside Designer.'),
            dict(key='revision',kind='int',label='Source revision',default=0,min=0,max=2147483647),
            dict(key='digest',kind='text',label='PDB SHA-256',default='',optional=True,
                 help='Filled by Designer. Clear this field if selecting another PDB.')])]


def sha(data):
    return hashlib.sha256(data).hexdigest()


def selection(sites,backbone):
    if type(backbone) is not bool or not isinstance(sites,list) or not 1<=len(sites)<=(12 if backbone else 32):
        raise ValueError('Choose 1–32 side chains or 1–12 internal loop residues.')
    if any(type(i) is not int or not 0<=i<600 for i in sites) or len(set(sites))!=len(sites):
        raise ValueError('Use distinct zero-based residue indices between 0 and 599.')
    if backbone and (min(sites)==0 or max(sites)-min(sites)+1!=len(sites)):
        raise ValueError('Loop residues must be consecutive and internal.')
    return sites


def identity(entry,revision):
    if not isinstance(entry,str) or not re.fullmatch(r'[A-Za-z0-9_.:-]{1,128}',entry):
        raise ValueError('Invalid Designer entry ID.')
    if type(revision) is not int or not 0<=revision<=2147483647:
        raise ValueError('Invalid source revision.')


def inspect(raw,sites,backbone):
    if not 0<len(raw)<=MAX_BYTES:
        raise ValueError('Use a PDB input of up to 2 MB.')
    try:
        text=raw.decode('utf8')
    except UnicodeError:
        raise ValueError('Invalid PDB text.') from None
    seen=set()
    serials=set()
    rows=[]
    residues=[]
    terminated=False
    for line in text.splitlines():
        record=line[:6].strip()
        if record in ('HETATM','LINK','SSBOND','CONECT','MODEL','ENDMDL','MODRES'):
            raise ValueError('Use one standard chain without ligands, water, disulfides, extra bonds or model records.')
        if record in ('TER','END'):
            terminated=True
        if record!='ATOM':
            continue
        if not line.startswith('ATOM  ') or terminated or len(line)<54 or line[16]!=' ':
            raise ValueError('Check chain breaks, atom records and alternative locations.')
        name=line[12:16].strip()
        res=line[17:20]
        key=line[21:27]
        serial=int(line[6:11])
        point=tuple(float(line[j:j+8]) for j in (30,38,46))
        occupancy=float(line[54:60].strip() or 1)
        if res not in SIDE or not name or name[0] not in 'NCOS' or line[76:78].strip() not in ('',name[0]) or line[78:80].strip():
            raise ValueError('Use standard heavy atoms only. Remove hydrogens, modified residues and explicit charges.')
        if serial in serials or serial<1 or not 0<occupancy<=1 or not all(math.isfinite(v) for v in point):
            raise ValueError('Check atom serials, occupancies and coordinates.')
        serials.add(serial)
        if not residues or key!=residues[-1][0]:
            if key in seen or len(residues)>=600 or (residues and key[0]!=residues[0][0][0]):
                raise ValueError('Select one chain with distinct positions, up to 600 residues.')
            int(key[1:5])
            seen.add(key)
            residues.append((key,res,{}))
        _,label,atoms=residues[-1]
        if res!=label or name in atoms:
            raise ValueError('Resolve repeated atoms or alternative residue identities.')
        atoms[name]=point
        rows.append((len(residues)-1,serial,name,point))
    if len(residues)<2 or max(sites)>=len(residues)-(1 if backbone else 0):
        raise ValueError('Choose existing residues on a chain with at least two residues. Loops require an anchor on each side.')
    sulfurs=[]
    for i,(_,res,atoms) in enumerate(residues):
        expected=set(SIDE[res].split())|{'N','CA','C','O'}
        if i==len(residues)-1:
            expected.add('OXT')
        if set(atoms)!=expected:
            raise ValueError(f'Check heavy atoms at index {i} ({res}). A complete chain requires terminal OXT.')
        if i and not 1<=math.dist(residues[i-1][2]['C'],atoms['N'])<=1.8:
            raise ValueError(f'Resolve the peptide break before index {i}.')
        if 'SG' in atoms:
            if any(math.dist(pt,atoms['SG'])<=3 for pt in sulfurs):
                raise ValueError('Disulfides or closely spaced cysteine sulfurs require separate review.')
            sulfurs.append(atoms['SG'])
    moving=[i for i,(ri,_,name,_) in enumerate(rows) if ri in sites and (backbone or name not in BACKBONE)]
    if not moving:
        raise ValueError('No side-chain heavy atoms were selected.')
    return rows,moving


def inputs(p):
    try:
        sites=[int(i.strip()) for i in p['sites'].split(',') if i.strip().isdigit()]
        if len(sites)!=len(p['sites'].split(',')):
            raise ValueError()
    except (ValueError,AttributeError):
        raise ValueError('Use comma-separated zero-based residue indices.') from None
    selection(sites,p['backbone'])
    if p['entryId'] or p['revision']:
        identity(p['entryId'],p['revision'])
    path=Path(p['peptide'])
    if path.parent.resolve()!=studio_pdb.CACHE.resolve() or path.stat().st_size>MAX_BYTES:
        raise ValueError('Use a cached PDB of up to 2 MB.')
    raw=path.read_bytes()
    if sha(raw)!=p['digest']:
        raise ValueError('Coordinates changed after submission. Reopen the original model.')
    rows,moving=inspect(raw,sites,p['backbone'])
    return raw,sites,rows,moving


def validate(kind,p):
    if kind!=KIND:
        raise ValueError('Unknown refinement task.')
    import studio_designer
    studio_designer.require_openmm()
    if not p['digest']:
        p['digest']=sha(Path(p['peptide']).read_bytes())
    inputs(p)


def submit(q,req):
    text=req.get('pdb')
    if not isinstance(text,str) or len(text)>MAX_BYTES:
        raise ValueError('Provide PDB coordinates.')
    raw=text.encode('utf8')
    identity(req.get('entryId'),req.get('revision'))
    sites=selection(req.get('sites'),req.get('backbone'))
    inspect(raw,sites,req['backbone'])
    p=dict(peptide=studio_pdb.store(raw,'Refinement'),digest=sha(raw),entryId=req['entryId'],
           revision=req['revision'],sites=','.join(map(str,sites)),backbone=req['backbone'])
    task='Loop' if p['backbone'] else 'Side chains'
    return q.submit(dict(kind=KIND,params=p,name=f'{task} · local refinement · r{p["revision"]}',target='local',hold=False))


def minimize(raw,rows,moving):
    import openmm as mm
    from openmm import app,unit
    cpu=mm.Platform.getPlatformByName('CPU')
    cpu.setPropertyDefaultValue('Threads','2')
    random.seed(2401)
    pdb=app.PDBFile(io.StringIO(raw.decode('utf8')))
    if pdb.topology.getNumChains()!=1 or pdb.topology.getNumAtoms()!=len(rows):
        raise ValueError('Chain or atom count changed during PDB readback.')
    for a, (ri,serial,name,point) in zip(pdb.topology.atoms(),rows):
        if (a.residue.index,int(a.id),a.name)!=(ri,serial,name) or math.dist(
                pdb.positions[a.index].value_in_unit(unit.angstrom),point)>1e-5:
            raise ValueError('PDB atom mapping is ambiguous.')
    print('PROGRESS 20 Preparing temporary hydrogens',flush=True)
    model=app.Modeller(pdb.topology,pdb.positions)
    ff=app.ForceField('amber14/protein.ff14SB.xml')
    model.addHydrogens(ff,pH=7.0,platform=cpu)
    system=ff.createSystem(model.topology,nonbondedMethod=app.CutoffNonPeriodic,nonbondedCutoff=1.2*unit.nanometer,
                           constraints=None,removeCMMotion=False)
    index={(a.residue.index,a.name):a.index for a in model.topology.atoms() if a.element!=app.element.hydrogen}
    if len(index)!=len(rows) or any((ri,name) not in index for ri,_,name,_ in rows):
        raise ValueError('Hydrogen preparation changed the input heavy atoms.')
    movable={index[rows[i][0],rows[i][2]]:i for i in moving}
    # A hydrogen is free only if attached to a mobile heavy atom.
    free=set(movable)
    for a,b in model.topology.bonds():
        if a.index in movable and b.element==app.element.hydrogen:
            free.add(b.index)
        if b.index in movable and a.element==app.element.hydrogen:
            free.add(a.index)
    restraints=mm.CustomExternalForce('0.5*k*((x-x0)^2+(y-y0)^2+(z-z0)^2)')
    restraints.addGlobalParameter('k',RESTRAINT)
    for name in ('x0','y0','z0'):
        restraints.addPerParticleParameter(name)
    for atom in model.topology.atoms():
        i=atom.index
        if i not in free:
            system.setParticleMass(i,0)
        if i in movable:
            restraints.addParticle(i,model.positions[i].value_in_unit(unit.nanometer))
    system.addForce(restraints)
    print('PROGRESS 65 Restrained OpenMM minimization',flush=True)
    context=mm.Context(system,mm.VerletIntegrator(.001),cpu,{'Threads':'2'})
    context.setPositions(model.positions)
    def energy():
        return float(context.getState(getEnergy=True).getPotentialEnergy().value_in_unit(unit.kilojoule_per_mole))
    before=energy()
    mm.LocalEnergyMinimizer.minimize(context,10,180)
    after=energy()
    if not math.isfinite(before+after) or after>before+.001:
        raise ValueError('Energy did not decrease reliably. No edit applied.')
    xyz=context.getState(getPositions=True).getPositions().value_in_unit(unit.angstrom)
    coordinates=[]
    for i,(ri,serial,name,pt) in enumerate(rows):
        pos=xyz[index[ri,name]]
        if not all(math.isfinite(n) for n in pos):
            raise ValueError('Non-finite coordinates.')
        if index[ri,name] not in movable:
            if math.dist(pos,pt)>1e-5:
                raise ValueError('A fixed atom changed during refinement.')
            continue
        coordinates.append(dict(i=i,serial=serial,name=name,x=pos[0],y=pos[1],z=pos[2]))
    return dict(coordinates=coordinates,before=before,after=after,openmm=mm.__version__)


def verify(report,rows,moving):
    xyz=report['coordinates']
    if not isinstance(xyz,list) or len(xyz)!=len(moving):
        raise ValueError('Changed atom count.')
    for a,i in zip(xyz,moving):
        if (a['i'],a['serial'],a['name'])!=(i,rows[i][1],rows[i][2]) or any(not math.isfinite(a[k]) for k in 'xyz'):
            raise ValueError('Result contains unexpected atoms or non-finite values.')
    if not math.isfinite(report['before']+report['after']) or report['after']>report['before']+.001:
        raise ValueError('Invalid refinement energy.')


def edited_pdb(raw,coordinates):
    # Keep fixed records byte-identical. The report retains full precision.
    edits={p['i']:p for p in coordinates}
    lines=raw.splitlines(keepends=True)
    i=0
    for j,line in enumerate(lines):
        if line.startswith(b'ATOM  '):
            if i in edits:
                loc=''.join(f"{edits[i][k]:8.3f}" for k in 'xyz').encode('ascii')
                if len(loc)!=24:
                    raise ValueError('Refined position exceeds PDB field limits.')
                lines[j]=line[:30]+loc+line[54:]
            i+=1
    return b''.join(lines)


def run(kind,p,out):
    import studio_queue as q
    if kind!=KIND:
        raise ValueError('Unknown refinement task.')
    raw,sites,rows,moving=inputs(p)
    print('PROGRESS 5 Structure and scope verified',flush=True)
    result=minimize(raw,rows,moving)
    verify(result,rows,moving)
    model=edited_pdb(raw,result['coordinates'])
    inspect(model,sites,p['backbone'])
    result.update(params=p,method='AMBER ff14SB, pH 7 temporary hydrogens, 1.2 nm nonperiodic cutoff',
                  restraintK=RESTRAINT,units='kJ/mol',modelHash=sha(model))
    blob=json.dumps(result,allow_nan=False,indent=2).encode()
    (out/'site-refined.pdb').write_bytes(model)
    (out/'site-refinement.json').write_bytes(blob)
    with q.db(True) as c:
        row=c.execute('SELECT params FROM jobs WHERE id=? AND kind=?',(out.name,kind)).fetchone()
        if not row or json.loads(row['params'])!=p or q.folder({'id':out.name}).resolve()!=out.resolve():
            raise ValueError('The source job changed.')
        q.put(c,'site-refine:'+out.name,sha(blob))
    print('PROGRESS 100 Saved local refinement and source identity',flush=True)


def result(q,req):
    key=req.get('id')
    if not isinstance(key,str) or not re.fullmatch('[a-f0-9]{32}',key):
        raise ValueError('Invalid local refinement ticket.')
    with q.db() as c:
        row=c.execute('SELECT * FROM jobs WHERE id=? AND kind=?',(key,KIND)).fetchone()
        digest=q.setting(c,'site-refine:'+key)
    if not row:
        raise ValueError('Local refinement job unavailable.')
    p=json.loads(row['params'])
    raw,sites,rows,moving=inputs(p)
    reply=dict(id=key,state=row['state'],progress=row['pct'],message=row['message'],entryId=p['entryId'],
               revision=p['revision'],digest=p['digest'],sites=sites,backbone=p['backbone'])
    if row['state']=='Complete':
        folder=q.folder(row)
        path=folder/'site-refinement.json'
        if path.stat().st_size>500000:
            raise ValueError('Unexpected report size.')
        blob=path.read_bytes()
        if sha(blob)!=digest:
            raise ValueError('Refinement report changed after completion.')
        data=json.loads(blob)
        model=folder/'site-refined.pdb'
        if data['params']!=p or model.stat().st_size>MAX_BYTES or sha(model.read_bytes())!=data['modelHash']:
            raise ValueError('Model or job inputs changed.')
        verify(data,rows,moving)
        reply.update({k:data[k] for k in ('coordinates','before','after','units','method','openmm','restraintK')})
    return reply
