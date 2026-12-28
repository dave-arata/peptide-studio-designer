"""Isolated OpenMM jobs for Peptide Studio. Catalog imports use only the standard library."""
import gc
import hashlib
import importlib.util
import json
import math
import os
from pathlib import Path
import random
import shutil
import statistics
import time

BASE = Path(__file__).resolve().parent
PEPTIDES={}
AUTO='Imported PDB'
BUILD = 'Build a new system'
SETUP = 'Use a Studio preparation'
EXTEND = 'Extend a Studio dynamics job'
MODES = {'Standard':('true','false'), 'Spin wait':('false','false'),
         'Serial PME':('true','true'), 'Spin and serial PME':('false','true')}
TRIALS = ('Checkpoint throughput', 'Single vs paired contexts', 'CUDA tuning')
MD, PREP, BENCH = 'md_dynamics','md_prepare','md_benchmark'


def field(key,label,kind,default,help='',**kwargs):
    return dict(key=key,label=label,kind=kind,default=default,help=help,**kwargs)


def number(key,label,default,lo,hi,help='',**kwargs):
    return field(key,label,'int' if isinstance(default,int) else 'float',default,
                 help,min=lo,max=hi,**kwargs)


def choice(key,label,options,help='',**kwargs):
    return field(key,label,'choice',options[0],help,options=list(options),**kwargs)


def preset(name,**values):
    return dict(name=name,values=values)


def specs():
    peptide=field('peptide','Peptide','peptide','','Choose a protein chain, * for a protein complex or @ATP / @ADP for a CHARMM36 nucleotide preset.',options=[],allowPdb=True)
    chain=field('chain','PDB chain','text','','Leave blank for the first chain. Use * for a protein complex, @ATP for ATP4- or @ADP for ADP3- with all chains and optional nonbonded Mg2+ (CHARMM36).',optional=True,when={'peptide':'__pdb__'})
    platform=[choice('platform','OpenMM platform',['CPU','CUDA'],'CUDA uses the selected GPU. Native restarts require the original device and OpenMM version.'),
              number('threads','CPU threads',1,1,max(1,os.cpu_count() or 1),when={'platform':'CPU'})]
    setup=[
        number('setup_seed','Preparation seed',673690,1,2147483646),
        number('ph','Protonation pH',7.4,2,12),
        number('padding','Water padding (nm)',1.1,1,2.5,'Small peptide boxes expand if needed for the PME cutoff.'),
        number('salt','NaCl (M)',0.15,0,1),
        choice('box','Box shape',['dodecahedron','cube','octahedron']),
        number('cutoff','PME cutoff (nm)',1.0,0.8,1.4),
        number('ewald','PME error tolerance',0.0005,0.00001,0.005),
        number('iterations','Minimization steps',1800,100,20000,'Amber14 or CHARMM36 for @ATP and @ADP. Rigid water, H-bond constraints. Tolerance 10 kJ/mol/nm.')]
    sources=[choice('source','Starting system',[BUILD,SETUP,EXTEND],'Prepare a PDB or reuse a previous preparation or run.'),
             field('previous','Previous job folder','folder','','Select the job output containing models/ and protocol.json.',
                   when={'source':[SETUP,EXTEND]}),chain,
             *[dict(f,when={'source':BUILD}) for f in setup]]
    settings=[number('production_ns','Production (ns)',25.0,0.001,1000,'Total per run including any earlier production, excluding equilibration.'),
              number('first','First run number',1,1,9999),
              number('replicas','Runs per peptide',1,1,32,'Each run has distinct thermostat, barostat and velocity seeds.'),
              number('seed','Seed base',93000,1,2147400000,
                     'The seed for each run adds 3 times the run number.'),
              number('eq_ps','Equilibration (ps)',200,0,5000),
              number('interval','Checkpoint (ps)',20,1,1000,'Two recent native checkpoints are kept. Each matching trajectory block stays on disk.'),
              number('eq_stride','Equilibration frames (ps)',1,1,100),
              number('stride','Production frames (ps)',2,1,100),
              number('round_ps','Switch runs after (ps)',0,0,1000000,'Zero finishes one run at a time. '),
              number('temp','Temperature (K)',310.0,270,350),
              number('pressure','Pressure (bar)',1.0,0.1,10),
              number('barostat','Barostat period (steps)',25,1,500),
              number('friction','Langevin friction (1/ps)',1.0,0.01,20),
              choice('dt','Time step (fs)',['2','1','0.5'],'Langevin middle. Constraint tolerance 0.00001.'),
              number('strong_ps','First restraint ends (ps)',40,0,5000),
              number('weak_ps','Second restraint ends (ps)',80,0,5000),
              number('strong','First restraint (kJ/mol/nm²)',500.0,0,5000),
              number('weak','Second restraint (kJ/mol/nm²)',100.0,0,5000),
              choice('mode','CUDA synchronization',list(MODES),when={'platform':'CUDA'}),
              field('portable','Save portable state too','bool',True,'Also save a compressed OpenMM XML state for the last two blocks. Native checkpoints are used for resumes.')]
    presets=[]
    bench=[choice('trial','Timing protocol',TRIALS),
           number('seed','Timing seed',6050123,1,2147483600),
           number('warmup','Warm-up steps',1000,1,10000),
           number('blocks','Blocks per trial',3,1,50),
           number('samples','Samples per block',10,1,100),
           number('steps','Steps per sample',1000,1,10000,'2 fs per step. Timing samples are excluded from the study.')]
    return [
        dict(id=MD,title='Dynamics',description='Checkpointed OpenMM runs. Each task uses a separate folder.',
             env='main',resource='gpu',fields=[peptide,*platform,*sources,*settings],presets=presets,pausable=True),
        dict(id=PREP,title='Protein preparation',description='Prepare a chain or complex, protonate, solvate and minimize.',
             env='main',resource='gpu',fields=[peptide,*platform,chain,*setup],
             presets=[]),
        dict(id=BENCH,title='OpenMM benchmark',description='Measure throughput on the selected computer. Timing samples are excluded from study data.',
             env='main',resource='gpu',fields=[dict(peptide,options=list(PEPTIDES)),*platform,chain,*bench],
             presets=[])]


