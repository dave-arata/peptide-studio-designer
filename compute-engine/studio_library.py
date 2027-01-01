"""Target-independent library import and rank comparison. No project inputs."""
from contextlib import closing, contextmanager, ExitStack
import csv
import gzip
from hashlib import sha256
import io
import json
import math
from pathlib import Path
import sqlite3
from statistics import correlation
import tempfile
import zlib


LIBRARY_VERSION='studio-library-2'
CHECKPOINT='library-progress.sqlite3'
OUTPUTS=('compounds.sdf','compounds.csv','records.csv','issues.csv','summary.json')
MAX_RECORD=2*1024*1024
MAX_ATOMS=4096
MULTI='Multi-site combinations'
VARIATION='Reviewed variations'
TABLES=['SMILES table','Single-site substitution']
REGISTRATION='registration.csv'
POLICIES={
    'Canonical structure':'Same canonical isomeric SMILES after removing atom map numbers.',
    'Registration hash':'Same RDKit all-layer registration hash.',
    'Ignore stereochemistry':'Same isomeric SMILES after removing stereochemistry and atom maps.',
    'Ignore tautomerism':'Same RDKit tautomer-insensitive registration hash.',
    'Largest fragment':'Same largest fragment, retaining stereochemistry, isotopes and charge.',
    'Uncharged parent':'Same canonical structure after RDKit uncharging. Fragments retained.',
    'Ignore isotopes':'Same canonical structure after removing isotope labels and atom maps.',
    'Standard InChIKey':'Same standard InChIKey. Standardization can change tautomer, proton and metal representations.'
}


