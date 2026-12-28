"""Search the public RCSB archive and keep an immutable local structure cache."""
import hashlib
import io
import math
import json
from pathlib import Path
import re
import urllib.error
import urllib.parse
import urllib.request
import uuid

CACHE=Path(__file__).resolve().parent/'runs/studio-queue/structures'
CODE=re.compile(r'(?:[1-9][A-Z0-9]{3}|PDB_[A-Z0-9]{8})')
PAGE=15


def fetch(url,limit=4_000_000):
    req=urllib.request.Request(url,headers={'User-Agent':'PeptideStudio/1.1 (structure selection)'})
    with urllib.request.urlopen(req,timeout=16) as response:
        data=response.read(limit+1)
        if len(data)>limit:
            raise ValueError('The archive file exceeds the local size limit. Select a smaller structure.')
        return data


EXAMPLES=Path(__file__).resolve().parent/'molecule-examples'
# Short descriptions are original teaching notes. Hashes cover complete PDB downloads.
SUGGESTIONS={
    '1UBQ': ('Ubiquitin','Protein','X-RAY DIFFRACTION',1.8,'A 76','',
             'A compact first example for exploring a protein backbone, residue numbers and local contacts.'),
    '1L2Y': ('Trp-cage · TC5b miniprotein','Peptide','SOLUTION NMR',None,'A 20','',
             'A short fold for trying torsion edits. Preview and inspection use the first model from the NMR ensemble.'),
    '4INS': ('Porcine insulin · two zinc ions','Peptide','X-RAY DIFFRACTION',1.5,'A 21, B 30, C 21, D 30','ZN',
             'Compare the two copies of the insulin chain pair. Check the disulfide links and zinc records before preparation.'),
    '1CRN': ('Crambin','Protein','X-RAY DIFFRACTION',1.5,'A 46','',
             'Try a compact disulfide-rich structure. Check alternate atom positions before editing.'),
    '1E1V': ('CDK2 with inhibitor NU2058','Kinase','X-RAY DIFFRACTION',1.95,'A 299','CMG, ACE',
             'Locate bound CMG and explore a kinase pocket. Chain lengths include unresolved positions.'),
    '1FDL': ('Fab D1.3 with lysozyme','Antibody','X-RAY DIFFRACTION',2.5,'L 214, H 218, Y 129','',
             'Inspect contacts between antibody chains H and L and lysozyme chain Y. Try an interface view.'),
    '1N8Z': ('HER2 with trastuzumab Fab','Antibody','X-RAY DIFFRACTION',2.52,'A 214, B 220, C 607','NAG, SO4',
             'A larger receptor complex for comparing Fab chains A and B with chain C. Review carbohydrate records.')
}
SOURCES={
    '1UBQ':'Homo sapiens','1L2Y':'Synthetic','4INS':'Sus scrofa',
    '1CRN':'Crambe hispanica subsp. abyssinica','1E1V':'Homo sapiens',
    '1FDL':'Mus musculus, Gallus gallus','1N8Z':'Mus musculus, Homo sapiens'
}
DIGESTS={
    '1CRN': '42199a30a0701864a2a5cc76cd7f35cc544cd0e65fbcf63e03c166543249b811',
    '1E1V': '053000b18089c37d00cbc96f1e71d5de59a1b9fc7cdcdd1f9f7c9dfd28962ebe',
    '1FDL': '2f634d7f3d7e53edd4676afa6f782c9a1194e1d0373959fdaa5f0f605ef8d91c',
    '1L2Y': '5d1bbb545a312dfff1ae1e64b6d8addecb2f561ddc4011aeb5bee9d1dfcd4438',
    '1N8Z': 'ed934d36503335c6764b08880f9e50933d99eb13b9bf145339cfcaee150eb21e',
    '1UBQ': 'd4a6812d8951cf6594e6a0763f089e35f5a80b62acb3c117b2c5565228a7b161',
    '4INS': '6262681a54c0184b988243fdcacd778e988818bcfe6fdec258ef22272d6d89f9',
}
METHODS={'xray':'X-RAY DIFFRACTION','nmr':'SOLUTION NMR','em':'ELECTRON MICROSCOPY'}
LABELS={'X-RAY DIFFRACTION':'X-ray','SOLUTION NMR':'Solution NMR','ELECTRON MICROSCOPY':'Electron microscopy'}