def _defaults(task):
    return {f['key']:f['default'] for s in specs() if s['id']==task for f in s['fields']}


def _variants(peptide):
    return ['PDB']


def _sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _json(path):
    return json.loads(path.read_bytes())


def _seed(v,r,p):
    return p['seed']+3*r

def _ps(ns):
    return round(ns*1000)


def validate(task_id,params):
    p=_defaults(task_id) | params
    vs=_variants(p['peptide'])
    if 'PDB' in vs:
        path=Path(p['peptide'])
        if path.suffix.lower()!='.pdb' or not path.is_file():
            raise ValueError('Select a PDB file containing protein coordinates.')
        if len(p.get('chain','').strip())>1 and p['chain'].strip() not in ('@ATP','@ADP'):
            raise ValueError('Choose a chain, * for a protein complex, @ATP or @ADP for the nucleotide presets, or leave blank for the first chain.')
    if task_id==PREP or p.get('source')==BUILD:
        if p['padding']<p['cutoff']:
            raise ValueError('Water padding must reach at least the PME cutoff.')
    if task_id==BENCH and (len(vs)!=1 or (p['trial']==TRIALS[2] and p['platform']!='CUDA')):
        raise ValueError('Select one peptide. CUDA tuning requires CUDA.')
    if task_id!=MD:
        return
    eq,interval,prod=p['eq_ps'],p['interval'],_ps(p['production_ns'])
    if not math.isclose(prod,p['production_ns']*1000,rel_tol=0,abs_tol=1e-7):
        raise ValueError('Choose a production time with a whole number of picoseconds.')
    if not 0<=p['strong_ps']<=p['weak_ps']<=eq:
        raise ValueError('Both restraints must end during equilibration. Set both endpoints to zero to omit them.')
    if any(n % interval for n in (eq,prod,p['strong_ps'],p['weak_ps'],p['round_ps'])):
        raise ValueError('The checkpoint interval must divide both restraint endpoints, equilibration, production and round length.')
    if interval%p['stride'] or (eq and interval%p['eq_stride']):
        raise ValueError('Choose a checkpoint interval evenly divisible by each frame interval.')
    fixed=('platform','seed','eq_ps','interval','eq_stride','stride','temp','pressure','barostat',
           'dt','friction','strong_ps','weak_ps','strong','weak','threads' if p['platform']=='CPU' else 'mode')
    if p['source'] in (SETUP,EXTEND):
        path=Path(p['previous'])
        if not (path/'protocol.json').is_file():
            raise ValueError('Select a previous job output containing protocol.json.')
        prev=_json(path/'protocol.json')
        old_scope=prev.get('parameters',{}).get('chain','').strip()
        if 'PDB' in vs and old_scope!=p['chain'].strip() and {old_scope,p['chain'].strip()}&{'*','@ATP','@ADP'}:
            raise ValueError('Keep the original chain scope. Use * for an intact protein complex.')
        if any(v not in prev['variants'] for v in vs) or ('PDB' in vs and prev.get('pdb_sha256')!=_sha(Path(p['peptide']))):
            raise ValueError('The selected peptide does not match the earlier system.')
        for v in vs:
            if not (path/'models'/v/'model.json').is_file():
                raise ValueError('Preparation has not finished for '+v+'.')
        if p['source']==EXTEND:
            if prev['task']!=MD or prod<=prev['production_ps']:
                raise ValueError('Choose a completed dynamics run and a longer production target.')
            for key in fixed:
                if p[key]!=prev['parameters'][key]:
                    raise ValueError('Use the previous '+key+' setting to extend this trajectory.')
            for r in range(p['first'],p['first']+p['replicas']):
                if r not in prev['replicas']:
                    raise ValueError('Run number absent from the previous job.')


