"""Small, local R-group tables. Only compare observed records after a graph round trip."""
from hashlib import sha256
from itertools import combinations

from rdkit import Chem, rdBase
from rdkit.Chem import rdRGroupDecomposition as rg

import studio_series as series


ORIGIN = '_studioRGroupSourceAtom'
MAX_MATCHES = 128
MAX_SITES = 16


def _require(condition, reason):
    if not condition:
        raise ValueError(reason)


def _core(text):
    _require(isinstance(text, str) and 0 < len(text.strip()) <= 1024,
             'Enter a core SMILES of up to 1,024 characters.')
    options = Chem.SmilesParserParams()
    options.parseName = options.allowCXSMILES = False
    mol = Chem.MolFromSmiles(text.strip(), options)
    _require(mol is not None and 1 <= mol.GetNumAtoms() <= 48 and len(Chem.GetMolFrags(mol)) == 1,
             'Use a single connected core SMILES of up to 48 atoms.')
    labels = []
    for atom in mol.GetAtoms():
        n = atom.GetAtomMapNum()
        if atom.GetAtomicNum() == 0:
            _require(atom.GetDegree() == 1 and 1 <= n <= 99 and not atom.GetIsotope()
                     and not atom.GetFormalCharge() and not atom.GetNumExplicitHs()
                     and atom.GetNeighbors()[0].GetAtomicNum(),
                     'Use terminal [*:1] through [*:99] labels on the core.')
            labels.append(n)
        else:
            _require(not n, 'Use atom maps only on terminal [*:n] sites.')
    _require(len(set(labels)) == len(labels) <= MAX_SITES, 'Use at most 16 unique labels per core.')
    _require(mol.GetNumHeavyAtoms() >= 1, 'The core needs at least one heavy atom.')
    return mol, bool(labels)


def _decomposer(mol, labelled):
    p = rg.RGroupDecompositionParameters()
    p.labels = rg.RGroupLabels.AtomMapLabels
    p.rgroupLabelling = rg.RGroupLabelling.AtomMap
    p.onlyMatchAtRGroups = labelled
    p.allowMultipleRGroupsOnUnlabelled = True
    # Keep user-defined sites even if every record has a hydrogen at that site.
    p.removeAllHydrogenRGroups = p.removeAllHydrogenRGroupsAndLabels = False
    p.substructMatchParams.useChirality = True
    p.substructMatchParams.maxMatches = MAX_MATCHES + 1
    p.substructMatchParams.numThreads = 1
    p.matchingStrategy = rg.RGroupMatching.GreedyChunks
    p.chunkSize = 2
    p.timeout = 3.0
    return rg.RGroupDecomposition(mol, p)


def _identity(mol):
    mol = Chem.RemoveHs(mol)
    Chem.AssignStereochemistry(mol, cleanIt=True, force=True)
    return Chem.MolToSmiles(mol, isomericSmiles=True)


def _original(text):
    mol = series._mol(text)
    _require(mol.GetNumAtoms() <= 128, 'Use at most 128 atoms per molecule for R-group review.')
    _require(len(Chem.GetMolFrags(mol)) == 1, 'Choose one connected molecule before comparing groups.')
    _require(not mol.GetStereoGroups() and not Chem.GetMolSubstanceGroups(mol),
             'Enhanced stereo or substance groups need separate review.')
    _require(not mol.HasQuery() and all(a.GetAtomicNum() and not a.GetAtomMapNum() for a in mol.GetAtoms()),
             'Use fully specified molecules without attachment sites or atom maps.')
    for a in mol.GetAtoms():
        a.SetIntProp(ORIGIN, a.GetIdx())
    # Preserve input indices for drawings while choosing a repeatable order for equivalent atoms.
    norm = Chem.RemoveHs(mol)
    ranks = Chem.CanonicalRankAtoms(norm)
    work = Chem.RenumberAtoms(norm, sorted(range(len(ranks)), key=ranks.__getitem__))
    return mol, work


