"""Small local variation tables. One finite annotation or one catalog step per record."""
from hashlib import sha256
import re


VERSION = 'variations-1'
MODES = ['Positional variation', 'Link nodes', 'Repeating units', 'Heterocycles', 'Deprotection']
MAX_ATOMS, MAX_ROWS, MAX_BYTES = 128, 1000, 1048576
ELEMENTS = {1, 5, 6, 7, 8, 9, 14, 15, 16, 17, 35, 53}


def examples():
    texts = ['Oc1ccccc1.*F |m:7:2.3.4|', 'OCCO |LN:1:1.3|', 'OCCO |Sg:n:1,2:1-3:ht|',
             'n1ccccc1', 'CC(=O)OCC']
    return {mode: dict(text=text, rule='Ac · alcohol · acetyl' if mode == MODES[4] else '')
            for mode, text in zip(MODES, texts)}


def _catalog():
    from rdkit.Chem import rdDeprotect
    return {f'{entry.abbreviation} · {entry.deprotection_class} · {entry.full_name.replace("_", " ")}': entry
            for entry in rdDeprotect.GetDeprotections() if entry.isValid()}


def rules():
    return sorted(_catalog())


def _check(condition, message):
    if not condition:
        raise ValueError(message)


def _read(text, mode):
    from rdkit import Chem
    _check(isinstance(text, str) and text.strip() and '\0' not in text and len(text.encode('utf8')) <= MAX_BYTES,
           'Supply a single molecule up to 1 MiB.')
    raw = text.lstrip('\ufeff').replace('\r\n', '\n').replace('\r', '\n')
    if 'M  END' in raw:
        _check(raw.count('M  END') == 1 and raw.rstrip().endswith('M  END'), 'Use one MOL block without SDF metadata.')
        lines = raw.splitlines()
        # The enclosing task can strip an empty title line before transport.
        for n, line in enumerate(lines[:3]):
            if line.rstrip().endswith(('V2000', 'V3000')):
                lines[:0] = ['']*(3-n)
                if n == 0:
                    lines[3] = lines[3].rjust(39)
                break
        m = Chem.MolFromMolBlock('\n'.join(lines)+'\n', sanitize=False, removeHs=False, strictParsing=True)
    else:
        raw = raw.strip()
        _check(len(raw) <= 8192 and '\n' not in raw, 'Use one line of SMILES or CXSMILES up to 8,192 characters.')
        opts = Chem.SmilesParserParams()
        opts.parseName = opts.sanitize = opts.removeHs = False
        opts.strictCXSMILES = True
        m = Chem.MolFromSmiles(raw, opts)
    _check(m is not None and 1 <= m.GetNumAtoms() <= MAX_ATOMS and m.GetNumBonds() <= 256,
           'Use a single source of up to 128 atoms and 256 bonds.')
    _check(not m.GetStereoGroups() and all(not a.GetAtomMapNum() and not a.GetIsotope()
           and not a.GetChiralTag() for a in m.GetAtoms()) and
           all(not b.HasQuery() and not b.GetStereo() and not b.GetBondDir() for b in m.GetBonds()),
           'This variation preview needs unmapped structures without isotope labels or specified stereochemistry.')
    _check(not Chem.SanitizeMol(m, catchErrors=True), 'Check the source valence and aromaticity.')
    _check(any(a.GetAtomicNum() == 6 for a in m.GetAtoms()) and all(
        (a.GetAtomicNum() in ELEMENTS and not a.HasQuery() and not a.GetNumRadicalElectrons())
        or (mode == MODES[0] and not a.GetAtomicNum() and a.GetDegree() == 1)
        for a in m.GetAtoms()), 'Use a small organic molecule without query atoms, radicals or metal centers.')
    position = [b for b in m.GetBonds() if b.HasProp('_MolFileBondEndPts') or b.HasProp('_MolFileBondAttach')]
    link = m.HasProp('_molLinkNodes')
    units = Chem.GetMolSubstanceGroups(m)
    _check((len(position), int(link), len(units)) == tuple(int(mode == key) for key in MODES[:3]),
           'Use exactly one annotation of the selected type. Ring and deprotection modes require a plain molecule.')
    _check(len(Chem.GetMolFrags(m)) == (2 if position else 1),
           'Use a connected structure. Positional variation requires one separate attached fragment.')
    m.RemoveAllConformers()
    return m


