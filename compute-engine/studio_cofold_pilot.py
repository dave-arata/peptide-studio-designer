"""Prepare paired public cofold inputs offline. Never invoke a prediction engine."""
from pathlib import Path

import studio_state_study as study
from studio_recovery import atomic, encode, require, sha

KIND = 'analysis_cofold_pilot'
LABEL = 'Public cofold smoke test'
LETTERS = dict(zip('ALA CYS ASP GLU PHE GLY HIS ILE LYS LEU MET ASN PRO GLN ARG SER THR VAL TRP TYR'.split(),
                   'ACDEFGHIKLMNPQRSTVWY'))


def specs():
    return [dict(id=KIND, title='Chai-1 and Boltz-2 input export', resource='cpu', env='dock',
                 pausable=False, presets=[],
                 description='Write four public protein and small-molecule input pairs. Local CPU only. No inference or downloads.',
                 fields=[dict(key='protocol', kind='choice', label='Export', options=[LABEL], default=LABEL,
                              help='Observed sequences only. Review missing positions in README.md before use.')])]


def validate(kind, p):
    require(kind == KIND and p == dict(protocol=LABEL), 'Select the public cofold smoke test.')
    study.protocol()
    require((study.STUDY/'inputs.json.gz').is_file(), 'Restore the public state-study input archive.')


def observed(pdb):
    """Read each observed author position once, with no guessed residues or renumbering."""
    positions = {}
    ca = set()
    for line in pdb.splitlines():
        if not line.startswith('ATOM  ') or line[21:22] != 'A':
            continue
        number = int(line[22:26])
        name = line[17:20]
        require(line[26:27] == ' ' and name in LETTERS, 'Unexpected insertion code or nonstandard residue.')
        require(not positions or number >= next(reversed(positions)), 'Residues out of order.')
        require(positions.setdefault(number, name) == name, 'Conflicting residue identities.')
        if line[12:16].strip() == 'CA':
            require(number not in ca, 'Repeated alpha carbon.')
            ca.add(number)
    require(positions and ca == positions.keys(), 'Incomplete chain A. Review missing alpha carbons.')
    ids = list(positions)
    gaps = [dict(left=a, right=b, missing=list(range(a+1, b))) for a,b in zip(ids, ids[1:]) if b > a+1]
    return ''.join(LETTERS[v] for v in positions.values()), ids, gaps


def component(block, count):
    from rdkit import Chem
    mol = Chem.MolFromMolBlock(block)
    require(mol is not None and mol.GetNumAtoms() == count, 'Invalid CCD graph.')
    smiles = Chem.MolToSmiles(mol, isomericSmiles=True)
    check = Chem.MolFromSmiles(smiles)
    require(check is not None and Chem.MolToSmiles(check, isomericSmiles=True) == smiles, 'SMILES round trip failed.')
    return smiles


def commands(stem):
    # Separate output directories prevent Boltz from reusing an earlier prediction.
    boltz = (f'boltz predict boltz/{stem}.yaml --model boltz2 --seed 149 --diffusion_samples 5 '
             '--sampling_steps 200 --output_format mmcif --out_dir results/')
    return dict(boltz=boltz+'plain', potentials=boltz+'potentials --use_potentials',
                chai=f'chai-lab fold chai/{stem}.fasta results/chai/{stem} --seed 149 --num-diffn-samples 5')


INTRO = """# Public cofold smoke test

This export contains inputs only. No predictions, affinity scores or accuracy results were computed.
These four previously inspected complexes contain small molecules. They cannot validate peptide
docking or generalization to unseen proteins. Model training overlap is unknown.

Each protein is the observed unbound chain A, in author order. Terminal coverage is unknown.
At any numbering gap the two flanking residues become neighbors in the exported text.
No missing residues were inferred. Check construct continuity before interpreting a prediction.
Boltz uses the CCD code to retain ligand atom names for coordinate checks. Chai uses the
isomeric SMILES derived from the frozen CCD ideal molecule. Compare graph and stereochemistry
before interpreting differences across tools. The Boltz CCD cache can differ from the frozen graph.
The inputs omit templates, binding-site hints, waters, metals, experimental poses and external MSAs.
Single-sequence mode is a limited baseline and may reduce accuracy.

## Optional commands on a compatible inference host

Run from this folder with fresh output directories. The exporter uses no network or GPU.
The separate prediction programs may download model weights or databases on first use.
Record program and model versions, hardware and every failed attempt. Keep the same input,
seed and sampling budget for both Boltz runs. Compare the predicted coordinates after fitting
the receptor alone. Model confidence and physical plausibility are separate from pose recovery.

[Boltz input format](https://github.com/jwohlwend/boltz/blob/main/docs/prediction.md) ·
[Chai-1 CLI](https://github.com/chaidiscovery/chai-lab) ·
[Chai-1 FASTA example](https://github.com/chaidiscovery/chai-lab/blob/main/examples/predict_structure.py)
"""


