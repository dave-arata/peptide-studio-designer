"""Restrained OpenMM side-chain relaxation in a temporary CPU-only system.

Coordinates are passed in Angstrom. No new hydrogens are added to the project.
The energies describe this particular in-vacuo model, never affinity or stability.
"""
import io
import json
import math
import random
import sys

def relax(data):
    import openmm as mm
    from openmm import app, unit
    raw=data['pdb']
    ri=int(data['ri'])
    if not 0<len(raw)<2_000_000 or not 0<=ri<2000:
        raise ValueError('Choose a smaller protein and one side chain.')
    lines=raw.splitlines()
    if any(s.startswith(('HETATM','LINK  ','SSBOND','CONECT')) for s in lines):
        raise ValueError('Requires a standard chain without heterogens, disulfides or extra covalent links.')
    if any(s.startswith('ATOM  ') and (s[16]!=' ' or s[76:78].strip() in ('H','D','T')) for s in lines):
        raise ValueError('Use a heavy-atom model without alternative locations.')
    pdb=app.PDBFile(io.StringIO(raw))
    residues=list(pdb.topology.residues())
    if pdb.topology.getNumChains()!=1 or len(residues)>250 or ri>=len(residues):
        raise ValueError('This calculation supports one complete chain of up to 250 residues.')
    atoms=list(pdb.topology.atoms())
    if len(atoms)!=sum(s.startswith('ATOM  ') for s in lines):
        raise ValueError('OpenMM changed the input atom count. Resolve ambiguous sites first.')
    if any(a.name=='SG' and b.name=='SG' for a,b in pdb.topology.bonds()):
        raise ValueError('Disulfides are unsupported by this local refinement.')
    for a,b in zip(residues,residues[1:]):
        x=next(t for t in a.atoms() if t.name=='C')
        y=next(t for t in b.atoms() if t.name=='N')
        if math.dist(pdb.positions[x.index].value_in_unit(unit.angstrom),
                     pdb.positions[y.index].value_in_unit(unit.angstrom))>1.8:
            raise ValueError('Resolve chain breaks before relaxation.')
    heavy={a.name:a.index for a in residues[ri].atoms() if a.name not in ('N','CA','C','O','OXT')}
    if not heavy:
        raise ValueError('No side-chain heavy atoms at this site.')
    # Force both proton placement and minimization to run on the CPU.
    random.seed(5079)
    ff=app.ForceField('amber14/protein.ff14SB.xml')
    platform=mm.Platform.getPlatformByName('CPU')
    platform.setPropertyDefaultValue('Threads','1')
    m=app.Modeller(pdb.topology,pdb.positions)
    m.addHydrogens(ff,pH=7.0,platform=platform)
    system=ff.createSystem(m.topology,nonbondedMethod=app.NoCutoff,constraints=None,removeCMMotion=False)
    variable={}
    for a in m.topology.atoms():
        if a.residue.index!=ri or (a.element!=app.element.hydrogen and a.name not in heavy):
            system.setParticleMass(a.index,0)
        elif a.element!=app.element.hydrogen:
            variable[a.index]=a.name
    if set(variable.values())!=set(heavy):
        raise ValueError('Atom identity changed during preparation.')
    integrator=mm.VerletIntegrator(0.001)
    context=mm.Context(system,integrator,platform,{'Threads':'1'})
    context.setPositions(m.positions)
    def energy():
        return float(context.getState(getEnergy=True).getPotentialEnergy().value_in_unit(unit.kilojoule_per_mole))
    start=energy()
    mm.LocalEnergyMinimizer.minimize(context,10,150)
    end=energy()
    if not math.isfinite(start+end) or end>start+0.001:
        raise ValueError('No reliable energy decrease. Coordinates were left unchanged.')
    xyz=context.getState(getPositions=True).getPositions().value_in_unit(unit.angstrom)
    return dict(engine='OpenMM',version=mm.__version__,before=start,after=end,
                positions={name:list(xyz[i]) for i,name in variable.items()})

if __name__=='__main__':
    try:
        print(json.dumps(relax(json.load(sys.stdin)),allow_nan=False))
    except Exception as exc:
        print(json.dumps({'error':str(exc)[:340] or 'The chain is incomplete or unsupported.'}))
        sys.exit(1)