def _positions(m):
    from rdkit import Chem
    dummy = [a.GetIdx() for a in m.GetAtoms() if not a.GetAtomicNum()]
    _check(len(dummy) == 1, 'A positional attachment needs one terminal dummy atom.')
    bond = m.GetAtomWithIdx(dummy[0]).GetBonds()[0]
    _check(bond.HasProp('_MolFileBondEndPts') and bond.HasProp('_MolFileBondAttach')
           and bond.GetProp('_MolFileBondAttach') == 'ANY' and bond.GetBondType() == Chem.BondType.SINGLE,
           'Use an ATTACH=ANY single bond on the positional fragment.')
    spec = bond.GetProp('_MolFileBondEndPts')
    _check(re.fullmatch(r'\([0-9 ]{1,600}\)', spec), 'Invalid positional endpoint list.')
    n, *targets = map(int, spec[1:-1].split())
    main = next(part for part in Chem.GetMolFrags(m) if dummy[0] not in part)
    _check(1 <= n == len(targets) == len(set(targets)) and {t-1 for t in targets}.issubset(main),
           'Use distinct positional endpoints in the parent molecule.')
    return [dict(targetAtom=t, expectedAtoms=m.GetNumAtoms()-1) for t in targets]


def _links(m):
    from rdkit import Chem
    spec = m.GetProp('_molLinkNodes').strip()
    _check(re.fullmatch(r'[0-9]{1,3}(?: +[0-9]{1,3}){6}', spec), 'Use one two-ended link node with a finite range.')
    lo, hi, count, at, left, other, right = map(int, spec.split())
    _check(1 <= lo <= hi and m.GetNumAtoms()+hi-1 <= MAX_ATOMS,
           'Choose a positive link range with no more than 128 output atoms.')
    _check(count == 2 and at == other and len({at, left, right}) == 3 and
           1 <= min(at, left, right) <= max(at, left, right) <= m.GetNumAtoms(), 'Invalid link node endpoints.')
    center = m.GetAtomWithIdx(at-1)
    _check({a.GetIdx()+1 for a in center.GetNeighbors()} == {left, right} and
           all(not b.IsInRing() and b.GetBondType() == Chem.BondType.SINGLE for b in center.GetBonds()),
           'Use a linear link atom between two single bonds outside a ring.')
    return [dict(linkAtom=at, copies=i, expectedAtoms=m.GetNumAtoms()+i-1) for i in range(lo, hi+1)]


def _repeats(m):
    from rdkit import Chem
    group = Chem.GetMolSubstanceGroups(m)[0]
    _check(group.GetProp('TYPE') == 'SRU' and group.HasProp('CONNECT') and group.GetProp('CONNECT') == 'HT'
           and group.HasProp('LABEL'), 'Use one head-to-tail repeating unit with a numeric range.')
    label = group.GetProp('LABEL')
    _check(re.fullmatch(r'[0-9]{1,3}-[0-9]{1,3}', label), 'Give a finite repeat range such as 1-3.')
    lo, hi = map(int, label.split('-'))
    atoms = set(group.GetAtoms())
    _check(atoms and 1 <= lo <= hi and m.GetNumAtoms()+(hi-1)*len(atoms) <= MAX_ATOMS,
           'Choose a positive repeat range with no more than 128 output atoms.')
    crossing = [b for b in m.GetBonds() if (b.GetBeginAtomIdx() in atoms) != (b.GetEndAtomIdx() in atoms)]
    _check(len(crossing) == 2 and {b.GetIdx() for b in crossing} == set(group.GetBonds()) and
           all(not b.IsInRing() and b.GetBondType() == Chem.BondType.SINGLE for b in crossing),
           'Use two single bonds at the ends of one linear repeat.')
    reach = {next(iter(atoms))}
    while True:
        neighbors = {b.GetIdx() for i in reach for b in m.GetAtomWithIdx(i).GetNeighbors()}
        more = (neighbors & atoms) - reach
        if not more:
            break
        reach |= more
    _check(reach == atoms, 'Select a connected set of repeat atoms.')
    return [dict(copies=i, expectedAtoms=m.GetNumAtoms()+(i-1)*len(atoms)) for i in range(lo, hi+1)]


def _native(m, mode, limit):
    from rdkit.Chem import rdMolEnumerator as enum
    i = MODES.index(mode)
    op = ['PositionVariation', 'LinkNode', 'RepeatUnit'][i]
    steps = [_positions, _links, _repeats][i](m)
    params = enum.MolEnumeratorParams()
    params.SetEnumerationOperator(getattr(enum.EnumeratorType, op))
    params.maxToEnumerate = min(limit, len(steps))
    params.doRandom = params.sanitize = False
    bundle = enum.Enumerate(m, params)
    _check(len(bundle) == params.maxToEnumerate, 'RDKit returned a different number of variants. Check the annotation.')
    return [(item, dict(rule=op, **step), '') for item, step in zip(bundle, steps)], len(steps)


