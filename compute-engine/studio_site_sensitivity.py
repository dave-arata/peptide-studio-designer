"""Retrospective, fixed-input sensitivity checks using the 0.33 development structures."""
import csv
import gzip
import json
import math
from pathlib import Path

import studio_geometry_study as geom
import studio_microstates as micro
import studio_state_study as study
from studio_recovery import require, sha, encode, atomic

KIND = 'analysis_site_sensitivity'
LABEL = 'Matched ligand and site controls'
RESULT = '2cda5a61455f527c142ad9706a59ab01184f0538d9c6aa7b4a9d692047da6f97'
WEIGHTS = (.1, .5, .9)
SITES = {'dry':(), 'waters':('water',), 'metal':('zinc',), 'both':('water','zinc')}


def specs():
    return [dict(id=KIND, title='Ligand sampling and site sensitivity', resource='cpu', env='dock',
                 description='Compare ring sampling at matched seeds, then vary water and zinc checks on existing poses. Uses the four public 0.33 development targets only.',
                 pausable=False, presets=[], fields=[dict(key='protocol', kind='choice', label='Study',
                 default=LABEL, options=[LABEL], help='Saves a report, CSV tables and JSON. No new docking or affinity scoring.')])]


def validate(kind, p):
    require(kind == KIND and p == dict(protocol=LABEL), 'Select the matched public development controls.')
    study.protocol()
    require((study.STUDY/'results.json').is_file(), 'Install the 0.33 development results to run the site controls.')


def archived():
    raw = (study.STUDY/'results.json').read_bytes().replace(b'\r\n',b'\n')
    require(sha(raw) == RESULT, 'The archived 0.33 results have changed.')
    result = json.loads(raw)
    study.verify(result)
    return result


def rings(mol):
    from rdkit.Chem import HybridizationType
    return [list(ring) for ring in mol.GetRingInfo().AtomRings()
            if len(ring)>=4 and any(mol.GetAtomWithIdx(i).GetHybridization()==HybridizationType.SP3 for i in ring)]


def sample(mol, seed, n):
    # Prefix and extension share the same embedding stream. Optimize all shapes separately.
    from rdkit import Chem
    from rdkit.Chem import AllChem as chem
    h = Chem.AddHs(mol)
    require(chem.MMFFHasAllMoleculeParams(h),'A development ligand lacks MMFF parameters.')
    p = chem.ETKDGv3()
    p.randomSeed = seed
    p.numThreads = 1
    p.enforceChirality = p.useSmallRingTorsions = True
    p.maxIterations = 100
    ids = list(chem.EmbedMultipleConfs(h,numConfs=n,params=p))
    if not ids:
        return []
    energies = chem.MMFFOptimizeMoleculeConfs(h,numThreads=1,mmffVariant='MMFF94s',maxIters=750)
    heavy = Chem.RemoveHs(h)
    rows = []
    for index,(cid,(status,energy)) in enumerate(zip(ids,energies),1):
        if status or not math.isfinite(energy):
            continue
        copy = Chem.Mol(heavy,confId=cid)
        Chem.AssignStereochemistryFrom3D(copy, replaceExistingTags=True)
        if micro._accept(mol,copy):
            rows.append((index, energy, copy.GetConformer().GetPositions()))
    return rows


def distances(trials, selected, ref, maps):
    """Internal shape coverage after ligand-only fitting; never used to rank docking poses."""
    import numpy as np
    if not trials:
        return dict(inWindow=0, bestShape=None, bestRing=None, distinctRingShapes=None)
    floor = min(e for _,e,_ in trials)
    allowed = [xyz for _,e,xyz in sorted(trials,key=lambda t:t[1]) if e-floor <= 8]
    best = min(micro._deviation(xyz,ref[list(m)]) for xyz in allowed for m in maps)
    out = dict(inWindow=len(allowed), bestShape=round(best,6), bestRing=None, distinctRingShapes=None)
    if selected:
        def error(x,y):
            return min(max(micro._deviation(x[r],y[np.asarray(m)[r]]) for r in selected) for m in maps)
        unique = []
        for xyz in allowed:
            if all(error(xyz,older)>=.20 for older in unique):
                unique.append(xyz)
        out.update(bestRing=round(min(error(xyz,ref) for xyz in allowed),6),distinctRingShapes=len(unique))
    return out


