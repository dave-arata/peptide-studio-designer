"""In-memory fragmentation and checked reassembly for one Designer drawing."""
from hashlib import sha256
from math import isfinite

from rdkit import Chem, rdBase
from rdkit.Chem import BRICS, Recap, rdDepictor
from rdkit.Chem.Draw import rdMolDraw2D
from studio_chem_editor import _check, _read, _sanitize


MAX_ATOMS, MAX_CUTS = 128, 12
WIDTH, HEIGHT = 720, 400
ATOM_ID = '_studioZipIndex'


def _sanitize_stereo(m):
    # Invalid stereocenters and incomplete slash notation can vanish during
    # normalization. A clean graph alone is insufficient for a handoff.
    centers = {a.GetIdx() for a in m.GetAtoms() if a.GetChiralTag()}
    directional = {b.GetIdx() for b in m.GetBonds() if b.GetBondDir() in
                   (Chem.BondDir.ENDUPRIGHT, Chem.BondDir.ENDDOWNRIGHT)}
    _sanitize(m)
    _check(centers == {a.GetIdx() for a in m.GetAtoms() if a.GetChiralTag()},
           'Stereochemistry changed during sanitization. Review the indicated centers.')
    defined = {i for b in m.GetBonds() if b.GetStereo() in
               (Chem.BondStereo.STEREOE, Chem.BondStereo.STEREOZ,
                Chem.BondStereo.STEREOCIS, Chem.BondStereo.STEREOTRANS)
               for i in (b.GetBeginAtomIdx(), b.GetEndAtomIdx())}
    _check(all(m.GetBondWithIdx(i).GetBeginAtomIdx() in defined or
               m.GetBondWithIdx(i).GetEndAtomIdx() in defined for i in directional),
           'Incomplete or inconsistent double-bond stereochemistry.')
    _check(not m.HasQuery() and not m.GetStereoGroups() and not Chem.GetMolSubstanceGroups(m),
           'This preview needs a single structure without queries, substance groups or enhanced stereo groups.')
    _check(all(a.GetChiralTag() in (Chem.ChiralType.CHI_UNSPECIFIED, Chem.ChiralType.CHI_TETRAHEDRAL_CW,
                                   Chem.ChiralType.CHI_TETRAHEDRAL_CCW) for a in m.GetAtoms())
           and all(b.GetBondType() in (Chem.BondType.SINGLE, Chem.BondType.DOUBLE,
                                       Chem.BondType.TRIPLE, Chem.BondType.AROMATIC)
                   and b.GetStereo() in
                   (Chem.BondStereo.STEREONONE, Chem.BondStereo.STEREOE, Chem.BondStereo.STEREOZ,
                    Chem.BondStereo.STEREOCIS, Chem.BondStereo.STEREOTRANS) for b in m.GetBonds()),
           'Unsupported bond or stereo type. Keep the original file.')
    _check(len(Chem.GetMolFrags(m)) == 1, 'Select one connected component at a time.')


def _drawing(m, source=None, highlight=()):
    m = Chem.Mol(m)
    w, h = (WIDTH, HEIGHT) if source is not None else (360, 200)
    for atom in m.GetAtoms():
        for prop in ('atomLabel', 'molFileAlias', 'atomNote', '_displayLabel', '_displayLabelW'):
            atom.ClearProp(prop)
        if source is not None:
            atom.SetProp('atomNote', str(atom.GetIdx()+1))
    for bond in m.GetBonds():
        bond.ClearProp('bondNote')
    rdDepictor.Compute2DCoords(m)
    drawer = rdMolDraw2D.MolDraw2DSVG(w, h)
    drawer.drawOptions().includeMetadata = False
    drawer.DrawMolecule(m, highlightAtoms=[], highlightBonds=list(highlight))
    if source is not None:
        for row in source:
            a, b = [drawer.GetDrawCoords(row[key]) for key in ('begin', 'end')]
            row['midpoint'] = [(a.x+b.x)/(2*w), (a.y+b.y)/(2*h)]
            _check(all(isfinite(v) and 0 <= v <= 1 for v in row['midpoint']), 'Invalid bond coordinates.')
    drawer.FinishDrawing()
    return drawer.GetDrawingText()


