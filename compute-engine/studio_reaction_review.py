"""Read and compare supplied reaction records locally. No reaction execution."""
from collections import Counter
from datetime import datetime
from hashlib import sha256
import re

from rdkit import Chem, DataStructs, rdBase
from rdkit.Chem import rdChemReactions as rx
from rdkit.Chem.Draw import rdMolDraw2D


MAX_BYTES = 1024 * 1024
MAX_RECORDS = 16
ROLES = ('Reactant', 'Agent', 'Product')


def _check(condition, message):
    if not condition:
        raise ValueError(message)


def _parts(reaction):
    for role, mols in zip(ROLES, (reaction.GetReactants(), reaction.GetAgents(), reaction.GetProducts())):
        for i, mol in enumerate(mols):
            yield role, i, mol


def _record(text, fmt, index):
    _check(isinstance(text, str) and '\0' not in text and text.strip()
           and len(text.encode('utf8')) <= MAX_BYTES, 'Provide a reaction record up to 1 MiB.')
    _check(fmt in ('auto', 'smiles', 'smarts', 'rxn', 'rdf'), 'Choose a supported reaction format.')
    data = text.lstrip('\ufeff').replace('\r\n', '\n').replace('\r', '\n').strip()
    if fmt == 'auto':
        if data.startswith(('$RDFILE', '$RFMT')):
            fmt = 'rdf'
        elif data.startswith('$RXN'):
            fmt = 'rxn'
        else:
            # Many SMILES are also legal query strings. Avoid treating explicit
            # query operators as concrete atoms even if both readers accept them.
            fmt = 'smarts' if re.search(r'\[#|[~*;!&,$]', data) else 'smiles'
    count = 1
    if fmt == 'rdf':
        _check(data.startswith(('$RDFILE', '$RFMT')) and not re.search(r'(?m)^\$MFMT\b', data),
               'Use a reaction-only RD file with $RFMT and $RXN records.')
        rows = re.split(r'(?m)^\$RFMT\b[^\n]*\n', data)
        count = len(rows)-1
        _check(1 <= count <= MAX_RECORDS and '$RXN' not in rows[0], 'Choose an RD file with 1–16 reaction records.')
        _check(type(index) is int and 0 <= index < count, 'Choose a reaction from this RD file.')
        data = re.split(r'(?m)^\$DTYPE\b', rows[index+1], maxsplit=1)[0].strip()
    else:
        _check(type(index) is int and index == 0, 'Choose record 1 for a single reaction.')
    if fmt in ('rxn', 'rdf'):
        _check(data.startswith('$RXN') and len(re.findall(r'(?m)^\$RXN\b', data)) == 1
               and re.search(r'M  END\s*$', data), 'Choose one complete RXN block.')
        _check(len(re.findall(r'(?m)^\$MOL\b|^M  V30 BEGIN CTAB\b', data)) <= 12,
               'Use up to 12 components per reaction.')
    else:
        _check(len(data) <= 16384 and not re.search(r'[\s|]', data),
               'Provide one reaction line up to 16,384 characters without titles or CX extensions.')
    return fmt, data, count