def _write(path,data):
    tmp=path.with_suffix(path.suffix+'.tmp')
    tmp.write_bytes(data if isinstance(data,bytes) else json.dumps(data,indent=2).encode())
    tmp.replace(path)


def _engine(p):
    # Register CUDA's bundled DLL paths without creating a CUDA context on CPU jobs.
    os.environ['OPENMM_CPU_THREADS']=str(p['threads'])
    from gpu import mm
    if p['platform']=='CUDA':
        sync,serial=MODES[p['mode']]
        props=dict(Precision='mixed',DeviceIndex='0',UseBlockingSync=sync,DisablePmeStream=serial)
    else:
        props={'Threads':str(p['threads'])}
    return mm, mm.Platform.getPlatformByName(p['platform']), props


def _prepare(p,out,v,engine):
    import numpy as np
    from openmm import app,unit as u
    from pdbfixer import PDBFixer
    mm,platform,props=engine
    folder=out/'models'/v
    random.seed(p['setup_seed'])
    np.random.seed(p['setup_seed'])
    special=None
    if v=='PDB' and p['chain'].strip() in ('@ATP','@ADP'):
        import studio_cofactor
        ff=studio_cofactor.forcefield()
    else:
        ff=app.ForceField('amber14-all.xml','amber14/tip3p.xml')
    ions=[]
    if v=='PDB':
        source=Path(p['peptide'])
        _write(folder/'input.pdb',source.read_bytes())
        chain=p['chain'].strip()
        if chain in ('@ATP','@ADP'):
            import io
            special=studio_cofactor.parse((folder/'input.pdb').read_text(encoding='utf8'),chain)
            fix=PDBFixer(pdbfile=io.StringIO(special['raw']),platform=platform)
        else:
            fix=PDBFixer(filename=str(folder/'input.pdb'),platform=platform)
        if chain in ('*','@ATP','@ADP'):
            import studio_topology
            ions=studio_topology.prepare_complex(special['raw'] if special else (folder/'input.pdb').read_text(encoding='utf8'),
                                                  fix,single=bool(special))
        else:
            chains=list(fix.topology.chains())
            chosen=next((c for c in chains if (not chain or c.id==chain) and
                         any(a.name=='CA' and a.element.symbol=='C' for a in c.atoms())),None)
            if chosen is None:
                raise ValueError('No matching protein chain with C-alpha atoms.')
            print('Selecting PDB chain',chosen.id,flush=True)
            fix.removeChains([i for i,c in enumerate(chains) if c!=chosen])
            fix.findNonstandardResidues()
            if fix.nonstandardResidues:
                print('Canonical replacements',[(r.name,r.id,x) for r,x in fix.nonstandardResidues],flush=True)
                fix.replaceNonstandardResidues()
            fix.removeHeterogens(False)
            fix.findMissingResidues()
            count=fix.topology.getNumResidues()
            fix.missingResidues={i:rs for i,rs in fix.missingResidues.items() if 0<i[1]<count}
            if not count or sum(map(len,fix.missingResidues.values()))>12:
                raise ValueError('Choose a resolved protein chain. At most 12 internal residues can be rebuilt.')
            print('Rebuilding missing internal residues',fix.missingResidues,flush=True)
            fix.findMissingAtoms()
        fix.addMissingAtoms(seed=p['setup_seed'])
        model=app.Modeller(fix.topology,fix.positions)
        model.delete([a for a in model.topology.atoms() if a.element==app.element.hydrogen])
        protonation=None
    chosen=model.addHydrogens(ff,pH=p['ph'],variants=protonation,platform=platform)
    residues=list(model.topology.residues())
    protein=model.topology.getNumAtoms()
    with (folder/'protein.pdb').open('w') as f:
        app.PDBFile.writeFile(model.topology,model.positions,f,keepIds=True)
    anchors=[a.index for a in model.topology.atoms() if a.name=='CA']
    if special:
        studio_cofactor.attach(model,special,ff,platform)
    if ions:
        studio_topology.add_ions(model,ions)
        print('Retaining',len(ions),'explicit nonbonded ions before solvation',flush=True)
    print('Solvating',v,protein,'protein atoms',flush=True)
    # OpenMM requires every diagonal box dimension to exceed twice the
    # nonbonded cutoff. Allow 10% extra room for barostat fluctuations.
    xyz=np.asarray(model.positions.value_in_unit(u.nanometer))
    center=(xyz.max(0)+xyz.min(0))/2
    radius=np.linalg.norm(xyz-center,axis=1).max()
    shortest={'cube':1,'dodecahedron':math.sqrt(0.5),'octahedron':math.sqrt(2/3)}
    width=2.2*p['cutoff']/shortest[p['box']]
    padding=max(p['padding'],min(width/2,width-2*radius))
    if padding>p['padding']:
        print(f'Water padding increased to {padding:.4f} nm for the PME cutoff.',flush=True)
    model.addSolvent(ff,model='tip3p',padding=padding*u.nanometer,boxShape=p['box'],
                     ionicStrength=p['salt']*u.molar,neutralize=True)
    system=ff.createSystem(model.topology,nonbondedMethod=app.PME,nonbondedCutoff=p['cutoff']*u.nanometer,
                           constraints=app.HBonds,rigidWater=True,ewaldErrorTolerance=p['ewald'])
    if special:
        received=studio_cofactor.check(model,system,protein,special)
    if ions:
        checked=studio_topology.check_ions(model,system,protein,ions)
    force=mm.CustomExternalForce('0.5*k_hold*periodicdistance(x,y,z,x0,y0,z0)^2')
    force.addGlobalParameter('k_hold',500.)
    for name in ('x0','y0','z0'):
        force.addPerParticleParameter(name)
    xyz=model.positions.value_in_unit(u.nanometer)
    for idx in anchors:
        force.addParticle(idx,xyz[idx])
    system.addForce(force)
    system.addForce(mm.MonteCarloBarostat(1*u.bar,310*u.kelvin,25))
    print('Minimizing',v,system.getNumParticles(),'atoms',flush=True)
    sim=app.Simulation(model.topology,system,mm.VerletIntegrator(0.001),platform,props)
    sim.context.setPositions(model.positions)
    sim.minimizeEnergy(tolerance=10*u.kilojoule_per_mole/u.nanometer,maxIterations=p['iterations'])
    state=sim.context.getState(positions=True,energy=True)
    xyz=state.getPositions(asNumpy=True).value_in_unit(u.nanometer)
    energy=state.getPotentialEnergy().value_in_unit(u.kilojoule_per_mole)
    if not np.isfinite(xyz).all() or not math.isfinite(energy):
        raise ValueError('Nonfinite minimization result.')
    audit={}
    if v=='PDB' and p['chain'].strip() in ('*','@ATP','@ADP'):
        audit['complex']=studio_topology.complex_audit((folder/'input.pdb').read_text(encoding='utf8'),
                                                      (folder/'protein.pdb').read_text(),xyz[:protein],p['chain'].strip())
        if special:
            audit['complex']['cofactor']=studio_cofactor.finish(special,received,model,xyz,protein)
        if ions:
            audit['complex']['ions']=checked
    np.save(folder/'start_nm.npy',xyz)
    with (folder/'minimized.pdb').open('w') as f:
        app.PDBFile.writeFile(model.topology,xyz*u.nanometer,f,keepIds=True)
    _write(folder/'system.xml',mm.XmlSerializer.serialize(system).encode())
    _write(folder/'model.json',dict(variant=v,atoms=system.getNumParticles(),nprotein=protein,
           potential_kjmol=energy,padding_nm=padding,reference_sha256=_sha(source),system_sha256=_sha(folder/'system.xml'),
           histidines={(r.chain.id+':'+r.id+r.insertionCode.strip() if audit else r.id):chosen[r.index]
                       for r in residues if r.name=='HIS'},**audit,
           openmm=mm.__version__,platform=p['platform']))


