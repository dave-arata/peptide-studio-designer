"""Scheduler-only generation of bounded, mapped 3D ligand hypotheses."""
import hashlib
import json
from pathlib import Path
import re
import uuid

from studio_microstates import enumerate_states, VERSION

KIND='prepare_ligand_states'
PREFIX='Peptide Studio state '


def specs():
    return [dict(id=KIND,title='Ligand states and ring conformers',resource='cpu',env='dock',pausable=False,
        description='Generate mapped, explicit protonation and tautomer alternatives with 3D conformers. Local CPU. No pH or population estimate.',
        fields=[dict(key='ligand_file',label='One V2000 MOL or SDF',kind='file',default='',help='One connected organic ligand, 2–96 heavy atoms.'),
                dict(key='states',label='Maximum chemical states',kind='int',default=5,min=1,max=8),
                dict(key='conformers',label='Conformers per state',kind='int',default=3,min=1,max=5),
                dict(key='seed',label='Embedding seed',kind='int',default=149,min=1,max=2147483647)],
        presets=[dict(name='Input chemistry only',values=dict(states=1,conformers=3))])]


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def _check(ok,why='Ligand preparation record changed. Regenerate the states.'):
    if not ok:
        raise ValueError(why)


def _source(text):
    _check(isinstance(text,str) and 2<len(text)<=64000 and '\0' not in text,'Choose a ligand up to 64 KB.')
    lines=text.replace('\r\n','\n').replace('\r','\n').split('\n')
    ends=[i for i,line in enumerate(lines) if line.rstrip()=='M  END']
    breaks=[i for i,line in enumerate(lines) if line.strip()=='$$$$']
    _check(len(lines)>=8 and lines[3].strip().endswith('V2000') and lines[3][:3].strip().isdigit()
           and 2<=int(lines[3][:3])<=256 and ends and ends[0]>=7 and
           not lines[2].startswith('Peptide Studio (approximate PDB graph)'),
           'Choose one reviewed V2000 structure with 2–256 atoms. PDB display bonds are insufficient.')
    _check(len(ends)==1 and (not breaks or (len(breaks)==1 and breaks[0]>ends[0]
           and not ''.join(lines[breaks[0]+1:]).strip())),
           'Export one ligand to prepare states.')
    return '\n'.join(lines[:ends[0]+1])+'\n'


def _read(p):
    path=Path(p['ligand_file'])
    _check(path.suffix.lower() in ('.mol','.sdf') and path.is_file() and path.stat().st_size<=64000,
           'Use one MOL or SDF file up to 64 KB.')
    block=_source(path.read_text(encoding='utf-8-sig'))
    if path.parent.name=='state-inputs':
        _check(path.stem==digest(block.encode()),'Prepared ligand input was edited. Resubmit the original compound.')
    return block


def validate(kind,p):
    _check(kind==KIND and set(p)=={'ligand_file','states','conformers','seed'})
    for k,upper in (('states',8),('conformers',5),('seed',2147483647)):
        _check(type(p[k])==int and 1<=p[k]<=upper)
    _read(p)


def _metadata(row,settings,stamp,version):
    return dict(version=VERSION,seed=settings['seed'],sourceSha256=stamp,rdkit=version,
                **{k:row[k] for k in ('kind','state','conformer','charge','ringRms','delta','atomMap')})


def validate_preparation(s):
    raw=s['ligand'].splitlines()
    if not raw[2].startswith(PREFIX):
        _check('preparation' not in s)
        return
    p=json.loads(raw[2][len(PREFIX):])
    _check(isinstance(p,dict) and p==s.get('preparation') and set(p)=={
        'version','seed','sourceSha256','rdkit','state','conformer','kind','atomMap','delta','ringRms','charge'})
    _check(p['version']==VERSION and isinstance(p['sourceSha256'],str) and re.fullmatch(r'[0-9a-f]{64}',p['sourceSha256'])
           and isinstance(p['rdkit'],str) and re.fullmatch(r'\d{4}\.\d{1,2}\.\d{1,3}',p['rdkit']))
    _check(p['kind'] in ('input','protonation','tautomer') and (p['state']==1)==(p['kind']=='input'))
    for k,lo,hi in [('state',1,8),('conformer',1,5),('seed',1,2147483647),('charge',-96,96)]:
        _check(type(p[k])==int and lo<=p[k]<=hi)
    for k,hi in [('ringRms',100),('delta',8)]:
        _check(type(p[k]) in (int,float) and 0<=p[k]<=hi)
    ids=p['atomMap']
    _check(isinstance(ids,list) and 2<=len(ids)==int(raw[3][:3])<=96
           and all(type(v)==int and 1<=v<=256 for v in ids) and sorted(set(ids))==ids)
    # V2000 M  CHG overrides all atom-block charge codes, as in Designer.
    count=len(ids)
    codes={0:0,1:3,2:2,3:1,5:-1,6:-2,7:-3}
    assigned={}
    for line in raw[4+count+int(raw[3][3:6]):]:
        if not line.startswith('M  CHG'):
            continue
        values=[int(v) for v in line.split()[2:]]
        _check(values and len(values)==1+2*values[0])
        for j,c in zip(values[1::2],values[2::2]):
            _check(1<=j<=count and j not in assigned and -9<=c<=9)
            assigned[j]=c
    charges=[int(line[36:39].strip() or 0) for line in raw[4:4+count]]
    _check(len(charges)==count and all(c in codes for c in charges))
    _check(p['charge']==(sum(assigned.values()) if assigned else sum(codes[c] for c in charges)))
    _check(not s['reference'],'A generated conformer is not an experimental reference pose.')


