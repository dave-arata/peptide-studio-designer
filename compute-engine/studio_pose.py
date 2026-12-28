"""Heavy-atom RMSD in the supplied frame, allowing exact graph symmetries.

No rigid fit, atom guessing or resonance normalization. RDKit loads only in the
docking environment. If matching would be truncated, return no metric.
"""
import math

MAX_MAPS = 4096


def _read(block):
    from rdkit import Chem

    if (not isinstance(block, str) or len(block) > 64000 or '$$$$' in block
            or 'V2000' not in block[:1000] or block.strip().count('M  END') != 1):
        raise ValueError('Expected one V2000 molecule per pose.')
    try:
        mol = Chem.MolFromMolBlock(block, removeHs=True, sanitize=True)
        if (mol is None or not 2 <= mol.GetNumAtoms() <= 256 or
                not mol.GetConformer().Is3D() or len(Chem.GetMolFrags(mol)) != 1 or
                any(a.GetAtomicNum() <= 1 for a in mol.GetAtoms())):
            raise ValueError
        xyz = mol.GetConformer().GetPositions()
        if not all(math.isfinite(v) for row in xyz for v in row):
            raise ValueError
        # Labeled canonical SMILES verifies the same heavy-atom order, stereo,
        # isotope, formal charge and bond graph. Input atom-map tags are metadata.
        labeled = Chem.Mol(mol)
        for i, atom in enumerate(mol.GetAtoms(), 1):
            atom.SetAtomMapNum(0)
            labeled.GetAtomWithIdx(i-1).SetAtomMapNum(i)
        return mol, xyz, Chem.MolToSmiles(labeled, isomericSmiles=True)
    except (RuntimeError, ValueError, OverflowError) as error:
        raise ValueError('Use one finite, connected 3D ligand with ordinary hydrogens.') from error


def comparator(reference_mol):
    """Compile one reference. The returned function takes one pose MOL block."""
    import numpy as np

    ref, xyz, tag = _read(reference_mol)
    matches = ref.GetSubstructMatches(ref, useChirality=True, uniquify=False,
                                      maxMatches=MAX_MAPS + 1)
    if not matches or len(matches) > MAX_MAPS:
        raise ValueError('Symmetry search incomplete. More than 4096 maps or no matches.')
    maps = np.array(matches, dtype=np.int32)

    def compare(pose_mol):
        _, other, other_tag = _read(pose_mol)
        if other_tag != tag:
            raise ValueError('Pose heavy-atom order, graph or stereochemistry differs.')
        # Process bounded chunks for molecules with many equivalent atoms.
        best = math.inf
        for start in range(0, len(maps), 128):
            delta = xyz - other[maps[start:start + 128]]
            best = min(best, float(np.einsum('ijk,ijk->i', delta, delta).min()))
        return math.sqrt(best / len(xyz))

    return compare


def symmetry_rmsd(reference_mol, pose_mol):
    """Minimum heavy-atom RMSD (Å) over graph automorphisms, without fitting."""
    return comparator(reference_mol)(pose_mol)
