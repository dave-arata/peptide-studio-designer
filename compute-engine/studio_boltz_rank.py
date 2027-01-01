"""Compare a verified Designer docking job with a cofolded receptor and ligand.

Only the selected chain sequence and ligand SMILES are sent to the model.
Distances use the receptor C-alpha transform. Ligands are never fitted alone.
"""
import json
from pathlib import Path
import re

import studio_ligand as vina
import studio_link as link
from studio_geometry_study import deviations, symmetry
from studio_recovery import require, rms, sha, superpose

AA = dict(zip('ALA CYS ASP GLU PHE GLY HIS ILE LYS LEU MET ASN PRO GLN ARG SER THR VAL TRP TYR'.split(),
              'ACDEFGHIKLMNPQRSTVWY'))
MAX_CIF = 8_000_000


def _saved(q, job):
    require(isinstance(job, str) and re.fullmatch('[0-9a-f]{32}', job), 'Select a Designer docking job.')
    with q.db() as c:
        row = link.one(c, job)
    require(row and row['tool'] == vina.TOOL and row['state'] == 'Complete',
            'Select a completed Designer docking job.')
    params = json.loads(row['params'])
    link.check(row, params)
    data = link.snapshot(q, row)
    settings = data['settings']
    vina._validate(settings)
    require(data['kind'] == vina.TOOL and data['key'] == row['request'] == link.signature(row, vina.TOOL, settings)
            and all(data[k] == row[k] for k in ('identity', 'revision', 'digest'))
            and settings == json.loads(row['settings'])
            and Path(params['ligand_file']).read_bytes() == settings['ligand'].encode(),
            'The original ligand, revision or docking request has changed.')
    folder = q.folder(row)
    result = vina.verify(link.artifact(row, folder), folder, data)
    protein = vina._protein(Path(params['peptide']).read_bytes().decode(), settings['chains'])
    require((folder/'chain.pdb').read_text(encoding='ascii') == protein,
            'The saved receptor and selected docking chains disagree.')
    return row, settings, result, protein


def _trace(protein):
    import numpy as np
    rows = [line for line in protein.splitlines() if line[12:16].strip() == 'CA']
    coords = np.array([[float(s[i:i+8]) for i in (30, 38, 46)] for s in rows])
    require(len(rows) >= 4 and np.linalg.matrix_rank(coords-coords.mean(0)) == 3,
            'Use a chain with at least four noncoplanar alpha carbons.')
    labels = [s[22:27].strip() for s in rows]
    # Do not silently join distant or unresolved residues into one continuous sequence.
    for i, distance in enumerate(np.linalg.norm(np.diff(coords, axis=0), axis=1)):
        require(2.5 <= distance <= 4.5, 'Repair the backbone break at '+labels[i]+' to '+labels[i+1]+'.')
    return ''.join(AA[line[17:20]] for line in rows), coords


def _ligand(block):
    from rdkit import Chem
    mol = Chem.MolFromMolBlock(block)
    require(mol is not None and 2 <= mol.GetNumAtoms() <= 256 and len(Chem.GetMolFrags(mol)) == 1
            and not mol.GetStereoGroups() and all(a.GetAtomicNum() > 1 and not a.GetIsotope()
            and not a.GetNumRadicalElectrons() for a in mol.GetAtoms()),
            'Use one ordinary connected ligand without isotope labels, radicals or enhanced stereo groups.')
    for atom in mol.GetAtoms():
        atom.SetAtomMapNum(0)
    return mol


def _source(q, job, chain):
    from rdkit import Chem, rdBase
    row, s, result, protein = _saved(q, job)
    if chain is None or (chain == '' and '' not in s['chains']):
        require(len(s['chains']) == 1, 'Select a receptor chain from this docking run.')
        chain = s['chains'][0]
    require(chain in s['chains'], 'Select a chain used for this docking run.')
    selected = vina._protein(protein, [chain])
    seq, target = _trace(selected)
    mol = _ligand(s['ligand'])
    smiles = Chem.MolToSmiles(mol, isomericSmiles=True)
    # Export only sequence and molecular graph. No site hints, reference poses, titles or identity tags.
    yaml = ('version: 1\nsequences:\n  - protein:\n      id: A\n      sequence: "' + seq +
            '"\n      msa: empty\n  - ligand:\n      id: B\n      smiles: ' + json.dumps(smiles) + '\n')
    fasta = '>protein|name=A\n'+seq+'\n>ligand|name=B\n'+smiles+'\n'
    info = dict(id=job, revision=row['revision'], identity=row['identity'], digest=row['digest'],
                request=row['request'], chain=chain, name=s['name'], length=len(seq),
                ligandSha256=sha(s['ligand'].encode()), receptorSha256=sha(selected.encode()),
                poseCount=len(result['poses']), smiles=smiles, yaml=yaml, fasta=fasta,
                yamlSha256=sha(yaml.encode()), fastaSha256=sha(fasta.encode()), rdkit=rdBase.rdkitVersion,
                dockingSha256=row['output'], scoring=s.get('scoring', 'vina'), chains=s['chains'],
                flexible=bool(s.get('flex')), ligandAtoms=mol.GetNumAtoms())
    return info, mol, seq, target, result['poses']


