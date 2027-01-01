"""Bounded single-record chemistry tools. Run only in the local RDKit helper.
The API accepts in-memory draft data. No filenames, plugins, executable rules or URLs.
"""
import base64
import io
import json
import math
import re
from rdkit import Chem, rdBase
from rdkit.Chem import (rdDepictor, rdMolInterchange, rdMolHash, RegistrationHash,
                        rdCIPLabeler, rdMolDescriptors)
from rdkit.Chem.Draw import rdMolDraw2D
from rdkit.Chem.MolStandardize import rdMolStandardize as std

MAX_ATOMS = 512
MAX_BONDS = 1024
SOURCE = '_studioSource'
BOND = Chem.BondType
ORDERS = {1:BOND.SINGLE, 2:BOND.DOUBLE, 3:BOND.TRIPLE, 1.5:BOND.AROMATIC,
          'dative':BOND.DATIVE, 0:BOND.ZERO}
AROMATICITY = {k:getattr(Chem.AromaticityModel,'AROMATICITY_'+k.upper())
               for k in ('rdkit','simple','mdl','default')}
PT = Chem.GetPeriodicTable()
SYMBOLS = {PT.GetElementSymbol(i):i for i in range(119)}


def _check(test, reason):
    if not test:
        raise ValueError(reason)


def _bounded(m):
    _check(m is not None and 0 < m.GetNumAtoms(), 'Could not read a molecule. Check the syntax and file format.')
    _check(m.GetNumAtoms() <= MAX_ATOMS and m.GetNumBonds() <= MAX_BONDS,
           'Use one molecule up to 512 atoms and 1,024 bonds.')
    _check(m.GetNumConformers() <= 1, 'Choose a single conformer before editing.')
    for conf in m.GetConformers():
        _check(all(math.isfinite(v) and abs(v) <= 1e6 for i in range(m.GetNumAtoms())
                   for v in conf.GetAtomPosition(i)), 'Invalid or extreme atom coordinates.')


def _sanitize(m):
    _bounded(m)
    issues = []
    for problem in Chem.DetectChemistryProblems(m):
        if hasattr(problem, 'GetAtomIdx'):
            where = [problem.GetAtomIdx()]
        else:
            where = list(problem.GetAtomIndices()) if hasattr(problem,'GetAtomIndices') else []
        message = re.sub(r'atom #\s*(\d+)',lambda match:'atom '+str(int(match[1])+1),problem.Message())
        if problem.GetType()=='KekulizeException':
            message = 'Check aromatic bonds and hydrogen counts.'
        issues.append(problem.GetType() + (' at atom '+', '.join(str(n+1) for n in where) if where else '')
                      + '. ' + message)
    _check(not issues, ' '.join(issues[:6]))
    failed = Chem.SanitizeMol(m, catchErrors=True)
    _check(not failed, 'RDKit sanitization failed at '+str(failed)+'.')
    Chem.AssignStereochemistry(m, cleanIt=True, force=True)


