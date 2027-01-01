"""Local, versioned variation reviews. Only fixed transformations are executable."""
from hashlib import sha256
import json
from pathlib import Path
import tempfile

MODE = 'Reviewed variations'
REACTION = 'Reaction template'
TEMPLATES = {
    'Primary alcohol to aldehyde': '[C;X4;H2:1]-[O;H1;+0:2]>>[CH:1]=[O:2]',
    'Aldehyde to primary alcohol': '[C;X3;H1:1]=[O;+0:2]>>[CH2:1]-[OH:2]'
}
FILES = ('studio_variation_plan.py','studio_variations.py','studio_fragments.py',
         'studio_chem_editor.py','studio_library.py')
SAMPLE=6

def check(ok, reason):
    if not ok:
        raise ValueError(reason)

def raw(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, allow_nan=False,
                      separators=(',',':')).encode('utf-8')

def digest(data):
    return sha256(data).hexdigest()

def sources():
    return {name:digest(Path(__file__).with_name(name).read_bytes()) for name in FILES}

def catalog():
    from rdkit import rdBase
    import studio_variations as methods
    return dict(modes=list(methods.MODES)+[REACTION],rules=methods.rules(),
                templates=list(TEMPLATES),rdkit=rdBase.rdkitVersion,
                examples={**methods.examples(),REACTION:dict(text='CCO\nOCCO\nCC(C)O',rule=next(iter(TEMPLATES)))})

def _settings(params):
    check(isinstance(params,dict) and set(params)=={'mode','rule','text','limit'},
          'Supply one input, review mode, rule and attempt limit.')
    check(all(isinstance(params[k],str) for k in ('mode','text','rule')) and
          len(params['mode'])<=64 and len(params['rule'])<=1024 and
          0<len(params['text'].encode('utf-8'))<=1048576 and '\x00' not in params['text'],
          'Use a record up to 1 MiB.')
    check(type(params['limit']) is int and 1<=params['limit']<=1000,
          'Choose between 1 and 1,000 attempts.')
    return params

def _react(text,limit,rule):
    from rdkit import Chem,rdBase
    from rdkit.Chem import rdChemReactions as rx
    from studio_fragments import _parse,_sanitize_stereo
    check(rule in TEMPLATES,'Select a built-in reaction template.')
    inputs=[(i,s.strip()) for i,s in enumerate(text.splitlines(),1) if s.strip()]
    check(0<len(inputs)<=1000,'Use one reactant per line, up to 1,000 nonempty lines.')
    reaction=rx.ReactionFromSmarts(TEMPLATES[rule])
    reaction.Initialize()
    rows=[]
    def push(parts,smiles='',error=''):
        rows.append(dict(id=f'V{len(rows)+1:05d}',smiles=smiles,parts=parts,error=error))
    inspected=0
    with rdBase.BlockLogs():
        for n,s in inputs:
            if len(rows)>=limit:
                break
            inspected+=1
            base=dict(template=rule,line=n,input_sha256=digest(s.encode('utf-8')))
            try:
                src=_parse(s)
                check(src.GetNumAtoms()<=128 and all(a.GetAtomicNum()>1 and not a.GetAtomMapNum() and
                      not a.GetNumRadicalElectrons() for a in src.GetAtoms()),
                      'Use a connected, unmapped molecule up to 128 atoms without radicals or separate hydrogens.')
                # Each match contains one carbon and its bonded oxygen. Check
                # the cardinality before instantiating at most limit products.
                matches=src.GetSubstructMatches(reaction.GetReactantTemplate(0),uniquify=False,maxMatches=129)
                if not matches:
                    push(base,error='No matching site for the chosen template.')
                    continue
                generated=reaction.RunReactants((src,),maxProducts=limit-len(rows))
                check(len(generated)==min(limit-len(rows),len(matches)),'Could not reconcile the template sites.')
            except (ValueError,RuntimeError,OverflowError) as exc:
                push(base,error=str(exc)[:240] if isinstance(exc,ValueError) else 'Could not inspect this reactant.')
                continue
            for products in generated:
                info=dict(base)
                try:
                    check(len(products)==1,'Expected a single product.')
                    product=products[0]
                    sites=sorted(a.GetIntProp('react_atom_idx')+1 for a in product.GetAtoms()
                                 if a.HasProp('old_mapno') and a.HasProp('react_atom_idx'))
                    check(len(sites)==2 and product.GetNumAtoms()==src.GetNumAtoms(),'Incomplete atom correspondence.')
                    info['site_atoms']=sites
                    _sanitize_stereo(product)
                    smi=Chem.MolToSmiles(product)
                    check(Chem.MolToSmiles(_parse(smi))==smi,'Cannot reopen this product reliably.')
                    # These two templates never create or destroy stereocenters.
                    def stereo(m):
                        return (sum(bool(a.GetChiralTag()) for a in m.GetAtoms()),
                                sum(bool(b.GetStereo()) for b in m.GetBonds()))
                    check(stereo(src)==stereo(product),'The edit changed specified stereochemistry.')
                    push(info,smiles=smi)
                except (ValueError,RuntimeError,OverflowError) as exc:
                    push(info,error=str(exc)[:240] if isinstance(exc,ValueError) else 'This site cannot be verified.')
            if len(generated)<len(matches):
                return dict(rows=rows,total=None,limited=True,warnings=['Additional sites exceed this sample or attempt limit.'])
    limited=inspected<len(inputs)
    return dict(rows=rows,total=None if limited else len(rows),limited=limited,warnings=[])

