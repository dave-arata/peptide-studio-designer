"""Read-only, directly indexed review of a capped, labeled attachment table."""
import csv
import io
from math import prod
from pathlib import Path
import re
from typing import NamedTuple


VERSION = 'combinations-1'
MAX_ROWS = 1000
MAX_BYTES = 5 * 1024 * 1024
MAX_COUNT = 10000


class _Choice(NamedTuple):
    site: int
    id: str
    row: int
    smiles: str


class _Plan(NamedTuple):
    core: str
    groups: tuple
    total: int
    count: int

    @property
    def sites(self):
        return [group[0].site for group in self.groups]

    @property
    def sizes(self):
        return [len(group) for group in self.groups]


def _require(value, reason):
    if not value:
        raise ValueError(reason)


def _csv(path, sites):
    _require(isinstance(path, (str, Path)) and not str(path).replace('\\', '/').startswith('//'),
             'Choose a local CSV file.')
    src = Path(path)
    _require(src.is_file() and 0 < src.stat().st_size <= MAX_BYTES, 'Use a nonempty local CSV up to 5 MiB.')
    with src.open('rb') as stream:
        raw = stream.read(MAX_BYTES + 1)
    _require(len(raw) <= MAX_BYTES and b'\x00' not in raw, 'Use a text CSV up to 5 MiB.')
    groups = {site: [] for site in sites}
    try:
        reader = csv.reader(io.StringIO(raw.decode('utf-8-sig'), newline=''), strict=True)
        header = [s.strip().lower() for s in next(reader, [])]
        _require(sorted(header) == ['id', 'site', 'smiles'], 'CSV columns must be site,id,smiles.')
        count = 0
        while True:
            line = reader.line_num + 1
            fields = next(reader, None)
            if fields is None:
                break
            if not fields:
                continue
            count += 1
            _require(count <= MAX_ROWS, 'Use up to 1,000 CSV data rows.')
            _require(len(fields) == 3, f'CSV line {line} needs site, id and smiles fields.')
            entry = dict(zip(header, (s.strip() for s in fields)))
            site = entry['site']
            _require(re.fullmatch('[1-9][0-9]{0,9}', site) and int(site) in groups,
                     f'CSV line {line} needs a positive site number from the core.')
            groups[int(site)].append(_Choice(int(site), entry['id'], line, entry['smiles']))
    except (UnicodeError, csv.Error) as error:
        raise ValueError('Check CSV quoting, field size and UTF-8 encoding.') from error
    missing = [str(k) for k in sites if not groups[k]]
    _require(not missing, 'Missing choices for core site '+', '.join(missing)+'.')
    return tuple(tuple(groups[k]) for k in sites)


def plan(path, core, limit):
    """Count the full Cartesian product without building any structures.

    Structural CSV errors invalidate the entire index. Bad fragment chemistry
    remains in the index so restart and per-record accounting stay stable.
    """
    _require(type(limit) is int and 1 <= limit <= MAX_COUNT, 'Use an integer combination limit from 1 to 10,000.')
    from rdkit import rdBase
    from studio_fragments import _parse, _labels
    with rdBase.BlockLogs():
        try:
            mol = _parse(core)
            labels = _labels(mol)
        except (ValueError, RuntimeError, OverflowError) as error:
            raise ValueError('Use one connected core SMILES with 2–4 terminal [*:n] single-bond attachments.') from error
    _require(2 <= len(labels) <= 4 and len(set(labels)) == len(labels),
             'The core needs 2–4 distinct attachment labels such as [*:1] and [*:2].')
    _require(mol.GetNumAtoms() <= 128, 'Use a core of up to 128 atoms including attachment labels.')
    groups = _csv(path, labels)
    total = prod(len(group) for group in groups)
    return _Plan(core, groups, total, min(limit, total))


def _join(core, choices):
    from rdkit import Chem
    from studio_fragments import _parse, _labels, _sanitize_stereo, _split, ATOM_ID, MAX_ATOMS
    parts = [_parse(core)]
    for c in choices:
        _require(c.id and len(c.id) <= 128 and c.id.isprintable(),
                 f'CSV line {c.row} needs a printable ID of 1–128 characters.')
        try:
            part = _parse(c.smiles)
            _require(_labels(part) == [c.site], f'Expected one [*:{c.site}] attachment at this site.')
        except (ValueError, RuntimeError, OverflowError) as error:
            raise ValueError(f'CSV line {c.row} · {str(error)[:160]}') from error
        parts.append(part)
    n = sum(m.GetNumAtoms() for m in parts) - 2*len(choices)
    _require(n <= MAX_ATOMS, 'The combined molecule exceeds 128 atoms.')
    joined = parts[0]
    for part in parts[1:]:
        joined = Chem.CombineMols(joined, part)
    endpoints = {c.site: [] for c in choices}
    for a in joined.GetAtoms():
        a.SetIntProp(ATOM_ID, a.GetIdx())
        if not a.GetAtomicNum():
            endpoints[a.GetAtomMapNum()].append(a.GetNeighbors()[0].GetIdx())
    _require(all(len(pair) == 2 for pair in endpoints.values()), 'Unpaired attachment label.')
    params = Chem.MolzipParams()
    params.label = Chem.MolzipLabel.AtomMapNumber
    params.enforceValenceRules = True
    mol = Chem.molzip(joined, params)
    _require(mol is not None and mol.GetNumAtoms() == n and
             all(a.GetAtomicNum() and not a.GetAtomMapNum() for a in mol.GetAtoms()),
             'Some attachment labels were unresolved.')
    _sanitize_stereo(mol)
    index = {a.GetIntProp(ATOM_ID): a.GetIdx() for a in mol.GetAtoms()}
    cuts = []
    for start, end in endpoints.values():
        bond = mol.GetBondBetweenAtoms(index[start], index[end])
        _require(bond and bond.GetBondType() == Chem.BondType.SINGLE, 'An attachment bond was not recovered.')
        cuts.append(bond.GetIdx())
    # The shared splitter numbers cuts in order. Restore arbitrary original
    # labels before checking the fragments and stereochemistry at each join.
    recovered = []
    for piece, _ in _split(mol, cuts):
        for a in piece.GetAtoms():
            if not a.GetAtomicNum():
                a.SetAtomMapNum(choices[a.GetAtomMapNum()-1].site)
        recovered.append(Chem.MolToSmiles(piece))
    _require(sorted(recovered) == sorted(Chem.MolToSmiles(p) for p in parts),
             'The original pieces or stereochemistry changed when checking the joins.')
    smiles = Chem.MolToSmiles(mol)
    _require(Chem.MolToSmiles(_parse(smiles)) == smiles, 'The combined structure changed on reload.')
    return smiles


def product(plan, index):
    """Look up one combination by its zero-based capped index, last site fastest."""
    from rdkit import rdBase
    _require(type(index) is int and 0 <= index < plan.count, 'Index is outside the capped combination range.')
    choices, cursor = [], index
    for group in reversed(plan.groups):
        cursor, slot = divmod(cursor, len(group))
        choices.append(group[slot])
    choices.reverse()
    result = dict(id=f'C{index+1:05d}', smiles='', error='',
                  parts=[dict(site=c.site, id=c.id[:128], row=c.row) for c in choices])
    try:
        with rdBase.BlockLogs():
            result['smiles'] = _join(plan.core, choices)
    except ValueError as error:
        result['error'] = str(error)[:240] or 'Invalid combined structure.'
    except (RuntimeError, OverflowError, KeyError, IndexError, TypeError) as error:
        result['error'] = 'Could not verify the combined structure. Check atom labels, valence and stereochemistry.'
    return result