def _read(raw, fmt='auto', defer=False):
    _check(isinstance(raw,str) and raw.strip() and '\0' not in raw, 'Paste a molecule or draw the first atom.')
    _check(len(raw.encode('utf8')) <= 2*1024**2, 'Use one source record up to 2 MiB.')
    text = raw.lstrip('\ufeff').replace('\r\n','\n').replace('\r','\n')
    s = text.strip()
    if re.fullmatch('[A-Z]{14}-[A-Z]{10}-[A-Z]', s) or fmt=='inchikey':
        raise ValueError('An InChIKey is a lookup identifier. Supply the matching InChI or structure to open it.')
    if fmt=='auto':
        fmt = ('inchi' if s.startswith('InChI=') else 'json' if s.startswith('{')
               else 'sdf' if '$$$$' in s else 'mol' if 'M  END' in s else 'smiles')
    if fmt in ('mol','sdf','v2000','v3000'):
        parts = re.split(r'(?m)^\$\$\$\$[ \t]*$',text)
        _check(len(parts)<=2 and not any(p.strip() for p in parts[1:]),
               'Choose a single record. Use Molecular library to import a collection.')
        _check(len(re.findall(r'(?m)^M  END[ \t]*$',parts[0]))==1,
               'Expected exactly one MOL block ending with M  END.')
        # Copied MOL blocks sometimes lose their empty title line.
        lines = parts[0].splitlines()
        if len(lines)>2 and re.search(r'V[23]000\s*$', lines[2]):
            text = '\n'+text
        reader = Chem.ForwardSDMolSupplier(io.BytesIO(text.encode('utf8')), sanitize=False,
                                           removeHs=False, strictParsing=True)
        m = next(reader,None)
    elif fmt in ('json','commonchem','rdkit'):
        rows = json.loads(s).get('molecules',[])
        _check(len(rows)==1, 'Choose one molecule from a CommonChem or RDKit JSON record.')
        _check(len(rows[0].get('atoms',[]))<=MAX_ATOMS, 'Use a molecule up to 512 atoms.')
        mols = rdMolInterchange.JSONToMols(s)
        _check(len(mols)==1, 'Could not read the JSON molecule.')
        m = mols[0]
        # JSON stores cis/trans on the double bond, without neighbor directions.
        Chem.SetDoubleBondNeighborDirections(m)
    elif fmt=='inchi':
        m = Chem.MolFromInchi(s,sanitize=False,removeHs=False)
    elif fmt in ('smiles','cxsmiles'):
        _check('\n' not in s and len(s)<=32768, 'Supply one SMILES or CXSMILES string up to 32,768 characters.')
        params = Chem.SmilesParserParams()
        params.removeHs = params.sanitize = params.parseName = False
        m = Chem.MolFromSmiles(s,params)
    else:
        raise ValueError('Select MOL, SDF, SMILES, CXSMILES, InChI or JSON.')
    _bounded(m)
    if not defer:
        _sanitize(m)
    for a in m.GetAtoms():
        a.SetIntProp(SOURCE,a.GetIdx())
    return m


def _int(value, low, high, label):
    _check(type(value) is int and low<=value<=high, f'{label} must be an integer from {low} to {high}.')
    return value


def _order(b):
    return 'dative' if b.GetBondType()==BOND.DATIVE else b.GetBondTypeAsDouble()


def _edit(original, graph, warnings):
    atoms,bonds = graph['atoms'],graph['bonds']
    _check(isinstance(atoms,list) and isinstance(bonds,list) and 0<len(atoms)<=MAX_ATOMS and len(bonds)<=MAX_BONDS,
           'Draw one molecule with 1–512 atoms and up to 1,024 bonds.')
    m = Chem.RWMol(original) if original is not None else Chem.RWMol()
    m.RemoveAllConformers()
    old = [a.get('sourceIndex') for a in atoms]
    kept = [_int(i,0,m.GetNumAtoms()-1,'Source atom') for i in old if i is not None]
    _check(len(set(kept))==len(kept),'The same source atom was assigned more than once.')
    for idx in reversed(range(m.GetNumAtoms())):
        if idx not in kept:
            m.RemoveAtom(idx)
    order = sorted(kept)
    coords = Chem.Conformer(len(atoms))
    coords.Set3D(False)
    new_order = []
    for i,row in enumerate(atoms):
        symbol = row['symbol']
        _check(symbol in SYMBOLS, 'Unrecognized element at atom '+str(i+1)+'.')
        if old[i] is None:
            idx = m.AddAtom(Chem.Atom(symbol))
        else:
            idx = order.index(old[i])
        new_order.append(idx)
        a = m.GetAtomWithIdx(idx)
        if a.GetSymbol()!=symbol:
            a.SetAtomicNum(SYMBOLS[symbol])
            a.SetNoImplicit(False)
            a.SetChiralTag(Chem.ChiralType.CHI_UNSPECIFIED)
        for name,setter,lo,hi in (
            ('charge',a.SetFormalCharge,-16,16),('isotope',a.SetIsotope,0,999),
            ('map',a.SetAtomMapNum,0,999),('radicals',a.SetNumRadicalElectrons,0,8),
            ('h',a.SetNumExplicitHs,0,12)):
            if name in row:
                setter(_int(row[name],lo,hi,name))
        if 'label' in row:
            label = row['label'] or ''
            _check(isinstance(label,str) and len(label)<=40 and label.isprintable(),'Use a short, single-line atom label.')
            a.ClearProp('atomLabel')
            if label:
                a.SetProp('molFileAlias',label)
            else:
                a.ClearProp('molFileAlias')
        a.SetIsAromatic(False)
        coords.SetAtomPosition(i,(float(row['x']),float(row['y']),0.0))
    if new_order!=list(range(len(atoms))):
        m = Chem.RWMol(Chem.RenumberAtoms(m,new_order))
    targets = {}
    for b in bonds:
        i,j = [_int(b[k],0,len(atoms)-1,'Bond atom') for k in ('begin','end')]
        key = tuple(sorted((i,j)))
        _check(i!=j and key not in targets,'An atom cannot bond to itself or repeat a bond.')
        _check(b['order'] in ORDERS,'Use a single, double, triple, aromatic or dative bond.')
        targets[key] = (i,j,b['order'])
    changed = set()
    remove = []
    for b in m.GetBonds():
        i,j = b.GetBeginAtomIdx(),b.GetEndAtomIdx()
        key = tuple(sorted((i,j)))
        if key in targets and targets[key][2]==_order(b) and (_order(b)!='dative' or i==targets[key][0]):
            continue
        changed.update((i,j))
        remove.append((i,j))
    for i,j in remove:
        m.RemoveBond(i,j)
    for i,j,bo in targets.values():
        if not m.GetBondBetweenAtoms(i,j):
            m.AddBond(i,j,ORDERS[bo])
            changed.update((i,j))
        if bo==1.5:
            m.GetAtomWithIdx(i).SetIsAromatic(True)
            m.GetAtomWithIdx(j).SetIsAromatic(True)
    for i in changed:
        a = m.GetAtomWithIdx(i)
        if a.GetChiralTag()!=Chem.ChiralType.CHI_UNSPECIFIED:
            a.SetChiralTag(Chem.ChiralType.CHI_UNSPECIFIED)
            warnings.append(f'Connectivity changed at atom {i+1}. Confirm the new stereochemistry.')
    m.AddConformer(coords)
    _sanitize(m)
    if original is not None and _is3d(original):
        warnings.append('The drawing is a 2D copy. Rebuild and review the 3D geometry before using it.')
    return m


