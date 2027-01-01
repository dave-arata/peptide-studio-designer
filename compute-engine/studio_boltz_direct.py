"""Local chemistry and model review for a one-chain, single-ligand prediction.

The model input is built solely from the sequence and ligand graph. Optional
reference coordinates stay on the controller and are only used after inference.
"""
import json
from pathlib import Path
import re
import sys

if __name__ == '__main__':
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from studio_recovery import require, sha, rms, superpose
import studio_boltz_rank as rank


def _file(value, extensions, max_bytes):
    path = Path(value)
    require(path.is_file() and not path.is_symlink() and path.suffix.lower() in extensions
            and 0 < path.stat().st_size <= max_bytes, 'Choose an existing '+' / '.join(extensions)+' file of the requested type.')
    with path.open('rb') as f:
        raw = f.read(max_bytes+1)
    require(len(raw) <= max_bytes and b'\0' not in raw, 'Invalid or oversized file.')
    return raw.decode('utf-8-sig').replace('\r\n','\n'), sha(raw)


def _mol(block):
    parts = block.split('$$$$')
    require(len(parts) == 1 or (len(parts) == 2 and not parts[1].strip()),
            'Choose a single ligand. Multi-molecule SDF files are unsupported.')
    return rank._ligand(parts[0])


def _protein(text):
    """Extract exactly one observed, complete standard chain in deposited order."""
    import numpy as np
    require(sum(l.startswith('MODEL ') for l in text.splitlines()) <= 1,
            'Select one model in the reference PDB.')
    rows = [l for l in text.splitlines() if l.startswith('ATOM  ')]
    require(rows and all(len(l)>=54 and l[16]==' ' and l[17:20] in rank.AA for l in rows)
            and len({l[21] for l in rows})==1,
            'Use a single reference chain with standard residues and no alternate locations.')
    seq, ca = rank._trace('\n'.join(rows))
    atoms,positions,seen = [],[],set()
    labels = [l[22:27] for l in rows if l[12:16].strip()=='CA']
    mapping = {s:i+1 for i,s in enumerate(labels)}
    require(len(mapping)==len(labels), 'Duplicate reference alpha carbon.')
    for line in rows:
        pos = mapping.get(line[22:27])
        name = line[12:16].strip()
        require(pos and (pos,name) not in seen and rank.AA[line[17:20]]==seq[pos-1],
                'Check reference residue and atom identities.')
        seen.add((pos,name))
        if (line[76:78].strip() or name.lstrip('0123456789')[:1]) in ('H','D'):
            continue
        atoms.append([float(line[j:j+8]) for j in (30,38,46)])
        positions.append(pos)
    xyz = np.asarray(atoms)
    require(np.isfinite(xyz).all(), 'Invalid reference protein coordinates.')
    return seq,ca,xyz,positions


def _reference(p,seq,mol):
    from rdkit import Chem
    import numpy as np
    protein,ligand = p.get('referenceProtein'),p.get('referenceLigand')
    if not protein and not ligand:
        return None
    require(protein and ligand, 'Choose both the reference protein PDB and its bound ligand SDF or clear both.')
    text,ph = _file(protein,('.pdb',),12_000_000)
    block,lh = _file(ligand,('.sdf','.mol'),1_000_000)
    refseq,ca,atoms,positions = _protein(text)
    require(refseq==seq, 'The complete reference chain must match the submitted protein sequence.')
    other = _mol(block)
    require(Chem.MolToSmiles(other)==Chem.MolToSmiles(mol),
            'The reference ligand must match the submitted ligand, including stereo and charge.')
    mapping = other.GetSubstructMatch(mol, useChirality=True)
    require(len(mapping)==mol.GetNumAtoms() and other.GetConformer().Is3D(),
            'Use a 3D reference ligand with the same atom identities.')
    xyz = other.GetConformer().GetPositions()[list(mapping)]
    require(np.isfinite(xyz).all(), 'Invalid reference ligand coordinates.')
    rank._check_geometry(mol,xyz)
    require(_distances(atoms,positions,xyz)[2],
            'No contacts within 4 Å. Check that receptor and reference ligand share a coordinate frame.')
    return dict(proteinSha256=ph,ligandSha256=lh,ca=ca,atoms=atoms,positions=positions,ligand=xyz)


