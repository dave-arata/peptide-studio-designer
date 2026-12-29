"""Revision-bound rigid and flexible receptor docking for Designer.

The panel process needs only the standard library. The held dock_vina worker
does all RDKit, Meeko and Vina work. A search score is not a binding affinity.
"""
import csv
import json
import math
from pathlib import Path
import re
import sys
import tempfile
import uuid

import studio_docking as dock
import studio_flex as flex
import studio_link as link
import studio_screening as screen
from studio_topology import AMINO, atoms, encoded, sha

TOOL='docking'
RESCORE='vinardo-fixed-v1'
RECEIPT='fixed-vinardo.json'
INPUT='designer-ligand.mol'
FIELDS={'name','chains','ligand','center','size','seeds','modes','exhaustiveness',
        'energy_range','reference','geometry'}


def selected(p):
    return (p.get('ligand')==screen.ONE and Path(p.get('ligand_file','')).name==INPUT)


def _number(value,lo,hi,integer=False):
    return (type(value) in ((int,) if integer else (int,float)) and
            lo<=value<=hi and math.isfinite(value))


def _validate(s):
    if type(s)!=dict or set(s)-{'flex','scoring','rescore','preparation'}!=FIELDS:
        raise ValueError('Use the current Designer docking form.')
    if not isinstance(s['name'],str) or not s['name'].strip() or not s['name'].isprintable() or len(s['name'])>160:
        raise ValueError('Enter a single-line ligand name up to 160 characters.')
    raw=s['ligand']
    if not isinstance(raw,str) or len(raw)>64000 or '\0' in raw or '$$$$' in raw:
        raise ValueError('Choose a single V2000 ligand up to 64 KB.')
    lines=raw.rstrip().splitlines()
    if (len(lines)<6 or not lines[3].rstrip().endswith('V2000') or not lines[3][:6].replace(' ','').isdigit()
            or lines[-1].strip()!='M  END' or any(x.strip()=='M  END' for x in lines[4:-1])):
        raise ValueError('Use one complete V2000 MOL block.')
    if 'preparation' in s or lines[2].startswith('Peptide Studio state '):
        import studio_ligand_states
        studio_ligand_states.validate_preparation(s)
    n,b=int(lines[3][:3]),int(lines[3][3:6])
    if not (2<=n<=256 and 1<=b<=512 and len(lines)>=n+b+5):
        raise ValueError('Choose one connected molecule with 2–256 atoms and up to 512 bonds.')
    for line in lines[4:4+n]:
        if len(line)<32 or not all(_number(float(line[i:i+10]),-10000,10000) for i in (0,10,20)):
            raise ValueError('Invalid ligand coordinates.')
    if not (type(s['chains'])==list and 1<=len(s['chains'])<=62 and
            all(type(c)==str and re.fullmatch('[A-Za-z0-9]?',c) for c in s['chains'])
            and len(set(s['chains']))==len(s['chains'])):
        raise ValueError('Choose distinct protein chain IDs.')
    flex.validate(s)
    for key,lo,hi in [('center',-10000,10000),('size',4,60)]:
        if type(s[key])!=list or len(s[key])!=3 or not all(_number(x,lo,hi) for x in s[key]):
            raise ValueError('Choose three finite coordinates and box sides of 4–60 Å.')
    if math.prod(s['size'])>64000:
        raise ValueError('Limit the search box volume to 64,000 Å³.')
    seeds=s['seeds']
    if not (type(seeds)==list and 1<=len(seeds)<=12 and all(_number(x,1,2**31-1,True) for x in seeds)
            and len(set(seeds))==len(seeds)):
        raise ValueError('Choose 1–12 distinct positive 32-bit search seeds.')
    if not (_number(s['modes'],1,15,True) and _number(s['exhaustiveness'],1,64,True)
            and _number(s['energy_range'],0.1,50)):
        raise ValueError('Check the requested pose count, search effort and energy range.')
    if s.get('scoring','vina') not in ('vina','vinardo'):
        raise ValueError('Choose Vina or Vinardo scoring.')
    if 'rescore' in s and (s['rescore']!=RESCORE or s.get('flex') or s.get('scoring','vina')!='vina'):
        raise ValueError('Fixed Vinardo rescoring requires a rigid receptor and an original Vina search.')
    if s['geometry'] not in ('keep','generate') or type(s['reference'])!=bool:
        raise ValueError('Choose the ligand geometry and reference comparison.')
    if s['reference'] and s['geometry']!='keep':
        raise ValueError('For reference comparison, keep the supplied 3D coordinates.')


