"""Local molecule series. No RDKit imports during Scheduler catalog loading."""
import csv
from functools import lru_cache
import hashlib
import heapq
import json
import math
from pathlib import Path
import tempfile
import time

KIND='library_search'
FPS=['Morgan','Feature Morgan','RDKit','Pattern','Layered','MACCS','Atom pair','Torsion','EState']
METRICS=['Tanimoto','Dice','Cosine','Tversky']
PICK=['None','MaxMin','Leader','Butina','Hierarchical']
MODES=['all','exact','substructure','superstructure','similarity']
DEFAULT=['MolWt','TPSA','MolLogP','NumHDonors','NumHAcceptors']
UNITS={'MolWt':'g/mol','HeavyAtomMolWt':'g/mol','ExactMolWt':'Da','TPSA':'Å²','LabuteASA':'Å²',
       'MolLogP':'log10 ratio','MolMR':'cm³/mol','Formula':'formula'}
INDEX_VERSION='series-1'
OUTPUTS=['results.csv','results.sdf','selected.csv','selected.sdf','issues.csv','summary.json','matrix.csv']
CACHE=Path(__file__).resolve().parent/'runs'/'studio-queue'/'series-index'


def specs():
    def field(key,label,default,options=None,lo=None,hi=None,help=''):
        if options:return dict(key=key,label=label,kind='choice',options=options,default=default,help=help)
        if type(default)==bool:return dict(key=key,label=label,kind='bool',default=default,help=help)
        if lo is not None:return dict(key=key,label=label,kind='int' if type(default)==int else 'float',min=lo,max=hi,default=default,help=help)
        return dict(key=key,label=label,kind='text',default=default,optional=not default,maxLength=131072 if key=='query' else 4096,help=help)
    return [dict(id=KIND,title='Compound search and comparison',resource='cpu',env='dock',
        description='Search a local collection, compare descriptors, group scaffolds and select representatives. Preserve original record numbers and export a subset.',
        fields=[
        dict(key='file',label='Molecule collection',kind='file',default='',help='CSV with smiles and optional id columns or SDF. Compressed .csv.gz and .sdf.gz are supported.'),
        field('mode','Search type','all',MODES),
        field('query','Search pattern','',help='SMARTS for substructure. Use SMILES for other searches and tautomer queries. All mode needs no pattern.'),
        field('exclude','Exclude SMARTS',''),field('chirality','Match stereochemistry',True),
        field('tautomer','Tautomer-aware substructure search',False),field('generic','Use CXSMARTS generic groups',False),
        field('fingerprint','Fingerprint','Morgan',FPS),field('metric','Similarity metric','Tanimoto',METRICS),
        field('threshold','Minimum similarity',0.3,lo=0,hi=1),
        field('radius','Morgan radius',2,lo=0,hi=5),field('bits','Vector length',2048,lo=128,hi=4096),
        field('counts','Use counts where supported',False),
        field('alpha','Tversky query weight',0.5,lo=0.01,hi=1),field('beta','Tversky target weight',0.5,lo=0.01,hi=1),
        field('descriptors','Property columns',','.join(DEFAULT),help='Up to 32 registered RDKit names separated by commas. Formula and exact mass are included as choices.'),
        field('filters','Property limits','',help='JSON list such as [{"name":"MolWt","max":500}]. Missing values fail that filter.'),
        field('core','Additional required core (SMARTS)',''),
        field('pick','Representative selection','None',PICK),
        field('cutoff','Grouping distance',0.5,lo=0,hi=1,help='Distance is 1 minus similarity. Asymmetric Tversky is averaged for clustering.'),
        field('size','Maximum representatives',5,lo=1,hi=512),field('seed','MaxMin selection seed',42,lo=0,hi=2147483647),
        field('limit','Ranked result limit',500,lo=1,hi=512,help='Scan the input and retain the top results. Ties use source record order. Matrix and subset use these results only.'),
        field('timeout','Scan budget (seconds)',120,lo=1,hi=86400,help='Checked between records. An incomplete scan is flagged in the summary.'),
        field('smiles_column','SMILES column','smiles'), field('id_column','ID column',''),
        field('indexed','Use local structure index',True,help='Use bounded RDKit SubstructLibrary batches for eligible searches.'),
        field('cache','Keep local index for reuse',False,help='Stores screening vectors and fingerprints in the Scheduler series-index folder. Only enable for data you may keep on this computer.')])]


def _check(ok,message):
    if not ok:raise ValueError(message)


@lru_cache(maxsize=1)
def _load():
    global Chem,rdBase,Descriptors,rdMolDescriptors,rdFingerprintGenerator,rdDepictor,rdMolDraw2D
    global rdSubstructLibrary,rdTautomerQuery,MurckoScaffold,rdFMCS,rdRascalMCES
    from rdkit import Chem,rdBase
    from rdkit.Chem import Descriptors,rdMolDescriptors,rdFingerprintGenerator,rdDepictor
    from rdkit.Chem.Draw import rdMolDraw2D
    from rdkit.Chem import rdSubstructLibrary,rdTautomerQuery,rdFMCS,rdRascalMCES
    from rdkit.Chem.Scaffolds import MurckoScaffold
    return dict(Descriptors.descList,Formula=rdMolDescriptors.CalcMolFormula)