def _bonds(m):
    brics = {}
    for (a, b), (left, right) in BRICS.FindBRICSBonds(m):
        bond = m.GetBondBetweenAtoms(a, b)
        if bond.GetBeginAtomIdx() != a:
            left, right = right, left
        brics[bond.GetIdx()] = [left, right]
    rows = []
    for b in m.GetBonds():
        i = b.GetIdx()
        a1, a2 = b.GetBeginAtom(), b.GetEndAtom()
        reason = ''
        if b.IsInRing():
            reason = 'Ring bond'
        elif b.GetBondType() != Chem.BondType.SINGLE:
            reason = 'Only single bonds can be split'
        elif min(a1.GetAtomicNum(), a2.GetAtomicNum()) <= 1:
            reason = 'Select a bond between two heavy atoms'
        name = lambda a: f'{a.GetSymbol()}{a.GetIdx()+1}'
        rows.append(dict(index=i, begin=a1.GetIdx(), end=a2.GetIdx(), order=b.GetBondTypeAsDouble(),
                         description=f'{name(a1)}–{name(a2)} · {str(b.GetBondType()).lower()}',
                         eligible=not reason, reason=reason, brics=brics.get(i)))
    return rows


def _split(m, cuts):
    labels = [(i+1, i+1) for i in range(len(cuts))]
    split = Chem.FragmentOnBonds(m, cuts, dummyLabels=labels)
    # Distinct map numbers identify attachment pairs. BRICS environment IDs
    # are stored separately and must never be mistaken for matching pairs.
    for atom in split.GetAtoms():
        if not atom.GetAtomicNum():
            atom.SetAtomMapNum(atom.GetIsotope())
            atom.SetIsotope(0)
    mapping = []
    parts = Chem.GetMolFrags(split, asMols=True, fragsMolAtomMapping=mapping)
    _check(len(parts) == len(cuts)+1, 'These cuts did not create separate fragments.')
    return [(piece, [i for i in ids if i < m.GetNumAtoms()]) for piece, ids in zip(parts, mapping)]


def _parse(s):
    _check(isinstance(s, str) and 0 < len(s) <= 4096 and s.isascii() and
           s.isprintable() and ' ' not in s and '.' not in s,
           'Each slot needs one connected SMILES string up to 4,096 characters.')
    options = Chem.SmilesParserParams()
    options.parseName = options.allowCXSMILES = options.removeHs = options.sanitize = False
    part = Chem.MolFromSmiles(s, options)
    _check(part is not None and 1 <= part.GetNumAtoms() <= MAX_ATOMS+MAX_CUTS,
           'Invalid or oversized molecular fragment.')
    _sanitize_stereo(part)
    return part


def _labels(part):
    labels = []
    for atom in part.GetAtoms():
        if atom.GetAtomicNum():
            _check(not atom.GetAtomMapNum(), 'Only attachment atoms may have a map number.')
            continue
        label = atom.GetAtomMapNum()
        _check(label and atom.GetDegree() == 1 and atom.GetBonds()[0].GetBondType() == Chem.BondType.SINGLE
               and atom.GetNeighbors()[0].GetAtomicNum() > 1 and not atom.GetIsotope()
               and not atom.GetFormalCharge() and not atom.GetTotalNumHs() and not atom.GetNumRadicalElectrons(),
               'Each attachment needs a numbered [*:n] connected by one single bond to a heavy atom.')
        labels.append(label)
    return sorted(labels)