def _context(folder,seed,p,engine):
    import numpy as np
    from openmm import unit as u
    mm,platform,props=engine
    info=_json(folder/'model.json')
    if _sha(folder/'system.xml')!=info['system_sha256']:
        raise ValueError('The prepared system has changed.')
    system=mm.XmlSerializer.deserialize((folder/'system.xml').read_text())
    xyz=np.load(folder/'start_nm.npy',allow_pickle=False)
    if xyz.shape!=(system.getNumParticles(),3) or not np.isfinite(xyz).all():
        raise ValueError('Invalid initial coordinates.')
    for f in system.getForces():
        if isinstance(f,mm.MonteCarloBarostat):
            f.setRandomNumberSeed(seed+1)
            f.setDefaultTemperature(p['temp']*u.kelvin)
            f.setDefaultPressure(p['pressure']*u.bar)
            f.setFrequency(p['barostat'])
    integrator=mm.LangevinMiddleIntegrator(p['temp']*u.kelvin,p['friction']/u.picosecond,float(p['dt'])*u.femtosecond)
    integrator.setRandomNumberSeed(seed)
    integrator.setConstraintTolerance(1e-5)
    ctx=mm.Context(system,integrator,platform,props)
    ctx.setPositions(xyz)
    ctx.setVelocitiesToTemperature(p['temp']*u.kelvin,seed+2)
    ctx.applyConstraints(1e-5)
    ctx.applyVelocityConstraints(1e-5)
    info['dof']=3*system.getNumParticles()-system.getNumConstraints()-3
    return ctx,info