def build():
    from rdkit import rdBase
    panel = study.protocol()
    data = study.material(panel, answers=False)
    require(len(panel['cases']) == 4)
    files, cases, notes = {}, [], [INTRO]
    for case in panel['cases']:
        apo, ccd, _ = case['inputs']
        require(case['chain'] == 'A' and apo.isalnum() and ccd.isalnum())
        src = data[case['code']]
        seq, ids, gaps = observed(src['pdb'])
        require([(g['left'], g['right']) for g in gaps] == [(g['left'], g['right']) for g in src['gaps']],
                'Unexpected numbering or backbone discontinuity.')
        smiles = component(src['mol'], len(src['ligand']))
        stem = apo+'_'+ccd
        yaml, fasta = f'boltz/{stem}.yaml', f'chai/{stem}.fasta'
        files[yaml] = ('version: 1\nsequences:\n  - protein:\n      id: A\n'
                       f'      sequence: "{seq}"\n      msa: empty\n'
                       f'  - ligand:\n      id: B\n      ccd: "{ccd}"\n').encode()
        files[fasta] = f'>protein|name=A\n{seq}\n>ligand|name=B\n{smiles}\n'.encode()
        cmd = commands(stem)
        cases.append(dict(id=stem, receptor=apo, chain='A', ccd=ccd, smiles=smiles,
                          sequenceLength=len(seq), sequenceSha256=sha(seq.encode()), authorPositions=ids,
                          gaps=gaps, inputs=dict(boltz=yaml, chai=fasta), commands=cmd,
                          sources={k:panel['sources'][k] for k in [apo+'.pdb', ccd+'.cif', ccd+'_ideal.sdf']}))
        notes.append(f'### {apo} chain A with {ccd}\n\n{len(seq)} observed residues, author positions {ids[0]}–{ids[-1]}.')
        if gaps:
            for g in gaps:
                notes.append(f"**Gap.** Positions {g['left']+1}–{g['right']-1} are absent. "
                             f"The input joins {g['left']} to {g['right']}.")
        else:
            notes.append('No internal numbering gaps.')
        notes.append('```text\n'+'\n'.join(cmd.values())+'\n```')
        print('PROGRESS', len(cases)*20, 'Prepared', stem, flush=True)
    files['README.md'] = ('\n\n'.join(notes)+'\n').encode()
    manifest = dict(version=1, kind=KIND, protocol=LABEL, exportOnly=True, rdkit=rdBase.rdkitVersion,
                    panelSha256=study.PANEL, inputSha256=panel['inputs'], cases=cases,
                    files={name:sha(payload) for name,payload in files.items()})
    files['manifest.json'] = encode(manifest)
    return files


def run(kind, params, out):
    validate(kind, params)
    files = build()
    out = Path(out)
    for name in ('boltz', 'chai'):
        (out/name).mkdir(parents=True, exist_ok=True)
        require(not (out/name).is_symlink() and (out/name).resolve().parent == out.resolve(),
                'Invalid export destination.')
    for name, payload in files.items():
        atomic(out/name, payload)
    print('PROGRESS 100 Prepared 8 input files. Check the sequence gaps in README.md. No inference ran.', flush=True)


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path, help='New or empty output directory')
    dest = parser.parse_args().output
    if dest.exists() and (not dest.is_dir() or any(dest.iterdir())):
        parser.error('Use an empty output directory.')
    run(KIND, dict(protocol=LABEL), dest)