def _zip(parts, count):
    joined = Chem.Mol(parts[0])
    for piece in parts[1:]:
        joined = Chem.CombineMols(joined, piece)
    _check(joined.GetNumAtoms()-2*count <= MAX_ATOMS, 'Reassembled molecules may have up to 128 atoms.')
    pairs = {i+1: [] for i in range(count)}
    for a in joined.GetAtoms():
        a.SetIntProp(ATOM_ID, a.GetIdx())
        if not a.GetAtomicNum():
            pairs[a.GetAtomMapNum()].append(a.GetNeighbors()[0].GetIdx())
    _check(all(len(p) == 2 for p in pairs.values()), 'Each attachment needs exactly two matching labels.')
    params = Chem.MolzipParams()
    params.label = Chem.MolzipLabel.AtomMapNumber
    params.enforceValenceRules = True
    product = Chem.molzip(joined, params)
    _check(product is not None and all(a.GetAtomicNum() for a in product.GetAtoms()),
           'Molzip could not reconnect every label.')
    _sanitize_stereo(product)
    index = {a.GetIntProp(ATOM_ID): a.GetIdx() for a in product.GetAtoms()}
    cuts = []
    for i, j in pairs.values():
        bond = product.GetBondBetweenAtoms(index[i], index[j])
        _check(bond and bond.GetBondType() == Chem.BondType.SINGLE,
               'Reassembled attachment bond could not be verified.')
        cuts.append(bond.GetIdx())
    # Prove the result can be cut back into the requested pieces, including
    # stereo at attachment sites. Validation also covers substituted cores.
    recovered = sorted(Chem.MolToSmiles(p) for p, _ in _split(product, cuts))
    _check(recovered == sorted(Chem.MolToSmiles(p) for p in parts),
           'Cutting the reassembled structure changed its attachments or stereochemistry.')
    s = Chem.MolToSmiles(product)
    _check(Chem.MolToSmiles(_parse(s)) == s, 'The reassembled SMILES could not be verified.')
    return s, _drawing(product, highlight=cuts)


def _record(part, atoms, n, labels=(), original=None):
    smiles = Chem.MolToSmiles(part)
    return dict(id=f'F{n}', smiles=smiles, original=original or smiles, atoms=atoms,
                labels=list(labels), svg=_drawing(part), edited=bool(original and smiles != original))


def _assemble(m, req, result):
    cuts = result['cuts']
    originals = _split(m, cuts)
    submitted = req.get('pieces')
    if submitted is not None:
        _check(req.get('sourceKey') == result['sourceKey'], 'The source changed. Review its cuts again.')
        _check(isinstance(submitted, list) and len(submitted) == len(originals),
               'Keep one entry per fragment, including the core.')
    parts = []
    for i, (piece, atoms) in enumerate(originals):
        initial = Chem.MolToSmiles(piece)
        try:
            part = _parse(submitted[i] if submitted is not None else initial)
            labels = _labels(piece)
            _check(labels == _labels(part), 'Preserve the original attachment labels '+str(labels)+'.')
            if initial != Chem.MolToSmiles(part):
                _check(not any(a.GetChiralTag() for a in piece.GetAtoms()) and
                       not any(b.GetStereo() for b in piece.GetBonds()),
                       'This piece contains specified stereochemistry. Choose cuts that keep it intact.')
        except ValueError as exc:
            raise ValueError(f'F{i+1} · {exc}') from exc
        parts.append(part)
        result['pieces'].append(_record(part, atoms, i+1, labels, initial))
    changed = any(p['edited'] for p in result['pieces'])
    if changed:
        baseline, _ = _zip([_parse(row['original']) for row in result['pieces']], len(cuts))
        _check(baseline == result['smiles'], 'The original cuts do not preserve structure and stereochemistry.')
        result['warnings'].append('Edited pieces replace the listed source atoms. Review stereochemistry in the new 2D drawing.')
    smiles, svg = _zip(parts, len(cuts))
    identical = smiles == result['smiles']
    _check(changed or identical, 'Reassembly changed the original structure or stereochemistry.')
    result['joined'] = dict(smiles=smiles, svg=svg, identical=identical, verified=True)