def _sample(ctx,info,steps):
    import numpy as np
    from openmm import unit as u
    ctx.getIntegrator().step(steps)
    state=ctx.getState(positions=True,energy=True,enforcePeriodicBox=False)
    xyz=state.getPositions(asNumpy=True).value_in_unit(u.nanometer)
    energy=state.getPotentialEnergy().value_in_unit(u.kilojoule_per_mole)
    temp=(2*state.getKineticEnergy()/(info['dof']*u.MOLAR_GAS_CONSTANT_R)).value_in_unit(u.kelvin)
    if not np.isfinite(xyz).all() or not math.isfinite(energy) or not 200<temp<425:
        raise ValueError(f'Invalid state at step {ctx.getStepCount()} ({temp:.2f} K).')
    box=state.getPeriodicBoxVectors(asNumpy=True).value_in_unit(u.nanometer)
    return xyz[:info['nprotein']].astype(np.float32),energy,temp,box


def _commit(ctx,info,folder,hold,times,rows,portable=False):
    import numpy as np
    end=times[-1]
    _write(folder/f'state_{end:07d}.chk',ctx.createCheckpoint())
    if portable:
        import gzip
        import openmm
        state=ctx.getState(positions=True,velocities=True,parameters=True,integratorParameters=True)
        _write(folder/f'state_{end:07d}.xml.gz',gzip.compress(openmm.XmlSerializer.serialize(state).encode(),compresslevel=1))
    xyz,energies,temps,boxes=zip(*rows)
    tmp=folder/'saving.npz'
    np.savez(tmp,xyz_nm=xyz,potential_kjmol=energies,temperature_K=temps,box_nm=boxes,
             time_ps=times,k_hold=hold,system=info['system_sha256'])
    tmp.replace(folder/f'part_{end:07d}.npz')