def _rebuild(core, groups):
    # Reparse exactly what the table exports. Zipping the in-memory fragments
    # alone would miss stereo or attachment information lost on serialization.
    params = Chem.SmilesParserParams()
    params.removeHs = False
    parts = {k: Chem.MolFromSmiles(v, params) for k, v in dict(Core=core, **groups).items()}
    _require(all(parts.values()), 'The exported pieces could not be reloaded.')
    result = Chem.molzip(parts)
    _require(result is not None and all(a.GetAtomicNum() for a in result.GetAtoms()),
             'The rebuilt molecule still has open attachments.')
    Chem.SanitizeMol(result)
    return _identity(result)


def _verify(row, parts, original):
    sites = sorted((k for k in parts if k != 'Core'), key=lambda k: int(k[1:]))
    if len(sites) > MAX_SITES:
        row.update(status='unverified', reason='More than 16 sites. Try a more specific core.')
        return
    try:
        row['core'] = Chem.MolToSmiles(parts['Core'])
        # Match the exact labeled core SMILES order so equivalent ring
        # positions have a common orientation in the two source drawings.
        order = parts['Core'].GetPropsAsDict(includePrivate=True, includeComputed=True).get('_smilesAtomOutputOrder', [])
        row['coreAtoms'] = [atom.GetIntProp(ORIGIN) for atom in (parts['Core'].GetAtomWithIdx(n) for n in order)
                            if atom.GetAtomicNum() > 1 and atom.HasProp(ORIGIN)]
        row['groups'] = {k: Chem.MolToSmiles(parts[k]) for k in sites}
        row['groupAtoms'] = {
            k: sorted({atom.GetIntProp(ORIGIN) for atom in parts[k].GetAtoms()
                       if atom.GetAtomicNum() > 1 and atom.HasProp(ORIGIN)}) for k in sites}
        indices = [a.GetIntProp(ORIGIN) for part in parts.values() for a in part.GetAtoms()
                   if a.GetAtomicNum() > 1 and a.HasProp(ORIGIN)]
        if set(indices) != {a.GetIdx() for a in original.GetAtoms() if a.GetAtomicNum() > 1}:
            row.update(status='unverified', reason='Could not map every heavy atom to the source.')
            return
        rebuilt = _rebuild(row['core'], row['groups'])
    except (ValueError, RuntimeError, KeyError, TypeError):
        row.update(status='unverified', reason='The labeled pieces could not be joined and sanitized.')
        return
    if rebuilt != row['smiles']:
        row.update(status='unverified', reason='Rebuilding changed the graph or stereochemistry.')
        return
    row.update(status='matched', reason='', verified=True, rebuilt=rebuilt)


def _assign(core_index, core, rows, molecules):
    decomp = _decomposer(*core)
    pending = []
    for i in sorted(molecules, key=lambda k: (rows[k]['smiles'], k)):
        row = rows[i]
        work = molecules[i][1]
        mappings = []
        if decomp.GetMatchingCoreIdx(work, mappings) < 0:
            continue
        row['coreMatches'].append(core_index)
        if row['coreIndex'] >= 0:
            continue
        row.update(coreIndex=core_index, mappingCount=len(mappings))
        if len(mappings) > MAX_MATCHES:
            row.update(status='unverified', reason='More than 128 possible placements. Narrow the core.')
            continue
        pos = decomp.Add(work)
        if pos < 0:
            row.update(status='unverified', reason='No supported attachment assignment for this core.')
            continue
        _require(pos == len(pending), 'Unexpected R-group source order. Try a smaller comparison.')
        pending.append(i)
    if not pending:
        return
    _require(decomp.Process(), 'Unable to align these side groups. Use a more specific core.')
    split = decomp.GetRGroupsAsRows()
    _require(len(split) == len(pending), 'Missing R-group rows. Try a smaller comparison.')
    for i, parts in zip(pending, split):
        _verify(rows[i], parts, molecules[i][0])


def _pairs(rows):
    for a, b in combinations((r for r in rows if r['verified']), 2):
        if (a['coreIndex'] != b['coreIndex'] or a['core'] != b['core']
                or a['smiles'] == b['smiles'] or a['groups'].keys() != b['groups'].keys()):
            continue
        changes = [k for k, text in a['groups'].items() if b['groups'][k] != text]
        if len(changes) == 1:
            label = changes[0]
            yield dict(left=a['index'], right=b['index'], leftId=a['id'], rightId=b['id'],
                       label=label, leftAtoms=a['groupAtoms'][label], rightAtoms=b['groupAtoms'][label])