def _property(name):
    f=_load()[name]
    unit=UNITS.get(name,'count' if name.startswith(('Num','fr_')) or name.endswith('Count') else 'unitless')
    if 'VSA' in name and not name.startswith('VSA_EState'):unit='Å²'
    if name in ('MaxPartialCharge','MinPartialCharge','MaxAbsPartialCharge','MinAbsPartialCharge'):unit='e'
    if name in ('RingCount','NHOHCount','NOCount','NumValenceElectrons','NumRadicalElectrons'):unit='count'
    return dict(name=name,unit=unit,version=str(getattr(f,'version',rdBase.rdkitVersion)))


def _options(req,preview=False):
    p={f['key']:req.get(f['key'],f['default']) for f in specs()[0]['fields']}
    if preview:
        p.update(timeout=req.get('timeout',5),limit=req.get('limit',64),cache=False)
    for f in specs()[0]['fields']:
        k=f['key']
        v=p[k]
        if f['kind']=='choice':_check(v in f['options'],'Invalid '+f['label']+'.')
        if f['kind']=='bool':_check(type(v)==bool,'Check '+f['label']+'.')
        if f['kind'] in ('int','float'):
            _check(type(v) in (int,float) and f['min']<=v<=f['max'] and (f['kind']=='float' or int(v)==v),'Check '+f['label']+'.')
            if f['kind']=='int':p[k]=int(v)
    if preview:
        _check(p['timeout']<=15,'Use at most 15 seconds per preview.')
        p['limit']=min(64,p['limit'])
    for k in ('exclude','query','core'):
        _check(type(p[k])==str and len(p[k])<=(131072 if k=='query' else 4096),'Invalid '+k+'.')
    if p['mode']!='all':_check(p['query'].strip(),'Enter a search pattern.')
    if isinstance(p['descriptors'],str):p['descriptors']=[s.strip() for s in p['descriptors'].split(',') if s.strip()]
    _check(type(p['descriptors'])==list and len(p['descriptors'])<=32 and all(type(v)==str for v in p['descriptors']),'Choose up to 32 properties.')
    if isinstance(p['filters'],str):
        try:p['filters']=json.loads(p['filters'] or '[]')
        except ValueError:raise ValueError('Provide a JSON list of property limits.') from None
    _check(type(p['filters'])==list and len(p['filters'])<=16,'Choose up to 16 property limits.')
    for f in p['filters']:
        _check(isinstance(f,dict) and isinstance(f.get('name'),str) and f['name']!='Formula','Use a numeric property filter.')
        for k in ('min','max'):
            if f.get(k) in ('',None):f.pop(k,None)
            else:_check(type(f[k]) in (int,float) and math.isfinite(f[k]),'Invalid filter value.')
        _check(('min' in f or 'max' in f) and f.get('min',-math.inf)<=f.get('max',math.inf),'Choose a valid property range.')
    p['descriptors']=list(dict.fromkeys(p['descriptors']+[f['name'] for f in p['filters']]))
    for k,v in [('ringOnly',True),('completeRings',True),('bondOrder',True),('connected',False)]:
        p[k]=bool(req.get(k,v))
    p['bit']=req.get('bit')
    if preview:p['mapping']=req.get('mapping')
    return p


def validate(kind,p):
    _check(kind==KIND,'Unknown collection task.')
    p=_options(p)
    src=Path(p['file'])
    _check(src.is_file() and src.name.lower().endswith(('.csv','.sdf','.csv.gz','.sdf.gz')),'Select a CSV or SDF file, optionally gzip compressed.')


def _mol(text):
    _check(isinstance(text,str) and len(text)<=2097152,'Use a supported molecule record.')
    if 'M  END' in text or text.strip().startswith(('InChI=','{')):
        import studio_chem_editor
        if 'M  END' in text:
            # Older queue versions strip outer whitespace, including a blank
            # MOL title. Repair only known missing header lines.
            lines=text.replace('\r\n','\n').split('\n')
            for i,line in enumerate(lines[:3]):
                if line.rstrip().endswith(('V2000','V3000')):
                    lines[:0]=['']*(3-i)
                    lines[3]=lines[3].rjust(39) if i==0 else lines[3]
                    text='\n'.join(lines)
                    break
        m=studio_chem_editor._read(text,'auto')
    else:
        par=Chem.SmilesParserParams()
        par.removeHs=False
        par.parseName=False
        _check(len(text)<=65536,'SMILES too long.')
        m=Chem.MolFromSmiles(text.strip(),par)
    _check(m is not None and 0<m.GetNumAtoms()<=512 and m.GetNumBonds()<=1024,'Invalid molecule or exceeds 512 atoms or 1,024 bonds.')
    return m


def _pattern(s):
    _check(len(s)<=4096,'Limit SMARTS to 4,096 characters.')
    q=Chem.MolFromSmarts(s)
    _check(q is not None and 0<q.GetNumAtoms()<=256,'Invalid SMARTS or more than 256 query atoms.')
    Chem.SetGenericQueriesFromProperties(q)
    return q