def _restore(ctx,info,folder,done,steps_per_ps):
    from openmm import unit as u
    import numpy as np
    with np.load(folder/f'part_{done:07d}.npz',allow_pickle=False) as part:
        if str(part['system'])!=info['system_sha256'] or part['time_ps'][-1]!=done:
            raise ValueError('Restart and trajectory have different systems or times.')
        last=part['xyz_nm'][-1]
    ctx.loadCheckpoint((folder/f'state_{done:07d}.chk').read_bytes())
    xyz=ctx.getState(positions=True).getPositions(asNumpy=True).value_in_unit(u.nanometer)
    if ctx.getStepCount()!=done*steps_per_ps or not np.allclose(xyz[:info['nprotein']],last,rtol=1e-6,atol=1e-6):
        raise ValueError('Native checkpoint does not match the final frame.')


def _paused(out):
    if (out/'pause.request').exists():
        _write(out/'paused',b'Paused at a safe boundary.')
        return True
    return False


def _space(out):
    if shutil.disk_usage(out).free<6*1024**3:
        raise OSError('Fewer than 6 GiB free. Free space before restarting from the last checkpoint.')


def _start(out,v,r,p):
    """Import archived blocks once, only into the private job directory."""
    key=f'{v}_{r}'
    folder=out/'runs'/key
    folder.mkdir(exist_ok=True,parents=True)
    if p['source']==EXTEND:
        source=Path(p['previous'])
        origin=source/'runs'/key
        earlier=_json(source/'protocol.json')
        initial=earlier['production_ps']+earlier['eq_ps']
        states=origin
    else:
        initial=0
    if initial and not (folder/'imported.json').exists():
        checkpoint=f'state_{initial:07d}.chk'
        if not (states/checkpoint).is_file():
            raise ValueError('Missing final native checkpoint for '+key)
        for t in range(p['interval'],initial+1,p['interval']):
            name=f'part_{t:07d}.npz'
            _write(folder/name,(origin/name).read_bytes())
        _write(folder/checkpoint,(states/checkpoint).read_bytes())
        _write(folder/'imported.json',dict(initial_ps=initial,source=str(origin),sha256=_sha(folder/checkpoint)))
    parts=sorted(int(f.stem.split('_')[1]) for f in folder.glob('part_*.npz'))
    done=parts[-1] if parts else 0
    if parts!=list(range(p['interval'],done+1,p['interval'])) or (done and not (folder/f'state_{done:07d}.chk').is_file()):
        raise ValueError('Incomplete trajectory or checkpoint for '+key)
    return done,initial


def _portable_start(folder, done):
    path=folder/'arrival.json'
    if not done or not path.exists():
        return None
    arrival=_json(path)
    if arrival['end']>done:
        raise ValueError('Missing part of the transferred trajectory.')
    if arrival['end']!=done:
        return None
    if (arrival['xml']!=_sha(folder/f'state_{done:07d}.xml.gz') or
            arrival['part']!=_sha(folder/f'part_{done:07d}.npz') or
            not 1<=arrival['seed']<=2147483644):
        raise ValueError('Transfer checkpoint integrity check failed.')
    return arrival


def _load_portable(ctx,info,folder,done,steps):
    """Portable continuation changes stochastic streams. Never load a foreign native checkpoint."""
    import numpy as np
    import gzip
    import openmm as mm
    from openmm import unit as u
    with gzip.open(folder/f'state_{done:07d}.xml.gz','rb') as f:
        raw=f.read(128*1024**2+1)
    if len(raw)>128*1024**2 or b'<!' in raw or b'<State ' not in raw[:512]:
        raise ValueError('Invalid portable OpenMM State.')
    state=mm.XmlSerializer.deserialize(raw.decode('utf-8'))
    if (state.getStepCount()!=done*steps or abs(state.getTime().value_in_unit(u.picosecond)-done)>1e-4 or
            state.getPositions(asNumpy=True).shape!=(info['atoms'],3)):
        raise ValueError('Different time, step or particle count in portable checkpoint.')
    ctx.setState(state)
    actual=ctx.getState(positions=True,velocities=True,parameters=True)
    xyz=actual.getPositions(asNumpy=True).value_in_unit(u.nanometer)
    if actual.getStepCount()!=done*steps or dict(actual.getParameters())!=dict(state.getParameters()):
        raise ValueError('Restored integrator step or force parameters changed.')
    for attr in ('getPositions','getVelocities','getPeriodicBoxVectors'):
        a=getattr(state,attr)(asNumpy=True)._value
        b=getattr(actual,attr)(asNumpy=True)._value
        if not np.isfinite(a).all() or not np.allclose(a,b,atol=1.e-5,rtol=1.e-6):
            raise ValueError('Portable checkpoint did not restore '+attr)
    with np.load(folder/f'part_{done:07d}.npz',allow_pickle=False) as part:
        if (str(part['system'])!=info['system_sha256'] or part['time_ps'][-1]!=done or
                not np.allclose(xyz[:info['nprotein']],part['xyz_nm'][-1],rtol=1.e-6,atol=1.e-5) or
                not np.allclose(actual.getPeriodicBoxVectors(asNumpy=True)._value,part['box_nm'][-1],atol=1.e-5)):
            raise ValueError('Portable State does not match the last saved frame.')
    print('Verified portable continuation at',done,'ps. Random streams restarted.',flush=True)