def _protein(pdb,chains):
    """Retain the selected standard protein ATOM groups and no heterogens."""
    lines=[]
    sites={}
    seen=set()
    current=None
    included=set()
    excluded=set()
    for (chain,num,ic,res,name,element),line in atoms(pdb):
        serial=int(line[6:11])
        if line.startswith('HETATM') or chain not in chains:
            excluded.add(serial)
            continue
        if element in ('H','D','T'):
            continue
        if current!=chain:
            if chain in seen:
                raise ValueError('Resolve repeated or noncontiguous protein chain IDs.')
            if lines:
                lines.append('TER')
            seen.add(chain)
            current=chain
        if res not in AMINO or line[16]!=' ' or not _number(float(line[54:60]),0.0001,1):
            raise ValueError('Use standard protein residues, positive occupancies and resolved alternate positions.')
        if not all(_number(float(line[i:i+8]),-10000,10000) for i in (30,38,46)):
            raise ValueError('Invalid receptor coordinates.')
        site=sites.setdefault((chain,num,ic),[res,set()])
        if name in site[1] or site[0]!=res or serial in included:
            raise ValueError('Resolve duplicate receptor atoms or residue identities.')
        site[1].add(name)
        included.add(serial)
        lines.append(line)
    if set(chains)!=seen or any(not {'N','CA','C','O'}<=names for _,names in sites.values()):
        raise ValueError('Selected protein chains must exist with complete N, CA, C and O atoms.')
    for line in pdb.splitlines():
        if line.startswith('LINK  ') and any(line[i:i+1].strip() in seen for i in (21,51)):
            raise ValueError('Resolve LINK records involving the receptor before docking.')
        if line.startswith('MODRES') and line[16:17].strip() in seen:
            raise ValueError('Resolve modified residues on the selected chains before docking.')
        if line.startswith('CONECT'):
            ids={int(line[i:i+5]) for i in range(6,len(line),5) if line[i:i+5].strip()}
            if ids & included and ids & excluded:
                raise ValueError('A receptor bond crosses the selected chain or ligand boundary.')
    return '\n'.join(lines+['TER','END',''])


def _values(s,path):
    return dict(ligand=screen.ONE,ligand_file=str(path),chain='',center=','.join(map(str,s['center'])),
                size=','.join(map(str,s['size'])),seeds=','.join(map(str,s['seeds'])),
                modes=s['modes'],exhaustiveness=s['exhaustiveness'],energy_range=s['energy_range'],
                compare=s['reference'],reference=str(path) if s['reference'] else '',threshold=2.0,
                **({'scoring':'vinardo'} if s.get('scoring')=='vinardo' else {}))