def _key(m,stereo):
    clone=Chem.Mol(m)
    for a in clone.GetAtoms():a.SetAtomMapNum(0)
    if not stereo:Chem.RemoveStereochemistry(clone)
    return Chem.MolToSmiles(clone)


def _generator(p):
    g=rdFingerprintGenerator
    f=p['fingerprint']
    args=dict(includeChirality=p['chirality'],fpSize=p['bits'])
    if f in ('Morgan','Feature Morgan'):
        if f=='Feature Morgan':args['atomInvariantsGenerator']=g.GetMorganFeatureAtomInvGen()
        return g.GetMorganGenerator(radius=p['radius'],**args)
    if f=='Atom pair':return g.GetAtomPairGenerator(countSimulation=False,**args)
    if f=='Torsion':return g.GetTopologicalTorsionGenerator(countSimulation=False,**args)
    if f=='RDKit':return g.GetRDKitFPGenerator(fpSize=p['bits'])


def _vector(m,p,g,explain=False):
    f=p['fingerprint']
    info={}
    if g:
        opts={}
        if explain:
            aux=rdFingerprintGenerator.AdditionalOutput()
            if hasattr(aux,'AllocateAtomsPerBit'):
                aux.AllocateAtomsPerBit()
                opts['additionalOutput']=aux
        if p['counts']:
            v=dict(g.GetCountFingerprint(m,**opts).GetNonzeroElements())
        else:v=dict.fromkeys(g.GetFingerprint(m,**opts).GetOnBits(),1)
        if opts:info=aux.GetAtomsPerBit()
    elif f=='EState':
        from rdkit.Chem.EState import Fingerprinter
        counts=Fingerprinter.FingerprintMol(m)[0]
        v={i:int(n) if p['counts'] else 1 for i,n in enumerate(counts) if n}
    else:
        if f=='Pattern':bv=Chem.PatternFingerprint(m,fpSize=p['bits'])
        elif f=='Layered':bv=Chem.LayeredFingerprint(m,fpSize=p['bits'])
        else:
            from rdkit.Chem.MACCSkeys import GenMACCSKeys
            bv=GenMACCSKeys(m)
        v=dict.fromkeys(bv.GetOnBits(),1)
    return v,info


def _similarity(a,b,p):
    # Counts use the multiset intersection for Tanimoto, Dice and Tversky.
    # Cosine uses the Euclidean norm of the count vectors instead.
    x,y=(a,b) if len(a)<=len(b) else (b,a)
    if not x:return 0.0
    if p['metric']=='Cosine':
        return sum(n*y.get(k,0) for k,n in x.items())/math.sqrt(sum(n*n for n in x.values())*sum(n*n for n in y.values()))
    common=sum(min(n,y.get(k,0)) for k,n in x.items())
    left,right=sum(a.values())-common,sum(b.values())-common
    if p['metric']=='Tversky':return common/(common+p['alpha']*left+p['beta']*right)
    if p['metric']=='Dice':return 2*common/(2*common+left+right)
    return common/(common+left+right)


def _contributions(query,record,p):
    """Mask environments in the target vector, never alter the atom graph."""
    _check(p['fingerprint'] in ('Morgan','Feature Morgan'),'Use a Morgan or Feature Morgan fingerprint for atom contributions.')
    _check(query.strip(),'Choose a molecule query for atom contributions.')
    q,m=_mol(query),_mol(record['text'])
    _check(max(q.GetNumAtoms(),m.GetNumAtoms())<=128,'Use at most 128 atoms per structure for a contribution map.')
    gen=_generator(p)
    qv=_vector(q,p,gen)[0]
    v,env=_vector(m,p,gen,True)
    _check(v and qv and set(env)==set(v),'This RDKit build does not expose all Morgan atom environments.')
    score=_similarity(qv,v,p)
    # A folded bit can represent several occurrences or unrelated environments.
    # Keep it whenever any unaffected occurrence remains. A count fingerprint
    # retains exactly the unaffected occurrences, regardless of equivalence.
    removed=[{} for _ in m.GetAtoms()]
    for bit,groups in env.items():
        _check(groups and (not p['counts'] or len(groups)==v[bit]),'Incomplete Morgan environment counts.')
        for group in groups:
            for atom in set(group):
                removed[atom][bit]=removed[atom].get(bit,0)+1
    rows=[]
    for i,a in enumerate(m.GetAtoms()):
        masked=dict(v)
        for bit,count in removed[i].items():
            if count==len(env[bit]):masked.pop(bit)
            elif p['counts']:masked[bit]-=count
        value=_similarity(qv,masked,p)
        rows.append(dict(atom=i,symbol=a.GetSymbol(),delta=score-value,masked=value))
    scale=max(abs(row['delta']) for row in rows)
    colors={}
    for row in rows:
        delta=row['delta']
        if abs(delta)<1e-12:continue
        peak=(.18,.74,.43) if delta>0 else (.66,.36,.84)
        colors[row['atom']]=tuple(1-(1-channel)*abs(delta)/scale for channel in peak)
    drawing=Chem.Mol(m)
    drawing.RemoveAllConformers()
    rdDepictor.Compute2DCoords(drawing)
    d=rdMolDraw2D.MolDraw2DSVG(520,320)
    d.drawOptions().includeMetadata=False
    for i,a in enumerate(drawing.GetAtoms()):a.SetProp('atomNote',str(i+1))
    d.DrawMolecule(drawing,highlightAtoms=list(colors),highlightBonds=[],highlightAtomColors=colors)
    d.FinishDrawing()
    return dict(id=record.get('id'),score=score,contributions=rows,svg=d.GetDrawingText(),
                rdkit=rdBase.rdkitVersion,fingerprint=p['fingerprint'],metric=p['metric'],scale=scale,
                warnings=['Green increases and purple decreases similarity relative to masking all environments containing that atom. Values are nonadditive and do not measure binding.'])