def prepare(q, job, chain=None):
    """Return serialized inputs and provenance without sending files or starting an inference."""
    return _source(q, job, chain)[0]


def _names(mol, smiles, engine):
    """Reconstruct the provider's IDs in original heavy-atom order, never CIF row order."""
    from rdkit import Chem
    exported = Chem.MolFromSmiles(smiles)
    require(exported is not None and Chem.MolToSmiles(mol, isomericSmiles=True) ==
            Chem.MolToSmiles(exported, isomericSmiles=True), 'Ligand SMILES changed the molecular graph.')
    mapping = exported.GetSubstructMatch(mol, useChirality=True)
    require(len(mapping) == mol.GetNumAtoms() == exported.GetNumAtoms(),
            'Cannot verify the exported molecule atom map.')
    full = Chem.AddHs(exported)
    require(engine in ('Boltz-2', 'Chai-1'), 'Unsupported prediction atom-name convention.')
    # boltz-community 2.16.2 data/parse/schema.py numbers each element after canonical ranking with H.
    # chai-lab 0.6.1 data/sources/rdkit.py uses input order; cif_utils.py adds an occurrence suffix.
    order = range(full.GetNumAtoms())
    if engine == 'Boltz-2':
        ranks = Chem.CanonicalRankAtoms(full)
        order = sorted(order, key=lambda i: ranks[i])
    names, counts = {}, {}
    for i in order:
        element = full.GetAtomWithIdx(i).GetSymbol().upper()
        counts[element] = counts.get(element, 0) + 1
        names[i] = element + str(counts[element]) + ('_1' if engine == 'Chai-1' else '')
    return [names[i] for i in mapping]


def _block(raw, seq, elements, engine):
    import gemmi
    import numpy as np
    require(isinstance(raw, bytes) and 0 < len(raw) <= MAX_CIF and b'\0' not in raw,
            'Use one prediction in mmCIF format up to 8 MB.')
    doc = gemmi.cif.read_string(raw.decode('utf8'))
    require(len(doc) == 1, 'Supply a single prediction.')
    table = doc.sole_block().find_mmcif_category('_atom_site.')
    cols = [tag.split('.')[-1].lower() for tag in table.tags]
    required = {'label_atom_id', 'label_comp_id', 'label_asym_id', 'label_seq_id', 'type_symbol',
                'cartn_x', 'cartn_y', 'cartn_z'}
    require(required.issubset(cols) and 0 < len(table) <= 100000, 'Missing prediction atom table.')
    ca, ligand, seen, groups, models = {}, {}, set(), set(), set()
    for row in table:
        atom = dict(zip(cols, map(gemmi.cif.as_string, row)))
        chain, component = atom['label_asym_id'], atom['label_comp_id']
        pos, name = atom['label_seq_id'], atom['label_atom_id']
        element = atom['type_symbol'].upper()
        models.add(atom.get('pdbx_pdb_model_num', '1'))
        require(len(models) == 1 and not atom.get('label_alt_id') and not atom.get('pdbx_pdb_ins_code'),
                'Select one prediction without ambiguous positions.')
        key = (chain, pos, name)
        require(name and key not in seen and chain in ('A', 'B'), 'Duplicate atom or unexpected chain.')
        seen.add(key)
        xyz = np.array([float(atom['cartn_'+axis]) for axis in 'xyz'])
        require(np.isfinite(xyz).all() and np.abs(xyz).max() < 1e5, 'Nonfinite or invalid prediction.')
        if chain == 'A':
            require(pos.isascii() and pos.isdigit() and 1 <= int(pos) <= len(seq) and pos == str(int(pos))
                    and AA.get(component) == seq[int(pos)-1], 'Prediction and receptor sequence differ.')
            if name != 'CA':
                continue
            require(element == 'C', 'Invalid alpha carbon.')
            ca[int(pos)] = xyz
        else:
            groups.add((pos, component, atom.get('auth_seq_id'), atom.get('auth_asym_id')))
            require(len(groups) == 1 and component == ('LIG1' if engine == 'Boltz-2' else 'LIG2'),
                    'Expected the exported single SMILES ligand on chain B.')
            require(elements.get(name) == element, 'Prediction has different atom names or elements.')
            ligand[name] = xyz
        require(float(atom.get('occupancy','1')) == 1, 'Ambiguous occupancy.')
    require(len(ca) == len(seq) and set(ligand) == set(elements), 'Missing receptor or ligand atoms.')
    mobile = np.array([ca[i] for i in sorted(ca)])
    require(np.linalg.matrix_rank(mobile-mobile.mean(0)) == 3, 'Degenerate receptor coordinates.')
    return mobile, np.array([ligand[name] for name in elements])