def prepare(p):
    from rdkit import Chem,rdBase
    require(isinstance(p,dict), 'Check the protein and ligand inputs.')
    for key in ('sequence','chain','smiles','ligandFile','molBlock','referenceProtein','referenceLigand'):
        value = p.get(key,'')
        require(type(value) is str and '\0' not in value and len(value)<=dict(sequence=10000,molBlock=128000).get(key,4096),
                'Invalid '+key+' input.')
    seq = ''.join(p.get('sequence','').split()).upper()
    require(seq.isascii() and re.fullmatch('[ACDEFGHIKLMNPQRSTVWY]{4,5000}',seq),
            'Use 4 to 5000 standard amino acids in one-letter notation.')
    chain = p.get('chain','').strip()
    require(not chain or re.fullmatch('[A-Za-z0-9_.-]{1,32}',chain),'Use one source chain identifier.')
    smiles,block,path = (p.get(k,'') for k in ('smiles','molBlock','ligandFile'))
    require(sum(bool(v.strip()) for v in (smiles,block,path))==1,
            'Provide exactly one ligand as SMILES, a ligand file or a molecule from Designer.')
    if path:
        text,_ = _file(path,('.sdf','.mol','.smi','.smiles'),1_000_000)
        if Path(path).suffix.lower() in ('.smi','.smiles'):
            smiles = text.strip()
        else:
            block = text
    if block:
        mol = _mol(block)
    else:
        smiles = smiles.strip()
        require(smiles.isascii() and len(smiles)<=4096 and not re.search(r'\s|\|',smiles),
                'Enter one SMILES string without a title or extra fields.')
        mol = Chem.MolFromSmiles(smiles)
        require(mol is not None, 'RDKit could not read that SMILES.')
    require(2<=mol.GetNumAtoms()<=256 and len(Chem.GetMolFrags(mol))==1
            and not mol.GetStereoGroups() and all(a.GetAtomicNum()>1 and not a.GetIsotope()
                and not a.GetNumRadicalElectrons() for a in mol.GetAtoms()),
            'Use a single connected ligand with 2–256 heavy atoms, without isotopes, radicals or enhanced stereo groups.')
    for atom in mol.GetAtoms():
        atom.SetAtomMapNum(0)
    smiles = Chem.MolToSmiles(mol,isomericSmiles=True)
    require(len(smiles)<=4096,'Ligand SMILES is too long.')
    # The submitted isomeric SMILES, not coordinates from a supplied MOL, is
    # the reproducible atom-order contract used when the job restarts.
    mol = Chem.MolFromSmiles(smiles)
    require(mol is not None,'Cannot restore ligand chemistry from isomeric SMILES.')
    mol.AddConformer(Chem.Conformer(mol.GetNumAtoms()))
    warnings = []
    if any(s.specified==Chem.StereoSpecified.Unspecified for s in Chem.FindPotentialStereo(mol)):
        warnings.append('Ligand stereochemistry is incomplete. Check the input before interpreting geometry.')
    ref = _reference(p,seq,mol)
    # Acyclic compounds have no Murcko framework. Do not turn the empty
    # framework into an apparent match across unrelated molecules.
    from rdkit.Chem.Scaffolds.MurckoScaffold import MurckoScaffoldSmiles
    try:
        scaffold = MurckoScaffoldSmiles(mol=mol,includeChirality=False)
        framework = sha(scaffold.encode()) if scaffold else 'acyclic'
    except (RuntimeError,ValueError):
        framework = 'unavailable'
    info = dict(chain=chain,sequence=seq,smiles=smiles,charge=Chem.GetFormalCharge(mol),scaffoldSha256=framework,
                heavyAtoms=mol.GetNumAtoms(),warnings=warnings,rdkit=rdBase.rdkitVersion,
                sequenceSha256=sha(seq.encode()),smilesSha256=sha(smiles.encode()),
                referenceInputs={k:ref[k] for k in ('proteinSha256','ligandSha256')} if ref else None)
    return info,mol,ref


def source(info):
    return ('version: 1\nsequences:\n  - protein:\n      id: A\n      sequence: "' + info['sequence'] +
            '"\n      msa: empty\n  - ligand:\n      id: B\n      smiles: ' + json.dumps(info['smiles']) + '\n').encode()