def _properties(m,keys):
    out={}
    for k in keys:
        try:
            n=_load()[k](m)
            out[k]=n if k=='Formula' else float(n) if math.isfinite(n) else None
        except Exception:out[k]=None
    return out


def _conditions(p):
    for k in p['descriptors']:_check(k in _load(),'Unknown RDKit descriptor '+k+'.')
    pattern=None
    molecule=None
    s=p['query']
    if s.strip():
        if p['mode']=='substructure' and not p['tautomer'] and 'M  END' not in s:
            pattern=_pattern(s)
        else:
            molecule=_mol(s)
            pattern=molecule
    if p['tautomer']:
        _check(p['mode']=='substructure' and not p['generic'],'Use tautomer matching with a molecular substructure query only.')
        _check(molecule.GetNumAtoms()<=96,'Limit tautomer queries to 96 atoms.')
        pattern=rdTautomerQuery.TautomerQuery(molecule)
    params=Chem.SubstructMatchParameters()
    params.useChirality=p['chirality']
    params.useEnhancedStereo=p['chirality']
    params.useGenericMatchers=p['generic']
    params.maxMatches=17
    params.numThreads=1
    exclude=_pattern(p['exclude']) if p['exclude'].strip() else None
    core=_pattern(p['core']) if p['core'].strip() else None
    return molecule,pattern,params,exclude,core


def _matches(m,q,params,p):
    if p['tautomer']:
        return m is not None and q.GetSubstructMatches(m,True,p['chirality'],False,17)
    return m.GetSubstructMatches(q,params)


def _common(a,b,p):
    options=rdFMCS.MCSParameters()
    options.Timeout=min(5,p['timeout'])
    options.BondCompareParameters.RingMatchesRingOnly=p['ringOnly']
    options.BondCompareParameters.CompleteRingsOnly=p['completeRings']
    options.AtomCompareParameters.MatchChiralTag=p['chirality']
    options.BondCompareParameters.MatchStereo=p['chirality']
    if not p['bondOrder']:options.BondTyper=rdFMCS.BondCompare.CompareAny
    f=rdFMCS.FindMCS([a,b],options)
    result={'fmcs':dict(smarts=f.smartsString,atoms=f.numAtoms,bonds=f.numBonds,limited=f.canceled)}
    opt=rdRascalMCES.RascalOptions()
    opt.timeout=min(5,p['timeout'])
    opt.similarityThreshold=0.0
    opt.ringMatchesRingOnly=p['ringOnly']
    opt.completeAromaticRings=p['completeRings']
    opt.ignoreBondOrders=not p['bondOrder']
    opt.singleLargestFrag=p['connected']
    opt.returnEmptyMCES=True
    opt.minCliqueSize=1
    r=rdRascalMCES.FindMCES(a,b,opt)
    result['rascal']=dict(smarts='',atoms=0,bonds=0,limited=not r)
    if r:
        c=r[0]
        result['rascal']=dict(smarts=c.smartsString,atoms=len(c.atomMatches()),bonds=len(c.bondMatches()),
                              fragments=c.numFragments,limited=c.timedOut,atomPairs=c.atomMatches(),bondPairs=c.bondMatches())
    return result


def _scaffold(m):
    base=Chem.Mol(m)
    for atom in base.GetAtoms():atom.SetAtomMapNum(0)
    ring=MurckoScaffold.GetScaffoldForMol(base)
    return Chem.MolToSmiles(ring),Chem.MolToSmiles(MurckoScaffold.MakeScaffoldGeneric(ring))


def _network(mols):
    from rdkit.Chem.Scaffolds import rdScaffoldNetwork as sn
    options=sn.ScaffoldNetworkParams()
    options.includeScaffoldsWithAttachments=False
    network=sn.CreateScaffoldNetwork(mols,options)
    return dict(nodes=list(network.nodes),edges=[[e.beginIdx,e.endIdx] for e in network.edges])


def _draw(m,selected,template=None,pairs=None,require_alignment=False):
    mol=Chem.Mol(m)
    mol.RemoveAllConformers()
    if template is not None and pairs:
        try:rdDepictor.GenerateDepictionMatching2DStructure(mol,template,pairs)
        except Exception:
            if require_alignment:raise ValueError('Alignment failed for this common atom mapping. Choose another mapping.') from None
            rdDepictor.Compute2DCoords(mol)
    else:rdDepictor.Compute2DCoords(mol)
    d=rdMolDraw2D.MolDraw2DSVG(320,190)
    d.drawOptions().includeMetadata=False
    d.DrawMolecule(mol,highlightAtoms=list(selected))
    d.FinishDrawing()
    return d.GetDrawingText()