def _is3d(m):
    return bool(m.GetNumConformers() and m.GetConformer().Is3D())


def _tautomer(m):
    enum = std.TautomerEnumerator()
    enum.SetMaxTautomers(64)
    enum.SetMaxTransforms(192)
    return enum.Canonicalize(m)


def _standardize(m, steps, result):
    operations = dict(normalize=std.Normalize, reionize=std.Reionize, uncharge=std.Uncharger().uncharge,
                      largest=std.LargestFragmentChooser().choose, disconnect=std.MetalDisconnector().Disconnect,
                      tautomer=_tautomer, removeHs=Chem.RemoveHs, addHs=lambda x: Chem.AddHs(x,addCoords=True))
    _check(isinstance(steps,list) and 0<len(steps)<=10, 'Choose 1–10 preparation steps.')
    for key in steps:
        _check(key in operations,'Unknown preparation step.')
        before = Chem.MolToSmiles(m)
        m = operations[key](Chem.Mol(m))
        _sanitize(m)
        after = Chem.MolToSmiles(m)
        result['changes'].append(key+' · '+(before+' → '+after if before!=after else 'unchanged'))
        if key=='tautomer':
            result['warnings'].append('Bounded canonical tautomer search. This does not estimate pH populations.')
    return m


def _identity(m, warnings):
    parent = Chem.Mol(m)
    for a in parent.GetAtoms():
        a.SetAtomMapNum(0)
    ident = {'canonical':Chem.MolToSmiles(parent),'formula':rdMolDescriptors.CalcMolFormula(parent)}
    try:
        layers = RegistrationHash.GetMolLayers(Chem.Mol(parent))
        for key,scheme in zip(('registration','ignoreStereo','ignoreTautomer'),
                              (RegistrationHash.HashScheme.ALL_LAYERS,
                               RegistrationHash.HashScheme.STEREO_INSENSITIVE_LAYERS,
                               RegistrationHash.HashScheme.TAUTOMER_INSENSITIVE_LAYERS)):
            ident[key] = RegistrationHash.GetMolHash(layers,scheme)
        for name in ('ElementGraph','NetCharge','HetAtomTautomer'):
            ident[name] = rdMolHash.MolHash(Chem.Mol(parent),rdMolHash.HashFunction.names[name])
    except Exception:
        warnings.append('Some registration hashes are unavailable for this record.')
    for key,op in [('fragment',std.LargestFragmentChooser().choose),('charge',std.Uncharger().uncharge),
                   ('isotope',lambda x: std.IsotopeParent(x,skipStandardize=True)),
                   ('stereo',lambda x: std.StereoParent(x,skipStandardize=True)),('tautomer',_tautomer)]:
        try:
            if key=='tautomer' and parent.GetNumAtoms()>128:
                warnings.append('Canonical tautomer parent skipped above 128 atoms.')
                continue
            ident[key] = Chem.MolToSmiles(op(Chem.Mol(parent)))
        except Exception:
            warnings.append('Unavailable parent · '+key)
    return ident