def inputs(p):
    """Verify a staged Designer request on submit and again in the worker."""
    import studio_queue as q
    path=Path(p['ligand_file']).resolve(strict=True)
    folder=path.parent
    if folder.parent!=(q.HOME/'designer-inputs').resolve() or not link.HEX.fullmatch(folder.name):
        raise ValueError('Open Designer to submit an integrated docking task.')
    data=json.loads((folder/'manifest.json').read_bytes())
    s=data['settings']
    _validate(s)
    if p.get('scoring','vina')!=s.get('scoring','vina'):
        raise ValueError('The submitted scoring function changed.')
    if p.get('flexible') or p.get('flex_file'):
        raise ValueError('Designer selects flexible side chains in the frozen project settings.')
    if (data['kind']!=TOOL or data['key']!=folder.name or link.signature(data,TOOL,s)!=folder.name or
            path.read_bytes()!=s['ligand'].encode() or any(p.get(k)!=v for k,v in _values(s,path).items())):
        raise ValueError('The saved ligand or docking settings have changed.')
    pdb=Path(p['peptide']).read_bytes()
    if sha(pdb)!=data['digest']:
        raise ValueError('The submitted complex has changed.')
    if not dock.VINA.is_file():
        raise ValueError('Install Scheduler docking tools and vina.exe before submitting.')
    protein=_protein(pdb.decode(),s['chains'])
    flex.sites(s,protein)
    return data,protein


def _summary(row):
    return dict(id=row['id'],state=row['state'],name=row['name'],message=row['message'],
                progress=row['pct'],settings=json.loads(row['settings']))


def standalone(q,item):
    """Translate a frozen Designer job to the ordinary PDBQT duplicate form."""
    p=item['params']
    if not selected(p):
        return
    with q.db() as c:
        row=link.one(c,item['id'])
    if not row or row['tool']!=TOOL:
        return
    if row['state']!='Complete':
        raise ValueError('Wait for prepared PDBQT files or start a new docking task in Designer.')
    link.check(row,p)
    out=q.folder(row)
    data=link.snapshot(q,row)
    verify(link.artifact(row,out),out,data)
    if data['settings'].get('rescore'):
        raise ValueError('Use the Designer docking history to repeat fixed-pose rescoring with its original settings.')
    ligand=str(out/'ready/ligand_00001.pdbqt')
    flexible=bool(data['settings'].get('flex'))
    p.update(peptide=screen.FILE,chain='',receptor=str(out/_target(data['settings'])),ligand_file=ligand,
             flexible=flexible,flex_file=str(out/flex.FILENAME) if flexible else '',
             reference=ligand if p.get('compare') else '')


def _freeze(path,raw):
    if not path.exists():
        tmp=path.with_name(uuid.uuid4().hex+'.tmp')
        tmp.write_bytes(raw)
        tmp.replace(path)
    if path.read_bytes()!=raw:
        raise ValueError('The saved Designer ligand snapshot differs from the new request.')


def request(q,req):
    if req.get('action') in ('states-submit','states-status'):
        import studio_ligand_states
        return studio_ligand_states.request(q,req)
    import studio_panel
    import studio_pdb
    if (not isinstance(req.get('pdb'),str) or not 0<len(req['pdb'])<=12000000 or
            not isinstance(req.get('lineage'),str) or not link.HEX.fullmatch(req['lineage'])
            or not _number(req.get('revision'),0,5000,True)):
        raise ValueError('Invalid Designer revision.')
    pdb=req['pdb'].encode()
    digest=sha(pdb)
    identity=sha(encoded([digest,req['lineage']]))
    binding=dict(digest=digest,identity=identity,revision=req['revision'])
    action=req.get('action')
    if action=='list':
        with q.db() as c:
            jobs=c.execute(link.JOIN+'WHERE d.identity=? AND d.digest=? AND d.revision=? AND d.tool=? '
                           'ORDER BY j.created DESC LIMIT 100',(identity,digest,req['revision'],TOOL)).fetchall()
            return dict(jobs=[_summary(row) for row in jobs],
                        devices=[dict(id=d['id'],name=d['name'],available=d['available'])
                                 for d in studio_panel.sources(q,c) if screen.SEARCH in d['kinds']])
    if action=='result':
        with q.db() as c:
            row=link.one(c,req.get('job'))
        if not row or row['tool']!=TOOL or row['state']!='Complete' or any(row[k]!=v for k,v in binding.items()):
            raise ValueError('Choose a completed docking job from this exact revision.')
        params=json.loads(row['params'])
        link.check(row,params)
        data=link.snapshot(q,row)
        if (data['settings']!=json.loads(row['settings']) or data['key']!=row['request']
                or Path(params['ligand_file']).read_bytes()!=data['settings']['ligand'].encode()):
            raise ValueError('The submitted ligand has changed.')
        out=q.folder(row)
        result=verify(link.artifact(row,out),out,data)
        return dict(_summary(row),poses=result['poses'],engine=result['engine'])
    if action!='submit':
        raise ValueError('Unknown Designer docking action.')
    s=req.get('settings')
    _validate(s)
    protein=_protein(req['pdb'],s['chains'])
    flex.sites(s,protein)
    key=link.signature(binding,TOOL,s)
    folder=q.HOME/'designer-inputs'/key
    folder.mkdir(parents=True,exist_ok=True)
    data=dict(format='designer-docking',version=1,key=key,kind=TOOL,settings=s,**binding)
    raw=encoded(data)
    path=folder/INPUT
    _freeze(folder/'manifest.json',raw)
    _freeze(path,s['ligand'].encode())
    title=str(req.get('title') or 'Receptor')[:40]
    name=f"Designer · {title} · r{req['revision']} · {s['name'][:25]} · {s.get('scoring','vina').capitalize()}"
    if s.get('flex'):
        name+=' flex'
    if s.get('rescore'):
        name+=' + fixed Vinardo'
    params=dict(peptide=studio_pdb.store(pdb,title),**_values(s,path))
    result=q.submit(dict(kind=screen.SEARCH,name=name,hold=True,target=req.get('target','local'),params=params),
                    designer=dict(data,snapshot=sha(raw)))
    with q.db() as c:
        return link.submission(req,_summary(link.one(c,result['id'])),result)


