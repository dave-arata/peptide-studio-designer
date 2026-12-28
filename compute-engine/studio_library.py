"""Target-independent library import and rank comparison. No project inputs."""
import csv
import json
import math
from pathlib import Path
from statistics import correlation


def specs():
    return [
        dict(id='library_build',title='Molecular library',resource='cpu',env='dock',
             description='Build an indexed SDF and property table from a set of molecules or a scaffold with one attachment site.',
             fields=[
                dict(key='mode',label='Input',kind='choice',options=['SMILES table','SDF file','Single-site substitution'],default='SMILES table'),
                dict(key='file',label='Molecule file',kind='file',default='',help='A CSV with a smiles column and optional id column, or an SDF file. For substitutions provide a CSV of fragments with one [*:1] each.'),
                dict(key='core',label='Scaffold SMILES',kind='text',default='',when={'mode':'Single-site substitution'},help='Mark one single-bond attachment point with [*:1].'),
                dict(key='prefix',label='Generated ID prefix',kind='text',default='MOL',help='Used for compounds without an ID.'),
                dict(key='unique',label='Remove duplicate structures',kind='bool',default=True)]),
        dict(id='analysis_assay',title='Assay validation',resource='cpu',env='main',
             description='Compare prediction and assay ranks using paired exact measurements from one assay. Export a Spearman correlation and the included rows.',
             fields=[
                dict(key='file',label='Paired measurements',kind='file',default='',help='CSV with one row per compound and comparable measurements in consistent units.'),
                dict(key='x',label='Prediction column',kind='text',default='score'),
                dict(key='y',label='Assay column',kind='text',default='ic50_nM'),
                dict(key='relation',label='Qualifier column',kind='text',default='',optional=True,help='If set, include only = or == rows. Otherwise all rows must be exact.'),
                dict(key='reverse',label='Opposite ranking directions',kind='bool',default=False,help='Enable when a lower prediction should match a higher measurement.')])]


def pairs(p):
    with Path(p['file']).open(encoding='utf-8-sig',newline='') as f:
        table=csv.DictReader(f)
        keys=[p['x'],p['y']]+([p['relation']] if p['relation'] else [])
        if len(set(keys))!=len(keys) or not all((table.fieldnames or []).count(k)==1 for k in keys):
            raise ValueError('Select distinct columns present in the CSV header.')
        skipped=0
        rows=[]
        for i,row in enumerate(table,2):
            if p['relation'] and (row.get(p['relation']) or '').strip() not in ('=','=='):
                skipped+=1
                continue
            try:
                x,y=float(row[p['x']]),float(row[p['y']])
                if not (math.isfinite(x) and math.isfinite(y)):
                    raise ValueError()
            except (TypeError,ValueError):
                raise ValueError('Missing or non-numeric value on row '+str(i)) from None
            rows.append((i,x,y))
    if len(rows)<3 or any(len({r[i] for r in rows})<2 for i in (1,2)):
        raise ValueError('Use at least three exact pairs with variation in both columns.')
    return rows,skipped


def validate(kind,p):
    if kind not in ('analysis_assay','library_build'):
        raise ValueError('Unknown library or assay task.')
    if not Path(p['file']).is_file():
        raise ValueError('Select an existing input file.')
    if kind=='analysis_assay':
        pairs(p)
    else:
        ext='.sdf' if p['mode']=='SDF file' else '.csv'
        if Path(p['file']).suffix.lower()!=ext:
            raise ValueError('Select a '+ext+' file for this input mode.')
        if p['mode']=='Single-site substitution' and p.get('core','').count('[*:1]')!=1:
            raise ValueError('Mark exactly one attachment point with [*:1].')
        if ext=='.csv':
            with Path(p['file']).open(encoding='utf-8-sig',newline='') as stream:
                fields=csv.DictReader(stream).fieldnames or []
                if fields.count('smiles')!=1 or fields.count('id')>1:
                    raise ValueError('Provide a CSV with a smiles column and an optional id column.')
        if not p['prefix'].isalnum():
            raise ValueError('Use letters and digits in the compound prefix.')


