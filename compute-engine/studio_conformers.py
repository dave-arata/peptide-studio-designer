"""Reviewed ligand states and independent CPU conformer experiments."""
from hashlib import sha256
import csv
import json
from pathlib import Path
import re
import tempfile

KIND='prepare_conformers'
VERSION='ps-conformers/1'
MAX_SHAPES=128


def specs():
    return [dict(id=KIND,title='Conformer ensemble and minimization',resource='cpu',env='dock',pausable=False,
        description='Local CPU. In Designer, open Conformer lab to review ligand states, embedding options and force-field settings. The reviewed plan retains input structures and choices.',
        fields=[dict(key='plan_file',label='Conformer plan (.psconformers)',kind='file',default='',
                     help='Use Conformer lab in Designer to create a plan. Reopen there to inspect completed tasks.'),
                dict(key='plan_sha',label='Plan SHA-256',kind='text',default='',maxLength=64,
                     help='Supplied by the review. Changing a structure or settings requires a fresh review.')],presets=[])]


def check(ok,why='Conformer review changed. Review the source records again.'):
    if not ok:
        raise ValueError(why)


def raw(obj):
    return json.dumps(obj,ensure_ascii=False,allow_nan=False,sort_keys=True,separators=(',',':')).encode()


def digest(b):
    return sha256(b).hexdigest()


def sources():
    return {name:digest(Path(__file__).with_name(name).read_bytes()) for name in
            ('studio_conformers.py','studio_conformer_geometry.py','studio_microstates.py')}


def inputs(p):
    check(type(p) is dict and set(p)=={'records','limit','protonation','tautomers'},'Choose the ligand records and state options.')
    check(type(p['limit']) is int and 1<=p['limit']<=8 and all(type(p[k]) is bool for k in ('protonation','tautomers')),
          'Choose one to eight states per record.')
    records=p['records']
    check(type(records) is list and 1<=len(records)<=16,'Select 1–16 compounds for review.')
    for r in records:
        check(type(r) is dict and set(r)=={'name','text'} and all(isinstance(r[k],str) for k in r)
              and 0<len(r['name'])<=100 and r['name'].isprintable() and '\0' not in r['text'] and
              0<len(r['text'].encode())<=64000,'Use one short name and up to 64 kB of structure data per compound.')
    check(len(raw(p))<=1100000,'Limit selected structures to 1 MB.')


def molecule(text):
    from rdkit import Chem
    if 'M  END' in text:
        lines=text.replace('\r','').split('\n')
        ends=[i for i,x in enumerate(lines) if x.strip()=='M  END']
        check(len(ends)==1 and len(lines)>4 and lines[3].rstrip().endswith('V2000')
              and not lines[2].startswith('Peptide Studio (approximate PDB graph)'),
              'Supply one V2000 MOL or SDF record with verified bond orders.')
        source='\n'.join(lines[:ends[0]+1])+'\n'
        mol=Chem.MolFromMolBlock(source,removeHs=False)
    else:
        source=''
        text=text.strip()
        check(len(text)<=4096 and not re.search(r'\s|\|',text),'Use one SMILES without a title.')
        mol=Chem.MolFromSmiles(text)
    check(mol is not None and len(Chem.GetMolFrags(mol))==1,'Use a single connected molecule. Check valence and salts.')
    check(not mol.GetStereoGroups() and not any(a.GetAtomMapNum() or a.GetIsotope() or a.GetNumRadicalElectrons()
          for a in mol.GetAtoms()),'Review enhanced stereo, isotope labels, mapped atoms or radicals before use.')
    mapping=[a.GetIdx()+1 for a in mol.GetAtoms() if a.GetAtomicNum()!=1]
    heavy=Chem.RemoveHs(mol)
    check(len(mapping)==heavy.GetNumAtoms() and 2<=len(mapping)<=96 and
          all(a.GetAtomicNum() in {6,7,8,9,15,16,17,35,53} for a in heavy.GetAtoms()),
          'Use 2–96 heavy atoms (C, N, O, F, P, S, Cl, Br, I).')
    return source,heavy,mapping


