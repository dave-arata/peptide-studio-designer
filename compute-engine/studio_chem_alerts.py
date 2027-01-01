"""Read-only review of one molecule, using the installed RDKit catalogs."""
from hashlib import sha256
from itertools import islice
from rdkit import Chem, rdBase
from rdkit.Chem import rdDepictor
from rdkit.Chem.Draw import rdMolDraw2D
import studio_series


CATALOGS = ('Functional groups', 'PAINS', 'Brenk', 'NIH', 'ZINC', 'ChEMBL')
MAX_ROWS, MAX_MATCHES = 128, 32
VERSION = 'RDKit ' + rdBase.rdkitVersion


def _require(value, message):
    if not value:
        raise ValueError(message)


def _read(req):
    _require(isinstance(req, dict), 'Supply a molecule record.')
    text = req.get('text')
    _require(isinstance(text, str) and text.strip() and '\0' not in text and
             len(text.encode('utf8')) <= 2097152, 'Provide one molecule up to 2 MiB.')
    # The SMILES parser may silently stop at a newline even when names are disabled.
    if 'M  END' not in text and not text.lstrip().startswith('{'):
        _require(len(text.strip().splitlines()) == 1, 'Choose one molecule record at a time.')
    rules = req.get('catalogs', list(CATALOGS))
    _require(isinstance(rules, list) and len(rules) <= len(CATALOGS) and
             all(name in CATALOGS for name in rules) and len(set(rules)) == len(rules),
             'Choose distinct supported catalogs.')
    custom = req.get('smarts', '')
    _require(isinstance(custom, str) and len(custom) <= 1024, 'Limit custom SMARTS to 1,024 characters.')
    custom = custom.strip()
    _require(custom or rules, 'Select at least one catalog or supply a custom SMARTS pattern.')
    overrides = req.get('overrides', {})
    _require(isinstance(overrides, dict) and len(overrides) <= MAX_ROWS and
             all(isinstance(k, str) and isinstance(v, str) and v.strip() and len(v) <= 256 and '\0' not in v
                 for k, v in overrides.items()), 'Each override needs a note of 1–256 characters.')
    query = None
    if custom:
        parser = Chem.SmartsParserParams()
        parser.parseName = parser.allowCXSMILES = False
        _require(custom.isascii() and custom.isprintable() and ' ' not in custom,
                 'Use one SMARTS expression without spaces or labels.')
        query = Chem.MolFromSmarts(custom, parser)
        _require(query is not None and 0 < query.GetNumAtoms() <= 64,
                 'Check the SMARTS syntax and use up to 64 query atoms.')
    studio_series._load()
    mol = studio_series._mol(text)
    _require(not mol.HasQuery() and all(a.GetAtomicNum() for a in mol.GetAtoms()),
             'Resolve query atoms and open attachment sites before checking alerts.')
    return text, mol, rules, custom, query, overrides


def _drawing(mol, atoms):
    copy = Chem.Mol(mol)
    rdDepictor.Compute2DCoords(copy)
    drawer = rdMolDraw2D.MolDraw2DSVG(600, 320)
    drawer.drawOptions().includeMetadata = False
    drawer.DrawMolecule(copy, highlightAtoms=atoms)
    drawer.FinishDrawing()
    return drawer.GetDrawingText()


