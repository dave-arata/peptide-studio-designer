"""Public task catalog and reusable templates."""
from copy import deepcopy
FAMILIES={}
# Explicit registration keeps future project-specific methods out of Add task.
PUBLIC=('analysis_cpu_panel','analysis_structure_panel','analysis_template_panel','analysis_blind_recovery','analysis_docking_audit','analysis_flex_validation','analysis_geometry_study','analysis_boltz','analysis_site_sensitivity','analysis_cofold_pilot','analysis_state_study','prepare_ligand_states','prepare_conformers','analysis_context_study','analysis_normal_modes','analysis_helicity','analysis_feature_track','md_dynamics','dock_vina','partner_search','inspect','analysis_surface','analysis_variants','analysis_loops','analysis_volume','design_variant_fold','design_site_refine','design_numbering','design_relax','md_prepare','dock_prep_receptor',
        'dock_prep_ligand','library_build','library_search','md_benchmark','analysis_contacts',
        'analysis_pocket','analysis_torsion','analysis_extract','analysis_assay',
        'visual_compare','visual_viewer','visual_movie','analysis_replicas')
def family(engine):
    return engine


def saved_procedure(engine,p):
    return engine=='analysis_boltz' and p.get('study')=='Five-protein comparison'


def menu(catalog):
    result={key:deepcopy(catalog[key]) for key in PUBLIC}
    # Frozen controls are replayable from old records, not choices for a new calculation.
    inferred=[s for f in result['analysis_boltz']['fields'] if f['key']=='platform'
              for s in f['options'] if s not in ('Import Boltz-2 model','Import Chai-1 model')]
    for field in result['analysis_boltz']['fields']:
        if field['key']=='study':
            field.update(default='Predict complex',options=['Predict complex','Rank saved Vina poses'])
        if field['key']=='physics':
            field.update(default='With potentials',options=['With potentials','Without potentials','With and without potentials'])
        if field['key'] in ('physics','seed','samples'):
            field['when']['platform']=inferred
    for key in ('inspect','md_dynamics','md_prepare','md_benchmark'):
        s=result[key]
        s['presets']=[]
        s['description']={
            'md_dynamics':'Simulate one or more replicas with OpenMM. Set run length, sampling frequency and checkpoint intervals.',
            'md_prepare':'Repair a structure, add hydrogens and solvent, then minimize its energy with OpenMM.',
            'md_benchmark':'Measure throughput on the selected computer. Timing trials are separate from production runs.',
            'inspect':'Check chains, residue identities and nearby heavy-atom contacts in the first coordinate model.'
        }[key]
        for f in s['fields']:
            name=f['key']
            if name=='peptide':
                # Model names are data, supplied only to the protein input picker.
                f.update(label='Peptide or protein',default='',options=[],models=True,
                         help='Select a saved structure, search the Protein Data Bank or open a local PDB file.')
                if key!='inspect':
                    f['help']+=' Single-chain preparation removes ligands and may replace nonstandard residues. Choose the chain scope before submitting.'
            elif name=='chain' and key in ('md_prepare','md_dynamics'):
                f['help']='Blank keeps one chain. Use * for a protein complex. For all chains with one nucleotide and optional nonbonded Mg2+, use @ATP for ATP4- or @ADP for ADP3- (CHARMM36).'
            elif name=='positions':
                f.update(default='')
            elif name=='source':
                f['options']=[x for x in f['options'] if not x.startswith('Continue archived')]
                f['help']='Use an existing system or build a new one to customize preparation.'
            elif name=='round_ps':
                f['help']='Zero finishes one replica at a time.'
            elif name=='seed':
                f['help']='Use a new seed base for independent repeats. Each run number has its own seeds.'
        if key=='md_dynamics':
            s['presets']=[dict(name='Short run · 1 ns',values=dict(production_ns=1.0)),
                          dict(name='Three independent replicas',values=dict(replicas=3))]
    return result


def transfer(kind,p,form):
    """Copy settings that have the same meaning. Never transfer a binding box,
    residue ID, ligand, input location, or native checkpoint to a different target."""
    keep={'platform','threads','replicas','production_ns','eq_ps','interval','eq_stride','stride',
          'round_ps','temp','pressure','barostat','friction','dt','strong_ps','weak_ps','strong','weak',
          'portable','ph','padding','salt','box','cutoff','ewald','iterations',
          'trial','warmup','blocks','samples','steps','radius','contact','grid','probe','minimum',
          'condition','start_ps','end_ps','stage','stride_frames','frames','fps','seconds','rotate',
          'exhaustiveness','modes','energy_range','seeds','threshold','conformers','embed_seed','geometry','scoring',
          'x','y','relation','reverse','unique'}
    if kind.startswith('md_') and p.get('source')=='Build a new system':
        keep.add('source')
    if kind in ('analysis_contacts','analysis_pocket','analysis_torsion'):
        keep.add('source')
    if kind=='analysis_boltz' and not saved_procedure(kind,p):
        keep.update(('study','physics','seed'))
    if (kind=='dock_vina' and p.get('ligand')=='Ligand library'):
        p=dict(p,ligand='Ligand library')
        keep.add('ligand')
    values={}
    for f in form['fields']:
        k=f['key']
        if k in keep and k in p and ('options' not in f or p[k] in f['options']):
            values[k]=p[k]
    return values


def catalog_reply(catalog,selection=None,adapt=False):
    import studio_boltz
    import studio_dynamics
    import studio_structure
    forms=menu(catalog)
    result=dict(types=list(forms.values()),models=list(studio_dynamics.PEPTIDES),
                boltzPreflight={k:studio_boltz.preflight(k) for k in (studio_boltz.CPU,studio_boltz.GPU)},
                structures={str(path):name for name,path in studio_structure.MODELS.items() if path.is_file()},
                repairedModels={})
    if not selection:
        return result
    old=dict(selection)
    engine=old['kind']
    task=family(engine)
    form=forms[task]
    old['title']=form['title']
    if adapt:
        values={f['key']:f['default'] for f in catalog[engine]['fields']}
        values.update(old['params'])
        old.update(kind=task,params=transfer(engine,values,form),name=form['title'],target='')
        result['adapted']=True
    elif saved_procedure(engine,old['params']):
        historical=deepcopy(catalog[engine])
        historical.update(title=form['title'],presets=[])
        if old.get('details'):
            historical['description']=old['details']+'\n'+historical['description']
        result.update(types=[historical],protocol=old['name'])
    result['saved']=old
    return result