def shapes(code, src, answer, seeds):
    from rdkit import Chem
    import numpy as np
    base = Chem.MolFromMolBlock(src['mol'])
    base.RemoveAllConformers()
    ref = np.array([answer['ligand'][name] for name in sorted(src['ligand'])])
    require(ref.shape==(base.GetNumAtoms(),3),'CCD reference atom count differs.')
    records = []
    for index,(mol,kind,reason,smiles) in enumerate(micro._hypotheses(base,4),1):
        selected = rings(mol)
        permutations = geom.symmetry(mol)
        for seed in seeds:
            n = 48 if selected else 16
            trials = sample(mol, seed, n)
            short = distances([a for a in trials if a[0]<=16],selected,ref,permutations)
            extended = distances(trials,selected,ref,permutations) if selected else short
            records.append(dict(code=code, seed=seed, state=index, kind=kind, reason=reason, smiles=smiles,
                                charge=Chem.GetFormalCharge(mol), ringCount=len(selected), attempted=n,
                                accepted=len(trials), **{'prefix'+k[0].upper()+k[1:]:v for k,v in short.items()},
                                **{'expanded'+k[0].upper()+k[1:]:v for k,v in extended.items()}))
    return records


def eligible(pose, active):
    return (pose['valid'] and pose['strain'] is not None and pose['strain']<=10 and all(
        s['distance'] >= (2.35 if s['kind']=='water' else 1.75)
        for s in pose['sites'] if s['kind'] in active))


def site_choices(row, attempt):
    lookup = {p['key']:p for s in attempt['searches'].values() for p in s['poses']}
    pool = [lookup[key] for key in attempt['pools']['diverse']]
    rows = []
    for policy,active in SITES.items():
        ordered = sorted(pool,key=lambda p:(not eligible(p,active),p['vina'],p['key']))
        if policy=='both':
            require([p['key'] for p in ordered]==attempt['orders']['prepared'],'Site screen does not reproduce 0.33.')
        winner = ordered[0]
        rows.append(dict(code=row['code'], seed=attempt['seed'], policy=policy, availableWater=len(row['waters']),
                         availableZinc=len(row['ions']), total=len(ordered), passes=sum(eligible(p,active) for p in ordered),
                         first=winner['key'], changedFromDry=bool(rows and winner['key']!=rows[0]['first']),
                         error=winner['symmetry'], hit=winner['symmetry']<=2))
    return rows

def votes(row, attempt, manifest, maps):
    # Two chemical states were searched for this trial. Never pool raw scores across formal charges.
    if attempt['choice'] not in ('protonation','tautomer'):
        return []
    import numpy as np
    name = row['code']+'-'+str(attempt['seed'])+'.json.gz'
    data = gzip.decompress((study.STUDY/'predictions'/name).read_bytes())
    require(sha(data)==manifest['files'][name],'Archived pose coordinates changed.')
    original = json.loads(data)
    models = ['primary','variant']
    pools = [original['searches'][m]['poses'] for m in models]
    coords = {p['key']:p['xyz'] for poses in pools for p in poses}
    allowed = original['pools']['diverse']
    states = [original['searches'][m]['state'] for m in models]
    outcome = {p['key']:p['symmetry'] for m in models for p in attempt['searches'][m]['poses']}
    support = []
    for poses in pools:
        # Equal total mass per state before mixing, inverse within-state rank weighting.
        weight = np.array([1/p['id'] for p in poses])
        weight /= weight.sum()
        near = np.array([[geom.deviations(coords[k],p['xyz'],maps)[1]<=2 for p in poses] for k in allowed])
        support.append(near @ weight)
    rows = []
    for prior in WEIGHTS:
        scores = (1-prior)*support[0] + prior*support[1]
        winner = allowed[int(scores.argmax())]
        rows.append(dict(code=row['code'], seed=attempt['seed'], alternative=attempt['choice'],
                         inputCharge=states[0]['charge'], alternateCharge=states[1]['charge'],
                         assumedAlternativeWeight=prior, first=winner, support=round(float(scores.max()),6),
                         error=outcome[winner], hit=outcome[winner]<=2))
    return rows


def summary(shapes, sites, priors):
    paired = [s for s in shapes if s['ringCount'] and s['prefixBestRing'] is not None and s['expandedBestRing'] is not None]
    table = {}
    for name in SITES:
        cases = [s for s in sites if s['policy']==name]
        table[name] = dict(trials=len(cases), passes=sum(s['passes'] for s in cases),
                           changed=sum(s['changedFromDry'] for s in cases), recovered=sum(s['hit'] for s in cases))
    changes = {}
    for p in priors:
        changes.setdefault((p['code'],p['seed']),set()).add(p['first'])
    return dict(stateSeedRows=len(shapes),attempted=sum(s['attempted'] for s in shapes),
                accepted=sum(s['accepted'] for s in shapes), ringRows=len(paired),
                ringTargets=sorted(set(s['code'] for s in paired)),
                ringExpanded=sum(s['expandedDistinctRingShapes']>s['prefixDistinctRingShapes'] for s in paired),
                ringCloser=sum(s['expandedBestRing']<s['prefixBestRing'] for s in paired),
                alternatives=len(changes), changedByWeight=sum(len(v)>1 for v in changes.values()), siteChoices=table)


