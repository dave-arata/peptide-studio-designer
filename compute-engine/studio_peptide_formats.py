"""Local single-peptide format inspection. No files, network or job submission."""
import re
from rdkit import Chem, rdBase
from rdkit.Chem import rdDepictor, rdMolDescriptors
from rdkit.Chem.Draw import rdMolDraw2D


LETTERS = 'ACDEFGHIKLMNPQRSTVWY'
NAMES = dict(zip(LETTERS, 'ALA CYS ASP GLU PHE GLY HIS ILE LYS LEU MET ASN PRO GLN ARG SER THR VAL TRP TYR'.split()))
CAPS = {'[ac]': 'N-acetyl', '[am]': 'C-terminal amide'}
LIMIT = 64
FORMATS = ('sequence', 'fasta', 'helm', 'mol', 'smiles')
LINK = re.compile(r'PEPTIDE1,PEPTIDE1,([1-9][0-9]{0,2}):R([123])-([1-9][0-9]{0,2}):R([123])')


def _check(value, reason):
    if not value:
        raise ValueError(reason)


def _parse_helm(source, issues):
    fields = source.split('$')
    _check(len(fields) == 5, 'HELM needs five fields separated by four dollar signs.')
    polymers, links, groups, annotation, version = fields
    if groups or annotation or version not in ('', 'V2.0'):
        issues.append('Unsupported HELM group, annotation or version. Preserve the original record.')
    if '|' in polymers or not polymers.startswith('PEPTIDE1{'):
        issues.append('Only one PEPTIDE1 chain can be translated. Additional polymers or linker definitions need the original HELM.')
        return [], []
    _check(polymers.endswith('}'), 'Close the HELM peptide with a brace.')
    tokens = polymers[9:-1].split('.')
    _check(all(tokens), 'HELM has an empty monomer.')
    return tokens, links.split('|') if links else []


def _read(req):
    _check(isinstance(req, dict), 'Provide one peptide record.')
    raw, fmt = req.get('text'), req.get('format', 'auto')
    _check(isinstance(raw, str) and raw.strip() and '\0' not in raw, 'Enter one peptide record.')
    _check(len(raw.encode('utf-8')) <= 65536, 'Peptide records are limited to 64 KiB.')
    _check(isinstance(fmt, str) and fmt.lower() in ('auto', 'sequence', 'fasta', 'helm'),
           'Choose sequence, FASTA or HELM.')
    source = raw.lstrip('\ufeff').strip()
    fmt = fmt.lower()
    if fmt == 'auto':
        fmt = 'fasta' if source.startswith('>') else 'helm' if '{' in source or '$' in source else 'sequence'
    issues, connections, title = [], [], ''
    if fmt == 'helm':
        tokens, connections = _parse_helm(source, issues)
    else:
        if fmt == 'fasta':
            lines = source.splitlines()
            _check(lines and lines[0].startswith('>'), 'FASTA needs a single header starting with >.')
            title = lines[0][1:].strip()
            _check(title and len(title) <= 512, 'Use a FASTA header of 1–512 characters.')
            source = '\n'.join(lines[1:])
        _check('>' not in source, 'Read just one FASTA entry at a time.')
        sequence = re.sub(r'[ \t\r\n]', '', source)
        _check(sequence and re.fullmatch(r'[A-Za-z*?-]+', sequence),
               'Enter a one-letter peptide sequence. Gaps or unknown residues cannot be converted.')
        tokens = list(sequence)
        if any(x.islower() for x in tokens):
            issues.append('Lowercase letters have ambiguous stereochemistry. Confirm L residues with uppercase letters or specify D residues in HELM.')
    _check(len(tokens) <= LIMIT + 2, 'Use one peptide of up to 64 residues.')
    _check(len(connections) <= LIMIT, 'Too many HELM connections.')
    return raw, fmt, title, tokens, connections, issues