def _pictures(pair, rows, molecules, warnings):
    i, j = pair['left'], pair['right']
    a, b = molecules[i][0], molecules[j][0]
    left = series._draw(a, pair['leftAtoms'])
    first, second = rows[i]['coreAtoms'], rows[j]['coreAtoms']
    if len(first) == len(second) and len(first) >= 2:
        reference = Chem.Mol(a)
        reference.RemoveAllConformers()
        series.rdDepictor.Compute2DCoords(reference)
        try:
            return left, series._draw(b, pair['rightAtoms'], reference, list(zip(first, second)), True)
        except ValueError:
            pass
    warnings.append('The pair is drawn with independent orientations.')
    return left, series._draw(b, pair['rightAtoms'])


def handle(req):
    _require(isinstance(req, dict), 'Use a core list and a set of observed molecules.')
    records = req.get('records')
    cores = req.get('cores')
    _require(isinstance(cores, list) and 1 <= len(cores) <= 4, 'Use 1–4 core SMILES.')
    _require(isinstance(records, list) and 1 <= len(records) <= 32 and all(isinstance(r, dict) for r in records),
             'Choose 1–32 records for local R-group review.')
    _require(sum(len(r['text'].encode('utf8')) for r in records if isinstance(r.get('text'), str)) <= 2097152,
             'Use up to 2 MiB of molecular records.')
    series._load()
    rows, molecules = [], {}
    warnings = ['The first matching core wins. Explicit labels restrict attachment sites. Compare labels within one core only.',
                'Pairs differ at one labeled group. Highlights show its original heavy atoms. A hydrogen has no heavy atom to highlight.']
    with rdBase.BlockLogs():
        queries = [_core(s) for s in cores]
        for i, record in enumerate(records):
            ident = record.get('id', str(i+1))
            name, source = record.get('name') or str(ident), record.get('source') or ''
            _require(type(ident) in (int, str) and len(str(ident)) <= 512
                     and isinstance(name, str) and len(name) <= 1024
                     and isinstance(source, str) and len(source) <= 2048, 'Check record IDs, names and sources.')
            text = record.get('text', '')
            row = dict(index=i, id=ident, name=name, source=source, coreIndex=-1, coreMatches=[], core='',
                       mappingCount=0, coreAtoms=[], groups={}, groupAtoms={}, verified=False, rebuilt='', smiles='',
                       sourceDigest=sha256(text.encode('utf8')).hexdigest() if isinstance(text, str) else '',
                       status='unmatched', reason='No core matched with these sites and stereochemistry.')
            rows.append(row)
            try:
                mol, work = _original(text)
                row['smiles'] = _identity(mol)
                molecules[i] = (mol, work)
            except (RuntimeError, TypeError, ValueError, KeyError, IndexError, AttributeError) as error:
                reason = str(error) if isinstance(error, ValueError) else ''
                row.update(status='invalid', reason=reason[:256] or 'Could not read the source molecule.')
        _require(sum(m.GetNumAtoms() for m, _ in molecules.values()) <= 2048, 'Use at most 2,048 atoms total.')
        for i, core in enumerate(queries):
            try:
                _assign(i, core, rows, molecules)
            except RuntimeError as error:
                raise ValueError(f'Core {i+1} could not be resolved within the local preview. Try fewer molecules or more specific sites.') from error
    if any(row['mappingCount'] > 1 for row in rows):
        warnings.append('Some cores have multiple placements. RDKit aligned equivalent sites with a bounded greedy search. Check the assignments before interpreting a pair.')
    if any(row['status'] == 'unverified' for row in rows):
        warnings.append('Unverified rows are excluded from pairs and rebuilding.')
    labels = sorted({k for row in rows for k in row['groups']}, key=lambda k: int(k[1:]))
    pairs = list(_pairs(rows))
    left = right = ''
    selected = req.get('selectedPair', 0)
    _require(type(selected) is int and (0 <= selected < len(pairs) if pairs else selected in (0, -1)),
             'Choose an available matched pair.')
    if pairs:
        left, right = _pictures(pairs[selected], rows, molecules, warnings)
    return dict(rdkit=rdBase.rdkitVersion, cores=cores, labels=labels, rows=rows, pairs=pairs,
                selectedPair=selected if pairs else -1, leftSvg=left, rightSvg=right, warnings=warnings)