def _common_mappings(rows,common,p):
    """Expose real, distinct atom correspondences including symmetric cores."""
    choices=[]
    limited=False
    if common['fmcs']['smarts']:
        core=Chem.MolFromSmarts(common['fmcs']['smarts'])
        _check(core is not None,'Cannot parse the common core for alignment.')
        for r in rows:
            matches=r['_m'].GetSubstructMatches(core,maxMatches=17,uniquify=False,useChirality=p['chirality'])
            r['matches']=[list(t) for t in matches[:16]]
            r['matchesLimited']=len(matches)>16
            r['match']=r['coreMatch']=list(matches[0]) if matches else []
        a,b=rows[:2]
        limited=a['matchesLimited'] or b['matchesLimited']
        seen=set()
        for left in a['matches']:
            for right in b['matches']:
                correspondence=tuple(sorted(zip(left,right)))
                if correspondence in seen:continue
                seen.add(correspondence)
                if len(choices)==16:
                    limited=True
                    break
                choices.append(dict(left=left,right=right))
    selected=p.get('mapping')
    if selected is not None:
        _check(isinstance(selected,dict) and set(selected)=={'left','right'} and all(
            isinstance(ids,list) and all(type(i)==int for i in ids) for ids in selected.values())
            and selected in choices,'The selected mapping is unavailable for these structures. Recompare the pair.')
    elif choices:selected=choices[0]
    common.update(mapping=selected,mappings=choices,mappingsLimited=limited)
    if selected:
        for r,side in zip(rows,('left','right')):
            r['match']=r['coreMatch']=selected[side]


def _groups(rows,p):
    n=len(rows)
    sim=[[1.0 if i==j else _similarity(r['_v'],s['_v'],p) for j,s in enumerate(rows)] for i,r in enumerate(rows)]
    method=p['pick']
    if not n:return []
    def dist(i,j):return max(0.0,1.0-(sim[i][j]+sim[j][i])/2)
    if n==1 or method=='None':
        groups=[[i] for i in range(n)]
    elif method=='Butina':
        from rdkit.ML.Cluster.Butina import ClusterData
        groups=ClusterData([dist(i,j) for i in range(n) for j in range(i)],n,p['cutoff'],isDistData=True,reordering=True)
    elif method=='Hierarchical':
        try:from scipy.cluster.hierarchy import linkage,fcluster
        except ImportError:raise ValueError('Install scipy in the docking environment for hierarchical clustering.') from None
        tags=fcluster(linkage([dist(i,j) for i in range(n) for j in range(i+1,n)],method='average'),t=p['cutoff'],criterion='distance')
        partition={}
        for i,c in enumerate(tags):partition.setdefault(c,[]).append(i)
        groups=[sorted(group,key=lambda i:sum(dist(i,j) for j in group)) for group in partition.values()]
    else:
        if method=='MaxMin':
            from rdkit.SimDivFilters.rdSimDivPickers import MaxMinPicker
            heads=list(MaxMinPicker().LazyPick(dist,n,min(p['size'],n),seed=p['seed']))
        else:
            heads=[]
            for i in range(n):
                if all(dist(i,j)>p['cutoff'] for j in heads):heads.append(i)
        members={i:[i] for i in heads}
        for i in range(n):
            if i not in members:members[min(heads,key=lambda j:dist(i,j))].append(i)
        groups=list(members.values())
    for g,group in enumerate(groups):
        for j,i in enumerate(group):
            rows[i].update(selected=not j and (method=='None' or g<p['size']),cluster=g+1,
                           representative=rows[group[0]]['id'],clusterSize=len(group),distance=dist(i,group[0]))
            if n>1:
                neighbor=max((k for k in range(n) if k!=i),key=lambda k:sim[i][k])
                distance=min(dist(i,k) for k in range(n) if k!=i)
                rows[i].update(nearest=rows[neighbor]['id'],nearestScore=sim[i][neighbor],
                               neighborDistance=distance,outlier=distance>p['cutoff'],
                               sameVector=any(rows[k]['_v']==rows[i]['_v'] for k in range(n) if k!=i))
    return sim


def _hit(m,p,c,v,qv):
    q,pattern,params,exclude,core=c
    mode=p['mode']
    if exclude and m.HasSubstructMatch(exclude,params):return
    core_matches=m.GetSubstructMatches(core,params) if core else []
    if core and not core_matches:return
    matches=core_matches
    score=None
    if q is not None:
        score=_similarity(qv,v,p)
    if mode=='similarity' and score<p['threshold']:return
    if mode=='substructure':
        matches=_matches(m,pattern,params,p)
        if not matches:return
    elif mode=='superstructure':
        locations=q.GetSubstructMatches(m,params)
        if not locations:return
        matches=[tuple(range(m.GetNumAtoms()))]
    elif mode=='exact':
        if _key(m,p['chirality'])!=_key(q,p['chirality']):return
        matches=[tuple(range(m.GetNumAtoms()))]
    props=_properties(m,[f['name'] for f in p['filters']])
    if any(props[f['name']] is None or not f.get('min',-math.inf)<=props[f['name']]<=f.get('max',math.inf) for f in p['filters']):return
    return dict(score=score,matches=[list(t) for t in matches[:16]],match=list(matches[0]) if matches else [],
                matchesLimited=len(matches)>16,coreMatch=list(core_matches[0]) if core_matches else [])