def _decode(tokens, connections, issues):
    caps, rows, sequence, links = [], [], [], []
    for i, token in enumerate(tokens, 1):
        if token in CAPS:
            if (token == '[ac]' and i != 1) or (token == '[am]' and i != len(tokens)):
                issues.append(f'Monomer {i} has a misplaced terminal cap.')
            caps.append(CAPS[token])
            continue
        d = len(token) == 4 and token.startswith('[d') and token.endswith(']')
        letter = token[2] if d else token
        if letter in NAMES and not (d and letter == 'G'):
            stereo = 'D' if d else 'Achiral' if letter == 'G' else 'L'
            sequence.append(letter.lower() if d else letter)
            name = NAMES[letter]
        else:
            stereo, name = 'Unknown', 'Unsupported'
            issues.append(f'Monomer {i} ({token[:60]}) has no verified template. It was not substituted.')
        rows.append(dict(index=i, token=token, name=name, stereo=stereo))
    _check(0 < len(rows) <= LIMIT or not rows and issues, 'Use one peptide of 1–64 residues.')
    used = set()
    for item in connections:
        match = LINK.fullmatch(item)
        if not match:
            issues.append('Unsupported HELM connection '+item[:70]+'. Keep the original attachment labels.')
            continue
        a, left, b, right = map(int, match.groups())
        if b < a:
            a, b, left, right = b, a, right, left
        if a == b or b > len(tokens) or (a, left) in used or (b, right) in used:
            issues.append('A connection repeats an attachment site or uses a missing residue.')
            continue
        if (a, left, b, right) == (1, 1, len(tokens), 2) and not caps:
            kind = 'Head-to-tail'
        elif left == right == 3 and all(tokens[k-1] in ('C', '[dC]') for k in (a, b)):
            kind = 'Disulfide'
        else:
            issues.append('Unverified crosslink or cap conflict at '+item[:70]+'. Only head-to-tail bonds and cysteine disulfides are supported.')
            continue
        links.append({'kind': kind, 'from': a, 'to': b})
        used.update(((a, left), (b, right)))
    return rows, caps, links, ''.join(sequence)


def _atom_id(atom):
    info = atom.GetPDBResidueInfo()
    _check(info, 'Missing monomer metadata.')
    return (info.GetResidueNumber(), info.GetName().strip())


def _stereo(atom):
    # Compare tetrahedral parity in a stable local atom order, including Ile/Thr Cβ.
    tag = atom.GetChiralTag()
    if tag == Chem.ChiralType.CHI_UNSPECIFIED:
        return 0
    _check(tag in (Chem.ChiralType.CHI_TETRAHEDRAL_CW, Chem.ChiralType.CHI_TETRAHEDRAL_CCW),
           'Unrecognized stereochemistry.')
    order = [_atom_id(other) for other in atom.GetNeighbors()]
    swaps = sum(a > b for i, a in enumerate(order) for b in order[i+1:])
    return (1 if tag == Chem.ChiralType.CHI_TETRAHEDRAL_CW else -1) * (-1)**swaps


def _graph(mol):
    _check(mol is not None, 'No peptide graph could be read.')
    atoms = {_atom_id(a): (a.GetAtomicNum(), a.GetFormalCharge(), _stereo(a)) for a in mol.GetAtoms()}
    _check(len(atoms) == mol.GetNumAtoms(), 'Nonunique residue atom names.')
    bonds = {frozenset((_atom_id(b.GetBeginAtom()), _atom_id(b.GetEndAtom()))): b.GetBondTypeAsDouble()
             for b in mol.GetBonds()}
    return atoms, bonds


def _verify(mol, sequence, tokens, links):
    """Compare actual atoms, chirality and edges to independent linear templates plus declared links."""
    expected, edges = _graph(Chem.MolFromSequence(sequence, flavor=1))
    n = len(sequence)
    start = int(tokens[0] == '[ac]')
    if start:
        expected.update({(-1, 'C'): (6, 0, 0), (-1, 'O'): (8, 0, 0), (-1, 'CH3'): (6, 0, 0)})
        for other, order in (((-1, 'O'), 2), ((-1, 'CH3'), 1), ((1, 'N'), 1)):
            edges[frozenset(((-1, 'C'), other))] = order
    if tokens[-1] == '[am]' or any(link['kind'] == 'Head-to-tail' for link in links):
        expected.pop((n, 'OXT'))
        edges.pop(frozenset(((n, 'C'), (n, 'OXT'))))
        target = (1, 'N')
        if tokens[-1] == '[am]':
            target = (n+1, 'N')
            expected[target] = (7, 0, 0)
        edges[frozenset(((n, 'C'), target))] = 1
    for link in links:
        if link['kind'] == 'Disulfide':
            edges[frozenset(((link['from']-start, 'SG'), (link['to']-start, 'SG')))] = 1
    atoms, bonds = _graph(mol)
    _check(atoms == expected, 'The atom identities or stereochemistry disagree with the residue templates.')
    _check(bonds == edges, 'The bond graph disagrees with the specified termini or crosslinks.')