def _options(filters):
    opts={'source':'archive','method':'','family':'','chains':'','resolution':'','sort':''}
    if filters is not None:
        if not isinstance(filters,dict) or not set(filters)<=opts.keys():
            raise ValueError('Unknown database filter.')
        opts.update(filters)
    choices={'source':('archive','suggested'),'method':('',*METHODS),'family':('','Protein','Peptide','Kinase','Antibody'),
             'chains':('','single','multiple'),'resolution':('','1.5','2','2.5','3','4'),'sort':('','resolution')}
    if any(value not in choices[key] for key,value in opts.items()) or (opts['source']=='archive' and opts['family']):
        raise ValueError('Check the source and filters.')
    return opts


def _entry(code,title,how,res,chains,components,reason,organisms='',family='',count=None):
    desc=' · '.join(v for v in [how,f'{res:g} Å' if res else '',family or ('Protein' if chains else 'No protein chains')] if v)
    return dict(code=code,title=title,detail=desc,protein=bool(chains),chains=chains[:720],
                components=components[:250],organisms=organisms[:350],reason=reason,
                bundled=code in SUGGESTIONS and (EXAMPLES/(code+'.pdb')).is_file(),count=count)


def _matches(methods,res,count,options):
    if options['method'] and METHODS[options['method']] not in methods:
        return False
    if options['resolution'] and (not res or res>float(options['resolution'])):
        return False
    return not options['chains'] or bool(count and ((count==1)==(options['chains']=='single')))


def suggestions(text,start,options):
    rows=[]
    for code,(title,family,method,res,chains,components,why) in SUGGESTIONS.items():
        if options['family'] and family!=options['family']:
            continue
        count=chains.count(',')+1
        if not _matches([method],res,count,options):
            continue
        entry=_entry(code,title,LABELS[method],res,chains,components,why,organisms=SOURCES[code],family=family,count=count)
        words=' '.join([code,title,family,LABELS[method],why,components,SOURCES[code]]).casefold()
        if all(part in words for part in text.casefold().split()):
            rows.append((res or 100,entry))
    if options['sort']:
        rows.sort(key=lambda item:item[0])
    return dict(hits=[h for _,h in rows[start:start+PAGE]],total=len(rows))