def _row_details(r,p,g,preview,qv):
    m,v=r['_m'],r['_v']
    r.update(smiles=Chem.MolToSmiles(m),properties=_properties(m,p['descriptors']))
    try:r['scaffold'],r['generic']=_scaffold(m)
    except Exception:r.update(scaffold='',generic='',scaffoldError=True)
    if not preview:return
    bits=sorted(v)
    shared=sorted(set(v).intersection(qv))
    b=p.get('bit')
    if b is None and bits:b=(shared or bits)[0]
    info=_vector(m,p,g,True)[1].get(b,()) if b in v else ()
    highlight=list(info[0]) if info else []
    r.update(bits=bits,vector=v,shared=shared,bitAtoms=highlight,bit=b,
             bitInfo='No active bits.' if b is None else
               f'Bit {b} absent.' if b not in v else
               f'Bit {b} · {len(info)} environment(s). First atoms '+', '.join(str(i+1) for i in highlight)+
               ('. Multiple environments may be equivalent or a folded collision.' if len(info)>1 else '.') if info else
               f'Bit {b} present. Attribution unavailable for this fingerprint and build.')
    if not r['match'] and highlight:r['match']=highlight


def _result(entries,p,preview,common=False,issue=None):
    registry=_load()
    c=_conditions(p)
    g=_generator(p)
    qv=_vector(c[0],p,g)[0] if c[0] is not None else {}
    warnings=[]
    if p['counts'] and not g and p['fingerprint']!='EState':warnings.append('This preset provides bit vectors only. Counts are disabled.')
    if p['fingerprint'] in ('EState','MACCS'):warnings.append('This preset uses a fixed fingerprint size.')
    eligible=p['indexed'] and p['mode']=='substructure' and not p['generic'] and not p['tautomer']
    total=matched=errors=0
    issues=[]
    heap=[]
    begin=time.monotonic()
    timeout=False
    for batch in entries:
        if eligible:
            holder=rdSubstructLibrary.MolHolder()
            patterns=rdSubstructLibrary.PatternHolder()
            for entry in batch:
                if '_m' in entry:
                    holder.AddMol(entry['_m'])
                    if '_pattern' in entry:patterns.AddFingerprint(entry['_pattern'])
                    else:patterns.AddMol(entry['_m'])
            index=rdSubstructLibrary.SubstructLibrary(holder,patterns)
            candidates=set(index.GetMatches(c[1],c[2],1,-1)) if len(index) else set()
        idx=-1
        for r in batch:
            if time.monotonic()-begin>=p['timeout']:
                timeout=True
                break
            total+=1
            if '_m' in r:idx+=1
            try:
                if 'reason' in r:raise ValueError(r['reason'])
                if eligible and idx not in candidates:continue
                m=r['_m']
                hit=_hit(m,p,c,r['_v'],qv)
                if hit is None:continue
                matched+=1
                r.update(hit)
                rank=((hit['score'] or 0) if p['mode']=='similarity' else 0,-r['index'])
                if len(heap)<p['limit']:heapq.heappush(heap,(rank,r))
                elif heap[0][0]<rank:heapq.heapreplace(heap,(rank,r))
            except Exception as e:
                errors+=1
                row=dict(index=r['index'],id=r['id'],reason=str(e)[:220])
                if len(issues)<64:issues.append(row)
                if issue:issue(row)
        if timeout:break
    if timeout:warnings.append('Scan time budget reached. Counts and matches are incomplete.')
    if matched>p['limit']:warnings.append('Only the highest ranked results up to the requested limit are compared.')
    rows=[item[1] for item in sorted(heap,reverse=True)]
    for r in rows:_row_details(r,p,g,preview,qv)
    if any(r.get('matchesLimited') for r in rows):warnings.append('Some records have more than 16 atom mappings. The first 16 are shown.')
    if any(r.get('scaffoldError') for r in rows):warnings.append('Some scaffold extractions failed.')
    matrix=_groups(rows,p)
    result=dict(rows=rows,matrix=matrix,issues=issues,warnings=warnings,count=matched,total=total,invalid=errors,
           limited=timeout or matched>p['limit'],timedOut=timeout,rdkit=rdBase.rdkitVersion,selected=[r['id'] for r in rows if r['selected']],
           indexed=eligible,descriptors=[_property(n) for n in p['descriptors']])
    if not preview:return result
    mols=[r['_m'] for r in rows]
    template=None
    if common:
        _check(len(rows)>=2,'Choose two valid molecules for common-structure comparison.')
        _check(max(m.GetNumAtoms() for m in mols[:2])<=128,'Use two molecules with up to 128 atoms each.')
        result['common']=data=_common(*mols[:2],p)
        warnings.append('RASCAL compares molecular edges without stereo constraints. FMCS stereo checks follow the chirality setting.')
        if any(v['limited'] for v in data.values()):
            warnings.append('Common-structure search incomplete. Inspect limits before interpreting matches.')
            result['limited']=True
        _common_mappings(rows,data,p)
        if data['mappingsLimited']:warnings.append('Only the first 16 distinct alignments are offered.')
    if mols and len(mols)<=32 and sum(m.GetRingInfo().NumRings() for m in mols)<=90:
        try:result['network']=_network(mols)
        except Exception:warnings.append('Scaffold network unavailable. Use the per-molecule frameworks.')
    elif mols:warnings.append('Use up to 32 molecules and 90 rings for a scaffold network.')
    result.setdefault('network',dict(nodes=[],edges=[]))
    ref=None
    for r in rows:
        m=r.pop('_m')
        r.pop('_v')
        pairs=list(zip(ref,r['coreMatch'])) if ref and len(ref)==len(r['coreMatch']) else None
        r['svg']=_draw(m,r['match'],template,pairs,common and r is rows[1] and result['common']['mapping'] is not None)
        if r['coreMatch'] and ref is None:
            ref=r['coreMatch']
            template=Chem.Mol(m)
            rdDepictor.Compute2DCoords(template)
        copy=Chem.Mol(m)
        if not copy.HasProp('_Name'):copy.SetProp('_Name',str(r['name']))
        r['sdf']=Chem.SDWriter.GetText(copy)
    result['sdf']=''.join(r['sdf'] for r in rows if r['selected'])
    return result