def _coordinates(block):
    by_serial={}
    for line in block.splitlines():
        if line.startswith(('ATOM  ','HETATM')):
            serial=int(line[6:11])
            pos=tuple(float(line[i:i+8]) for i in (30,38,46))
            if serial in by_serial or not all(math.isfinite(v) for v in pos):
                raise ValueError('Duplicate atom or nonfinite Vina pose.')
            by_serial[serial]=(line.split()[-1],pos)
    return by_serial


def _converter(path,ligand):
    from rdkit import Chem
    # Meeko maps original RDKit 1-based atom indices to PDBQT serials. Never
    # infer bond types from the pose, sort by name, or assume Vina atom order.
    mol=Chem.MolFromMolFile(str(path),removeHs=False)
    if mol is None:
        raise ValueError('Cannot read the submitted molecular graph.')
    heavy=[a.GetIdx()+1 for a in mol.GetAtoms() if a.GetAtomicNum()>1]
    mol=Chem.RemoveHs(mol)
    if len(heavy)!=mol.GetNumAtoms() or len(heavy)<2:
        raise ValueError('Use a ligand with at least two heavy atoms and ordinary explicit or implicit hydrogens.')
    raw=ligand.read_text(encoding='ascii')
    original=_coordinates(raw)
    mapping={}
    for line in raw.splitlines():
        if line.startswith('REMARK INDEX MAP '):
            ids=list(map(int,line.split()[3:]))
            if len(ids)%2:
                raise ValueError('Incomplete Meeko atom index record.')
            for i,j in zip(ids[::2],ids[1::2]):
                if i in mapping:
                    raise ValueError('Ambiguous Meeko atom index.')
                mapping[i]=j
    serials=[mapping.get(i) for i in heavy]
    if (len(set(serials))!=len(heavy) or set(serials)!=
            {i for i,(kind,_) in original.items() if kind not in ('H','HD','HS')}):
        raise ValueError('Ligand must map one-to-one to the prepared heavy atoms. Pseudoatoms are unsupported.')
    conf=mol.GetConformer()
    conf.Set3D(True)
    types={i:k for i,(k,_) in original.items()}
    def convert(block):
        poses=_coordinates(block)
        if types!={i:k for i,(k,_) in poses.items()}:
            raise ValueError('Vina returned a different ligand atom map.')
        for j,serial in enumerate(serials):
            conf.SetAtomPosition(j,poses[serial][1])
        return Chem.MolToMolBlock(mol)
    return convert


