"""Make a checked heavy-atom copy of a single hydrogen-bearing 3D ligand."""
from hashlib import sha256
import re

from studio_pose_compare import MAX_ATOMS, read_pose


def _check(ok, message):
    if not ok:
        raise ValueError(message)


def _identity(mol):
    """Compare H counts, bond orders, charge and stereo at each heavy site."""
    from rdkit import Chem
    expanded = Chem.AddHs(mol)
    for index, atom in enumerate((a for a in expanded.GetAtoms() if a.GetAtomicNum() > 1), 1):
        atom.SetAtomMapNum(index)
    return Chem.MolToSmiles(expanded, isomericSmiles=True)


def heavy(params):
    from rdkit import Chem, rdBase
    import numpy as np
    _check(type(params) is dict and set(params) == {'mol'} and type(params['mol']) is str,
           'Choose one hydrogen-bearing 3D ligand.')
    text = params['mol']
    _check(0 < len(text.encode()) <= 64000 and '\0' not in text, 'Use a single MOL up to 64 kB.')
    lines = text.replace('\r\n', '\n').replace('\r', '\n').rstrip().split('\n')
    _check(len(lines) >= 5 and lines[3].rstrip().endswith('V2000') and lines[-1].strip() == 'M  END'
           and sum(line.strip() == 'M  END' for line in lines) == 1
           and all(line.strip() != '$$$$' for line in lines)
           and not lines[2].startswith('Peptide Studio (approximate PDB graph)'),
           'Supply one V2000 MOL record with verified bond orders.')
    _check(lines[3][:3].strip().isdigit() and 3 <= int(lines[3][:3]) <= 256,
           'Supply 3–256 atoms including explicit hydrogen atoms.')
    _check(lines[1][20:22].upper() != '2D' and not re.search(r'\b2D\b', lines[1], re.I),
           'This structure is marked 2D. Choose a 3D ligand.')
    try:
        mol = Chem.MolFromMolBlock('\n'.join(lines) + '\n', removeHs=False, strictParsing=True)
    except (RuntimeError, ValueError, OverflowError) as exc:
        raise ValueError('Cannot read the ligand. Check its coordinates and valence.') from exc
    _check(mol is not None and mol.GetNumAtoms() == int(lines[3][:3])
           and len(Chem.GetMolFrags(mol)) == 1 and mol.GetNumConformers() == 1
           and mol.GetConformer().Is3D(), 'Use a connected 3D molecule without salts.')
    _check(not mol.HasQuery() and not mol.GetStereoGroups() and not Chem.GetMolSubstanceGroups(mol)
           and not mol.HasProp('_molLinkNodes') and not any(b.HasProp('_MolFileBondEndPts') for b in mol.GetBonds())
           and all(a.GetAtomicNum() > 0 and not a.GetNumRadicalElectrons() for a in mol.GetAtoms()),
           'Use a concrete molecular graph without queries, radicals or enhanced stereo.')
    xyz = mol.GetConformer().GetPositions()
    _check(np.isfinite(xyz).all() and np.abs(xyz).max() < 999, 'Invalid coordinates or outside ±999 Å.')
    atoms = [a for a in mol.GetAtoms() if a.GetAtomicNum() > 1]
    _check(2 <= len(atoms) <= MAX_ATOMS, f'Use 2–{MAX_ATOMS} heavy atoms.')
    _check(len(atoms) < mol.GetNumAtoms(), 'This molecule has no explicit hydrogen atoms to remove.')
    for h in mol.GetAtoms():
        if h.GetAtomicNum() == 1:
            _check(not h.GetIsotope() and not h.GetAtomMapNum() and not h.GetFormalCharge()
                   and h.GetDegree() == 1 and h.GetBonds()[0].GetBondType() == Chem.BondType.SINGLE
                   and h.GetNeighbors()[0].GetAtomicNum() in (5, 6, 7, 8, 9, 14, 15, 16, 17, 34, 35, 53),
                   'Only unlabelled, unmapped, neutral terminal hydrogen atoms on ordinary covalent bonds can be removed.')
    indices = [a.GetIdx() for a in atoms]
    copy = Chem.RemoveHs(mol)
    _check(copy.GetNumAtoms() == len(atoms), 'Some hydrogen atoms must remain explicit. No copy was produced.')
    block = Chem.MolToMolBlock(copy)
    saved = read_pose(block, 'Heavy-atom copy')
    _check(np.array_equal(saved.GetConformer().GetPositions(), xyz[indices])
           and [a.GetAtomMapNum() for a in atoms] == [a.GetAtomMapNum() for a in saved.GetAtoms()]
           and _identity(mol) == _identity(saved),
           'Removing hydrogens would change coordinates, indexing, chemistry or stereochemistry.')
    return dict(mol=block, sourceAtoms=[i+1 for i in indices], sourceSha256=sha256(text.encode()).hexdigest(),
                rdkit=rdBase.rdkitVersion)

