"""General, explicit-input Vina tasks. Importing the catalog needs only the standard library."""
import csv
from fnmatch import fnmatchcase
import hashlib
import json
import math
from pathlib import Path
import re
import sys

import studio_docking as dock
import studio_flex as flex

SEARCH = 'dock_vina'
RECEPTOR = 'dock_prep_receptor'
LIGAND = 'dock_prep_ligand'
FILE = 'Prepared receptor file'
PANEL = 'Receptor folder'
ONE = 'Single ligand'
LIBRARY = 'Ligand library'
BUILD = 'Generate conformers'
KEEP = 'Keep 3D coordinates'


def _peptide(preparation=False):
    options = [] if preparation else [FILE, PANEL]
    return dock.field('peptide', 'Peptide / receptor', 'peptide', '' if preparation else FILE,
                      options=options, allowPdb=True,
                      help='Browse the database or open a PDB to prepare a single protein chain.')


def _chain():
    return dock.field('chain', 'PDB chain', 'text', '', optional=True, when={'peptide':'__pdb__'},
                      help='Leave blank for a single-chain protein. For multiple chains, specify one chain ID. Uses protein ATOM records in the first model only.')


def specs():
    f = dock.field
    grid = [
        f('center', 'Box center (Å)', 'text', '', help='Enter X, Y, Z in the coordinate frame of the receptor.'),
        f('size', 'Box size (Å)', 'text', '', help='Enter the three full side lengths in X, Y, Z order.')]
    controls = [item for item in dock.search('1') if item['key'] not in ('center','size')]
    return [
        dock.spec('vina', 'Docking',
                  'Search for ligand poses with AutoDock Vina. Use a single receptor or an aligned ensemble, and one ligand or a library. Scores do not establish binding affinity.',
                  [_peptide(), _chain(),
                   f('receptor', 'Receptor (.pdbqt)', 'file', '', when={'peptide':FILE}),
                   f('flexible', 'Use flexible side chains', 'bool', False, when={'peptide':FILE},
                     help='Select the rigid part above and the paired movable part below. Designer can prepare both files.'),
                   f('flex_file', 'Flexible residues (.pdbqt)', 'file', '', when={'peptide':FILE,'flexible':True},
                     help='Meeko flexible receptor file for one to four residues, prepared with the selected rigid part.'),
                   f('receptors', 'Receptor folder', 'folder', '', when={'peptide':PANEL},
                     help='Every PDBQT in this folder must be a rigid receptor in the same coordinate frame.'),
                   dock.pick('ligand', 'Ligand source', [ONE, LIBRARY]),
                   f('ligand_file', 'Ligand (.pdbqt)', 'file', '', when={'ligand':ONE}),
                   f('library', 'Ligand folder', 'folder', '', when={'ligand':LIBRARY},
                     help='Select a folder of prepared PDBQT ligands.'),
                   f('pattern', 'Ligand filename filter', 'text', '*', when={'ligand':LIBRARY},
                     help='Match names without extensions. Use * for any text or ? for one character. Separate multiple patterns with commas.'),
                   *grid, *controls,
                   dock.pick('scoring','Scoring function',['vina','vinardo'],
                             help='Vina is the default. Vinardo changes search and ranking. Compare scores only within one function.'),
                   f('compare', 'Compare to reference pose', 'bool', False, when={'ligand':ONE}),
                   f('reference', 'Reference pose (.pdbqt)', 'file', '', when={'ligand':ONE,'compare':True},
                     help='One ligand pose in the receptor frame with matching atom order. Heavy-atom RMSD uses no fitting or symmetry correction.'),
                   f('threshold','RMSD cutoff (Å)','float',2.0,min=0.01,max=100,
                     when={'ligand':ONE,'compare':True})]) | {'pausable':True},
        dock.spec('prep_receptor', 'Receptor preparation',
                  'Prepare a single protein chain as a rigid PDBQT receptor using Meeko. Start with a complete protein structure.',
                  [_peptide(True),_chain()]),
        dock.spec('prep_ligand', 'Ligand preparation',
                  'Convert a MOL file or an SDF collection to PDBQT ligands. Check stereochemistry, protonation and formal charges before import.',
                  [f('ligand_file','Molecule (.mol or .sdf)','file',''),
                   dock.pick('geometry','Geometry',[BUILD,KEEP],
                             help='Generate with ETKDG and minimize with MMFF94s, or preserve supplied 3D heavy-atom coordinates.'),
                   *[dict(item,when={'geometry':BUILD}) for item in dock.conformer_fields()]])
    ]


