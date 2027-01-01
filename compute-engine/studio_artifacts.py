"""Versioned Campaigns data contract. Loading the catalog never starts a worker."""
from functools import lru_cache
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys

VERSION = 1
LABELS = {
    "structure":"Structure", "model":"Protein model", "sequence":"Sequence",
    "molecule":"Single molecule", "ligands":"Molecule collection", "query":"Structure query",
    "reaction":"Reaction", "conformers":"Conformer set", "descriptors":"Descriptor table",
    "fingerprints":"Fingerprint table", "table":"Table", "report":"Report", "poses":"Pose set",
    "trajectory":"Trajectory folder", "system":"Prepared system", "receptor":"Prepared receptor",
    "ligand":"Prepared ligand", "ready":"Prepared ligand folder", "ensemble":"Receptor folder",
    "density":"Volume", "prediction":"Predicted complex", "flex":"Flexible residues",
    "variants":"Variant batch", "loops":"Loop batch", "smiles":"SMILES table"
}
OUTPUTS = {
    'inspect':{'inspection.json':'report','contacts.csv':'table','report.txt':'report'},
    'md_prepare':{'':'system','models/PDB/protein.pdb':'structure','models/PDB/minimized.pdb':'structure'},
    'md_dynamics':{'':'trajectory'},
    'design_site_refine':{'site-refined.pdb':'model','site-refinement.json':'report'},
    'design_variant_fold':{'variant.pdb':'model','variant.json':'report'},
    'dock_prep_receptor':{'target.pdbqt':'receptor'},
    'dock_prep_ligand':{'ready':'ready','molecules.csv':'smiles'},
    'dock_vina':{'jobs':'poses','top_ranked.csv':'table','all_modes.csv':'table'},
    'library_search':{'results.csv':'descriptors','selected.csv':'smiles','results.sdf':'ligands',
                      'selected.sdf':'ligands','matrix.csv':'table','summary.json':'report','issues.csv':'table'},
    'library_build':{'compounds.sdf':'ligands','compounds.csv':'descriptors',
                     'records.csv':'table','registration.csv':'table','issues.csv':'table','summary.json':'report'},
    'prepare_conformers':{'shapes.sdf':'conformers','shapes.csv':'table','conformers.json':'report'},
    'prepare_ligand_states':{'ligand-states.sdf':'conformers','ligand-states.json':'report'},
    'analysis_feature_track':{'track.csv':'table','track.json':'report'},
    'analysis_assay':{'ranks.csv':'table','summary.json':'report'},
    **{k:{'measurements.csv':'table','summary.csv':'table','report.txt':'report'}
       for k in ('analysis_contacts','analysis_torsion','analysis_pocket','analysis_extract')}
}
INPUTS = {
    'peptide':['structure','model'], 'referenceProtein':['structure','model'],
    'referenceLigand':['molecule'], 'ligandFile':['molecule'], 'prediction':['prediction'],
    'receptor':['receptor'], 'flex_file':['flex'], 'receptors':['ensemble'],
    'reference':['ligand'], 'library':['ready'], 'volume':['density'],
    'folder':['trajectory'], 'second_folder':['trajectory'], 'sequence':['sequence'],
    'smiles':['molecule'], 'molBlock':['molecule'], 'ligand_file':['molecule'],
}
TYPED = {
    'dock_prep_ligand':{'ligand_file':['molecule','ligands','conformers']},
    'dock_vina':{'ligand_file':['ligand']},
    'library_search':{'file':['smiles','descriptors','ligands','conformers']},
    'analysis_assay':{'file':['table','descriptors','fingerprints','smiles']},
    'analysis_variants':{'batch':['variants']},'analysis_loops':{'batch':['loops']}
}
# Conditional fields use the same labels as the task catalog.
CONDITIONS = {
    'library_build':{'file':{'field':'mode','SDF file':['molecule','ligands','conformers'],'Multi-site combinations':[],'Reviewed variations':[],
                             '*':['smiles','descriptors']}},
    'md_dynamics':{'previous':{'field':'source','Use a Studio preparation':['system'],'*':['trajectory']}}
}
CHEMISTRY = {
    'analysis_feature_track':'Trajectory feature tracking',
    'prepare_conformers':'Conformer ensemble and minimization',
    'library_search':'Local compound search and comparison',
    'library_build':'Library import and properties', 'prepare_ligand_states':'States and conformers',
    'dock_prep_ligand':'Ligand preparation', 'dock_vina':'Docked pose checks',
    'analysis_boltz':'Complex identity and pose checks'
}


