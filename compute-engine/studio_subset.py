"""Local handoff of a reviewed series subset into an unsubmitted campaign."""
import hashlib
import json
from pathlib import Path
import tempfile


def prepare_selection(request):
    from rdkit import Chem, rdBase
    from studio_chem_editor import _read
    if not isinstance(request,dict):
        raise ValueError('Provide a selection of molecule records.')
    records=request.get('records')
    if not isinstance(records,list) or not 1<=len(records)<=64:
        raise ValueError('Select between one and 64 preview records.')
    seen=set()
    parts=[]
    sources=[]
    for row in records:
        if not isinstance(row,dict) or not isinstance(row.get('text'),str):
            raise ValueError('Each selection needs a molecule and a source ID.')
        title=row.get('id')
        # SDF titles also serve as identifiers in the downstream CSV ledger.
        if (not isinstance(title,str) or not title or title!=title.strip() or not title.isprintable()
                or title.startswith(('=','+','-','@')) or len(title)>80 or title in seen or '$$$$' in title):
            raise ValueError('Use distinct, single-line IDs without formula prefixes or surrounding spaces.')
        seen.add(title)
        raw=row['text']
        molecule=_read(raw,'auto')
        if molecule.HasQuery() or any(a.GetAtomicNum()==0 for a in molecule.GetAtoms()):
            raise ValueError('Choose a complete molecule for '+title+'. Resolve query atoms and attachment points first.')
        # Keep input tags. The sidecar records each display ID, including repeat structures.
        name=molecule.GetProp('_Name') if molecule.HasProp('_Name') else ''
        sources.append(dict(id=title,original_name=name,input_sha256=hashlib.sha256(raw.encode()).hexdigest(),
                            source=str(row.get('source',''))[:180],smiles=Chem.MolToSmiles(molecule)))
        molecule.SetProp('_Name',title)
        parts.append(Chem.SDWriter.GetText(molecule,force_v3000=bool(Chem.GetMolSubstanceGroups(molecule) or molecule.GetStereoGroups())))
    return dict(text=''.join(parts),sources=sources,rdkit=rdBase.rdkitVersion)


def store_selection(home,prepared,settings):
    # Destination is chosen by the local engine. No renderer-supplied paths.
    data=prepared['text'].encode('utf-8')
    if not data or len(data)>16000000:
        raise ValueError('The selection exceeds 16 MB. Reduce the preview or run a search task.')
    if not isinstance(settings,dict) or len(json.dumps(settings))>2500000:
        raise ValueError('Invalid selection settings.')
    manifest=dict(format='peptide-studio/series-subset-1',sha256=hashlib.sha256(data).hexdigest(),
                  sources=prepared['sources'],settings=settings,rdkit=prepared['rdkit'])
    folder=Path(home)/'inputs'/'series'
    folder.mkdir(parents=True,exist_ok=True)
    run=Path(tempfile.mkdtemp(prefix='subset-',dir=folder))
    file=run/'selection.sdf'
    info=run/'selection.json'
    try:
        file.write_bytes(data)
        info.write_text(json.dumps(manifest,indent=2,ensure_ascii=False,allow_nan=False),encoding='utf8')
        if hashlib.sha256(file.read_bytes()).hexdigest()!=manifest['sha256']:
            raise ValueError('Selection file verification failed.')
    except Exception:
        info.unlink(missing_ok=True)
        file.unlink(missing_ok=True)
        run.rmdir()
        raise
    return dict(file=str(file),manifest=str(info),sha256=manifest['sha256'],count=len(prepared['sources']))