def _read(data, fmt):
    block = fmt in ('rxn', 'rdf')
    try:
        if block:
            reaction = rx.ReactionFromRxnBlock(data+'\n', sanitize=False, removeHs=False, strictParsing=True)
        else:
            reaction = rx.ReactionFromSmarts(data, useSmiles=fmt == 'smiles')
    except (RuntimeError, ValueError) as error:
        raise ValueError('Could not parse this reaction. Check the format, component syntax and separators.') from error
    _check(reaction is not None and reaction.GetNumReactantTemplates() and reaction.GetNumProductTemplates(),
           'A reaction needs at least one reactant and one product.')
    mols = [m for _, _, m in _parts(reaction)]
    _check(len(mols) <= 12 and all(m.GetNumAtoms() > 0 for m in mols)
           and sum(m.GetNumAtoms() for m in mols) <= 256 and sum(m.GetNumBonds() for m in mols) <= 512,
           'Use up to 12 components, 256 atoms and 512 bonds per reaction.')
    # RXN turns ordinary elements into single-atomic-number queries. Distinguish
    # those from real query constraints before enabling concrete conversions.
    query = fmt == 'smarts' or any(
        any(a.GetAtomicNum() == 0 or a.HasProp('molFileValue')
            or (a.HasQuery() and a.DescribeQuery().strip() != f'AtomAtomicNum {a.GetAtomicNum()} = val')
            for a in m.GetAtoms()) or any(b.HasQuery() for b in m.GetBonds()) for m in mols)
    _check(fmt != 'smiles' or not query, 'Select reaction SMARTS for wildcard atoms or query bonds.')
    for mol in mols:
        _check(not mol.GetStereoGroups() and not Chem.GetMolSubstanceGroups(mol),
               'Enhanced stereochemistry or substance groups need separate review. Keep the original file.')
        _check(not any(a.HasProp('molFileValue') for a in mol.GetAtoms()),
               'RXN value fields may hide query constraints. Use the original SMARTS instead.')
        if query:
            mol.UpdatePropertyCache(strict=False)
        else:
            _check(not Chem.SanitizeMol(mol, catchErrors=True), 'Check valence and aromaticity in each molecule.')
            Chem.AssignStereochemistry(mol, cleanIt=True, force=True)
    return reaction, query


def _components(reaction, query, warnings):
    parts, counts = [], {r: Counter() for r in ROLES}
    missing = 0
    for role, i, mol in _parts(reaction):
        maps = [a.GetAtomMapNum() for a in mol.GetAtoms()]
        counts[role].update(k for k in maps if k)
        absent = [j for j, k in enumerate(maps) if not k]
        if role != 'Agent':
            missing += len(absent)
        text = Chem.MolToSmarts(mol) if query else Chem.MolToSmiles(mol)
        parts.append(dict(role=role, index=i, text=text, format='smarts' if query else 'smiles',
                          atoms=mol.GetNumAtoms(), bonds=mol.GetNumBonds(), missing=absent, maps=maps))
    left, right = counts['Reactant'], counts['Product']
    duplicates = {k for side in (left, right) for k, n in side.items() if n > 1}
    only_l, only_r = left.keys() - right.keys(), right.keys() - left.keys()
    valid = (left.keys() & right.keys()) - duplicates
    nwarn, nerr = reaction.Validate(True)
    if missing:
        warnings.append(f'{missing} reactant or product atoms have no map number.')
    if duplicates:
        warnings.append('Duplicate map numbers are excluded from change detection.')
    if only_l or only_r:
        warnings.append('Some labels appear on one side only. Changes require matching map numbers on both sides.')
    if counts['Agent']:
        warnings.append('Agent map numbers are ignored when comparing reactants and products.')
    if nwarn or nerr:
        warnings.append(f'RDKit template validation reported {nwarn} warnings and {nerr} errors. Review the supplied record.')
    check = dict(errors=nerr, warnings=nwarn, duplicates=sorted(duplicates), missing=missing,
                 leftOnly=sorted(only_l), rightOnly=sorted(only_r),
                 complete=not (missing or duplicates or only_l or only_r or nerr))
    return parts, check, valid


def _parity(atom, valid):
    # Compare tetrahedral tags in map-number order. Direct @/@@ or CIP comparisons
    # can invert just because someone wrote the neighbors in a different order.
    tag = atom.GetChiralTag()
    if tag == Chem.ChiralType.CHI_UNSPECIFIED:
        return '', 'Unspecified'
    labels = [a.GetAtomMapNum() for a in atom.GetNeighbors()]
    if (tag not in (Chem.ChiralType.CHI_TETRAHEDRAL_CCW, Chem.ChiralType.CHI_TETRAHEDRAL_CW)
            or len(labels) not in (3, 4) or not set(labels).issubset(valid)):
        return None, 'Unresolved'
    inversions = sum(a > b for i, a in enumerate(labels) for b in labels[i+1:])
    ccw = (tag == Chem.ChiralType.CHI_TETRAHEDRAL_CCW) ^ bool(inversions % 2)
    return tuple(sorted(labels)), 'CCW by map order' if ccw else 'CW by map order'