def _embed(m, req, result):
    from rdkit.Chem import rdDistGeom
    _check(m.GetNumAtoms()<=128 and len(Chem.GetMolFrags(m))==1,
           'Use a single connected molecule of up to 128 atoms for a 3D preview.')
    work = Chem.AddHs(m)
    params = rdDistGeom.ETKDGv3()
    params.randomSeed = _int(req.get('seed',37),0,2**31-1,'Seed')
    params.maxIterations = 40
    params.numThreads = 1
    _check(rdDistGeom.EmbedMolecule(work,params)>=0,'Could not build a 3D copy. Review bonds and stereochemistry.')
    coords = Chem.Conformer(m.GetNumAtoms())
    coords.Set3D(True)
    for i in range(m.GetNumAtoms()):
        coords.SetAtomPosition(i,work.GetConformer().GetAtomPosition(i))
    m.RemoveAllConformers()
    m.AddConformer(coords)
    result['warnings'].append('One ETKDGv3 shape, seed '+str(params.randomSeed)+'. Unoptimized. Check unspecified stereo and contacts.')
    return m


def _bonds(m, req, reference, result):
    from rdkit.Chem import rdDetermineBonds, AllChem
    _check(m.GetNumAtoms()<=128,'Use up to 128 atoms for a bond proposal.')
    if reference is not None:
        m = AllChem.AssignBondOrdersFromTemplate(reference,m)
        method = 'Reference template'
    else:
        _check(_is3d(m), 'Bond inference needs a reference molecule or explicit 3D coordinates.')
        charge = _int(req.get('charge',Chem.GetFormalCharge(m)),-16,16,'Net charge')
        rdDetermineBonds.DetermineBonds(m,charge=charge,maxIterations=10000)
        method = '3D coordinates, net charge '+str(charge)
        result['warnings'].append('Coordinate inference assumes complete explicit hydrogens. Check metals and coordination manually.')
    _sanitize(m)
    result['changes'].append(method+' · '+Chem.MolToSmiles(m))
    result['warnings'].append('Proposed bond orders only. Review charge, stereochemistry and connectivity before use.')
    result['reviewRequired'] = True
    return m


def _project(m, req):
    draw = Chem.Mol(m)
    draw.RemoveAllConformers()
    if req.get('coordgen'):
        from rdkit.Chem import rdCoordGen
        rdCoordGen.AddCoords(draw)
    else:
        rdDepictor.Compute2DCoords(draw)
    return draw


def _differences(source, draft, result):
    """Compare stable source IDs, never indices after cleanup or fragment selection."""
    origin = result['details']['atomMap']
    retained = {old:i for i,old in enumerate(origin) if old is not None}
    changes = []
    changed = set()
    def record(idx, old, description):
        changes.append(dict(index=idx,sourceIndex=old,change=description))
        if idx is not None:
            changed.add(idx)
    for i in range(source.GetNumAtoms()):
        if i not in retained:
            record(None,i,f'Source atom {i+1} removed')
    for i,old in enumerate(origin):
        if old is None:
            record(i,None,f'Atom {i+1} added or no longer mapped')
            continue
        a,b = source.GetAtomWithIdx(old),draft.GetAtomWithIdx(i)
        for name,prop in [('element','GetSymbol'),('charge','GetFormalCharge'),('isotope','GetIsotope'),
                          ('radicals','GetNumRadicalElectrons'),('explicit H','GetNumExplicitHs'),
                          ('stereo','GetChiralTag')]:
            before,after = getattr(a,prop)(),getattr(b,prop)()
            if before!=after:
                record(i,old,f'Atom {i+1} · {name} {before} → {after}')
    def bonds(m, order):
        values = {}
        for b in m.GetBonds():
            ids = order[b.GetBeginAtomIdx()],order[b.GetEndAtomIdx()]
            if None in ids:
                continue
            key = ids if _order(b)=='dative' else tuple(sorted(ids))
            values[key] = _order(b)
        return values
    before = bonds(source,list(range(source.GetNumAtoms())))
    after = bonds(draft,origin)
    for key in sorted(before.keys() | after.keys()):
        if before.get(key)==after.get(key) or not all(i in retained for i in key):
            continue
        i,j = [retained[k] for k in key]
        changed.add(j)
        record(i,key[0],f'Bond {i+1}–{j+1} · {before.get(key,"absent")} → {after.get(key,"absent")}')
    result['differences'] = changes
    result['highlight'] = sorted(set(result['highlight']) | changed)
    result['changes'].extend(c['change'] for c in changes[:24])
    if len(changes)>24:
        result['changes'].append(f'Showing 24 of {len(changes)} atom and bond changes.')