def _build(r,p,g):
    try:
        m=_mol(r.pop('text'))
        v=_vector(m,p,g)[0]
        r.update(_m=m,_v=v)
    except Exception as e:r['reason']=str(e)
    return r


def handle(req):
    registry=_load()
    if req.get('op')=='registry':
        return dict(descriptors=[_property(k) for k in registry],rdkit=rdBase.rdkitVersion,fingerprints=FPS,metrics=METRICS)
    _check(req.get('op','search') in ('search','common','contributions'),'Unknown compound comparison operation.')
    records=req.get('records')
    _check(isinstance(records,list) and 0<len(records)<=64,'Use 1–64 preview records. For larger files, use Scheduler.')
    p=_options(req,True)
    if req.get('op')=='contributions':
        _check(len(records)==1,'Choose a single hit to map.')
        return _contributions(p['query'],records[0],p)
    g=_generator(p)
    _check(sum(len(r.get('text','')) for r in records)<=2097152,'Use up to 2 MiB of molecular records.')
    data=[_build(dict(index=i,id=r.get('id',str(i+1)),name=r.get('name') or str(r.get('id',i+1)),source=r.get('source',''),text=r['text']),p,g) for i,r in enumerate(records)]
    _check(sum(r['_m'].GetNumAtoms() for r in data if '_m' in r)<=4096,'Use up to 4,096 atoms total in a preview.')
    return _result([data],p,True,req.get('op')=='common')


def _json(x):
    return json.dumps(x,sort_keys=True,ensure_ascii=False,separators=(',',':'),allow_nan=False)


def _index_options(p,source_hash):
    # Cache derived vectors and screening bits only. Never unpickle a file.
    return dict(version=INDEX_VERSION,rdkit=rdBase.rdkitVersion,input=source_hash,
                rules=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
                **{k:p[k] for k in ('smiles_column','id_column','fingerprint','radius','bits','chirality','counts')})


def _batches(p,state):
    import studio_library as lib
    from contextlib import ExitStack
    from rdkit import DataStructs
    path=Path(p['file'])
    mode='SDF file' if path.name.lower().endswith(('.sdf','.sdf.gz')) else 'SMILES table'
    options=dict(p,mode=mode)
    g=_generator(p)
    maker=rdSubstructLibrary.PatternHolder()
    size=path.stat().st_size
    state['cacheHit']=False
    with ExitStack() as stack:
        index=output=None
        if p['cache']:
            CACHE.mkdir(parents=True,exist_ok=True)
            _check(not CACHE.is_symlink() and not getattr(CACHE,'is_junction',lambda:False)(),'Use a local index folder.')
            identity=state['index']=_index_options(p,state['inputHash'])
            token=hashlib.sha256(_json(identity).encode()).hexdigest()
            data=CACHE/(token+'.jsonl')
            seal=CACHE/(token+'.sha256')
            if (data.is_file() and seal.is_file() and not data.is_symlink() and not seal.is_symlink()
                and seal.stat().st_size==64 and seal.read_bytes()==lib._digest(data).encode()):
                index=stack.enter_context(data.open(encoding='utf8'))
                _check(json.loads(index.readline(16384))==identity,'Mismatched index. Turn off index reuse and run again.')
                state['cacheHit']=True
            else:
                tmp=Path(stack.enter_context(tempfile.TemporaryDirectory(dir=CACHE)))
                output=stack.enter_context((tmp/'vectors').open('w',encoding='utf8',newline='\n'))
                output.write(_json(identity)+'\n')
        fields,source,stream=stack.enter_context(lib._source(options))
        lib._mapping(options,fields)
        batch=[]
        count=0
        for i,raw in enumerate(source):
            count+=1
            cached=json.loads(index.readline(262144)) if index else None
            row=dict(index=i,id=f'R{i+1:08}',name='',source=i+1)
            try:
                if fields:
                    _check(len(raw)==len(fields),'Wrong column count.')
                    values=dict(zip(fields,raw))
                    text=values[p['smiles_column']]
                    row['name']=values.get(p['id_column'] or 'id','').strip()[:200]
                else:text=raw.decode('utf-8-sig')
                m=_mol(text)
                if not fields and m.HasProp('_Name'):row['name']=m.GetProp('_Name').strip()[:200]
                if not row['name']:row['name']=row['id']
                if cached:
                    v={int(k):n for k,n in cached['fp'].items()}
                    pat=DataStructs.CreateFromBitString(cached['pattern'])
                else:
                    v=_vector(m,p,g)[0]
                    pat=maker.MakeFingerprint(m)
                row.update(_m=m,_v=v,_pattern=pat)
            except Exception as e:row['reason']=str(e)
            if output:
                obj=dict(fp=v,pattern=pat.ToBitString()) if '_m' in row else None
                output.write(_json(obj)+'\n')
            batch.append(row)
            if len(batch)==128:
                yield batch
                batch=[]
                try:percent=round(min(84,80*stream.tell()/max(1,size)))
                except OSError:percent=20
                print(f'PROGRESS {percent} Examined {count} source rows',flush=True)
        if batch:yield batch
        _check(count,'Empty collection.')
        if output:
            output.close()
            (tmp/'seal').write_bytes(lib._digest(tmp/'vectors').encode())
            (tmp/'vectors').replace(data)
            (tmp/'seal').replace(seal)