def _check_geometry(mol, xyz):
    """Reject a named map incompatible with the supplied graph and specified stereochemistry.

    The prediction supplies coordinates, not independent evidence of charge or bond orders.
    Those properties always come from the submitted, hash-bound ligand.
    """
    import numpy as np
    from rdkit import Chem
    periodic = Chem.GetPeriodicTable()
    radii = [periodic.GetRcovalent(a.GetAtomicNum()) for a in mol.GetAtoms()]
    for i in range(len(xyz)):
        for j in range(i):
            relative = np.linalg.norm(xyz[i]-xyz[j]) / (radii[i]+radii[j])
            if mol.GetBondBetweenAtoms(i, j) is not None:
                require(.65 < relative < 1.32, 'Predicted bond lengths disagree with the supplied ligand graph.')
            else:
                require(relative > 1.12, 'Overlapping or incorrectly connected ligand atoms.')
    placed = Chem.Mol(mol)
    conf = placed.GetConformer()
    conf.Set3D(True)
    for i, point in enumerate(xyz):
        conf.SetAtomPosition(i, point)
    probe = Chem.Mol(placed)
    Chem.AssignStereochemistryFrom3D(probe, replaceExistingTags=True)
    for a in mol.GetAtoms():
        if a.GetChiralTag() != Chem.ChiralType.CHI_UNSPECIFIED:
            require(a.GetChiralTag() == probe.GetAtomWithIdx(a.GetIdx()).GetChiralTag(),
                    'A stereocenter changed in the predicted ligand.')
    for b in mol.GetBonds():
        if b.GetStereo() in (Chem.BondStereo.STEREOE, Chem.BondStereo.STEREOZ):
            require(b.GetStereo() == probe.GetBondWithIdx(b.GetIdx()).GetStereo(),
                    'Double bond stereochemistry changed in the predicted ligand.')
    return placed


def _pose_coordinates(pose, mol):
    """Designer Vina output is converted back to the original heavy-atom order."""
    from rdkit import Chem
    candidate = _ligand(pose['mol'])
    def ordered(graph):
        return ([tuple((a.GetAtomicNum(),a.GetFormalCharge(),a.GetIsAromatic())) for a in graph.GetAtoms()],
                sorted((min(b.GetBeginAtomIdx(),b.GetEndAtomIdx()),max(b.GetBeginAtomIdx(),b.GetEndAtomIdx()),
                        b.GetBondTypeAsDouble()) for b in graph.GetBonds()))
    require(ordered(candidate) == ordered(mol), 'Saved Vina pose and submitted atom map disagree.')
    return candidate.GetConformer().GetPositions()


def _compare(info, mol, sequence, target, poses, raw, engine):
    from rdkit import Chem
    names = _names(mol, info['smiles'], engine)
    elements = {name: a.GetSymbol().upper() for name, a in zip(names, mol.GetAtoms())}
    mobile, ligand = _block(raw, sequence, elements, engine)
    transform = superpose(mobile, target)
    fit = rms(transform(mobile), target)
    xyz = transform(ligand)
    placed = _check_geometry(mol, xyz)
    maps = symmetry(mol)
    ranked = []
    for p in poses:
        gap = deviations(_pose_coordinates(p, mol), xyz, maps)[1]
        ranked.append(dict(seed=p['seed'], rank=p['rank'], score=p['score'], agreement=gap,
                           clashPairs=p.get('clashPairs'), poseSha256=sha(p['mol'].encode())))
    # Stable tie break: retain Vina's original seed order and within-seed rank.
    ranked.sort(key=lambda p: p['agreement'])
    counts = {}
    for i, pose in enumerate(ranked, 1):
        seed = pose['seed']
        counts[seed] = counts.get(seed, 0) + 1
        pose.update(agreementRank=counts[seed], overallRank=i)
    flags = []
    if fit > 3:
        flags.append('Receptor fit exceeds 3 Å. Inspect the alignment before interpreting agreement.')
    if len(info['chains']) > 1:
        flags.append('Only the selected receptor chain was modeled. Other docking chains are absent.')
    if info['flexible']:
        flags.append('The receptor fit uses backbone coordinates only. Side chains can differ between poses.')
    return dict({k: v for k,v in info.items() if k not in ('yaml','fasta')},
                engine=engine, fit=fit, atomMap=names, predictionSha256=sha(raw), poses=ranked,
                transformedMol=Chem.MolToMolBlock(placed), symmetries=len(maps), warnings=flags,
                units='angstrom', method='receptor-ca-symmetry-v1',
                note='Ligand agreement in a fixed receptor frame. This does not measure affinity or experimental error.')


def rank(q, job, cif, chain=None, engine='Boltz-2'):
    """Select the nearest existing pose using a preselected prediction, never a bound reference."""
    if isinstance(cif, Path):
        with cif.open('rb') as fp:
            cif = fp.read(MAX_CIF+1)
    return _compare(*_source(q, job, chain), cif, engine)