def _align(draw, ref, req, result):
    from rdkit.Chem import rdFMCS
    _check(max(draw.GetNumAtoms(),ref.GetNumAtoms())<=128, 'Use up to 128 atoms per structure for alignment.')
    core = rdFMCS.FindMCS([draw,ref],timeout=1,ringMatchesRingOnly=True,
                          bondCompare=rdFMCS.BondCompare.CompareOrderExact)
    _check(not core.canceled and core.numAtoms>1,'No common bonded core found within one second.')
    pattern = Chem.MolFromSmarts(core.smartsString)
    ref = _project(ref,req)
    a,b = ref.GetSubstructMatch(pattern), draw.GetSubstructMatch(pattern)
    _check(len(a)==len(b)==core.numAtoms,'Ambiguous core alignment. Choose a smaller reference.')
    mapping = list(zip(a,b))
    rdDepictor.GenerateDepictionMatching2DStructure(draw,ref,mapping)
    result['alignment'] = mapping
    result['highlight'] = [i for i in range(draw.GetNumAtoms()) if i not in b]
    result['changes'].append(f'{len(b)} aligned atoms · {len(result["highlight"])} outside the common core.')
    result['warnings'].append('One common core match is shown. Other mappings may be possible.')
    ref_identity = result['referenceIdentity'] = _identity(ref,[])
    result['matches'] = [k for k,v in result['identity'].items() if ref_identity.get(k)==v]
    if result['matches']:
        result['changes'].append('Shared identity fields · '+', '.join(result['matches']))
    sheet = rdMolDraw2D.MolDraw2DSVG(1040,460,520,460)
    opts = sheet.drawOptions()
    opts.includeMetadata = False
    opts.addStereoAnnotation = True
    ref_only = [i for i in range(ref.GetNumAtoms()) if i not in a]
    sheet.DrawMolecules([ref,draw],highlightAtoms=[ref_only,result['highlight']],
                        legends=['Reference','Draft'])
    sheet.FinishDrawing()
    result['formats']['sheet'] = sheet.GetDrawingText()
    result['warnings'].append('Highlights indicate atoms outside the matching core. Check charge and stereo separately.')