def _write_outputs(tmp,result,p):
    import studio_library as lib
    rows=result.pop('rows')
    matrix=result.pop('matrix')
    header=['id','source_record','source_id','smiles','score','scaffold','generic','cluster','representative',
            'selected','nearest','nearest_score','distance_to_representative','match_atoms_zero_based',
            'min_symmetric_distance','isolated_at_cutoff','repeated_fingerprint',*p['descriptors']]
    for name in ('results','selected'):
        with (tmp/(name+'.csv')).open('w',encoding='utf8',newline='') as out,(tmp/(name+'.sdf')).open('w',encoding='utf8',newline='') as sdf:
            writer=csv.writer(out)
            writer.writerow(header)
            for r in rows:
                if name=='selected' and not r['selected']:continue
                writer.writerow([r['id'],r['source'],lib._csv_cell(r['name']),lib._csv_cell(r['smiles']),r['score'],
                    lib._csv_cell(r['scaffold']),lib._csv_cell(r['generic']),r['cluster'],r['representative'],
                    r['selected'],r.get('nearest'),r.get('nearestScore'),r['distance'],_json(r['match']),
                    r.get('neighborDistance'),r.get('outlier'),r.get('sameVector'),
                    *(r['properties'][key] for key in p['descriptors'])])
                mol=Chem.Mol(r['_m'])
                mol.SetProp('_Name',r['id'])
                mol.SetProp('StudioSourceID',r['name'])
                mol.SetIntProp('StudioSourceRecord',r['source'])
                sdf.write(Chem.SDWriter.GetText(mol))
    with (tmp/'matrix.csv').open('w',encoding='utf8',newline='') as out:
        matrix_writer=csv.writer(out)
        matrix_writer.writerow(['id',*(r['id'] for r in rows)])
        for r,values in zip(rows,matrix):matrix_writer.writerow([r['id'],*values])
    result.update(schema=INDEX_VERSION,settings={k:v for k,v in p.items() if k!='file'},returned=len(rows),
        outputs={name:lib._digest(tmp/name) for name in OUTPUTS if name!='summary.json'})
    (tmp/'summary.json').write_text(_json(result),encoding='utf8')


def run(kind,p,out):
    from contextlib import closing
    import studio_library as lib
    validate(kind,p)
    _load()
    p=_options(p)
    out=Path(out).resolve()
    src=Path(p['file']).resolve()
    _check(src not in {out/n for n in OUTPUTS},'Choose a different output folder.')
    out.mkdir(parents=True,exist_ok=True)
    print('PROGRESS 1 Checking collection and RDKit settings',flush=True)
    state=dict(inputHash=lib._digest(src))
    with tempfile.TemporaryDirectory(dir=out) as directory:
        tmp=Path(directory)
        with (tmp/'issues.csv').open('w',encoding='utf8',newline='') as stream,closing(_batches(p,state)) as batches:
            writer=csv.writer(stream)
            writer.writerow(['id','source_record','reason'])
            result=_result(batches,p,False,issue=lambda r:writer.writerow([r['id'],r['index']+1,lib._csv_cell(r['reason'])]))
        _check(lib._digest(src)==state['inputHash'],'Source collection changed while scanning. Run again.')
        result.update(state)
        print('PROGRESS 90 Saving reviewed rows and selected molecules',flush=True)
        _write_outputs(tmp,result,p)
        for name in [n for n in OUTPUTS if n!='summary.json']+['summary.json']:(tmp/name).replace(out/name)
    print('PROGRESS 100 '+('Partial scan, review summary.json' if result['limited'] else 'Search complete'),flush=True)