def notes(s):
    return f"""# Development controls on the four 0.33 targets

## Sampling

{s['accepted']} of {s['attempted']} attempted conformers converged and passed stereo checks across {s['stateSeedRows']} state and seed combinations. All alternatives receive seeds 149, 401 and 613. RDKit ETKDGv3 uses small-ring torsions and MMFF94s relaxation. State-specific windows include energies within 8 kcal/mol of the best sampled value for that budget.

For rings with at least four atoms and one sp3 center, compare the first 16 embeddings with the full 48. Greedily count distinct shapes in energy order using a 0.20 Å maximum per-ring RMSD threshold after ring-only fitting. {s['ringExpanded']} of {s['ringRows']} eligible comparisons found more distinct ring shapes and {s['ringCloser']} improved the closest experimental ring fit. Eligible structures were {', '.join(s['ringTargets'])}. The energy window can shift when a new minimum appears. Shape upper bounds use the known ligand, ignore placement and do not measure docking recovery.

## Fixed-coordinate checks

Use exactly the diverse pose pool from 0.33. Prioritize valid geometry and strain ≤10 kcal/mol, optionally requiring 2.35 Å clearance to conserved water oxygen or 1.75 Å to zinc, then keep the archived score ordering. Every trial stays in the table, including receptors without that site. The combined screen reproduces the archived ordering.

| Clearance checks | Passing pose entries | Changed first pose vs dry | First poses within 2 Å |
| --- | ---: | ---: | ---: |
""" + ''.join(f"| {label} | {r['passes']} | {r['changed']} | {r['recovered']}/{r['trials']} |\n"
             for label,r in s['siteChoices'].items()) + f"""
No receptor or ligand was redocked. These tests vary geometric flags alone. Dedicated hydrated docking, zinc-specific force fields and protonation-dependent receptor preparation remain untested.

## Alternative-state sensitivity

{s['changedByWeight']} of {s['alternatives']} available chemical-state pairs changed their selected pose between assumed alternative weights of 10%, 50% and 90%. Each original search contributes one unit of support split in proportion to inverse rank among its returned poses. For each retained candidate, add up support within 2 Å in the receptor frame using the original CCD symmetry map. Combine these two within-state supports by the assumed weights. Resolve ties in retained order. Never mix raw scores for this calculation. Only original searches with a different protonation state or tautomer are eligible. Zero pairs indicates unavailable prediction files.

These weights are hypothetical. No pKa, physiological population, fitted cross-charge calibration or binding affinity was estimated. This is an exploratory reuse of inspected structures with different seeds for the two original searches. Matched-seed conformer generation above does not change those earlier searches. No default has been changed.
"""


def run(kind,p,out):
    from rdkit import Chem,rdBase
    validate(kind,p)
    protocol = study.protocol()
    sources = study.material(protocol)
    answers = study.material(protocol,True)
    data = archived()
    path = study.STUDY/'predictions/predictions.json'
    manifest = None
    if path.is_file():
        raw = path.read_bytes().replace(b'\r\n',b'\n')
        require(sha(raw)==data['trialHash'],'Prediction manifest changed.')
        manifest = json.loads(raw)
    poses, weights, records = [], [], []
    for i,row in enumerate(data['rows']):
        code = row['code']
        print('PROGRESS',5+22*i,'Checking matched seeds for',code,flush=True)
        src = sources[code]
        maps = geom.symmetry(Chem.MolFromMolBlock(src['mol']))
        for a in row['attempts']:
            poses.extend(site_choices(row,a))
            if manifest:
                weights.extend(votes(row,a,manifest,maps))
        records.extend(shapes(code,src,answers[code],protocol['seeds']))
    out = Path(out)
    totals = summary(records,poses,weights)
    for name,rows in [('shapes',records),('sites',poses),('weights',weights)]:
        if rows:
            with (out/(name+'.csv')).open('w',encoding='utf8',newline='') as stream:
                writer=csv.DictWriter(stream,fieldnames=list(rows[0]))
                writer.writeheader()
                writer.writerows(rows)
    atomic(out/'sensitivity.json',encode(dict(version=1,kind=KIND,rdkit=rdBase.rdkitVersion,
           panel=study.PANEL,results=RESULT,predictions=data['trialHash'] if manifest else None,
           summary=totals,shapes=records,sites=poses,weights=weights)))
    atomic(out/'report.md',notes(totals).encode())
    print('PROGRESS 100 Saved development controls and limitations in report.md',flush=True)