def _stereo(m, req, result):
    try:
        rdCIPLabeler.AssignCIPLabels(m,maxRecursiveIterations=50000)
    except Exception:
        result['warnings'].append('Could not complete CIP assignment within the preview limit.')
    result['stereoGroups'] = [dict(type=str(g.GetGroupType()),atoms=[a.GetIdx() for a in g.GetAtoms()],
                                   bonds=[b.GetIdx() for b in g.GetBonds()]) for g in m.GetStereoGroups()]
    result['stereo'] = [dict(type=str(s.type),index=s.centeredOn,descriptor=str(s.descriptor),
                             specified=str(s.specified)) for s in Chem.FindPotentialStereo(m)]
    unknown = [s for s in result['stereo'] if s['specified']!='Specified']
    if unknown:
        result['warnings'].append(f'{len(unknown)} potential stereo elements lack a definite assignment.')
    if _is3d(m):
        test = Chem.Mol(m)
        Chem.AssignStereochemistryFrom3D(test,replaceExistingTags=True)
        for i,a in enumerate(m.GetAtoms()):
            tag = a.GetChiralTag()
            if tag!=Chem.ChiralType.CHI_UNSPECIFIED and tag!=test.GetAtomWithIdx(i).GetChiralTag():
                result['warnings'].append(f'Atom {i+1} · stereochemical tag and 3D assignment differ.')
    if req.get('op')=='stereo':
        limit = _int(req.get('limit',8),1,16,'Isomer limit')
        _check(m.GetNumAtoms()<=128 and len(unknown)<=24,'Use ≤128 atoms and ≤24 unspecified stereo elements.')
        try:
            from rdkit.Chem.rdEnumerateStereoisomers import StereoisomerEnumerator, StereoEnumerationOptions
        except ImportError:
            from rdkit.Chem.EnumerateStereoisomers import EnumerateStereoisomers, StereoEnumerationOptions
            options = StereoEnumerationOptions(onlyUnassigned=True,maxIsomers=limit+1,rand=37,unique=True)
            choices = EnumerateStereoisomers(m,options=options)
        else:
            options = StereoEnumerationOptions()
            options.onlyUnassigned = options.unique = True
            options.maxIsomers = limit+1
            options.randomSeed = 37
            choices = StereoisomerEnumerator(m,options,False)
        rows = [Chem.MolToSmiles(row) for row in choices]
        result['isomers'] = rows[:limit]
        if len(rows)>limit:
            result['warnings'].append(f'Preview capped at {limit} isomers.')
        result['warnings'].append('Enumeration covers supported tetrahedral and double-bond sites. No 3D feasibility check.')


def _atoms(m, draw, req, result):
    coords = draw.GetConformer()
    fragments = Chem.GetMolFrags(m)
    rings = list(m.GetRingInfo().AtomRings())
    aromatic = req.get('kekule')
    alternate = Chem.Mol(m)
    if aromatic:
        Chem.Kekulize(alternate,clearAromaticFlags=True)
    result['rings'],result['fragments'] = rings, fragments
    result['atoms'] = []
    for i,a in enumerate(m.GetAtoms()):
        pos = coords.GetAtomPosition(i)
        n = a.GetAtomicNum()
        old = a.GetIntProp(SOURCE) if a.HasProp(SOURCE) else None
        row = dict(index=i,symbol=a.GetSymbol(),sourceIndex=old,x=pos.x,y=pos.y,
                   z=m.GetConformer().GetAtomPosition(i).z if _is3d(m) else 0,
                   label=next((a.GetProp(k) for k in ('molFileAlias','atomLabel') if a.HasProp(k)),''),
                   map=a.GetAtomMapNum(),charge=a.GetFormalCharge(),isotope=a.GetIsotope(),
                   radicals=a.GetNumRadicalElectrons(),h=a.GetNumExplicitHs(),
                   hydrogens=a.GetTotalNumHs(includeNeighbors=True),valence=a.GetTotalValence(),
                   aromatic=a.GetIsAromatic(),ring=a.IsInRing(),hybridization=str(a.GetHybridization()),
                   stereo=str(a.GetChiralTag()),cip=a.GetProp('_CIPCode') if a.HasProp('_CIPCode') else '',
                   atomicNumber=n,element=PT.GetElementName(n),mass=a.GetMass(),vdw=PT.GetRvdw(n),
                   neighbors=[x.GetIdx() for x in a.GetNeighbors()],
                   fragment=next(k for k,f in enumerate(fragments) if i in f))
        result['atoms'].append(row)
    result['bonds'] = [dict(index=b.GetIdx(),begin=b.GetBeginAtomIdx(),end=b.GetEndAtomIdx(),
                            order=_order(alternate.GetBondWithIdx(b.GetIdx())),
                            stereo=str(b.GetStereo()),aromatic=b.GetIsAromatic(),ring=b.IsInRing(),
                            conjugated=b.GetIsConjugated(),cip=b.GetProp('_CIPCode') if b.HasProp('_CIPCode') else '')
                       for b in m.GetBonds()]
    if 'path' in req:
        a,b = [_int(i,0,m.GetNumAtoms()-1,'Path index') for i in req['path']]
        result['path'] = [a] if a==b else list(Chem.GetShortestPath(m,a,b))
        result['highlight'] = result['path']