def _review(p):
    from rdkit import Chem,rdBase
    from studio_microstates import _hypotheses
    inputs(p)
    records=[]
    structures={}
    for i,record in enumerate(p['records'],1):
        result=dict(name=record['name'],index=i,source='',states=[])
        records.append(result)
        try:
            source,mol,mapping=molecule(record['text'])
            result['source']=source
            result['has3D']=bool(mol.GetNumConformers() and mol.GetConformer().Is3D())
            result['atomMap']=mapping
            # Keep the original heavy-atom order. Only the supplied chemistry
            # can be used for direct minimization or geometric anchors.
            parent=Chem.Mol(mol)
            parent.RemoveAllConformers()
            for variant,kind,reason,smi in _hypotheses(parent,1 if p['limit']==1 else 16):
                if kind=='tautomer' and not p['tautomers'] or kind=='protonation' and not p['protonation']:
                    continue
                stereo=[dict(type=str(v.type),at=int(v.centeredOn)+1,assignment=str(v.specified),descriptor=str(v.descriptor))
                        for v in Chem.FindPotentialStereo(variant)]
                warnings=[]
                if any(a['assignment']=='Unspecified' for a in stereo):
                    warnings.append('Unspecified stereochemistry. Generated coordinates are hypotheses.')
                label=str(i)+'.'+str(len(result['states'])+1)
                result['states'].append(dict(id=label,kind=kind,reason=reason,smiles=smi,stereo=stereo,
                                             atomMap=mapping,charge=Chem.GetFormalCharge(variant),warnings=warnings))
                structures[label]=mol if kind=='input' else variant
                if len(result['states'])==p['limit']:
                    break
        except (ValueError,RuntimeError,OverflowError) as e:
            result.update(error=str(e)[:300],states=[])
    review=dict(version=VERSION,rdkit=rdBase.rdkitVersion,records=records,source=digest(raw(p)),engine=sources())
    return review,structures


def selections(review,selected,settings):
    import studio_conformer_geometry as geometry
    s=geometry.validate(settings)
    available={v['id']:(r,v) for r in review['records'] for v in r['states']}
    check(isinstance(selected,list) and selected and all(isinstance(key,str) and key in available for key in selected)
          and len(selected)==len(set(selected)),'Select at least one reviewed state without duplicates.')
    supplied=s['mode']=='Minimize supplied'
    check(len(selected)*(1 if supplied else s['count'])<=MAX_SHAPES,'Choose at most 128 candidate shapes across all selected states.')
    if s['restraints'] or s['fixed']:
        check(len({available[k][0]['index'] for k in selected})==1,'Limit atom-specific controls to one source molecule at a time.')
    for k in selected:
        r,v=available[k]
        if supplied or s['fixed']:
            check(r['has3D'] and v['kind']=='input','Minimization of supplied coordinates or fixed atoms needs the original state of a 3D MOL/SDF.')
        geometry.validate_indices(s,len(v['atomMap']))
    return s


def preview(params,stage=False):
    import studio_conformer_geometry as geometry
    from rdkit.Chem import Draw,rdDepictor
    from rdkit import Chem
    check(isinstance(params,dict))
    p=params.get('input')
    review,molecules=_review(p)
    stamp=digest(raw(review))
    if stage:
        check(set(params)=={'input','sha256','selected','settings'} and params['sha256']==stamp)
        s=selections(review,params['selected'],params['settings'])
        return dict(version=VERSION,engine=review['engine'],input=p,rdkit=review['rdkit'],review=stamp,
                    selected=params['selected'],settings=s)
    check(set(params)=={'input'})
    for r in review['records']:
        for state in r['states']:
            mol=Chem.Mol(molecules[state['id']])
            mol.RemoveAllConformers()
            rdDepictor.Compute2DCoords(mol)
            for a in mol.GetAtoms():
                a.SetProp('atomNote',str(a.GetIdx()+1))
            drawer=Draw.rdMolDraw2D.MolDraw2DSVG(345,210)
            drawer.drawOptions().includeMetadata=False
            drawer.DrawMolecule(mol)
            drawer.FinishDrawing()
            state['svg']=drawer.GetDrawingText()
    return dict(review,sha256=stamp,defaults=geometry.defaults())


def store(home,plan):
    root=Path(home)/'inputs'/'conformers'
    root.mkdir(parents=True,exist_ok=True)
    folder=Path(tempfile.mkdtemp(prefix='review-',dir=root))
    file=folder/'review.psconformers'
    data=raw(plan)
    with file.open('xb') as output:
        output.write(data)
    params=dict(plan_file=str(file),plan_sha=digest(data))
    validate(KIND,params)
    return params


def validate(kind,p):
    import studio_conformer_geometry as geometry
    check(kind==KIND and set(p)=={'plan_file','plan_sha'} and isinstance(p['plan_sha'],str) and
          re.fullmatch('[0-9a-f]{64}',p['plan_sha']),'Open Conformer lab to review a plan and its checksum.')
    path=Path(p['plan_file'])
    check(path.suffix.lower()=='.psconformers' and path.is_file() and not path.is_symlink()
          and 0<path.stat().st_size<=1300000,'Choose the reviewed .psconformers file.')
    data=path.read_bytes()
    check(digest(data)==p['plan_sha'])
    packet=json.loads(data)
    check(isinstance(packet,dict) and set(packet)=={'version','engine','input','rdkit','review','selected','settings'}
          and packet['engine']==sources() and packet['version']==VERSION)
    inputs(packet['input'])
    check(geometry.validate(packet['settings'])==packet['settings'])
    return packet