def _rules(mode, rule):
    from rdkit.Chem import rdChemReactions, EnumerateHeterocycles
    if mode == MODES[3]:
        return [(f'Heterocycle {i+1}', rx) for i, rx in enumerate(EnumerateHeterocycles.GetHeterocycleReactions())]
    catalog = _catalog()
    _check(rule in catalog, 'Select a built-in deprotection rule.')
    return [(rule, rdChemReactions.ReactionFromSmarts(catalog[rule].reaction_smarts))]


def _one_step(m, mode, rule, limit):
    """Expand a single layer of trusted catalog rules. No recursive enumeration."""
    from rdkit import Chem
    rows = []
    for name, rx in _rules(mode, rule):
        _check(rx and rx.GetNumReactantTemplates() == rx.GetNumProductTemplates() == 1,
               'Only single-input, single-output catalog entries are supported.')
        room = limit - len(rows)
        # Count at most one match past the remaining capacity. This step
        # inspects sites only. No extra product is generated.
        opt = Chem.SubstructMatchParameters()
        opt.numThreads, opt.maxMatches, opt.uniquify = 1, room+1, False
        opt.useChirality = rx.GetSubstructParams().useChirality
        matches = m.GetSubstructMatches(rx.GetReactantTemplate(0), opt)
        if not matches:
            continue
        if not room:
            return rows, None
        n = min(room, len(matches))
        try:
            results = rx.RunReactants((m,), maxProducts=n)
        except (RuntimeError, ValueError):
            results = ()
        _check(len(results) <= n, 'Catalog operation exceeded its permitted size.')
        for i in range(n):
            meta = dict(rule=name, match=i+1)
            if i >= len(results) or len(results[i]) != 1:
                rows.append((None, meta, 'This catalog match did not produce a single structure.'))
            else:
                item = results[i][0]
                meta['mappedAtoms'] = sorted({a.GetIntProp('react_atom_idx')+1 for a in item.GetAtoms()
                                             if a.HasProp('react_atom_idx') and a.HasProp('old_mapno')})
                rows.append((item, meta, ''))
        if len(matches) > room:
            return rows, None
    return rows, len(rows)


def _smiles(mol, expected):
    from rdkit import Chem
    from studio_fragments import _parse, _sanitize_stereo
    _check(mol and 1 <= mol.GetNumAtoms() <= MAX_ATOMS and (expected is None or mol.GetNumAtoms() == expected),
           'Unexpected atom count for this variant.')
    _sanitize_stereo(mol)
    _check(all(a.GetAtomicNum() in ELEMENTS and not a.GetAtomMapNum() and not a.GetNumRadicalElectrons()
               for a in mol.GetAtoms()), 'Unresolved attachment, map or radical in the result.')
    text = Chem.MolToSmiles(mol)
    _check(Chem.MolToSmiles(_parse(text)) == text, 'The resulting graph did not survive a SMILES round trip.')
    return text


def build(mode, text, limit, rule=''):
    """Return a capped, ordered attempt table. Part atom numbers start at one."""
    from rdkit import rdBase
    _check(mode in MODES, 'Choose a variation mode.')
    _check(type(limit) is int and 1 <= limit <= MAX_ROWS, 'Set the limit to an integer from 1 to 1,000.')
    _check(isinstance(rule, str) and (not rule or mode == MODES[4]), 'Specify a rule only for deprotection.')
    warnings = ['These are structural variants only. No synthetic feasibility, yield or activity is implied.',
                'Input atom numbers start at 1. Symmetric matches can produce duplicate structures.']
    rows = []
    with rdBase.BlockLogs():
        try:
            mol = _read(text, mode)
            if mode in MODES[:3]:
                attempts, total = _native(mol, mode, limit)
            else:
                warnings.append('One catalog step on the source only. Variants are never fed back into the rules.')
                attempts, total = _one_step(mol, mode, rule, limit)
        except (RuntimeError, OverflowError, IndexError, KeyError) as error:
            raise ValueError('Could not verify this variation record. Check annotations, labels and bounds.') from error
        digest = sha256(text.encode('utf8')).hexdigest()
        for i, (out, meta, error) in enumerate(attempts, 1):
            smiles = ''
            if not error:
                try:
                    smiles = _smiles(out, meta.get('expectedAtoms'))
                except (ValueError, RuntimeError, IndexError, KeyError, OverflowError) as exc:
                    error = str(exc)[:240] or 'Could not verify the resulting structure.'
            parts = dict(mode=mode, step=i, sourceDigest=digest, rdkit=rdBase.rdkitVersion, **meta)
            rows.append(dict(id=f'V{i:05d}', parts=parts, smiles=smiles, error=error))
    limited = total is None or total > len(rows)
    if limited:
        warnings.append('The attempt limit stopped enumeration. More variants remain.')
    if not rows:
        warnings.append('No catalog rule matched the supplied molecule.')
    return dict(rows=rows, total=total, limited=limited, warnings=warnings)