def _advance(out,p,engine,v,r,done,limit,progress):
    folder=out/'runs'/f'{v}_{r}'
    arrival=_portable_start(folder,done)
    seed=arrival['seed'] if arrival else _seed(v,r,p)
    ctx,info=_context(out/'models'/v,seed,p,engine)
    per_ps=int(1000/float(p['dt']))
    if arrival:
        _load_portable(ctx,info,folder,done,per_ps)
    elif done:
        _restore(ctx,info,folder,done,per_ps)
    while done<limit:
        if _paused(out):
            return
        _space(out)
        start=time.perf_counter()
        hold=p['strong'] if done<p['strong_ps'] else p['weak'] if done<p['weak_ps'] else 0
        ctx.setParameter('k_hold',hold)
        stride=p['eq_stride'] if done<p['eq_ps'] else p['stride']
        times=list(range(done+stride,done+p['interval']+1,stride))
        samples=[_sample(ctx,info,stride*per_ps) for _ in times]
        _commit(ctx,info,folder,hold,times,samples,p['portable'])
        for ext in ('chk','xml.gz'):
            (folder/f"state_{done-p['interval']:07d}.{ext}").unlink(missing_ok=True)
        rate=p['interval']*86.4/(time.perf_counter()-start)
        done=times[-1]
        progress(done,rate)


def _dynamics(out,p,engine,protocol):
    target=p['eq_ps']+protocol['production_ps']
    positions={}
    initial={}
    for r in protocol['replicas']:
        for v in protocol['variants']:
            if _paused(out):
                return
            _space(out)
            positions[v,r],initial[v,r]=_start(out,v,r,p)
    total=len(positions)*target-sum(initial.values())
    round_ps=p['round_ps'] or target
    for tick in range(round_ps,protocol['production_ps']+round_ps,round_ps):
        for (v,r),done in positions.items():
            if _paused(out):
                return
            limit=min(target,(initial[v,r] or p['eq_ps'])+tick)
            if done>=limit:
                continue
            def progress(end,rate):
                positions[v,r]=end
                pct=(sum(positions.values())-sum(initial.values()))*100/total
                print(f'PROGRESS {int(pct)} {v} run {r}, {end}/{target} ps, {rate:.2f} ns/day',flush=True)
            _advance(out,p,engine,v,r,done,limit,progress)
    if not _paused(out) and any(t!=target for t in positions.values()):
        raise RuntimeError('A scheduled trajectory did not reach its target.')