def _target(s):
    return 'target_rigid.pdbqt' if s.get('flex') else 'target.pdbqt'


def _files(s):
    names=['chain.pdb',_target(s),'ready/ligand_00001.pdbqt','ready/ligand_00001.mol',
           'protocol.json','all_modes.csv','top_ranked.csv','poses.sdf']
    if s.get('flex'):
        names.append(flex.FILENAME)
    if s.get('rescore'):
        names.append(RECEIPT)
    for seed in s['seeds']:
        names.extend(f'jobs/R00001_L00001_{seed}/result.{ext}' for ext in ('pdbqt','json'))
    return names


def _hashes(out,s):
    return {name:sha((out/name).read_bytes()) for name in _files(s)}


def _compare(raw):
    from studio_pose import comparator
    try:
        compare=comparator(raw)
    except ValueError as exc:
        warning=str(exc) or 'Unsupported reference mapping.'
        return lambda mol:dict(symmetryWarning=warning)
    def evaluate(mol):
        try:
            return dict(symmetryRmsd=compare(mol))
        except ValueError as exc:
            return dict(symmetryWarning=str(exc) or 'Unsupported pose mapping.')
    return evaluate


def clash_counter(protein, flexible=()):
    """Count ligand–receptor heavy atom pairs strictly closer than 2 Å.

    Use the same heavy protein coordinates as Designer, replacing a flexible
    side chain with its pose-specific coordinates. This is a severe-contact
    flag only. Protein–protein and ligand-internal contacts are out of scope.
    Grid keys and distance checks use the precision of a V2000 coordinate
    (0.0001 Å) so an exactly 2 Å separation is not rounded into the count.
    """
    step=20000
    fixed={}
    removed=set()
    def quantize(values):
        if not all(math.isfinite(x) for x in values):
            raise ValueError('Invalid pose coordinate in contact check.')
        return tuple(round(x*10000) for x in values)
    def insert(index,point):
        index.setdefault(tuple(x//step for x in point),[]).append(point)
    for (chain,num,ic,_,name,element),line in atoms(protein):
        if line.startswith('HETATM') or element in ('H','D','T'):
            continue
        if not ic and f'{chain}:{num}' in flexible and name not in flex.BACKBONE and name!='CA':
            removed.add((chain,num,name))
        else:
            insert(fixed,quantize(flex.coords(line)))
    if {f'{chain}:{num}' for chain,num,_ in removed}!=set(flexible):
        raise ValueError('Missing flexible receptor site in contact check.')
    def count(mol,moving=()):
        dynamic={}
        remaining=removed.copy()
        for p in moving:
            key=p['chain'],p['number'],p['name']
            if key not in remaining:
                raise ValueError('Unexpected flexible atom in contact check.')
            remaining.remove(key)
            insert(dynamic,quantize((p['x'],p['y'],p['z'])))
        if remaining:
            raise ValueError('Missing flexible atom in contact check.')
        lines=mol.splitlines()
        n=int(lines[3][:3])
        if n<1 or len(lines)<4+n:
            raise ValueError('Incomplete ligand for contact check.')
        pairs=0
        for line in lines[4:4+n]:
            if line[31:34].strip().upper() in ('H','D','T'):
                continue
            x,y,z=quantize(tuple(float(line[i:i+10]) for i in (0,10,20)))
            cx,cy,cz=x//step,y//step,z//step
            for i in range(cx-1,cx+2):
                for j in range(cy-1,cy+2):
                    for k in range(cz-1,cz+2):
                        for index in (fixed,dynamic):
                            for a,b,c in index.get((i,j,k),()):
                                if (a-x)**2+(b-y)**2+(c-z)**2<step**2:
                                    pairs+=1
        return pairs
    return count


def _models(out,seed):
    """Use exactly the saved ligand, including its polar H and torsion tree."""
    raw=(out/f'jobs/R00001_L00001_{seed}/result.pdbqt').read_text(encoding='ascii')
    models=re.findall(r'^MODEL +([0-9]+) *\n(.*?)^ENDMDL *$',raw,re.S|re.M)
    if not models or len(models)!=raw.count('MODEL '):
        raise ValueError('Incomplete Vina models for rescoring.')
    result=[]
    for rank,(number,block) in enumerate(models,1):
        stripped=''.join(l+'\n' for l in block.splitlines() if not l.startswith('REMARK'))
        if int(number)!=rank or not _coordinates(stripped) or 'BEGIN_RES' in stripped:
            raise ValueError('Unexpected atom map or rank in rigid pose.')
        result.append(stripped)
    return result


def _fixed_score(folder,seed,model):
    from studio_vina_compare import _execute
    (folder/'pose.pdbqt').write_text(model,encoding='ascii',newline='\n')
    text=_execute(dock.VINA,['--receptor','r.pdbqt','--ligand','pose.pdbqt','--cpu','1','--seed',str(seed),
                             '--autobox','--score_only','--scoring','vinardo'],folder,90)
    values=re.findall(r'Estimated Free Energy of Binding\s*:\s*(\S+)',text)
    if len(values)!=1 or not math.isfinite(float(values[0])):
        raise ValueError('Incomplete or invalid fixed-pose Vinardo output.')
    return float(values[0])


def _ranks(values):
    # Only order within this seed. Keep the Vina order for ties.
    order=sorted(range(len(values)),key=values.__getitem__)
    return [order.index(i)+1 for i in range(len(values))]


def _fixed_rows(out,s,stored=None):
    """Calculate, or independently check the receipt without launching Vina."""
    rows=[]
    if stored is None:
        print('Rescoring returned Vina poses with Vinardo on this computer. Coordinates stay fixed.',flush=True)
    for seed in s['seeds']:
        models=_models(out,seed)
        if not 1<=len(models)<=s['modes']:
            raise ValueError('Invalid model count in fixed-pose rescoring.')
        if stored is None:
            values=[]
            with tempfile.TemporaryDirectory(dir=out) as tmp:
                folder=Path(tmp)
                (folder/'r.pdbqt').write_bytes((out/_target(s)).read_bytes())
                for model in models:
                    if dock.paused(out):
                        return None
                    values.append(_fixed_score(folder,seed,model))
        else:
            values=[p.get('vinardoScore') for p in stored[len(rows):len(rows)+len(models)]]
        if len(values)!=len(models) or not all(type(v) in (int,float) and math.isfinite(v) for v in values):
            raise ValueError('Invalid fixed-pose score or missing pose.')
        for i,rank in enumerate(_ranks(values)):
            rows.append(dict(seed=seed,rank=i+1,vinardoScore=values[i],vinardoRank=rank,
                             pdbqtSha256=sha(models[i].encode('ascii'))))
    return rows


def _receipt(rows,files,vina_hash):
    return encoded(dict(method=RESCORE,vina_sha256=vina_hash,receptor_sha256=files['target.pdbqt'],rows=rows))


def _verify_fixed(result,out,s):
    engine=result['engine']
    poses=result['poses']
    if 'rescore' not in s:
        if 'rescore' in engine or any({'vinardoScore','vinardoRank','pdbqtSha256'} & set(p) for p in poses):
            raise ValueError('Unrequested fixed-pose results.')
        return
    if (s['rescore']!=RESCORE or s.get('flex') or s.get('scoring','vina')!='vina' or engine.get('rescore')!=RESCORE):
        raise ValueError('Fixed-pose scoring protocol changed.')
    rows=_fixed_rows(out,s,poses)
    if (len(rows)!=len(poses) or any(any(p.get(k)!=v or type(p[k])!=type(v) for k,v in row.items())
            for p,row in zip(poses,rows)) or
            (out/RECEIPT).read_bytes()!=_receipt(rows,result['files'],engine['vina_sha256'])):
        raise ValueError('The fixed-pose scoring receipt changed.')


def run(p,out):
    data,protein=inputs(p)
    s=data['settings']
    if dock.paused(out):
        return
    print('Preparing the selected protein chains with Meeko. Heterogens and original hydrogens excluded.',flush=True)
    (out/'chain.pdb').write_text(protein,encoding='ascii')
    args=[sys.executable,'-B','-m','meeko.cli.mk_prepare_receptor',
          '--read_pdb','chain.pdb','-o','target','-p']
    for site in s.get('flex',[]):
        args.extend(['-f',site])
    dock.child(args,out)
    receptor=out/_target(s)
    if not receptor.is_file() or receptor.stat().st_size==0:
        raise ValueError('No prepared receptor. Check the selected chains for incomplete residues.')
    if dock.paused(out):
        return
    print('Preparing the ligand and validating its heavy-atom map.',flush=True)
    screen._ligands(dict(ligand_file=p['ligand_file'],geometry=screen.KEEP if s['geometry']=='keep' else screen.BUILD,
                         embed_seed=73291,conformers=8,iterations=500),out,progress=False)
    ligand=out/'ready/ligand_00001.pdbqt'
    convert=_converter(p['ligand_file'],ligand)
    compare=_compare(s['ligand']) if s['reference'] else None
    params=dict(p,peptide=screen.FILE,receptor=str(receptor),ligand_file=str(ligand),reference=str(ligand))
    if s.get('flex'):
        prepared=flex.prepare(receptor,out/flex.FILENAME,s['center'],s['size'],flex.sites(s,protein))
        params.update(flexible=True,flex_file=str(out/flex.FILENAME))
    method=s.get('scoring','vina')
    screen._screen(params,out)
    if (out/'paused').exists():
        return
    fixed=None
    if s.get('rescore'):
        fixed=_fixed_rows(out,s)
        if fixed is None or dock.paused(out):
            return
        binding={'target.pdbqt':sha(receptor.read_bytes())}
        (out/RECEIPT).write_bytes(_receipt(fixed,binding,screen._hash(dock.VINA)))
    poses=[]
    count=clash_counter(protein,s.get('flex',[]))
    with (out/'all_modes.csv').open(encoding='utf-8',newline='') as stream:
        rows=iter(csv.DictReader(stream))
        with (out/'poses.sdf').open('w',encoding='utf-8') as sdf:
            for seed in s['seeds']:
                path=out/f'jobs/R00001_L00001_{seed}/result.pdbqt'
                blocks=path.read_text(encoding='ascii').split('MODEL ')[1:]
                for rank,block in enumerate(blocks,1):
                    row=next(rows)
                    if int(row['seed'])!=seed or int(row['rank'])!=rank:
                        raise ValueError('Unexpected Vina score row.')
                    part,moving=flex.split(block)
                    pose=dict(seed=seed,rank=rank,score=float(row[method+'_score']),mol=convert(part))
                    if fixed is not None:
                        record=fixed[len(poses)]
                        if (seed,rank)!=(record['seed'],record['rank']):
                            raise ValueError('Unexpected fixed-pose order.')
                        pose.update(record)
                    if s.get('flex'):
                        pose['flex']=flex.positions(moving,prepared)
                    pose['clashPairs']=count(pose['mol'],pose.get('flex',[]))
                    if s['reference']:
                        pose['rmsd']=float(row['heavy_atom_rmsd_A'])
                        pose.update(compare(pose['mol']))
                    poses.append(pose)
                    sdf.write(pose['mol'])
                    sdf.write(f'>  <SCORING_FUNCTION>\n{method}\n\n')
                    for field,value in pose.items():
                        if field!='mol':
                            if field=='flex':
                                value=json.dumps(value,separators=(',',':'))
                            sdf.write(f'>  <{field}>\n{value}\n\n')
                    sdf.write('$$$$\n')
        if next(rows,None) is not None:
            raise ValueError('The Vina score table contains extra rows.')
    import meeko,rdkit
    engine=dict(vina_sha256=screen._hash(dock.VINA),meeko=meeko.__version__,rdkit=rdkit.__version__,
                clash_cutoff_A=2.0,
                receptor='Rigid selected protein chains, no HETATM',
                score_method=method,scoring=method.capitalize()+' score in kcal/mol. Ordered and symmetry-aware heavy-atom RMSD in Å in the receptor frame, without fitting.',
                geometry=s['geometry'],conformer_seed=73291 if s['geometry']=='generate' else None)
    if s.get('flex'):
        engine.update(receptor='Fixed backbone with selected movable side chains, no HETATM',flex=s['flex'])
    if fixed is not None:
        engine['rescore']=RESCORE
    result=dict(key=data['key'],version=1,poses=poses,engine=engine,files=_hashes(out,s))
    (out/'design-result.json').write_bytes(encoded(result))


def verify(raw,out,data):
    result=json.loads(raw)
    s=data['settings']
    if (result.get('key')!=data['key'] or result.get('version')!=1 or result.get('files')!=_hashes(out,s)
            or result['engine']['vina_sha256']!=json.loads((out/'protocol.json').read_bytes())['protocol']['vina_sha256']):
        raise ValueError('The saved docking files changed or belong to a different revision.')
    method=s.get('scoring','vina')
    if (result['engine'].get('score_method','vina')!=method or
            json.loads((out/'protocol.json').read_bytes())['protocol'].get('scoring','vina')!=method):
        raise ValueError('The saved docking scoring function changed.')
    counts={seed:0 for seed in s['seeds']}
    # 0.9 reports have no contact field. Their geometry data remain readable.
    has_contacts='clash_cutoff_A' in result['engine']
    if has_contacts and result['engine']['clash_cutoff_A']!=2.0:
        raise ValueError('Unrecognized docking contact convention.')
    if s.get('flex'):
        expected=flex.sites(s,(out/'chain.pdb').read_text(encoding='ascii'))
        prepared=flex.prepare(out/_target(s),out/flex.FILENAME,s['center'],s['size'],expected)
        if result['engine'].get('flex')!=s['flex']:
            raise ValueError('The saved flexible residue selection changed.')
        blocks={seed:(out/f'jobs/R00001_L00001_{seed}/result.pdbqt').read_text(encoding='ascii').split('MODEL ')[1:]
                for seed in counts}
    for pose in result['poses']:
        seed=pose['seed']
        if ('clashPairs' in pose)!=has_contacts or not _number(pose.get('clashPairs',0),0,256*99999,True):
            raise ValueError('Invalid docking contact count.')
        if (seed not in counts or pose['rank']!=counts[seed]+1 or not math.isfinite(pose['score'])
                or not pose['mol'].rstrip().endswith('M  END') or
                ('rmsd' in pose)!=s['reference'] or not _number(pose.get('rmsd',0),0,1e5)):
            raise ValueError('Invalid Vina pose or missing reference measurement.')
        if (('symmetryRmsd' in pose and (not s['reference'] or not _number(pose['symmetryRmsd'],0,1e5)))
                or ('symmetryWarning' in pose and (not s['reference'] or 'symmetryRmsd' in pose
                    or not isinstance(pose['symmetryWarning'],str)))):
            raise ValueError('Invalid symmetry-aware pose measurement.')
        if s.get('flex'):
            if (len(blocks[seed])<=counts[seed] or
                    pose.get('flex')!=flex.positions(flex.split(blocks[seed][counts[seed]])[1],prepared)):
                raise ValueError('Saved side-chain positions differ from Vina output.')
        elif 'flex' in pose:
            raise ValueError('Unexpected flexible coordinates for a rigid search.')
        counts[seed]+=1
    if not all(1<=n<=s['modes'] for n in counts.values()):
        raise ValueError('Incomplete Vina search.')
    _verify_fixed(result,out,s)
    return result