def run(kind,p,out):
    import studio_queue as q
    import studio_conformer_geometry as geometry
    plan=validate(kind,p)
    print('PROGRESS 1 Verifying selected chemistry and atom mapping',flush=True)
    review,molecules=_review(plan['input'])
    check(plan['review']==digest(raw(review)) and plan['rdkit']==review['rdkit'])
    chosen=plan['selected']
    settings=selections(review,chosen,plan['settings'])
    directory=Path(out)
    directory.mkdir(parents=True,exist_ok=True)
    completed=0
    for r in review['records']:
        r['skipped']=[v['id'] for v in r['states'] if v['id'] not in chosen]
        r['states']=[v for v in r['states'] if v['id'] in chosen]
        if not r['states'] and 'error' not in r:
            r['error']='No state selected for this record.'
        for state in r['states']:
            print('PROGRESS',2+int(93*completed/len(chosen)),'Processing state',state['id'],flush=True)
            try:
                result=geometry.generate(molecules[state['id']],dict(settings))
                check(len(result['rows'])<=(1 if settings['mode']=='Minimize supplied' else settings['count']))
                state['warnings'].extend(result.get('warnings',[]))
                state.update({k:v for k,v in result.items() if k!='warnings'})
            except (ValueError,RuntimeError,OverflowError) as e:
                state.update(rows=[],error=str(e)[:350],attempts=0,failures={})
            completed+=1
    check(completed==len(chosen))
    result=dict(review,plan=p['plan_sha'],settings=settings,selected=chosen)
    result['shapes']=sum(len(v['rows']) for r in result['records'] for v in r['states'])
    data=raw(result)
    check(len(data)<19000000,'The report is too large. Try a smaller ensemble.')
    # Publish the report last, after all states and all error records exist.
    with (directory/'shapes.sdf').open('w',encoding='utf8',newline='\n') as sdf, \
            (directory/'shapes.csv').open('w',encoding='utf-8-sig',newline='') as handle:
        writer=csv.writer(handle)
        writer.writerow(['record','state','kind','shape','cluster','initial_kcal_mol','final_kcal_mol','converged','steps','issue'])
        for r in result['records']:
            if not r['states']:
                writer.writerow([r['index']]+['']*8+[r['error']])
            for state in r['states']:
                if not state['rows']:
                    writer.writerow([r['index'],state['id'],state['kind']]+['']*6+[state.get('error','No shapes retained')])
                for v in state['rows']:
                    writer.writerow([r['index'],state['id'],state['kind'],v['index'],v['cluster'],v['before'],v['energy'],v['converged'],v['steps'],''])
                    sdf.write(v['mol'].rstrip()+'\n')
                    for name,value in [('STATE',state['id']),('CONFORMER',v['index']),('CLUSTER',v['cluster']),
                                       ('CONVERGED',v['converged']),('PLAN_SHA256',p['plan_sha'])]:
                        sdf.write('>  <'+name+'>\n'+str(value)+'\n\n')
                    sdf.write('$$$$\n')
    (directory/'conformers.json').write_bytes(data)
    if directory.resolve().parent==(q.HOME/'jobs').resolve():
        with q.db(True) as db:
            q.put(db,'conformers:'+directory.name,digest(data))
    print('PROGRESS 100 Saved',result['shapes'],'shapes from',completed,'selected states',flush=True)


def reports(q,request):
    key=request.get('id')
    with q.db() as c:
        if not key:
            rows=c.execute(q.ROWS+' WHERE j.kind=? ORDER BY j.seq DESC LIMIT 120',(KIND,)).fetchall()
            return dict(jobs=[dict(id=r['id'],name=r['name'],state=r['state'],progress=r['pct']) for r in rows])
        check(isinstance(key,str) and re.fullmatch('[a-f0-9]{32}',key),'Unknown task ID.')
        row=c.execute(q.ROWS+' WHERE j.kind=? AND j.id=? AND j.state=?',(KIND,key,'Complete')).fetchone()
        expected=q.setting(c,'conformers:'+key)
    check(row and expected,'Select a completed conformer ensemble.')
    path=q.folder(row)/'conformers.json'
    check(path.is_file() and not path.is_symlink() and path.resolve().is_relative_to(q.HOME.resolve())
          and path.stat().st_size<=19000000,'Missing or oversized conformer report.')
    data=path.read_bytes()
    check(digest(data)==expected,'The completed conformer report has changed.')
    report=json.loads(data)
    check(report['version']==VERSION and report['plan']==json.loads(row['params'])['plan_sha'])
    return dict(id=key,report=report,sha256=expected)