def search(text,start=0,filters=None):
    if not isinstance(text,str) or len(text)>150 or type(start) is not int or start<0 or start>10000000:
        raise ValueError('Check the search text and page.')
    text=text.strip()
    opt=_options(filters)
    if opt['source']=='suggested':
        return suggestions(text,start,opt)
    if len(text)<2:
        raise ValueError('Enter a protein name, gene or PDB ID.')
    exact=bool(CODE.fullmatch(text.upper()))
    if exact:
        ids=[text.upper()]
        total=1
    else:
        nodes=[{'type':'terminal','service':'full_text','parameters':{'value':text}}]
        def add(field,operator,value):
            nodes.append({'type':'terminal','service':'text','parameters':{'attribute':field,'operator':operator,'value':value}})
        add('rcsb_entry_info.polymer_entity_count_protein','greater',0)
        if opt['chains']:
            add('rcsb_entry_info.deposited_polymer_entity_instance_count','equals' if opt['chains']=='single' else 'greater',1)
        if opt['resolution']:
            add('rcsb_entry_info.resolution_combined','less_or_equal',float(opt['resolution']))
        if opt['method']:
            add('exptl.method','exact_match',METHODS[opt['method']])
        query={'query':{'type':'group','logical_operator':'and','nodes':nodes},
               'return_type':'entry','request_options':{'paginate':{'start':start,'rows':PAGE}}}
        if opt['sort']:
            query['request_options']['sort']=[{'sort_by':'rcsb_entry_info.resolution_combined','direction':'asc'}]
        url='https://search.rcsb.org/rcsbsearch/v2/query?json='+urllib.parse.quote(json.dumps(query))
        found=json.loads(fetch(url) or b'{}')
        ids=[r['identifier'].upper() for r in found.get('result_set',[]) if CODE.fullmatch(r['identifier'].upper())]
        total=int(found.get('total_count',0))
    if not ids:
        return {'hits':[], 'total':0}
    fields="""rcsb_id struct{title} exptl{method}
        rcsb_entry_info{resolution_combined deposited_polymer_entity_instance_count}
        polymer_entities{entity_poly{pdbx_strand_id type rcsb_sample_sequence_length}
        rcsb_entity_source_organism{ncbi_scientific_name}}
        nonpolymer_entities{pdbx_entity_nonpoly{comp_id}}"""
    query='{entries(entry_ids:'+json.dumps(ids)+'){'+fields+'}}'
    result=json.loads(fetch('https://data.rcsb.org/graphql?query='+urllib.parse.quote(query)))
    entries=(result.get('data') or {}).get('entries') or []
    if result.get('errors') and not entries:
        raise ValueError('RCSB could not return structure information. Retry the search.')
    hits=[]
    for rec in entries:
        if not rec or rec.get('rcsb_id','').upper() not in ids:
            continue
        code=rec['rcsb_id'].upper()
        info=rec.get('rcsb_entry_info') or {}
        count=info.get('deposited_polymer_entity_instance_count')
        res=(info.get('resolution_combined') or [None])[0]
        methods=[m['method'] for m in rec.get('exptl') or []]
        if exact and not _matches(methods,res,count,opt):
            continue
        how=' / '.join(LABELS.get(m,m.title()) for m in methods)
        chains=[]
        organisms=set()
        for item in rec.get('polymer_entities') or []:
            p=item.get('entity_poly') or {}
            if 'polypeptide' in (p.get('type') or '').lower():
                length=p.get('rcsb_sample_sequence_length')
                chains.extend((c.strip() or '—')+(f' {length}' if length else '') for c in (p.get('pdbx_strand_id') or '').split(','))
                organisms.update(r.get('ncbi_scientific_name') for r in item.get('rcsb_entity_source_organism') or [])
        ligands={(r.get('pdbx_entity_nonpoly') or {}).get('comp_id') for r in rec.get('nonpolymer_entities') or []}
        title=' '.join(((rec.get('struct') or {}).get('title') or code).split())
        hits.append(_entry(code,title,how,res,', '.join(chains),', '.join(sorted(filter(None,ligands))),'',
                           ', '.join(sorted(filter(None,organisms))),count=count))
    hits.sort(key=lambda h:ids.index(h['code']))
    return dict(hits=hits,total=total if hits else 0)


def store(data,name):
    if not 0<len(data)<=32_000_000:
        raise ValueError('Choose a PDB file smaller than 32 MB.')
    if not any(line.startswith(b'ATOM  ') and line[12:16].strip()==b'CA' for line in data.splitlines()):
        raise ValueError('The structure has no protein C-alpha coordinates.')
    digest=hashlib.sha256(data).hexdigest()
    name=re.sub('[^a-zA-Z0-9_-]','_',name)[:48] or 'protein'
    CACHE.mkdir(parents=True,exist_ok=True)
    path=CACHE/(name+'-'+digest[:12]+'.pdb')
    if path.exists():
        if hashlib.sha256(path.read_bytes()).hexdigest()!=digest:
            raise ValueError('The cached file has changed. Please check the structure folder.')
    else:
        temp=path.with_suffix('.'+uuid.uuid4().hex+'.tmp')
        temp.write_bytes(data)
        temp.replace(path)
    return str(path)


def import_local(filename):
    path=Path(filename)
    if path.suffix.lower()!='.pdb' or not path.is_file() or path.stat().st_size>32_000_000:
        raise ValueError('Choose an existing protein PDB file up to 32 MB.')
    if path.parent.resolve()==CACHE.resolve():
        if hashlib.sha256(path.read_bytes()).hexdigest()[:12]!=path.stem.rsplit('-',1)[-1]:
            raise ValueError('Cached coordinates have changed. Import a fresh copy.')
        return str(path)
    return store(path.read_bytes(),path.stem)