def contract(specs):
    tasks={}
    for kind,spec in specs.items():
        fields={f['key']:TYPED.get(kind,{}).get(f['key'],INPUTS.get(f['key'],[]))
                for f in spec['fields'] if f['kind'] in ('folder','file','peptide') or f['key'] in INPUTS}
        tasks[kind]=dict(inputs=fields,outputs=OUTPUTS.get(kind,{}),rules=CONDITIONS.get(kind,{}))
    return dict(version=VERSION,types=LABELS,tasks=tasks,chemistry=CHEMISTRY)


def accepts(kind,key,params):
    rule=CONDITIONS.get(kind,{}).get(key)
    if rule:
        return rule.get(params.get(rule['field']),rule['*'])
    return TYPED.get(kind,{}).get(key,INPUTS.get(key,[]))


def chain_note(kind,params):
    """Call out a first-chain default before submitting a multichain file."""
    if kind not in ('md_prepare','md_dynamics') or str(params.get('chain') or '').strip():
        return ''
    value=str(params.get('peptide') or '')
    if value.startswith('@') or not value.lower().endswith('.pdb'):
        return ''
    first=None
    try:
        with Path(value).open('rb') as stream:
            for line in stream:
                if line.startswith(b'ENDMDL'):
                    break
                if line.startswith(b'ATOM  ') and len(line)>21:
                    chain=line[21:22]
                    if first is None:
                        first=chain
                    elif chain!=first:
                        return ('Multiple chains found. The default selects the first chain. '
                                'Choose a chain explicitly or use * for the protein complex.')
    except OSError:
        pass  # Input validation reports missing or unreadable files separately.
    return ''


def validate(plan,specs):
    """Check declared outputs and preserve custom relative paths in older plans.

    The queue resolves actual files and performs full worker validation on release.
    """
    stages={s['id']:s for s in plan['stages']}
    for stage in stages.values():
        kind=stage['kind']
        params=stage['params']
        for f in specs[kind]['fields']:
            key=f['key']
            value=params.get(key)
            if f['kind'] not in ('file','folder','peptide') or not isinstance(value,str) or not value.startswith('@'):
                continue
            ref,_,tail=value[1:].partition('/')
            if ref not in stages or ref not in stage['depends']:
                raise ValueError(stage['name']+' · Missing direct prerequisite for '+value+'.')
            source=stages[ref]['kind']
            if source=='library_build' and tail=='registration.csv' and stages[ref]['params'].get('registration','Off')=='Off':
                raise ValueError(stage['name']+' · Select an identity policy in the source library first.')
            family=OUTPUTS.get(source,{}).get(tail)
            allowed=accepts(kind,key,params)
            if not family:
                # Legacy/custom files still undergo normal file and content checks.
                ext=Path(tail).suffix.lower()
                family={'.smarts':'query','.rxn':'reaction','.mol':'molecule','.sdf':'ligands',
                        '.pdb':'structure','.csv':'table','.sma':'query'}.get(ext)
                if family=='ligands' and 'molecule' in allowed:
                    family=None  # custom single-record SDF is validated at execution
                if family=='table' and 'smiles' in allowed:
                    family=None
                if family=='structure' and 'prediction' in allowed:
                    family=None
            if allowed and family and family not in allowed:
                raise ValueError(stage['name']+' · '+f['label']+' needs '+
                                 ' or '.join(LABELS[v] for v in allowed)+'. '+value+' provides '+LABELS[family]+'.')


@lru_cache(maxsize=24)
def _versions(directory,stamp):
    values={}
    for name in ('rdkit','meeko','numpy','vina'):
        versions=sorted(p.name[len(name)+1:-10] for p in directory.glob(name+'-*.dist-info'))
        values[name]=versions or []
    return values


@lru_cache(maxsize=128)
def _digest(path,stamp,size):
    return sha256(path.read_bytes()).hexdigest()