def ranks(values):
    positions={}
    for i,value in enumerate(sorted(values),1):
        positions.setdefault(value,[]).append(i)
    means={v:(r[0]+r[-1])/2 for v,r in positions.items()}
    return [means[v] for v in values]


def assay(p,out):
    data,skip=pairs(p)
    a,b=(ranks([r[i] for r in data]) for i in (1,2))
    rho=correlation(a,b)
    (out/'summary.json').write_text(json.dumps(dict(exact_pairs=len(data),excluded=skip,spearman=rho,
        direction_adjusted=-rho if p['reverse'] else rho),indent=2))
    with (out/'ranks.csv').open('w',newline='') as f:
        w=csv.writer(f)
        w.writerow(['source_row','prediction','assay','prediction_rank','assay_rank'])
        for r,ra,rb in zip(data,a,b):
            w.writerow([*r,ra,rb])


def library(p,out):
    from rdkit import Chem
    from rdkit.Chem import Descriptors,rdMolDescriptors
    def single(mol):
        atoms=[a for a in mol.GetAtoms() if a.GetAtomicNum()==0]
        if (len(atoms)!=1 or atoms[0].GetAtomMapNum()!=1 or atoms[0].GetDegree()!=1 or
            atoms[0].GetBonds()[0].GetBondType()!=Chem.BondType.SINGLE or len(Chem.GetMolFrags(mol))!=1):
            raise ValueError('Expected one single-bond [*:1] on each connected fragment.')
        return mol
    def inputs():
        if p['mode']=='SDF file':
            for m in Chem.SDMolSupplier(p['file']):
                yield (m.GetProp('_Name') if m is not None and m.HasProp('_Name') else ''),m
        else:
            with Path(p['file']).open(encoding='utf-8-sig',newline='') as stream:
                for r in csv.DictReader(stream):
                    value=(r.get('smiles') or '').strip()
                    yield (r.get('id') or '').strip(),Chem.MolFromSmiles(value) if value else None
    core=None
    if p['mode']=='Single-site substitution':
        core=Chem.MolFromSmiles(p['core'])
        if not core:
            raise ValueError('Invalid scaffold SMILES.')
        single(core)
    seen=set()
    names=set()
    with Chem.SDWriter(str(out/'compounds.sdf')) as sdf,(out/'compounds.csv').open('w',newline='',encoding='utf-8') as stream:
        w=csv.writer(stream)
        w.writerow(['id','smiles','mw','clogp','tpsa','heavy_atoms'])
        for i,(name,mol) in enumerate(inputs(),1):
            if not mol or not mol.GetNumAtoms():
                raise ValueError('Invalid molecule at entry '+str(i)+'. Check the file and smiles column.')
            if core is not None:
                mol=Chem.molzip(core,single(mol))
                Chem.SanitizeMol(mol)
            if any(a.GetAtomicNum()==0 for a in mol.GetAtoms()):
                raise ValueError('Unresolved attachment at entry '+str(i))
            smiles=Chem.MolToSmiles(mol,isomericSmiles=True)
            if p['unique'] and smiles in seen:
                continue
            name=name or p['prefix']+str(i).zfill(4)
            if name in names or not name.isprintable() or not name.strip() or name.lstrip().startswith(('=','+','-','@')):
                raise ValueError('Use a unique one-line compound ID without a formula prefix at entry '+str(i))
            seen.add(smiles)
            names.add(name)
            mol.SetProp('_Name',name)
            sdf.write(mol)
            w.writerow([name,smiles,Descriptors.MolWt(mol),Descriptors.MolLogP(mol),rdMolDescriptors.CalcTPSA(mol),mol.GetNumHeavyAtoms()])
        if not names:
            raise ValueError('No input molecules found.')


def run(kind,p,out):
    validate(kind,p)
    out=Path(out).resolve()
    out.mkdir(parents=True,exist_ok=True)
    if Path(p['file']).resolve() in {out/file for file in ('compounds.sdf','compounds.csv','summary.json','ranks.csv')}:
        raise ValueError('Save the results in a separate output folder to keep the input intact.')
    (assay if kind=='analysis_assay' else library)(p,out)
    print('PROGRESS 100 Results saved',flush=True)