def _distances(protein,positions,ligand):
    import numpy as np
    # Bound peak memory even for long chains and large ligands.
    minimum,clashes,contacts = float('inf'),0,set()
    for i in range(0,len(protein),256):
        d = np.linalg.norm(protein[i:i+256,None,:]-ligand[None,:,:],axis=-1)
        minimum = min(minimum,float(d.min()))
        clashes += int((d<2).sum())
        contacts.update(positions[i+int(j)] for j in np.where((d<=4).any(axis=1))[0])
    require(np.isfinite(minimum),'Missing protein coordinates.')
    return minimum,clashes,contacts


def _all_atoms(raw):
    import numpy as np
    import gemmi
    table = gemmi.cif.read_string(raw.decode('utf8')).sole_block().find_mmcif_category('_atom_site.')
    cols = [tag.split('.')[-1].lower() for tag in table.tags]
    atoms,positions = [],[]
    for row in table:
        atom = dict(zip(cols,map(gemmi.cif.as_string,row)))
        if atom['label_asym_id']=='A' and atom['type_symbol'].upper() not in ('H','D'):
            atoms.append([float(atom['cartn_'+axis]) for axis in 'xyz'])
            positions.append(int(atom['label_seq_id']))
    return np.asarray(atoms),positions


def compare(ref,ca,xyz,mol,names,contacts):
    import numpy as np
    transform = superpose(ca,ref['ca'])
    aligned = transform(xyz)
    maps = rank.symmetry(mol)
    # No refitting of the ligand. Each atom can only exchange places with an
    # equivalent atom under a chirality-preserving graph automorphism.
    sq = ((aligned-ref['ligand'][np.asarray(maps)])**2).sum(axis=2)
    best = sq[sq.sum(axis=1).argmin()]
    error,total = float(np.sqrt(best.mean())),float(best.sum())
    atom_errors = [dict(atom=name,distance=float(np.sqrt(value)),
                        percent=float(100*value/total) if total>1e-16 else 0.)
                   for name,value in zip(names,best)]
    _,_,truth = _distances(ref['atoms'],ref['positions'],ref['ligand'])
    distance,clashes,_ = _distances(ref['atoms'],ref['positions'],aligned)
    flags = []
    if clashes:
        flags.append('Transferred pose has protein–ligand heavy atoms closer than 2 Å in this receptor.')
    return dict(alignment='All receptor Cα',fit=rms(transform(ca),ref['ca']),rmsd=error,cutoff=2.0,
                recovered=error<=2,contacts=len(truth),retained=len(truth & contacts),
                extraContacts=len(contacts-truth),atomErrors=sorted(atom_errors,key=lambda a:-a['distance']),
                transferClashes=clashes,transferMinDistance=distance,warnings=flags)


def review(prepared,raw,engine,tag,confidence=None):
    info,mol,ref = prepared
    names = rank._names(mol,info['smiles'],engine)
    elements = {n:a.GetSymbol().upper() for n,a in zip(names,mol.GetAtoms())}
    ca,xyz = rank._block(raw,info['sequence'],elements,engine)
    rank._check_geometry(mol,xyz)
    atoms,positions = _all_atoms(raw)
    distance,clashes,contacts = _distances(atoms,positions,xyz)
    flags = []
    if clashes:
        flags.append('Short protein–ligand contacts below 2 Å. Inspect the predicted coordinates.')
    if not contacts:
        flags.append('No protein–ligand heavy-atom contacts within 4 Å.')
    reference = compare(ref,ca,xyz,mol,names,contacts) if ref else None
    return dict(tag=tag,sha256=sha(raw),minDistance=distance,clashes=clashes,contacts=len(contacts),
                contactPositions=sorted(contacts),confidence=confidence,reference=reference,warnings=flags,
                atomMap=names,proteinChain='A',ligandChain='B',units='angstrom')


if __name__ == '__main__':
    try:
        raw = sys.stdin.buffer.read(1_000_001)
        require(len(raw)<=1_000_000, 'Input too large.')
        print(json.dumps(prepare(json.loads(raw))[0],allow_nan=False))
    except Exception as exc:
        print(json.dumps(dict(error=str(exc)[:350] or 'Cannot prepare the selected complex.')))
        sys.exit(1)