def _draw(draw, req, result):
    legend = req.get('legend') or ''
    _check(isinstance(legend,str) and len(legend)<=160 and legend.isprintable(),
           'Use a short single-line drawing legend.')
    for fmt,constructor in [('svg',rdMolDraw2D.MolDraw2DSVG),('png',getattr(rdMolDraw2D,'MolDraw2DCairo',None))]:
        if constructor is None:
            continue
        pic = constructor(760,460)
        opts = pic.drawOptions()
        opts.includeMetadata = False
        if req.get('indices'):
            for atom in draw.GetAtoms():
                atom.SetProp('atomNote',str(atom.GetIdx()+1))
        opts.addStereoAnnotation = True
        pic.DrawMolecule(draw,highlightAtoms=result['highlight'],legend=legend)
        pic.FinishDrawing()
        data = pic.GetDrawingText()
        result['formats'][fmt] = data if fmt=='svg' else base64.b64encode(data).decode('ascii')
    result['svg'] = result['formats']['svg']


def _export(m, req, result):
    fmt = result['formats']
    common = rdMolInterchange.JSONWriteParameters()
    common.useRDKitExtensions = False
    has_groups = bool(Chem.GetMolSubstanceGroups(m))
    unusual = any(a.GetChiralTag() not in (Chem.ChiralType.CHI_TETRAHEDRAL_CCW,
                  Chem.ChiralType.CHI_TETRAHEDRAL_CW,Chem.ChiralType.CHI_UNSPECIFIED) for a in m.GetAtoms())
    if unusual:
        result['warnings'].append('Non-tetrahedral stereochemistry can be lost on graph editing. Retain the original SMILES or CXSMILES.')
    dative = any(b.GetBondType()==BOND.DATIVE for b in m.GetBonds())
    requires_v3 = bool(m.GetStereoGroups()) or any(a.GetAtomMapNum()>999 for a in m.GetAtoms())
    mol = Chem.MolToMolBlock(m,forceV3000=requires_v3)
    result['smiles'] = fmt['smiles'] = Chem.MolToSmiles(m)
    result['molblock'] = fmt['mol'] = mol
    result['properties'] = {k:m.GetProp(k) for k in m.GetPropNames()}
    fmt['v3000'] = Chem.MolToMolBlock(m,forceV3000=True)
    fmt['sdf'] = Chem.SDWriter.GetText(m,force_v3000=requires_v3)
    if 'V2000' in mol:
        fmt['v2000'] = mol
    else:
        result['warnings'].append('A V3000 record is required to retain this representation.')
    for key,func in [('cxsmiles',Chem.MolToCXSmiles),('json',rdMolInterchange.MolToJSON),
                     ('commonchem',lambda x: rdMolInterchange.MolToJSON(x,common)),
                     ('inchi',Chem.MolToInchi),('inchikey',Chem.MolToInchiKey)]:
        try:
            text = func(Chem.Mol(m))
            if text:
                fmt[key] = text
            else:
                raise ValueError()
        except Exception:
            result['warnings'].append('Unavailable export · '+key)
    losses = {k:[] for k in fmt}
    for key,row in losses.items():
        if key in ('png','svg','sheet'):
            row.append('Image only. Structure metadata is disabled. Visible labels and legends remain.')
            continue
        if result['properties'] and key!='sdf':
            row.append('Use SDF for source property fields.')
        if key in ('inchi','inchikey','smiles'):
            row.append('Coordinates, atom order and enhanced stereo groups are omitted.')
        if key in ('inchi','inchikey'):
            row.append('Standard InChI may normalize charge, tautomer state, hydrogens and metal bonds.')
        if key=='inchikey':
            row.append('Lookup key only. A molecular graph cannot be recovered from a key.')
        if key in ('json','commonchem','inchi','inchikey') and any(a.GetAtomMapNum() for a in m.GetAtoms()):
            row.append('Atom maps may be dropped.')
        if key=='commonchem':
            row.append('RDKit extensions such as enhanced stereo and aromaticity annotations are omitted.')
        if unusual and key not in ('smiles','cxsmiles'):
            row.append('Non-tetrahedral stereochemistry may not survive this format.')
        if dative and key in ('json','commonchem'):
            row.append('Coordinate bonds can become unspecified. Use V3000 to preserve the donor and acceptor.')
        if key in ('v2000','mol','v3000','sdf'):
            row.append('MOL records round coordinates. Confirm wedge bonds, aliases and valence after import.')
        if has_groups and key not in ('v3000','sdf'):
            row.append('Substance groups may change or be lost.')
    result['losses'] = losses