def prepare(block,p):
    import rdkit
    from rdkit import Chem
    mol=Chem.MolFromMolBlock(block,removeHs=False)
    _check(mol is not None,'RDKit could not read the supplied molecule. Verify atom and bond assignments.')
    stamp=digest(block.encode())
    rows=enumerate_states(mol,p['seed'],p['states'],p['conformers'])
    for row in rows:
        meta=_metadata(row,p,stamp,rdkit.__version__)
        lines=row['mol'].splitlines()
        lines[0]=f"PS {row['state']}.{row['conformer']} {row['kind']} q{row['charge']:+d} / {stamp[:8]}"
        lines[2]=PREFIX+json.dumps(meta,sort_keys=True,separators=(',',':'))
        row['mol']='\n'.join(lines)+'\n'
        validate_preparation(dict(ligand=row['mol'],preparation=meta,reference=False))
    return dict(source=stamp,protocol=VERSION,rdkit=rdkit.__version__,seed=p['seed'],states=p['states'],
                conformers=p['conformers'],rows=rows)


def run(kind,p,out):
    import studio_queue as q
    validate(kind,p)
    block=_read(p)
    out=Path(out)
    print('PROGRESS 8 Enumerating protonation and tautomer hypotheses and minimizing ring shapes',flush=True)
    result=prepare(block,p)
    encoded=json.dumps(result,allow_nan=False,separators=(',',':')).encode()
    (out/'ligand-states.json').write_bytes(encoded)
    (out/'ligand-states.sdf').write_text(''.join(row['mol']+'$$$$\n' for row in result['rows']),
                                        encoding='utf8',newline='\n')
    if out.resolve().parent==(q.HOME/'jobs').resolve():
        with q.db(True) as c:
            q.put(c,'ligand-states:'+out.name,digest(encoded))
    print('PROGRESS 100 Saved',len(result['rows']),'mapped ligand conformers',flush=True)


def request(q,req):
    action=req['action']
    block=_source(req.get('mol'))
    key=digest(block.encode())
    folder=q.HOME/'state-inputs'
    path=folder/(key+'.mol')
    if action=='states-submit':
        settings=req.get('options')
        _check(isinstance(settings,dict) and set(settings)=={'states','conformers','seed'})
        folder.mkdir(parents=True,exist_ok=True)
        if not path.exists():
            tmp=path.with_suffix('.'+uuid.uuid4().hex+'.tmp')
            tmp.write_bytes(block.encode())
            tmp.replace(path)
        _check(path.read_bytes()==block.encode())
        return q.submit(dict(kind=KIND,target='local',name='Ligand states · '+key[:8],
                             params=dict(settings,ligand_file=str(path)),receipt=True))
    _check(action=='states-status')
    job=req.get('job')
    _check(job is None or isinstance(job,str) and re.fullmatch('[a-f0-9]{32}',job))
    with q.db() as c:
        params=(KIND,str(path))
        query=q.ROWS+" WHERE j.kind=? AND json_extract(j.params,'$.ligand_file')=?"
        if job:
            params+=job,
            query+=' AND j.id=?'
        row=c.execute(query+' ORDER BY j.seq DESC LIMIT 1',params).fetchone()
        if not row:
            return dict(state='None')
        result=dict(id=row['id'],state=row['state'],message=row['message'],progress=row['pct'])
        if row['state']!='Complete':
            return result
        expected=q.setting(c,'ligand-states:'+row['id'])
    file=q.folder(row)/'ligand-states.json'
    _check(file.is_file() and file.resolve().is_relative_to(q.HOME.resolve()) and file.stat().st_size<=4000000)
    raw=file.read_bytes()
    _check(expected and digest(raw)==expected)
    report=json.loads(raw)
    settings=json.loads(row['params'])
    _check(report['source']==key and report['protocol']==VERSION
           and all(report[k]==settings[k] for k in ('seed','states','conformers')))
    return dict(result,report=report)