def _recap(m, result):
    # Applying the first rule layer with explicit product limits avoids the
    # combinatorial expansion of an unrestricted recursive RECAP decomposition.
    rows = result['pieces']
    seen = set()
    atoms_left = 512
    result['warnings'].append('First-level RECAP rule products only. These alternatives can overlap or omit atoms. They cannot be reassembled as a set.')
    for rule, reaction in enumerate(Recap.reactions):
        products = reaction.RunReactants((m,), maxProducts=25)
        if len(products) > 24:
            result['limited'] = True
        for group in products[:24]:
            for part in group:
                if Chem.SanitizeMol(part, catchErrors=True):
                    result['skipped'] += 1
                    continue
                atoms = sorted(a.GetIntProp('react_atom_idx') for a in part.GetAtoms()
                               if a.GetAtomicNum() and a.HasProp('react_atom_idx'))
                key = (Chem.MolToSmiles(part), tuple(atoms))
                if key in seen:
                    continue
                seen.add(key)
                if len(rows) >= 24 or part.GetNumAtoms() > atoms_left:
                    result['limited'] = True
                    return
                atoms_left -= part.GetNumAtoms()
                row = _record(part, atoms, len(rows)+1)
                row['rule'] = rule+1
                rows.append(row)


def _handle(req):
    _check(isinstance(req, dict), 'Provide a fragment review request.')
    text, method, cuts = req.get('text'), req.get('method', 'manual'), req.get('cuts', [])
    _check(method in ('manual', 'brics', 'recap'), 'Select manual cuts, BRICS or RECAP.')
    m = _read(text, defer=True)
    _check(m.GetNumAtoms() <= MAX_ATOMS, 'Review one molecule up to 128 atoms.')
    _sanitize_stereo(m)
    _check(all(a.GetAtomicNum() and not a.GetAtomMapNum() for a in m.GetAtoms()),
           'Choose a source with no atom maps or open attachments. Map numbers identify the cuts.')
    warnings = []
    if m.GetNumConformers() and m.GetConformer().Is3D():
        warnings.append('Fragment previews use a new 2D drawing. The original 3D coordinates stay in the source.')
    m.RemoveAllConformers()
    rows = _bonds(m)
    _check(isinstance(cuts, list) and len(cuts) <= MAX_CUTS and
           all(type(i) is int and 0 <= i < len(rows) for i in cuts) and len(cuts) == len(set(cuts)),
           'Select up to 12 distinct bonds in the source drawing.')
    _check(method != 'recap' or not cuts, 'RECAP generates its own read-only fragment list.')
    if method == 'brics':
        eligible = [b['index'] for b in rows if b['brics'] and b['eligible']]
        _check(all(i in eligible for i in cuts), 'Use only eligible BRICS bonds with this method.')
        _check(cuts or len(eligible) <= MAX_CUTS,
               'More than 12 BRICS sites. Choose a smaller set of cuts in manual mode.')
        cuts = cuts or eligible
        if any(b['brics'] and not b['eligible'] for b in rows):
            warnings.append('Skipped BRICS sites that would break multiple bonds.')
        if not cuts:
            warnings.append('No eligible BRICS bonds. Try manual cuts.')
    for i in cuts:
        _check(rows[i]['eligible'], rows[i]['description']+' · '+rows[i]['reason']+'.')
    _check(cuts or req.get('pieces') is None, 'Choose the original cuts before editing fragments.')
    result = dict(rdkit=rdBase.rdkitVersion, method=method, sourceKey=sha256(text.encode('utf8')).hexdigest(),
                  smiles=Chem.MolToSmiles(m), width=WIDTH, height=HEIGHT, svg=_drawing(m, rows, cuts),
                  bonds=rows, cuts=cuts, pieces=[], joined=None, warnings=warnings, limited=False, skipped=0)
    if method == 'recap':
        _recap(m, result)
        if result['limited']:
            warnings.append('RECAP preview truncated at 24 products per rule, 24 unique entries or 512 displayed atoms.')
        if result['skipped']:
            warnings.append(f"{result['skipped']} invalid RECAP fragments were skipped.")
        if not result['pieces']:
            warnings.append('No RECAP fragments for this structure.')
    elif cuts:
        _assemble(m, req, result)
    return result


def handle(req):
    try:
        with rdBase.BlockLogs():
            return _handle(req)
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError('Could not verify this fragment preview. '+str(exc)[:240]) from exc