def specs():
    return [
        dict(id='library_build',title='Molecular library',resource='cpu',env='dock',pausable=True,
             description='Import a collection or review capped single-site and multi-site substitutions. Save a property table, SDF and row-by-row review. Pause and resume verified batches.',
             fields=[
                dict(key='mode',label='Input',kind='choice',options=['SMILES table','SDF file','Single-site substitution',MULTI,VARIATION],default='SMILES table'),
                dict(key='file',label='Molecule file',kind='file',default='',help='CSV, SDF or a gzip copy (.csv.gz or .sdf.gz). For multiple sites use a local site,id,smiles CSV. Mark the matching [*:n] on each fragment. For variations, open Structure variations in Designer to review the sample and create the input.'),
                dict(key='smiles_column',label='SMILES column',kind='text',default='smiles',when={'mode':TABLES},help='Enter the exact CSV heading.'),
                dict(key='id_column',label='ID column',kind='text',default='',optional=True,when={'mode':TABLES},help='Leave blank to use the id column if present, or generate IDs from record numbers.'),
                dict(key='keep_columns',label='Keep extra CSV columns',kind='bool',default=False,when={'mode':TABLES},help='Save unmapped columns as JSON in records.csv. Check for sensitive values before sharing the results.'),
                dict(key='core',label='Scaffold SMILES',kind='text',default='',when={'mode':['Single-site substitution',MULTI]},help='Mark one [*:1] for single-site mode. Use 2–4 numbered sites for combinations.'),
                dict(key='combination_limit',label='Maximum combinations',kind='int',min=1,max=10000,default=100,when={'mode':MULTI},help='Count attempts before checking invalid and duplicate rows. The last site changes fastest.'),
                dict(key='variation_sha',label='Reviewed plan SHA-256',kind='text',default='',when={'mode':VARIATION},help='Open Structure variations in Designer to regenerate an input or change the cap.'),
                dict(key='combination_sha',label='Reviewed CSV SHA-256',kind='text',optional=True,default='',when={'mode':MULTI},help='Pinned from the combination review. Preview again after changing the file.'),
                dict(key='prefix',label='Generated ID prefix',kind='text',default='MOL',help='Used for compounds without an ID.'),
                dict(key='unique',label='Remove duplicate structures',kind='bool',default=True,help='Skipped repeats stay in records.csv with the original record number. Stereoisomers remain distinct.'),
                dict(key='registration',label='Group by molecular identity',kind='choice',options=['Off',*POLICIES],default='Off',
                     help='Write registration.csv with one line per source record, identity groups, reasons, InChIKeys and SD properties. Groups never merge measurements or change duplicate handling. Select Keep extra CSV columns to include additional fields. Review before sharing.'),
                dict(key='invalid',label='Invalid records',kind='choice',options=['Stop','Quarantine'],default='Stop',help='Quarantine skips invalid records and saves their record numbers and reasons in issues.csv.'),
                dict(key='batch_size',label='Rows per checkpoint',kind='int',min=1,max=2000,default=250,help='One CPU thread. Up to 2 MiB and 4,096 atoms per molecule. Resume requires unchanged input, settings and RDKit build.')]),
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
        options=_options(p)
        if options['mode'] in (MULTI,VARIATION):
            return  # validation runs without importing the optional chemistry toolkit
        with _source(options) as (fields,_,__):
            _mapping(options,fields)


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


def _options(params):
    # Old queued tickets may not include any of the new fields.
    p={f['key']:params.get(f['key'],f['default']) for f in specs()[0]['fields']}
    if p['mode']!=MULTI:
        # Preserve the identity of all library checkpoints made before multi-site support.
        p.pop('combination_limit')
        p.pop('combination_sha')
    if p['mode']!=VARIATION:
        p.pop('variation_sha')
    if p['mode'] not in TABLES+['SDF file',MULTI,VARIATION]:
        raise ValueError('Choose an input mode for the library.')
    if p['invalid'] not in ('Stop','Quarantine') or any(type(p[k]) is not bool for k in ('unique','keep_columns')):
        raise ValueError('Choose a duplicate and invalid record policy.')
    if p['registration']!='Off' and p['registration'] not in POLICIES:
        raise ValueError('Choose a molecular identity grouping policy.')
    if type(p['batch_size']) is not int or not 1<=p['batch_size']<=2000:
        raise ValueError('Choose a checkpoint size from 1 to 2,000 rows.')
    path=Path(p['file'])
    ext='.sdf' if p['mode']=='SDF file' else '.csv'
    if p['mode']==VARIATION:
        import studio_variation_plan as vp
        vp.read(path,p['variation_sha'])
        p.update(smiles_column='smiles',id_column='id',keep_columns=True)
    elif not path.is_file() or not path.name.lower().endswith((ext,ext+'.gz')):
        raise ValueError('Select an existing '+ext+' or '+ext+'.gz file for this input mode.')
    if p['mode']==MULTI:
        if path.suffix.lower()!='.csv' or path.stat().st_size>5*1024*1024:
            raise ValueError('Select a site,id,smiles CSV up to 5 MiB.')
        if type(p['combination_limit']) is not int or not 1<=p['combination_limit']<=10000:
            raise ValueError('Set a cap from 1 to 10,000 combinations.')
        if not isinstance(p['core'],str) or not 2<=p['core'].count('[*:')<=4 or len(p['core'])>4096:
            raise ValueError('Choose a core with two to four numbered attachment sites.')
        if p['combination_sha'] and p['combination_sha']!=_digest(path):
            raise ValueError('The reviewed CSV changed. Preview the new input before starting.')
        p.update(smiles_column='smiles',id_column='id',keep_columns=True)
    if p['mode']=='Single-site substitution' and p['core'].count('[*:1]')!=1:
        raise ValueError('Mark exactly one attachment point with [*:1].')
    if not p['prefix'].isalnum():
        raise ValueError('Use letters and digits in the compound prefix.')
    return p


def _lines(stream):
    # csv.reader handles embedded newlines. A malformed quote can destroy row
    # boundaries, so never attempt to guess the next row after a syntax error.
    while True:
        line=stream.readline(MAX_RECORD+1)
        if not line:
            return
        if len(line)>MAX_RECORD:
            raise ValueError('A line exceeds 2 MiB. Split the source before importing.')
        yield line


def _csv_records(stream):
    def lines():
        nonlocal size
        for line in _lines(stream):
            size+=len(line.encode('utf-8'))
            if size>MAX_RECORD:
                raise ValueError('A CSV row exceeds 2 MiB. Split the source before importing.')
            yield line
    size=0
    table=csv.reader(lines(),strict=True)
    try:
        for row in table:
            size=0
            if row==[]:
                continue
            yield row
    except csv.Error as exc:
        raise ValueError(f'Invalid CSV near line {table.line_num}. Check quoting and field lengths.') from exc


def _sdf_records(stream):
    record=bytearray()
    for line in _lines(stream):
        record.extend(line)
        if len(record)>MAX_RECORD:
            raise ValueError('An SDF record exceeds 2 MiB. Split the source before importing.')
        if line.rstrip(b'\r\n')==b'$$$$':
            yield bytes(record)
            record.clear()
    if record.strip():
        yield bytes(record)


@contextmanager
def _source(p):
    path=Path(p['file'])
    if p['mode']==VARIATION:
        import studio_variation_plan as vp
        batch=vp.reproduce(path,p['variation_sha'])
        yield ['id','smiles'],batch['rows'],{k:v for k,v in batch.items() if k!='rows'}
        return
    if p['mode']==MULTI:
        import studio_combinations
        ready=studio_combinations.plan(path,p['core'],p['combination_limit'])
        yield ['id','smiles'],range(ready.count),ready
        return
    try:
        with ExitStack() as stack:
            raw=stack.enter_context(path.open('rb'))
            stream=stack.enter_context(gzip.GzipFile(fileobj=raw,mode='rb')) if path.suffix.lower()=='.gz' else raw
            if p['mode']=='SDF file':
                yield [],_sdf_records(stream),raw
            else:
                text=stack.enter_context(io.TextIOWrapper(stream,encoding='utf-8-sig',newline=''))
                records=_csv_records(text)
                yield next(records,[]),records,raw if stream is not raw else text
    except (gzip.BadGzipFile,EOFError,zlib.error) as exc:
        raise ValueError('Incomplete gzip file. Check the source and import again.') from exc
    except UnicodeDecodeError as exc:
        raise ValueError('Save the table as UTF-8 CSV before importing.') from exc


def _mapping(p,fields):
    if p['mode']=='SDF file':
        return
    if not fields or len(set(fields))!=len(fields) or any(not f.strip() or not f.isprintable() for f in fields):
        raise ValueError('Use a CSV with unique, nonempty column names.')
    if p['smiles_column'] not in fields:
        raise ValueError('Select the SMILES column in the CSV header.')
    ident=p['id_column'] or ('id' if 'id' in fields else '')
    if ident==p['smiles_column'] or (ident and ident not in fields):
        raise ValueError('Choose an ID column distinct from the SMILES column.')


def _toolkit():
    try:
        from rdkit import Chem,rdBase
        from rdkit.Chem import Descriptors,rdMolDescriptors
    except (ImportError,OSError) as exc:
        raise ValueError('RDKit is unavailable. Repair the docking environment in Compute Scheduler before importing.') from exc
    return Chem,rdBase,Descriptors,rdMolDescriptors


class _RowError(ValueError):
    pass


def _single(Chem,mol):
    atoms=[a for a in mol.GetAtoms() if a.GetAtomicNum()==0]
    if (len(atoms)!=1 or atoms[0].GetAtomMapNum()!=1 or atoms[0].GetDegree()!=1 or
        atoms[0].GetBonds()[0].GetBondType()!=Chem.BondType.SINGLE or len(Chem.GetMolFrags(mol))!=1):
        raise _RowError('Expected one single-bond [*:1] on each connected fragment.')
    return mol


def _core(p,Chem):
    if p['mode']=='Single-site substitution':
        mol=Chem.MolFromSmiles(p['core'])
        if not mol or mol.GetNumAtoms()>MAX_ATOMS:
            raise _RowError('Invalid or oversized scaffold SMILES.')
        return _single(Chem,mol)


def _clean_id(value):
    return bool(value.strip() and value.isprintable() and not value.lstrip().startswith(('=','+','-','@')))


def _registration(Chem,mol,policy):
    """Derive a grouping key on a copy. A failure here never discards a valid input."""
    identity=dict(key='',inchikey='',note='')
    try:
        copy=Chem.Mol(mol)
        for a in copy.GetAtoms():
            a.SetAtomMapNum(0)
        try:
            identity['inchikey']=Chem.MolToInchiKey(copy) or ''
        except Exception:
            pass
        if policy=='Standard InChIKey':
            identity['key']=identity['inchikey']
        elif policy in ('Registration hash','Ignore tautomerism'):
            from rdkit.Chem import RegistrationHash as reg
            scheme=(reg.HashScheme.ALL_LAYERS if policy=='Registration hash'
                    else reg.HashScheme.TAUTOMER_INSENSITIVE_LAYERS)
            identity['key']=reg.GetMolHash(reg.GetMolLayers(copy),scheme)
        else:
            if policy=='Ignore stereochemistry':
                Chem.RemoveStereochemistry(copy)
            elif policy=='Ignore isotopes':
                for a in copy.GetAtoms():
                    a.SetIsotope(0)
                Chem.AssignStereochemistry(copy,cleanIt=True,force=True)
            elif policy in ('Largest fragment','Uncharged parent'):
                from rdkit.Chem.MolStandardize import rdMolStandardize as std
                copy=(std.LargestFragmentChooser().choose(copy) if policy=='Largest fragment'
                      else std.Uncharger().uncharge(copy))
            identity['key']=Chem.MolToSmiles(copy,isomericSmiles=True)
    except Exception:
        identity['note']='RDKit could not derive the requested key. No group assigned.'
    if not identity['key'] and not identity['note']:
        identity['note']='Identity unavailable. No group assigned.'
    return identity


def _process(p,fields,record,raw,db,core,kit,preview=False):
    Chem,_,Descriptors,rdMolDescriptors=kit
    name=p['prefix']+str(record).zfill(4)
    result=dict(record=record,id=name,status='invalid',smiles='',reason='',duplicate_of=None)
    try:
        if p['mode'] in (MULTI,VARIATION):
            if p['mode']==MULTI:
                import studio_combinations
                product=studio_combinations.product(core,raw)
            else:
                product=raw
            name=result['id']=product['id']
            result['source_fields']={'parts':product['parts']}
            if product['error']:
                raise _RowError(product['error'])
            mol=Chem.MolFromSmiles(product['smiles'])
        elif p['mode']=='SDF file':
            supplier=Chem.ForwardSDMolSupplier(io.BytesIO(raw),removeHs=False)
            mol=next(supplier,None)
            if mol and mol.HasProp('_Name'):
                name=mol.GetProp('_Name').strip() or name
            if mol and not preview and p['registration']!='Off':
                result['source_fields']={k:mol.GetProp(k) for k in mol.GetPropNames()}
        else:
            if len(raw)!=len(fields):
                raise _RowError('Column count differs from the header.')
            row=dict(zip(fields,raw))
            name=row.get(p['id_column'] or 'id','').strip() or name
            if p['keep_columns']:
                ignored=(p['smiles_column'],p['id_column'] or 'id')
                result['source_fields']={k:v for k,v in row.items() if k not in ignored}
            value=row[p['smiles_column']].strip()
            if len(value)>65536 or '\0' in value:
                raise _RowError('SMILES is too long or contains a null character.')
            params=Chem.SmilesParserParams()
            params.parseName=False
            params.removeHs=False
            mol=Chem.MolFromSmiles(value,params) if value else None
        if not _clean_id(name):
            raise _RowError('Use a unique one-line compound ID without a formula prefix.')
        result['id']=name
        if mol is None or not mol.GetNumAtoms():
            raise _RowError('Invalid molecule. Check the structure and column mapping.')
        if mol.GetNumAtoms()>MAX_ATOMS:
            raise _RowError('Molecule exceeds the 4,096 atom limit.')
        if mol.HasQuery():
            raise _RowError('A molecule is required. A query cannot be imported as a compound.')
        if core is not None and p['mode']!=MULTI:
            mol=Chem.molzip(core,_single(Chem,mol))
            Chem.SanitizeMol(mol)
            if mol.GetNumAtoms()>MAX_ATOMS:
                raise _RowError('Combined molecule exceeds the 4,096 atom limit.')
        if any(a.GetAtomicNum()==0 for a in mol.GetAtoms()):
            raise _RowError('Unresolved attachment point.')
        smiles=Chem.MolToSmiles(mol,isomericSmiles=True)
        result['smiles']=smiles
        if not preview and p['registration']!='Off':
            result['registration']=_registration(Chem,mol,p['registration'])
        first=db.execute("SELECT n FROM rows WHERE smiles=? AND kept=1 ORDER BY n LIMIT 1",(smiles,)).fetchone()
        if first:
            result['duplicate_of']=first[0]
            if p['unique']:
                result.update(status='duplicate',reason='Same structure as record '+str(first[0])+'.')
                return result
        if db.execute("SELECT 1 FROM rows WHERE name=? AND kept=1",(name,)).fetchone():
            raise _RowError('Duplicate compound ID. Choose a unique ID column.')
        mol.SetProp('_Name',name)
        values=[Descriptors.MolWt(mol),Descriptors.MolLogP(mol),rdMolDescriptors.CalcTPSA(mol),mol.GetNumHeavyAtoms()]
        if not all(map(math.isfinite,values)):
            raise _RowError('Cannot compute all four library properties.')
        result.update(status='accepted',properties=values,sdf=Chem.SDWriter.GetText(mol))
    except (ValueError,RuntimeError,OverflowError) as exc:
        # RDKit errors may contain arbitrary input fragments or multiline text.
        result['reason']=str(exc) if isinstance(exc,_RowError) else 'Structure parsing or property calculation failed.'
    return result


def _create(db):
    db.executescript("""
        CREATE TABLE rows(n INTEGER PRIMARY KEY,name TEXT,smiles TEXT,kept INTEGER,data TEXT);
        CREATE INDEX by_structure ON rows(smiles,n) WHERE kept=1;
        CREATE UNIQUE INDEX by_name ON rows(name) WHERE kept=1;
        CREATE TABLE progress(info TEXT,n INTEGER,digest TEXT);
    """)


def _json(obj):
    return json.dumps(obj,sort_keys=True,ensure_ascii=False,allow_nan=False,separators=(',',':'))


def _insert(db,row):
    data=_json(row)
    db.execute('INSERT INTO rows VALUES(?,?,?,?,?)',
               (row['record'],row['id'],row['smiles'],row['status']=='accepted',data))
    return data


def variation_sample(data,unique=True):
    kit=_toolkit()
    p={'mode':VARIATION,'prefix':'V','unique':unique,'registration':'Off'}
    result=[]
    with kit[1].BlockLogs(),closing(sqlite3.connect(':memory:')) as db:
        _create(db)
        for n,source in enumerate(data['rows'],1):
            row=_process(p,[],n,source,db,None,kit,preview=True)
            _insert(db,row)
            row['parts']=row.pop('source_fields')['parts']
            row.pop('sdf',None)
            row.pop('properties',None)
            result.append(row)
    return result


def preview(p,limit=12):
    """Bounded, read-only sample. Return headings even when the mapping needs correction."""
    p=_options(p)
    kit=_toolkit()
    result=dict(columns=[],rows=[],sampled=0,more=False,rdkit=kit[1].rdkitVersion)
    if p['mode']==VARIATION:
        import studio_variation_plan as vp
        data=vp.reproduce(p['file'],p['variation_sha'],True)
        result.update(rows=variation_sample(data,p['unique']),sampled=data['count'],more=data['limited'],
                      variation={k:v for k,v in data.items() if k!='rows'})
        return result
    with _source(p) as (fields,records,source),kit[1].BlockLogs(),closing(sqlite3.connect(':memory:')) as db:
        result['columns']=fields
        try:
            _mapping(p,fields)
            core=source if p['mode']==MULTI else _core(p,kit[0])
            if p['mode']==MULTI:
                result['enumeration']=_counts(source)
        except ValueError as exc:
            return dict(result,mappingError=str(exc))
        _create(db)
        for n,raw in enumerate(records,1):
            if n>min(25,max(1,int(limit))):
                result['more']=True
                break
            row=_process(p,fields,n,raw,db,core,kit,preview=True)
            row.pop('properties',None)
            row.pop('sdf',None)
            if p['mode']==MULTI:
                row['parts']=row['source_fields']['parts']
            row.pop('source_fields',None)
            _insert(db,row)
            result['rows'].append(row)
            result['sampled']=n
    if not result['rows']:
        result['mappingError']='No input molecules found.'
    return result


def _digest(path):
    h=sha256()
    with Path(path).open('rb') as f:
        while block:=f.read(1024*1024):
            h.update(block)
    return h.hexdigest()


def _counts(plan):
    return dict(sites=list(plan.sites),total=plan.total,count=plan.count,skipped_by_cap=plan.total-plan.count)


def combination_preview(params):
    import studio_series
    studio_series._load()
    path=Path(params['file'])
    opts=_options(dict(file=str(path),mode=MULTI,core=params['core'],combination_limit=params['limit']))
    before=_digest(path)
    sample=preview(opts,6)
    if before!=_digest(path):
        raise ValueError('Source changed while sampling. Repeat the preview.')
    rows=[]
    Chem=_toolkit()[0]
    for item in sample['rows']:
        svg=studio_series._draw(Chem.MolFromSmiles(item['smiles']),[]) if item['status']=='accepted' else ''
        rows.append(dict(item,error=item['reason'] if item['status']=='invalid' else '',svg=svg))
    return dict(sample['enumeration'],rows=rows,sha256=before,rdkit=sample['rdkit'])


def _identity(p,version):
    # Omitting the disabled feature keeps pre-0.37 verified batches resumable.
    extra={}
    if p['mode']==MULTI:
        extra['combination_sources']={k:_digest(Path(__file__).with_name(k)) for k in
                                      ('studio_combinations.py','studio_fragments.py','studio_chem_editor.py','studio_library.py')}
    return dict(schema=LIBRARY_VERSION,rdkit=version,input_sha256=_digest(p['file']),**extra,
                settings={k:v for k,v in p.items() if k!='file' and (k!='registration' or v!='Off')})


def _verify(db,p,version=None):
    # A committed batch and its digest live in one SQLite transaction. Replay
    # verification streams one row at a time and does not invoke RDKit.
    item=db.execute('SELECT info,n,digest FROM progress').fetchone()
    if not item:
        raise ValueError('Missing library checkpoint metadata.')
    saved,count,digest=item
    info=json.loads(saved)
    if _identity(p,version or info['rdkit'])!=info:
        raise ValueError('Library input, settings or RDKit changed. Start a new run to protect the original results.')
    h=sha256(saved.encode('utf-8'))
    i=0
    for i,(n,name,smiles,kept,data) in enumerate(db.execute('SELECT * FROM rows ORDER BY n'),1):
        row=json.loads(data)
        if (n!=i or row['record']!=n or row['id']!=name or row['smiles']!=smiles or
                kept!=(row['status']=='accepted')):
            raise ValueError('Library checkpoint row metadata changed.')
        h.update(data.encode('utf-8'))
    if count!=i or digest!=h.hexdigest():
        raise ValueError('Library checkpoint verification failed. Start a new run.')
    return info,count,h


def checkpoint(out,p):
    """Verify committed records for Scheduler without loading the optional toolkit."""
    path=Path(out)/CHECKPOINT
    if path.is_symlink() or path.with_name(CHECKPOINT+'-journal').is_symlink():
        raise ValueError('Unexpected library checkpoint path.')
    if not path.exists():
        return None
    if not path.is_file():
        raise ValueError('Unexpected library checkpoint path.')
    try:
        # If a worker lost power mid-batch, SQLite may need to roll back a
        # hot journal before any SELECT can see the last committed rows.
        mode='rw' if path.with_name(CHECKPOINT+'-journal').exists() else 'ro'
        with closing(sqlite3.connect(path.resolve().as_uri()+'?mode='+mode,uri=True)) as db:
            db.execute('PRAGMA trusted_schema=OFF')
            db.execute('PRAGMA query_only=ON')
            db.execute('BEGIN')
            info,n,h=_verify(db,_options(p))
            return dict(records=n,sha256=h.hexdigest(),rdkit=info['rdkit'])
    except (sqlite3.Error,TypeError,KeyError,json.JSONDecodeError) as exc:
        raise ValueError('Damaged library checkpoint. Start a new run.') from exc


def _save(db,info,n,h):
    db.execute('DELETE FROM progress')
    db.execute('INSERT INTO progress VALUES(?,?,?)',(_json(info),n,h.hexdigest()))
    db.commit()


def _pause(out):
    if (out/'pause.request').exists() or (out/'cancel.request').exists():
        (out/'paused').touch()
        return True
    return False


def _csv_cell(value):
    if isinstance(value,str) and value.lstrip().startswith(('=','+','-','@')):
        return "'"+value
    return value


def _index_groups(db,out,policy):
    # Rebuild this transient index from the verified ledger after interruption.
    # Memory stays bounded, even if every structure in a large file is unique.
    db.execute('CREATE TEMP TABLE identity_groups(key TEXT PRIMARY KEY,first INTEGER,total INTEGER) WITHOUT ROWID')
    ungrouped=0
    for n,data in db.execute('SELECT n,data FROM rows ORDER BY n'):
        row=json.loads(data)
        key=row.get('registration',{}).get('key')
        if key and row['status']!='invalid':
            db.execute('INSERT INTO identity_groups VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET total=total+1',(key,n))
        else:
            ungrouped+=1
        if n%250==0 and _pause(out):
            return None
    groups,repeated,grouped=db.execute('SELECT count(*),sum(total>1),sum(total) FROM identity_groups').fetchone()
    return dict(policy=policy,reason=POLICIES[policy],groups=groups,repeated_groups=repeated or 0,
                grouped_records=grouped or 0,ungrouped_records=ungrouped)


def _group_row(db,row,policy):
    meta=row.get('registration',{})
    key=meta.get('key','') if row['status']!='invalid' else ''
    group=db.execute('SELECT first,total FROM identity_groups WHERE key=?',(key,)).fetchone() if key else None
    first,total=group or ('',0)
    reason=row['reason'] if row['status']=='invalid' else meta.get('note','')
    if group:
        reason=('Only record. ' if total==1 else 'Group starts at record '+str(first)+'. ')+POLICIES[policy]
    values=[row['record'],row['id'],row['status'],row['smiles'],meta.get('inchikey',''),
            policy,'G'+str(first).zfill(6) if first else '',first,total,key,reason,_json(row.get('source_fields',{}))]
    return [_csv_cell(v) for v in values]


def _export(db,out,info,h,counts=None):
    # Only expose final tables once a complete, verified pass has succeeded.
    with tempfile.TemporaryDirectory(dir=out,prefix='.export-') as tmp:
        temp=Path(tmp)
        def writer(name,fields):
            f=stack.enter_context((temp/name).open('w',encoding='utf-8',newline=''))
            w=csv.writer(f)
            w.writerow(fields)
            return w
        count=dict(accepted=0,duplicate=0,invalid=0)
        repeats=0
        keys=['record','id','status','smiles','duplicate_of','reason']
        extras=info['settings']['keep_columns'] and info['settings']['mode'] in TABLES+[MULTI,VARIATION]
        policy=info['settings'].get('registration')
        files=OUTPUTS[:-1]
        if policy:
            stats=_index_groups(db,out,policy)
            if stats is None:
                return False
            files=files+(REGISTRATION,)
        with ExitStack() as stack:
            sdf=stack.enter_context((temp/'compounds.sdf').open('w',encoding='utf-8',newline=''))
            props=writer('compounds.csv',['id','smiles','mw','clogp','tpsa','heavy_atoms'])
            all_rows=writer('records.csv',keys+(['source_fields_json'] if extras else []))
            issues=writer('issues.csv',keys)
            if policy:
                groups=writer(REGISTRATION,['record','id','status','smiles','inchikey','policy','group_id',
                                            'first_record','group_size','comparison_key','reason','source_fields_json'])
            for data, in db.execute('SELECT data FROM rows ORDER BY n'):
                row=json.loads(data)
                if policy:
                    groups.writerow(_group_row(db,row,policy))
                count[row['status']]+=1
                repeats+=int(row['duplicate_of'] is not None)
                fields=[_csv_cell(row[k]) for k in keys]
                all_rows.writerow(fields+([_json(row.get('source_fields',{}))] if extras else []))
                if row['status']!='accepted':
                    issues.writerow(fields)
                else:
                    sdf.write(row['sdf'])
                    props.writerow([row['id'],_csv_cell(row['smiles']),*row['properties']])
                if row['record']%250==0 and _pause(out):
                    return False
        if _pause(out):
            return False
        totals=dict(info,records=sum(count.values()),**count,repeats=repeats,record_sha256=h.hexdigest(),
                    units={'mw':'g/mol','clogp':'dimensionless','tpsa':'angstrom^2','heavy_atoms':'count'},
                    outputs={name:_digest(temp/name) for name in files})
        if counts is not None:
            if counts['count']!=totals['records']:
                raise ValueError('Combination count does not match the completed rows.')
            totals['enumeration']=dict(counts,scope='Graph combinations only. Synthesis and activity are untested.')
        if policy:
            totals['registration']=stats
        (temp/'summary.json').write_text(json.dumps(totals,indent=2,sort_keys=True),encoding='utf-8')
        for name in (*files,'summary.json'):
            (temp/name).replace(out/name)
        if not count['accepted']:
            raise ValueError('No valid compounds. See issues.csv for rejected records.')
    return True


def library(p,out):
    p=_options(p)
    kit=_toolkit()
    path=out/CHECKPOINT
    if path.is_symlink() or path.with_name(CHECKPOINT+'-journal').is_symlink():
        raise ValueError('Unexpected library checkpoint path.')
    exists=path.exists()
    with closing(sqlite3.connect(path)) as db,kit[1].BlockLogs():
        db.execute('PRAGMA trusted_schema=OFF')
        db.execute('PRAGMA cache_size=-4096')
        db.execute('PRAGMA temp_store=FILE')
        if exists:
            info,n,h=_verify(db,p,kit[1].rdkitVersion)
        else:
            info=_identity(p,kit[1].rdkitVersion)
            h=sha256(_json(info).encode('utf-8'))
            n=0
            _create(db)
            _save(db,info,n,h)
        if p['mode']==VARIATION and _pause(out):
            return False
        with _source(p) as (fields,records,source):
            _mapping(p,fields)
            counts=_counts(source) if p['mode']==MULTI else source if p['mode']==VARIATION else None
            core=source if p['mode']==MULTI else _core(p,kit[0])
            size=max(1,Path(p['file']).stat().st_size)
            committed=n
            for index,raw in enumerate(records,1):
                if index<=committed:
                    continue
                row=_process(p,fields,index,raw,db,core,kit)
                if row['status']=='invalid' and p['invalid']=='Stop':
                    raise ValueError('Entry '+str(index)+'. '+row['reason']+' Choose Quarantine to skip invalid records.')
                n=index
                data=_insert(db,row)
                h.update(data.encode('utf-8'))
                if n%p['batch_size']==0 or (out/'pause.request').exists() or (out/'cancel.request').exists():
                    _save(db,info,n,h)
                    pct=min(94,int(94*n/counts['count'])) if counts else min(94,int(94*source.tell()/size))
                    print(f'PROGRESS {pct} Saved {n} source records',flush=True)
                    if _pause(out):
                        return False
            if not n:
                raise ValueError('No input molecules found.')
            _save(db,info,n,h)
        if _pause(out):
            return False
        print(f'PROGRESS 95 Verifying {n} records',flush=True)
        _verify(db,p,kit[1].rdkitVersion)
        if not _export(db,out,info,h,counts):
            return False
    path.unlink()
    return True


def run(kind,p,out):
    validate(kind,p)
    out=Path(out).resolve()
    out.mkdir(parents=True,exist_ok=True)
    if Path(p['file']).resolve() in {out/file for file in (*OUTPUTS,REGISTRATION,CHECKPOINT,'ranks.csv')}:
        raise ValueError('Save the results in a separate output folder to keep the input intact.')
    if kind=='analysis_assay':
        assay(p,out)
    elif not library(p,out):
        return
    print('PROGRESS 100 Results saved',flush=True)