def build(params,size=None):
    import studio_variations as methods
    p=_settings(params)
    limit=min(p['limit'],size) if size is not None else p['limit']
    if p['mode']==REACTION:
        data=_react(p['text'],limit,p['rule'])
    else:
        check(p['mode'] in methods.MODES,'Choose a supported variation method.')
        data=methods.build(p['mode'],p['text'],limit,p['rule'])
    rows=data['rows']
    check(len(rows)<=limit,'Variation method exceeded its attempt limit.')
    total=data['total']
    check(total is None or (type(total) is int and total>=len(rows)),'Unreconciled enumeration size.')
    data.update(count=len(rows),mode=p['mode'],rule=p['rule'],limit=p['limit'],
                skipped_by_cap=None if total is None else max(0,total-p['limit']))
    return data

def _envelope(params,version,rows):
    return dict(format='peptide-studio-variations/1',request=params,rdkit=version,
                engine=sources(),sample=digest(raw(rows[:SAMPLE])))

def preview(params,stage=False):
    from rdkit import rdBase
    import studio_library
    import studio_series
    p=dict(params)
    expected=p.pop('sha256',None)
    data=build(p,SAMPLE)
    packet=_envelope(p,rdBase.rdkitVersion,data['rows'])
    receipt=digest(raw(packet))
    if stage:
        check(expected==receipt,'The method, input or sample changed. Preview again before continuing.')
        check(data['rows'],'No attempts to schedule.')
        return dict(recipe=packet,sha256=receipt)
    studio_series._load()
    from rdkit import Chem
    sample=studio_library.variation_sample(data)
    for row in sample:
        row['svg']=studio_series._draw(Chem.MolFromSmiles(row['smiles']),[]) if row['status']=='accepted' else ''
        row['error']=row['reason'] if row['status']=='invalid' else ''
    return dict(data,rows=sample,sha256=receipt,rdkit=rdBase.rdkitVersion)

def store(home,prepared):
    data=raw(prepared['recipe'])
    check(digest(data)==prepared['sha256'],'Variation receipt verification failed.')
    root=Path(home)/'inputs'/'variations'
    root.mkdir(parents=True,exist_ok=True)
    folder=Path(tempfile.mkdtemp(prefix='review-',dir=root))
    path=folder/'review.psvariation'
    try:
        with path.open('xb') as out:
            out.write(data)
        read(path,prepared['sha256'])
    except Exception:
        path.unlink(missing_ok=True)
        folder.rmdir()
        raise
    return dict(file=str(path),sha256=prepared['sha256'])

def read(path,expected):
    path=Path(path)
    check(path.suffix.lower()=='.psvariation' and path.is_file() and not path.is_symlink()
          and 0<path.stat().st_size<=7000000,'Choose the reviewed .psvariation file from Designer.')
    data=path.read_bytes()
    check(digest(data)==expected,'Variation recipe changed. Preview the file again in Designer.')
    p=json.loads(data)
    check(isinstance(p,dict) and p.get('format')=='peptide-studio-variations/1' and
          p.get('engine')==sources(),'The variation engine has changed. Review the input again.')
    _settings(p['request'])
    return p

def reproduce(path,expected,preview_only=False):
    from rdkit import rdBase
    plan=read(path,expected)
    check(rdBase.rdkitVersion==plan['rdkit'],'The RDKit version changed. Review the input again.')
    data=build(plan['request'],SAMPLE if preview_only else None)
    check(_envelope(plan['request'],rdBase.rdkitVersion,data['rows'])==plan,
          'Enumeration did not reproduce the reviewed sample. No results published.')
    return data