def handle(req):
    with rdBase.BlockLogs():
        text, mol, rules, custom, query, overrides = _read(req)
    source_key = sha256(text.encode('utf8')).hexdigest()
    rows, catalogs = [], []
    warnings = ['A flag is a prompt for review. Neither a match nor its absence establishes toxicity, clinical safety or efficacy.',
                'Matches use the supplied molecular form. Protonation, tautomer choice and explicit hydrogens can change them.']
    limited = False

    def record(catalog, name, rule, matches, source, scope='', smarts=''):
        nonlocal limited
        if len(rows) >= MAX_ROWS:
            limited = True
            return
        groups = [list(g) for g in islice(matches, MAX_MATCHES+1) if g]
        truncated = len(groups) > MAX_MATCHES
        groups = groups[:MAX_MATCHES]
        atoms = sorted({idx for group in groups for idx in group})
        _require(all(0 <= idx < mol.GetNumAtoms() for idx in atoms), 'A rule returned invalid atom indices.')
        limited |= truncated
        uid = sha256('\0'.join((source_key, VERSION, catalog, rule, name)).encode('utf8')).hexdigest()[:24]
        rows.append(dict(id=uid, catalog=catalog, name=name, source=source, version=VERSION, scope=scope,
                         smarts=smarts, atoms=atoms, matches=groups, limited=truncated,
                         override=overrides.get(uid, '').strip()))

    if query is not None:
        matches = mol.GetSubstructMatches(query, useChirality=True, maxMatches=MAX_MATCHES+1)
        if matches:
            record('Custom', 'Custom SMARTS', custom, matches, 'User-supplied SMARTS', 'Stereo constraints enabled', custom)
        catalogs.append(dict(name='Custom', source='User-supplied SMARTS', version=VERSION, count=1, available=True))

    for name in rules:
        functional = name == 'Functional groups'
        source = 'RDKit functional group hierarchy' if functional else 'RDKit FilterCatalog · '+name
        entry = dict(name=name, available=False, count=0, source=source, version=VERSION)
        catalogs.append(entry)
        try:
            from rdkit.Chem import FilterCatalog as fc
            if functional:
                groups = fc.GetFlattenedFunctionalGroupHierarchy()
                entry.update(count=len(groups), available=bool(groups))
                for label, pattern in sorted(groups.items()):
                    matches = mol.GetSubstructMatches(pattern, maxMatches=MAX_MATCHES+1)
                    if matches:
                        smarts = Chem.MolToSmarts(pattern)
                        record(name, label, smarts, matches, source, 'Functional group. Parent and child definitions may overlap.', smarts)
            else:
                params = fc.FilterCatalogParams()
                params.AddCatalog(getattr(params.FilterCatalogs, name.upper()))
                catalog = fc.FilterCatalog(params)
                entry.update(count=catalog.GetNumEntries(), available=bool(catalog.GetNumEntries()))
                for i in range(catalog.GetNumEntries()):
                    hit = catalog.GetEntryWithIdx(i)
                    if not hit.HasFilterMatch(mol):
                        continue
                    props = {k: hit.GetProp(k) for k in hit.GetPropList()}
                    ref = ' · '.join(x for x in [props.get('FilterSet', name), props.get('Reference')] if x)
                    matches = ([int(pair[1]) for pair in item.atomPairs] for item in hit.GetFilterMatches(mol))
                    record(name, hit.GetDescription(), str(i), matches, ref, props.get('Scope', ''))
        except (AttributeError, ImportError, RuntimeError, OSError):
            entry['available'] = False
        if not entry['available']:
            warnings.append(name+' unavailable or incomplete in this RDKit build. Do not treat it as a negative result.')
            limited = True
    if limited:
        warnings.append('Incomplete review. The display retains up to 128 rules and 32 matches per rule. Check catalog availability.')
    if any(not r['atoms'] for r in rows):
        warnings.append('Some rules do not identify individual atoms. Their drawings are unmarked.')
    index = {r['id']: r for r in rows}
    _require(index.keys() >= overrides.keys(), 'An override refers to a different source or rule set. Review the current results.')
    selected = req.get('selected', '')
    _require(isinstance(selected, str) and (not selected or selected in index), 'Select a rule from the current review.')
    selected = selected or next(iter(index), '')
    return dict(rdkit=rdBase.rdkitVersion, smiles=Chem.MolToSmiles(mol), atoms=mol.GetNumAtoms(),
                sourceDigest=source_key, rows=rows, selected=selected, catalogs=catalogs, warnings=warnings,
                svg=_drawing(mol, index[selected]['atoms'] if selected else []), limited=limited)