def _lookup(key, records):
    """Match only structures the user has already added to this project."""
    _check(isinstance(records,list) and 0<len(records)<=256,
           'Add a molecule to this project library before looking up an InChIKey.')
    _check(re.fullmatch('[A-Z]{14}-[A-Z]{10}-[A-Z]', key), 'Check the InChIKey format.')
    found=[]
    unreadable=0
    for i,raw in enumerate(records):
        try:
            mol=_read(raw,'mol')
            candidate=Chem.MolToInchiKey(mol)
            if not candidate:
                unreadable+=1
            if candidate==key:
                found.append(i)
        except (ValueError,TypeError,RuntimeError):
            unreadable+=1
    _check(found,'No project ligand matched this InChIKey. '+str(unreadable)+' records could not be indexed. A key alone cannot reconstruct a structure.')
    _check(len(found)==1,'Multiple project molecules match. Choose a record in Docking by its library number: '+', '.join(str(i+1) for i in found))
    _check(not unreadable,'Some records could not be indexed. Open the matching record in Docking to confirm its identity.')
    return found[0]


def _handle(req):
    if req.get('op')=='lookup':
        return {'index':_lookup(str(req.get('text','')).strip().upper(),req.get('records'))}
    op = req.get('op','inspect')
    _check(op in ('inspect','layout','graph','standardize','bonds','stereo','compare','embed'),
           'Unknown chemistry editor operation.')
    result = dict(rdkit=rdBase.rdkitVersion,op=op,changes=[],warnings=[],isomers=[],formats={},
                  reviewRequired=False,highlight=[])
    text = req.get('text','')
    graph = req.get('graph',req if op=='graph' else None)
    m = _read(text,req.get('format','auto'),defer=op=='bonds') if text or graph is None else None
    source = Chem.Mol(m) if m is not None else None
    if graph is not None:
        m = _edit(m,graph,result['warnings'])
    reference = _read(req['reference']) if req.get('reference') else None
    if op=='embed':
        m = _embed(m,req,result)
    elif op=='bonds':
        m = _bonds(m,req,reference,result)
    elif op=='standardize':
        m = _standardize(m,req.get('steps',[]),result)
        if _is3d(m):
            result['warnings'].append('Preparation can change the geometry. Review coordinates before use.')
    elif op=='compare':
        _check(reference is not None,'Supply a reference structure to compare.')
    if source is not None:
        for key in source.GetPropNames():
            m.SetProp(key,source.GetProp(key))
    model = req.get('aromaticity','default')
    _check(model in AROMATICITY,'Choose the default, RDKit, simple or MDL aromaticity model.')
    if model!='default':
        Chem.Kekulize(m,clearAromaticFlags=True)
        Chem.SetAromaticity(m,AROMATICITY[model])
        Chem.SetConjugation(m)
        Chem.SetHybridization(m)
    result['identity'] = _identity(m,result['warnings'])
    project = op in ('layout','compare') or not m.GetNumConformers() or _is3d(m)
    draw = _project(m,req) if project else Chem.Mol(m)
    if op=='compare':
        _align(draw,reference,req,result)
    if (op in ('layout','compare') or not m.GetNumConformers()) and not _is3d(m):
        m = Chem.Mol(draw)
    if op in ('layout','compare') and _is3d(m):
        result['warnings'].append('Layout changes the drawing only. The exported structure retains its 3D coordinates.')
    _stereo(m,req,result)
    _atoms(m,draw,req,result)
    result.update(is3D=_is3d(m),details=dict(charge=Chem.GetFormalCharge(m),aromaticity=model,
                  sanitization='Passed RDKit sanitization',substanceGroups=len(Chem.GetMolSubstanceGroups(m)),
                  atomMap=[a['sourceIndex'] for a in result['atoms']]))
    if source is not None and op in ('standardize','bonds','graph'):
        _differences(source,m,result)
    _draw(draw,req,result)
    _export(m,req,result)
    if source is not None and any(i is None for i in result['details']['atomMap']):
        result['warnings'].append('Some output atoms have no source mapping. Review linked selections.')
    return result


def handle(req):
    """Accept a single draft in memory. Return a JSON-safe preview or a ValueError."""
    try:
        result = _handle(req)
        json.dumps(result,allow_nan=False)
        return result
    except ValueError:
        raise
    except Exception as error:
        raise ValueError('Could not process this draft. '+str(error)[:300]) from error