def _hash(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _protocol(p):
    """Use only this job's Vina settings. Never inherit an archived binding box."""
    pro = {key:p[key] for key in ('exhaustiveness','modes','energy_range')}
    method=p.get('scoring','vina')
    if method not in ('vina','vinardo'):
        raise ValueError('Choose Vina or Vinardo scoring.')
    if method!='vina':
        pro['scoring']=method
    for key in ('center','size'):
        try:
            values=dock.numbers(p[key],float)
        except ValueError:
            values=[]
        if len(values)!=3 or not all(math.isfinite(v) for v in values):
            raise ValueError('Enter three finite numbers for box '+key+'.')
        if key=='size' and (min(values)<4 or max(values)>60 or math.prod(values)>64000):
            raise ValueError('Use grid sides of 4–60 Å and a volume up to 64,000 Å³.')
        pro[key+'_A']=values
    try:
        seeds=dock.numbers(p['seeds'],int)
    except ValueError:
        seeds=[]
    if not 1<=len(seeds)<=12 or len(set(seeds))!=len(seeds) or any(not 0<s<2**31 for s in seeds):
        raise ValueError('Use 1–12 unique positive 32-bit search seeds.')
    pro.update(seeds=seeds,vina_sha256=_hash(dock.VINA))
    return pro


def _folder(path,pattern='*'):
    globs = [s.strip().casefold() for s in pattern.split(',') if s.strip()]
    if not globs or any('/' in g or '\\' in g for g in globs):
        raise ValueError('Use a filename filter without folder paths.')
    files = [f for f in Path(path).iterdir() if f.is_file() and f.suffix.lower()=='.pdbqt'
             and any(fnmatchcase(f.stem.casefold(),g) for g in globs)]
    if not files:
        raise ValueError('No matching PDBQT files in '+str(path))
    return sorted(files,key=lambda f:f.name.casefold())


def _inputs(p):
    if p['peptide']==PANEL:
        rec=_folder(p['receptors'])
    elif p['peptide']==FILE:
        rec=[dock.check_file(p['receptor'],'.pdbqt')]
    else:
        rec=[dock.check_file(p['peptide'],'.pdb')]
    lig = (_folder(p['library'],p['pattern']) if p['ligand']==LIBRARY
           else [dock.check_file(p['ligand_file'],'.pdbqt')])
    return rec,lig


def validate(kind,p):
    if kind==SEARCH:
        # Keep legacy Vina queue signatures and protocol receipts byte-compatible.
        if p.get('scoring')=='vina':
            p.pop('scoring')
        import studio_ligand
        if studio_ligand.selected(p):
            studio_ligand.inputs(p)
            return
    if kind==LIGAND:
        path=Path(p['ligand_file'])
        if path.suffix.lower() not in ('.mol','.sdf'):
            raise ValueError('Choose a MOL or SDF file.')
        dock.check_file(str(path),path.suffix.lower())
        return
    if kind not in (SEARCH,RECEPTOR):
        raise ValueError('Unknown screening task.')
    if kind==RECEPTOR or p['peptide'] not in (FILE,PANEL):
        dock.check_file(p['peptide'],'.pdb')
        if p['chain'] and not re.fullmatch('[A-Za-z0-9]',p['chain']):
            raise ValueError('Enter the single letter or digit of the chain to prepare.')
    if kind==SEARCH:
        if not dock.VINA.is_file():
            raise ValueError('The docking environment is missing vina.exe.')
        pro=_protocol(p)
        recs,_=_inputs(p)
        if p.get('flexible'):
            if p['peptide']!=FILE:
                raise ValueError('Flexible docking needs one prepared receptor pair.')
            paired=dock.check_file(p['flex_file'],'.pdbqt')
            flex.prepare(recs[0],paired,pro['center_A'],pro['size_A'])
        if p.get('compare'):
            if p['ligand']!=ONE:
                raise ValueError('Reference comparison requires one ligand.')
            dock.check_file(p['reference'],'.pdbqt')


def _prepare_receptor(source,chain,out):
    # Work directly on the selected structure. No target-specific receptor substitutions.
    records=[]
    chains=set()
    for line in source.read_text(encoding='ascii',errors='replace').splitlines():
        if line.startswith('ENDMDL'):
            break
        if line.startswith('ATOM  ') and len(line)>=54 and line[16] in (' ','A') and (not chain or line[21]==chain):
            chains.add(line[21])
            records.append(line[:16]+' '+line[17:])
    if len(chains)>1:
        raise ValueError('Multiple protein chains found. Select one PDB chain before preparation.')
    if not records:
        raise ValueError('No protein ATOM records found for chain '+chain+'.')
    (out/'chain.pdb').write_text('\n'.join(records+['TER','END','']),encoding='ascii')
    dock.child([sys.executable,'-B','-m','meeko.cli.mk_prepare_receptor',
                '--read_pdb','chain.pdb','-o','target','-p'],out)
    target=out/'target.pdbqt'
    if not target.is_file() or not target.stat().st_size:
        raise ValueError('Receptor preparation failed. Check the selected chain and missing residues.')
    return target


def _ligands(p,out,progress=True):
    from rdkit import Chem
    from rdkit.Chem import AllChem
    from meeko import MoleculePreparation,PDBQTWriterLegacy

    source=Path(p['ligand_file'])
    molecules=(Chem.SDMolSupplier(str(source),removeHs=False) if source.suffix.lower()=='.sdf'
               else [Chem.MolFromMolFile(str(source),removeHs=False)])
    total=len(molecules)
    if not total:
        raise ValueError('No molecules found.')
    ready=out/'ready'
    ready.mkdir(exist_ok=True)
    with (out/'molecules.csv').open('w',encoding='utf-8',newline='') as stream:
        writer=csv.writer(stream)
        writer.writerow(['record','pdbqt','name','formal_charge','smiles'])
        for i,mol in enumerate(molecules,1):
            if mol is None or not mol.GetNumAtoms() or len(Chem.GetMolFrags(mol))!=1:
                raise ValueError(f'Record {i} must contain one connected molecule.')
            if p['geometry']==BUILD:
                mol=Chem.AddHs(mol)
                settings=AllChem.ETKDGv3()
                settings.randomSeed=p['embed_seed']
                settings.numThreads=1
                ids=AllChem.EmbedMultipleConfs(mol,numConfs=p['conformers'],params=settings)
                if not ids or not AllChem.MMFFHasAllMoleculeParams(mol):
                    raise ValueError(f'Cannot embed or parameterize record {i}. Supply a prepared 3D geometry.')
                energies=AllChem.MMFFOptimizeMoleculeConfs(mol,numThreads=1,maxIters=p['iterations'],mmffVariant='MMFF94s')
                good=[(energy,idx) for (status,energy),idx in zip(energies,ids) if status==0 and math.isfinite(energy)]
                if not good:
                    raise ValueError(f'No converged conformer for record {i}.')
                mol=Chem.Mol(mol,False,min(good)[1])
                mol.GetConformer().SetId(0)
            else:
                if not mol.GetNumConformers() or not mol.GetConformer().Is3D():
                    raise ValueError(f'Record {i} needs 3D coordinates. Choose Generate conformers.')
                mol=Chem.AddHs(mol,addCoords=True)
            setups=MoleculePreparation().prepare(mol)
            if len(setups)!=1:
                raise ValueError(f'Record {i} needs one unambiguous ligand representation.')
            text,ok,error=PDBQTWriterLegacy.write_string(setups[0],add_index_map=True)
            if not ok:
                raise ValueError(f'Record {i}: {error}')
            tag=f'ligand_{i:05}'
            (ready/(tag+'.pdbqt')).write_text(text,encoding='ascii')
            Chem.MolToMolFile(mol,str(ready/(tag+'.mol')))
            writer.writerow([i,tag+'.pdbqt',_label(mol.GetProp('_Name') if mol.HasProp('_Name') else ''),
                             Chem.GetFormalCharge(mol),Chem.MolToSmiles(Chem.RemoveHs(mol))])
            if progress:
                dock.progress(i,total,'Ligands prepared')


def _label(value):
    # User-provided filenames and molecule titles may be opened in spreadsheet apps.
    return "'"+value if value.lstrip().startswith(('=','+','-','@')) else value


def _heavy(text):
    """Ordered heavy atoms. No alignment or implicit symmetry permutations."""
    rows=[]
    for line in text.splitlines():
        if line.startswith(('ATOM  ','HETATM')):
            kind=line.split()[-1]
            if kind in ('H','HD','HS'):
                continue
            pos=tuple(float(line[i:i+8]) for i in (30,38,46))
            if not all(map(math.isfinite,pos)):
                raise ValueError('Non-finite atom coordinates.')
            rows.append(((line[12:16].strip(),kind),pos))
    if not rows:
        raise ValueError('No heavy atoms found in ligand pose.')
    return rows


def _rmsd(pose,reference):
    if [k for k,_ in pose]!=[k for k,_ in reference]:
        raise ValueError('Reference and ligand must have identical heavy atom names, types and order.')
    return math.sqrt(sum(math.dist(a,b)**2 for (_,a),(_,b) in zip(pose,reference))/len(pose))


def _poses(path,reference,cutoff,prepared=None):
    blocks=path.read_text(encoding='ascii').split('MODEL ')[1:]
    if not blocks:
        raise ValueError('Missing Vina poses.')
    for rank,block in enumerate(blocks,1):
        lines=block.strip().splitlines()
        scores=[float(line.split()[3]) for line in lines if line.startswith('REMARK VINA RESULT:')]
        if (int(lines[0])!=rank or lines[-1]!='ENDMDL' or len(scores)!=1 or not math.isfinite(scores[0])):
            raise ValueError('Invalid Vina output.')
        row=dict(rank=rank,vina_score=scores[0])
        ligand,moving=flex.split(block)
        if prepared is not None:
            flex.positions(moving,prepared)
        elif moving:
            raise ValueError('A rigid search returned unexpected flexible side chains.')
        if reference:
            rmsd=_rmsd(_heavy(ligand),reference)
            row.update(heavy_atom_rmsd_A=rmsd,within_cutoff=rmsd<=cutoff)
        yield row


def _screen(p,out):
    recs,ligs=_inputs(p)
    pro=_protocol(p)
    prepared=None
    if p.get('flexible'):
        source=Path(p['flex_file'])
        staged=out/flex.FILENAME
        if source.resolve()!=staged.resolve():
            if not staged.exists():
                staged.write_bytes(source.read_bytes())
            elif _hash(staged)!=_hash(source):
                raise ValueError('The supplied flexible receptor changed. Start a separate search.')
        prepared=flex.prepare(recs[0],staged,pro['center_A'],pro['size_A'])
        pro.update(flex_sha256=_hash(staged),flex_sites=sorted({k[0] for k in prepared}))
    reference=None
    if p.get('compare'):
        ref=Path(p['reference'])
        text=ref.read_text(encoding='ascii')
        if len([s for s in text.splitlines() if s.startswith('MODEL ')])>1:
            raise ValueError('Supply a single reference pose.')
        reference=_heavy(text)
        _rmsd(_heavy(ligs[0].read_text(encoding='ascii')),reference)
        pro.update(reference_sha256=_hash(ref),threshold_A=p['threshold'],
                   rmsd='Ordered heavy atoms in receptor coordinates. No fitting or symmetry correction.')
    def entry(path):
        return dict(name=path.name,sha256=_hash(path))
    manifest=dict(protocol=pro,receptors=[entry(r) for r in recs],ligands=[entry(l) for l in ligs])
    if p['peptide'] not in (FILE,PANEL):
        manifest['chain']=p['chain']
    marker=out/'protocol.json'
    if marker.exists() and json.loads(marker.read_bytes())!=manifest:
        raise ValueError('Docking settings or input files have changed. Start a separate task.')
    dock.dump(marker,manifest)
    if p['peptide'] not in (FILE,PANEL):
        recs=[_prepare_receptor(recs[0],p['chain'],out)]
    total=len(recs)*len(ligs)*len(pro['seeds'])
    count=0
    score_key=pro.get('scoring','vina')+'_score'
    keys=['receptor','ligand','seed','pose_file','rank',score_key]
    if reference:
        keys+=['heavy_atom_rmsd_A','within_cutoff']
    with (out/'all_modes.csv').open('w',encoding='utf-8',newline='') as f, \
            (out/'top_ranked.csv').open('w',encoding='utf-8',newline='') as g:
        modes=csv.DictWriter(f,fieldnames=keys)
        top=csv.DictWriter(g,fieldnames=keys)
        modes.writeheader()
        top.writeheader()
        for i,rec in enumerate(recs):
            for j,lig in enumerate(ligs):
                for seed in pro['seeds']:
                    if dock.paused(out):
                        return
                    receptor_id,ligand_id=f'R{i+1:05}',f'L{j+1:05}'
                    key=f'{receptor_id}_{ligand_id}_{seed}'
                    dock.progress(count,total,f'Receptor {i+1}, ligand {j+1}, seed {seed}')
                    path=out/'jobs'/key/'result.pdbqt'
                    receipt=path.with_suffix('.json')
                    if path.is_file() and receipt.is_file():
                        meta=json.loads(receipt.read_bytes())
                        expected=dict(engine=pro['vina_sha256'],receptor=_hash(rec),ligand=_hash(lig))
                        if prepared is not None:
                            expected['flex']=pro['flex_sha256']
                        args=meta['inputs'].get('args',[])
                        if ('--scoring' in args and args[args.index('--scoring')+1:args.index('--scoring')+2]!=[pro.get('scoring','vina')]) or (
                                '--scoring' not in args and pro.get('scoring','vina')!='vina'):
                            raise ValueError('The saved pose uses a different scoring function.')
                        if (meta['output']!=_hash(path) or
                                any(meta['inputs'][k]!=v for k,v in expected.items())):
                            raise ValueError('Input or saved pose changed for '+key+'. Start a separate task.')
                    else:
                        path=dock.execute(out,pro,ligand_id,receptor_id,seed,rec,lig,custom=True)
                        if not path:
                            return
                    for mode in _poses(path,reference,p.get('threshold'),prepared):
                        mode[score_key]=mode.pop('vina_score')
                        row=dict(receptor=_label(manifest['receptors'][i]['name']),ligand=_label(lig.name),
                                 seed=seed,pose_file=path.relative_to(out).as_posix(),**mode)
                        modes.writerow(row)
                        if mode['rank']==1:
                            top.writerow(row)
                    count+=1
                    f.flush()
                    g.flush()
    dock.progress(total,total,'Docking complete')


def run(kind,p,out):
    dock.setup()
    validate(kind,p)
    out=Path(out).resolve()
    out.mkdir(exist_ok=True,parents=True)
    dock.dump(out/'docking_parameters.json',dict(task=kind,parameters=p))
    if kind==SEARCH:
        import studio_ligand
        if studio_ligand.selected(p):
            return studio_ligand.run(p,out)
        _screen(p,out)
    elif kind==RECEPTOR:
        _prepare_receptor(Path(p['peptide']),p['chain'],out)
        dock.progress(1,1,'Receptor prepared')
    else:
        _ligands(p,out)