def _side(mols, valid, query):
    atoms, bonds = {}, {}
    for mol in mols:
        for a in mol.GetAtoms():
            key = a.GetAtomMapNum()
            if key in valid:
                desc = a.GetSmarts() if query else (
                    f'{a.GetIsotope() or ""}{a.GetSymbol()} · charge {a.GetFormalCharge():+d} · H {a.GetTotalNumHs()}')
                atoms[key] = (desc, _parity(a, valid), a.GetAtomicNum())
        for b in mol.GetBonds():
            ij = tuple(sorted([b.GetBeginAtom().GetAtomMapNum(), b.GetEndAtom().GetAtomMapNum()]))
            if set(ij).issubset(valid):
                name = str(b.GetBondType()).title()
                if query:
                    name = b.GetSmarts() or 'Default query bond'
                stereo = str(b.GetStereo()).removeprefix('STEREO')
                bonds[ij] = (name, 'Unspecified' if stereo == 'NONE' else stereo)
    return atoms, bonds


def _changes(reaction, valid, query, check, warnings):
    rows = []
    def add(kind, site, before, after):
        if before != after:
            rows.append(dict(kind=kind, site=str(site), before=before, after=after))
    left, lb = _side(reaction.GetReactants(), valid, query)
    right, rb = _side(reaction.GetProducts(), valid, query)
    for k in sorted(valid):
        a, (na, sa), ea = left[k]
        b, (nb, sb), eb = right[k]
        add('Atom', k, a, b)
        if not query and ea != eb:
            check['complete'] = False
            warnings.append(f'Atom map {k} links different elements. Check the correspondence.')
        if na is None or nb is None or (na and nb and na != nb):
            warnings.append(f'Stereo at map {k} cannot be compared with these mapped neighbors.')
        else:
            add('Stereo', k, sa, sb)
    for i, j in sorted(lb.keys() | rb.keys()):
        a, sa = lb.get((i, j), ('Absent', 'Unspecified'))
        b, sb = rb.get((i, j), ('Absent', 'Unspecified'))
        add('Bond', f'{i}–{j}', a, b)
        add('Stereo', f'{i}–{j}', sa, sb)
    return rows


def _signature(reaction, query):
    return sorted((role, Chem.MolToSmarts(m) if query else Chem.MolToSmiles(m))
                  for role, _, m in _parts(reaction))


def _exports(reaction, query, warnings):
    data, reasons = {}, {}
    original = _signature(reaction, query)
    if query:
        for key in ('smiles', 'rxn', 'rdf'):
            reasons[key] = 'This conversion cannot guarantee preservation of SMARTS query constraints.'
    else:
        try:
            smi = rx.ReactionToSmiles(reaction)
            if _signature(_read(smi, 'smiles')[0], False) == original:
                data['smiles'] = smi
        except (RuntimeError, ValueError):
            pass
        if 'smiles' not in data:
            reasons['smiles'] = 'Reloading changed a component, its role, maps or stereochemistry.'
        for v3 in (False, True):
            try:
                block = rx.ReactionToRxnBlock(reaction, separateAgents=True, forceV3000=v3)
                check, is_query = _read(block, 'rxn')
                if not is_query and _signature(check, False) == original:
                    data['rxn'] = block
                    data['rdf'] = datetime.now().strftime('$RDFILE 1\n$DATM    %m/%d/%y %H:%M\n$RFMT\n')+block
                    break
            except (RuntimeError, ValueError):
                continue
        if 'rxn' not in data:
            reasons['rxn'] = reasons['rdf'] = 'RXN did not preserve the checked roles, atom maps and stereochemistry on reload.'
    try:
        smarts = rx.ReactionToSmarts(reaction)
        reread, _ = _read(smarts, 'smarts')
        if _signature(reread, True) == _signature(reaction, True):
            data['smarts'] = smarts
            if not query:
                warnings.append('SMARTS describes a search pattern. It can relax hydrogen, valence and aromaticity constraints.')
    except (RuntimeError, ValueError):
        pass
    if 'smarts' not in data:
        reasons['smarts'] = 'The SMARTS query changed on reload.'
    warnings.append('Exports cover the selected record only. Preserve the source for coordinates, annotations and RD data fields.')
    return data, reasons