def _archive(code):
    if not CODE.fullmatch(code):
        raise ValueError('Select a valid PDB entry.')
    url='https://files.rcsb.org/download/'+code
    try:
        raw=fetch(url+'.pdb',32_000_000)
        if raw[:6]!=b'HEADER' or raw[62:66].strip().upper()!=code.encode():
            raise ValueError('The structure identifier returned by RCSB did not match the selection.')
    except urllib.error.HTTPError as exc:
        if exc.code!=404:
            raise
        from openmm.app import PDBxFile, PDBFile
        cif=fetch(url+'.cif',32_000_000).decode('utf-8')
        if not cif or cif.splitlines()[0].strip().lower()!='data_'+code.lower():
            raise ValueError('Unexpected structure identifier in the mmCIF file.')
        model=PDBxFile(io.StringIO(cif))
        f=io.StringIO()
        if model.topology.getNumAtoms()>99999 or any(len(c.id)>1 for c in model.topology.chains()):
            raise ValueError('This entry cannot be represented as a single PDB file. Import a protein chain separately.')
        PDBFile.writeFile(model.topology,model.positions,f,keepIds=True)
        raw=f.getvalue().encode()
    return raw


def _coordinates(code):
    if not isinstance(code,str) or not CODE.fullmatch(code):
        raise ValueError('Select a valid PDB entry.')
    example=EXAMPLES/(code+'.pdb')
    if code in DIGESTS and example.is_file():
        data=example.read_bytes()
        if hashlib.sha256(data).hexdigest()!=DIGESTS[code]:
            raise ValueError('The bundled example has changed. Restore it before use.')
        return data
    # Only reuse public entries previously stored by this downloader. A local
    # file imported with a PDB-like stem is never a source for archive searches.
    index=CACHE/(code+'.online')
    if index.is_file() and index.stat().st_size==64:
        digest=index.read_text(encoding='ascii')
        if re.fullmatch('[a-f0-9]{64}',digest):
            cached=CACHE/(code+'-'+digest[:12]+'.pdb')
            if cached.is_file() and cached.stat().st_size<=32_000_000:
                data=cached.read_bytes()
                if hashlib.sha256(data).hexdigest()!=digest:
                    raise ValueError('Cached coordinates changed. Restore the PDB or remove the damaged cache entry.')
                return data
    raw=_archive(code)
    store(raw,code)
    temp=index.with_suffix('.'+uuid.uuid4().hex+'.tmp')
    temp.write_text(hashlib.sha256(raw).hexdigest(),encoding='ascii')
    temp.replace(index)
    return raw


def download(code):
    return store(_coordinates(code),code)


def preview(code):
    """A compact, gap-aware C-alpha trace of model 1. Never execute user paths."""
    raw=_coordinates(code)
    points=[]
    names=[]
    prev=None
    seen=set()
    for row in raw.splitlines():
        if row.startswith(b'ENDMDL'):
            break
        if row.startswith(b'TER'):
            prev=None
            continue
        if not row.startswith(b'ATOM  ') or row[12:16].strip()!=b'CA' or row[16:17] not in (b' ',b'A'):
            continue
        if row[21:27] in seen:
            continue
        seen.add(row[21:27])
        try:
            xyz=[float(row[i:i+8]) for i in (30,38,46)]
        except ValueError:
            prev=None
            continue
        if not all(math.isfinite(x) and abs(x)<100000 for x in xyz):
            prev=None
            continue
        chain=row[21:22].decode('ascii','replace').strip() or '—'
        if chain not in names:
            names.append(chain)
        number=names.index(chain)
        joined=bool(prev and prev[3]==number and math.dist(prev[:3],xyz)<=4.5)
        prev=xyz+[number,1 if joined else 0]
        points.append(prev)
        if len(points)>20000:
            raise ValueError('More than 20,000 positions. Open the structure to view it.')
    if len(points)<2:
        raise ValueError('Too few C-alpha coordinates for a trace.')
    return {'points':points,'legend':names,'digest':hashlib.sha256(raw).hexdigest()}