def fingerprint(q,kind):
    if kind not in CHEMISTRY:
        return {}
    exe=Path(q.PY['dock'])
    site=exe.parent.parent/'Lib'/'site-packages'
    versions=_versions(site,site.stat().st_mtime_ns) if site.is_dir() else {}
    files={}
    sources=('studio_library.py','studio_microstates.py','studio_ligand_states.py',
             'studio_screening.py','studio_pose.py','studio_artifacts.py')
    if kind=='library_build':
        sources+=('studio_fragments.py','studio_combinations.py','studio_chem_editor.py','studio_variations.py','studio_variation_plan.py')
    if kind=='analysis_feature_track':
        sources=('studio_track.py','studio_track_metrics.py','studio_measurements.py','studio_playback.py','studio_helicity.py','studio_pose_shape.py','studio_topology.py')
    if kind=='prepare_conformers':
        sources+=('studio_conformers.py','studio_conformer_geometry.py')
    if kind=='library_search':
        sources+=('studio_series.py',)
    for filename in sources:
        p=Path(__file__).with_name(filename)
        if p.is_file():
            st=p.stat()
            files[filename]=_digest(p,st.st_mtime_ns,st.st_size)
    return dict(contract=VERSION,packages=versions,rules=files)


def local_request(q,req):
    """Small explicit local requests. Do not inspect, connect or dispatch remotely."""
    exe=Path(q.PY['dock'])
    if not exe.is_file():
        raise ValueError('RDKit runtime missing on this computer. Install the optional docking environment in Scheduler settings.')
    op=req.get('op')
    if op not in ('properties3d','pharmacophore','poseHeavy','poseCompare','shapeCompare','conformerReview','conformerStage','capabilities','preview','editor','series','seriesSubset','peptideFormats','alerts','fragments','rgroups','reactionReview','combinationPreview','variationCatalog','variationPreview','variationStage'):
        raise ValueError('Unknown chemistry request.')
    params=dict(req.get('params',{}))
    if op in ('properties3d','pharmacophore','poseHeavy','poseCompare','shapeCompare') and len(json.dumps(params,ensure_ascii=False).encode())>150000:
        raise ValueError('Compare just two small 3D molecules at a time.')
    if op in ('conformerReview','conformerStage') and len(json.dumps(params,ensure_ascii=False).encode())>1500000:
        raise ValueError('Select a smaller set of ligands for review.')
    if op in ('series','seriesSubset') and len(json.dumps(params,ensure_ascii=False).encode('utf8'))>10000000:
        raise ValueError('Use a Scheduler search task for collections larger than 10 MB.')
    if op in ('editor','peptideFormats','alerts','fragments','rgroups','reactionReview') and len(json.dumps(params,ensure_ascii=False).encode('utf8'))>5000000:
        raise ValueError('Single-molecule editor request exceeds 5 MB. Use a Molecular library task for collections.')
    if op in ('variationCatalog','variationPreview','variationStage'):
        if len(json.dumps(params,ensure_ascii=False).encode('utf8'))>6500000:
            raise ValueError('Structure variation input is too large.')
        if op=='variationStage' and (not isinstance(params.get('sha256'),str) or len(params['sha256'])!=64):
            raise ValueError('Review the sample before opening it in Scheduler.')
    if op=='combinationPreview':
        f=params.get('file')
        if not isinstance(f,str) or not Path(f).is_absolute() or f.startswith(('@','\\','//')) or not Path(f).is_file():
            raise ValueError('Choose a local fragment CSV.')
        if set(params)!={'core','file','limit'} or not isinstance(params.get('core'),str) or len(params['core'])>4096:
            raise ValueError('Provide the core, fragment CSV and combination limit.')
    if op=='preview':
        import studio_library
        spec=next(s for s in studio_library.specs() if s['id']=='library_build')
        if str(params.get('file','')).startswith(('@','\\\\','//')):
            raise ValueError('Preview needs a local source file. Linked outputs are checked when ready.')
        params={f['key']:q.parse(f,params.get(f['key'],f['default']))
                for f in spec['fields'] if q.matches(f,params)}
    try:
        result=subprocess.run([str(exe),'-I','-B','-X','utf8',str(Path(__file__).resolve())],
            input=json.dumps(dict(op=op,params=params)),encoding='utf8',capture_output=True,
            timeout=30,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        data=json.loads(result.stdout.strip().splitlines()[-1])
    except subprocess.TimeoutExpired as error:
        raise ValueError('Local RDKit preview timed out after 30 seconds. Results are unknown. Try a smaller input or a Scheduler file task.') from error
    except (OSError,ValueError,IndexError) as error:
        raise ValueError('RDKit could not finish the local check. Check the docking environment and source file.') from error
    if data.get('error'):
        raise ValueError(data['error'])
    if op=='conformerStage':
        import studio_conformers
        return studio_conformers.store(q.HOME,data)
    if op=='variationStage':
        import studio_variation_plan as vp
        return vp.store(q.HOME,data)
    if op=='seriesSubset':
        from studio_subset import store_selection
        return store_selection(q.HOME,data,params.get('settings',{}))
    return data


def _probe():
    from importlib.util import find_spec
    from rdkit import rdBase
    from rdkit.Chem import Descriptors
    req=json.load(sys.stdin)
    if req['op']=='properties3d':
        sys.path.insert(0,str(Path(__file__).resolve().parent))
        from studio_properties3d import review
        return review(req['params'])
    if req['op']=='pharmacophore':
        sys.path.insert(0,str(Path(__file__).resolve().parent))
        from studio_pharmacophore import review
        return review(req['params'])
    if req['op']=='poseHeavy':
        sys.path.insert(0,str(Path(__file__).resolve().parent))
        from studio_pose_heavy import heavy
        return heavy(req['params'])
    if req['op'] in ('poseCompare','shapeCompare'):
        sys.path.insert(0,str(Path(__file__).resolve().parent))
        from studio_pose_review import review
        return review(req['op'],req['params'])
    if req['op'] in ('conformerReview','conformerStage'):
        sys.path.insert(0,str(Path(__file__).resolve().parent))
        import studio_conformers
        return studio_conformers.preview(req['params'],req['op']=='conformerStage')
    if req['op'] in ('series','seriesSubset'):
        sys.path.insert(0,str(Path(__file__).resolve().parent))
        if req['op']=='seriesSubset':
            from studio_subset import prepare_selection
            return prepare_selection(req['params'])
        import studio_series
        return studio_series.handle(req['params'])
    if req['op'] in ('variationCatalog','variationPreview','variationStage'):
        sys.path.insert(0,str(Path(__file__).resolve().parent))
        import studio_variation_plan as vp
        return vp.catalog() if req['op']=='variationCatalog' else vp.preview(req['params'],req['op']=='variationStage')
    if req['op']=='combinationPreview':
        sys.path.insert(0,str(Path(__file__).resolve().parent))
        import studio_library
        return studio_library.combination_preview(req['params'])
    if req['op']=='reactionReview':
        sys.path.insert(0,str(Path(__file__).resolve().parent))
        import studio_reaction_review
        return studio_reaction_review.handle(req['params'])
    if req['op'] in ('fragments','rgroups'):
        sys.path.insert(0,str(Path(__file__).resolve().parent))
        if req['op']=='fragments':
            import studio_fragments
            return studio_fragments.handle(req['params'])
        import studio_rgroups
        return studio_rgroups.handle(req['params'])
    if req['op'] in ('peptideFormats','alerts'):
        sys.path.insert(0,str(Path(__file__).resolve().parent))
        if req['op']=='peptideFormats':
            import studio_peptide_formats
            return studio_peptide_formats.handle(req['params'])
        import studio_chem_alerts
        return studio_chem_alerts.handle(req['params'])
    if req['op']=='editor':
        sys.path.insert(0,str(Path(__file__).resolve().parent))
        import studio_chem_editor
        return studio_chem_editor.handle(req['params'])
    if req['op']=='preview':
        sys.path.insert(0,str(Path(__file__).resolve().parent))
        import studio_library
        return studio_library.preview(req['params'])
    optional={}
    for mod in ('rdkit.Chem.rdinchi','rdkit.Chem.rdCoordGen','rdkit.Chem.rdFreeSASA',
                'rdkit.Chem.rdEHTTools','rdkit.Avalon.pyAvalonTools','meeko','vina'):
        try:
            optional[mod.split('.')[-1]]=find_spec(mod) is not None
        except (ValueError,ImportError):
            optional[mod.split('.')[-1]]=False
    return dict(version=VERSION,rdkit=rdBase.rdkitVersion,build=rdBase.rdkitBuild,
                descriptors=len(Descriptors.descList),optional=optional,operations=CHEMISTRY,
                limits={'states':8,'conformersPerState':5,'poseMappings':4096})


if __name__=='__main__':
    try:
        print(json.dumps(_probe(),allow_nan=False))
    except ImportError as exc:
        print(json.dumps({'error':'Local chemistry dependencies unavailable. Check RDKit and the docking environment. '+str(exc)}))
    except Exception as exc:
        print(json.dumps({'error':str(exc) or 'Could not inspect chemical input.'}))