def _fingerprints(reaction):
    options = rx.ReactionFingerprintParams()
    options.fpType = rx.FingerprintType.MorganFP
    options.includeAgents = False
    options.fpSize = 2048
    bits = rx.CreateStructuralFingerprintForReaction(reaction, options)
    delta = rx.CreateDifferenceFingerprintForReaction(reaction, options).GetNonzeroElements()
    return bits, delta


def _compare(a, b):
    a_bits, x = _fingerprints(a)
    b_bits, y = _fingerprints(b)
    structural = DataStructs.TanimotoSimilarity(a_bits, b_bits) if a_bits.GetNumOnBits() and b_bits.GetNumOnBits() else None
    # A gain and a loss in the same bin must not count as shared evidence.
    common = sum(min(abs(x[k]), abs(y[k])) for k in x.keys() & y.keys() if x[k] * y[k] > 0)
    union = sum(map(abs, x.values())) + sum(map(abs, y.values())) - common
    return structural, (common/union if union and x and y else None)


def _draw(reaction):
    copy = rx.ChemicalReaction(reaction)
    for _, _, mol in _parts(copy):
        mol.RemoveAllConformers()
        for atom in mol.GetAtoms():
            for prop in ('atomLabel', 'atomNote', 'molFileAlias', 'molFileValue', '_displayLabel', '_displayLabelW'):
                atom.ClearProp(prop)
    drawer = rdMolDraw2D.MolDraw2DSVG(1120, 320)
    drawer.drawOptions().includeMetadata = False
    drawer.DrawReaction(copy)
    drawer.FinishDrawing()
    return drawer.GetDrawingText()


def _handle(req):
    _check(isinstance(req, dict), 'Provide a reaction file or text.')
    source, record = req.get('text'), req.get('record', 0)
    fmt, data, count = _record(source, req.get('format', 'auto'), record)
    reaction, query = _read(data, fmt)
    warnings = []
    if query:
        warnings.append('Query patterns can match several molecules. Review query constraints before interpreting changes.')
    parts, validation, valid = _components(reaction, query, warnings)
    changes = _changes(reaction, valid, query, validation, warnings)
    exports, reasons = _exports(reaction, query, warnings)
    comparison = None
    other = req.get('compare', '')
    _check(isinstance(other, str), 'Choose a comparison record or leave the second input empty.')
    if other.strip():
        idx = req.get('compareRecord', 0)
        fmt2, data2, count2 = _record(other, req.get('compareFormat', 'auto'), idx)
        other_rxn, query2 = _read(data2, fmt2)
        structural = difference = None
        if query or query2:
            warnings.append('Fingerprint comparison requires two concrete records.')
        else:
            structural, difference = _compare(reaction, other_rxn)
            if structural is None or difference is None:
                warnings.append('An empty fingerprint has no comparison score.')
            warnings.append('Tanimoto uses 2,048-bin Morgan fingerprints without agents. Difference counts separate gains and losses.')
        comparison = dict(structural=structural, difference=difference, format=fmt2, record=idx, recordCount=count2,
                          sourceDigest=sha256(other.encode('utf8')).hexdigest())
    warnings.append('This is a record review. It does not verify feasibility, yield or reaction conditions.')
    return dict(rdkit=rdBase.rdkitVersion, format=fmt, query=query, record=record, recordCount=count,
                sourceDigest=sha256(source.encode('utf8')).hexdigest(), components=parts, validation=validation,
                changes=changes, exports=exports, reasons=reasons, warnings=warnings, comparison=comparison,
                svg=_draw(reaction))


def handle(req):
    try:
        with rdBase.BlockLogs():
            return _handle(req)
    except ValueError:
        raise
    except Exception as error:
        raise ValueError('Could not review this record. Check its maps, chemistry and format.') from error