def _benchmark(out,v,p):
    import tempfile
    from concurrent.futures import ThreadPoolExecutor
    trial=p['trial']
    if trial==TRIALS[0]:
        modes=[('Standard',1)]
    elif trial==TRIALS[1]:
        modes=[('Standard',n) for n in (1,2,1)]
    else:
        modes=[(name,1) for name in [*MODES,*reversed(MODES)]]
    measurements=[]
    for i,(mode,count) in enumerate(modes):
        engine=_engine(dict(p,mode=mode))
        systems=[_context(out/'models'/v,p['seed']+3*j,p,engine) for j in range(count)]
        for ctx,info in systems:
            ctx.setParameter('k_hold',0)
            _sample(ctx,info,p['warmup'])
        del ctx,info
        def sample(pair):
            ctx,info=pair
            if trial==TRIALS[1]:
                _sample(ctx,info,p['steps']*p['samples'])
                return
            rows=[_sample(ctx,info,p['steps']) for _ in range(p['samples'])]
            if trial==TRIALS[0]:
                _commit(ctx,info,folder,0,list(range(1,len(rows)+1)),rows)
        with ThreadPoolExecutor(max_workers=count) as pool, tempfile.TemporaryDirectory(dir=out) as temp:
            folder=Path(temp)
            for block in range(p['blocks']):
                start=time.perf_counter()
                list(pool.map(sample,systems))
                elapsed=time.perf_counter()-start
                ps=count*p['steps']*p['samples']*.002
                rate=ps*86.4/elapsed
                measurements.append(dict(mode=mode,contexts=count,trial=i+1,block=block+1,
                                    seconds=elapsed,aggregate_ps=ps,ns_per_day=rate))
                pct=100*len(measurements)//(len(modes)*p['blocks'])
                print(f'PROGRESS {pct} {mode}, {count} context(s), {rate:.2f} ns/day',flush=True)
        del systems
        gc.collect()
    medians={f'{mode} x {count}':statistics.median(m['ns_per_day'] for m in measurements
             if m['mode']==mode and m['contexts']==count) for mode,count in modes}
    _write(out/'benchmark.json',dict(parameters=p,measurements=measurements,median_ns_day=medians))


def _model(out,v,p,engine):
    folder=out/'models'/v
    folder.mkdir(parents=True,exist_ok=True)
    files=('protein.pdb','system.xml','start_nm.npy')
    if not (folder/'model.json').is_file():
        if p['source']==BUILD or (p['source']==AUTO and v=='PDB'):
            _prepare(p,out,v,engine)
        else:
            origin=Path(p['previous'])/'models'/v
            pinned=_json(origin/'integrity.json')
            for name in files:
                if _sha(origin/name)!=pinned[name]:
                    raise ValueError(f'{v} input hash mismatch for {name}.')
                _write(folder/name,(origin/name).read_bytes())
            _write(folder/'model.json',(origin/'model.json').read_bytes())
    hashes={name:_sha(folder/name) for name in (*files,'model.json')}
    manifest=folder/'integrity.json'
    if manifest.exists() and _json(manifest)!=hashes:
        raise ValueError('Changed model inputs. Start a separate job.')
    _write(manifest,hashes)


def run(task_id,params,out):
    if task_id not in (PREP,MD,BENCH):
        raise ValueError('Unknown OpenMM job.')
    validate(task_id,params)
    out=Path(out)
    out.mkdir(parents=True,exist_ok=True)
    _space(out)
    p=_defaults(PREP) | _defaults(MD) | _defaults(task_id) | params
    if task_id==PREP:
        p['source']=BUILD
    if task_id==MD and _paused(out):
        return
    engine=_engine(p)
    variants=_variants(p['peptide'])
    protocol=dict(task=task_id,parameters=p,variants=variants,openmm=engine[0].__version__)
    if 'PDB' in variants:
        protocol['pdb_sha256']=_sha(Path(p['peptide']))
    if task_id==MD:
        reps=list(range(p['first'],p['first']+p['replicas']))
        seeds={f'{v}_{r}':dict(langevin=s,barostat=s+1,velocities=s+2)
               for v in variants for r in reps for s in [_seed(v,r,p)]}
        protocol.update(eq_ps=p['eq_ps'],production_ps=_ps(p['production_ns']),replicas=reps,seeds=seeds,
                        steps_per_ps=int(1000/float(p['dt'])))
    marker=out/'protocol.json'
    if marker.exists() and _json(marker)!=protocol:
        raise ValueError('Protocol changed. Use a new job folder.')
    _write(marker,protocol)
    for i,v in enumerate(variants):
        if task_id==MD and _paused(out):
            return
        pct=100*i//len(variants) if task_id==PREP else 0
        print(f'PROGRESS {pct} Preparing {v} with OpenMM {engine[0].__version__} on {p["platform"]}',flush=True)
        _model(out,v,p,engine)
    if task_id==MD:
        _dynamics(out,p,engine,protocol)
        if (out/'paused').exists():
            return
    elif task_id==BENCH:
        _benchmark(out,variants[0],p)
    print('PROGRESS 100 Finished',flush=True)