def _same(mol, smiles):
    return mol is not None and Chem.MolToSmiles(mol, isomericSmiles=True) == smiles


def _result(result, reasons):
    result['conversions'] = [
        dict(format=f, available=bool(result[f]), text=result[f], reason=reasons.get(f, ''))
        for f in FORMATS]
    return result


def handle(req):
    raw, fmt, title, tokens, connections, issues = _read(req)
    rows, caps, links, sequence = _decode(tokens, connections, issues)
    warnings = list(dict.fromkeys(issues))
    result = dict(format=fmt, input=raw, title=title, count=len(rows), rdkit=rdBase.rdkitVersion,
                  supported=False, lossless=False, atoms=0, bonds=0, residues=rows, links=links,
                  caps=caps, warnings=warnings, formula='', svg='', **dict.fromkeys(FORMATS, ''))
    def blocked(message):
        if message not in warnings:
            warnings.append(message)
        return _result(result, dict.fromkeys(FORMATS, message))

    if issues:
        return blocked(issues[0])
    helm = raw.lstrip('\ufeff').strip() if fmt == 'helm' else 'PEPTIDE1{' + '.'.join(tokens) + '}$$$$'
    if helm.endswith('$V2.0'):
        helm = helm[:-4]
        warnings.append('The preview reads the unannotated polymer. Keep the source for the HELM version tag.')
    with rdBase.BlockLogs():
        try:
            m = Chem.MolFromHELM(helm)
            if m is None:
                return blocked('This RDKit build cannot interpret these monomers or links.')
            if m.GetNumAtoms() > 512:
                return blocked('The local molecular editor accepts up to 512 atoms.')
            _verify(m, sequence, tokens, links)
        except ValueError as exc:
            return blocked(str(exc))
        except (RuntimeError, KeyError):
            return blocked('The peptide graph did not match its residue templates. Preserve the source.')
        smiles = Chem.MolToSmiles(m, isomericSmiles=True)
        result.update(supported=True, atoms=m.GetNumAtoms(), bonds=m.GetNumBonds(),
                      formula=rdMolDescriptors.CalcMolFormula(m))
        reasons = {}
        if _same(Chem.MolFromSmiles(smiles), smiles):
            result['smiles'] = smiles
        else:
            reasons['smiles'] = 'SMILES changed the atom graph on reload.'
        if fmt == 'helm':
            result['helm'] = raw.lstrip('\ufeff').strip()
        else:
            generated = Chem.MolToHELM(m)
            if generated and _same(Chem.MolFromHELM(generated), smiles):
                result['helm'] = generated
            else:
                reasons['helm'] = 'HELM could not preserve the atom graph on reload.'
        losses = []
        if caps:
            losses.append('terminal caps')
        if links:
            losses.append('crosslinks')
        if any(row['stereo'] == 'D' for row in rows):
            losses.append('D stereochemistry')
        if losses:
            note = 'Sequence and FASTA would lose '+', '.join(losses)+'. Keep the HELM record.'
            warnings.append(note)
            reasons.update(sequence=note, fasta=note)
        else:
            fasta = '>' + (title or 'Peptide') + '\n' + sequence + '\n'
            if _same(Chem.MolFromSequence(sequence), smiles) and _same(Chem.MolFromFASTA('>Peptide\n'+sequence+'\n'), smiles):
                result.update(sequence=sequence, fasta=fasta, lossless=True)
            else:
                reasons['sequence'] = reasons['fasta'] = 'Reloading the linear sequence changed the atom graph.'
                warnings.append(reasons['sequence'])
        # Depict only the atom graph. Never put user text or titles in the SVG.
        drawing = Chem.Mol(m)
        rdDepictor.Compute2DCoords(drawing)
        block = Chem.MolToMolBlock(drawing, includeStereo=True)
        if _same(Chem.MolFromMolBlock(block, removeHs=False), smiles):
            result['mol'] = block
        else:
            reasons['mol'] = 'The 2D MOL file changed the graph or stereochemistry on reload.'
            warnings.append(reasons['mol'])
        drawer = rdMolDraw2D.MolDraw2DSVG(900, 330)
        drawer.drawOptions().includeMetadata = False
        drawer.DrawMolecule(drawing)
        drawer.FinishDrawing()
        result['svg'] = drawer.GetDrawingText()
        warnings.append('MOL and SMILES preserve chemistry only. Keep the original for residue labels, chain history and annotations. A 2D graph has no simulation parameters.')
        return _result(result, reasons)
