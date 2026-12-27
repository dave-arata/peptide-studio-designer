# External editor check · Designer 0.19.0

How often does the existing side-chain editor return a rotated site to its experimental χ1 angle? The first side-chain angle returned within 30° in **111 of 192** trials. Another 68 finished outside that range. Thirteen sites lacked a usable reference or were unavailable in the editor. All thirteen count as non-recoveries.

This checks a specific geometric operation. It cannot establish biological activity, ligand affinity, or the true conformation of a new protein. The starting coordinates supply most of the answer. The overlap score can favor more than one orientation.

## Reproduce offline

From the Designer source folder, run `node external-study/check.mjs` with Node.js 22 or later. The recorded run used Node.js 24.14.0. The check uses the production parser and editor, verifies all structure excerpts and compares every result and exported CSV row against the recorded output. It requires no installed packages, device queue or internet access.

[Protocol](panel.json) · [All trials and failures](results.json) · [Investigator table](calibration.csv) · [Script](check.mjs)

The frozen protocol SHA-256 is `e57a2641b5bd6286fbef5be71e76780de92409343e056708ee4baa9d3d23853b` with LF line endings. It set the structures, groups, sites, perturbation, success criterion, failure policy and baseline before scoring. There is no random search. This is a local retrospective benchmark without independent preregistration.

## What the editor was asked to do

1. Keep the protein heavy atoms of all chains. Exclude HETATM records, including ligands, solvent and cofactors. Each deposited protein retains its original coordinates. The paired structures sample different starting geometries. They do not constitute ligand docking or a simulation of binding.
2. Use the heavy chain of each Fab, chain B of insulin and chain A elsewhere. In deposited order, divide the eligible sites into twelve equal intervals and take their midpoint ranks. Exclude insertion codes and Gly, Ala, Pro and Cys. Keep alternate positions and incomplete sites in the trial list. Never substitute an easier site.
3. Measure χ1 independently by projection onto the plane perpendicular to the Cα–Cβ bond. Compare this with the angle displayed by Designer. Starting from a fresh copy for each trial, use Designer to rotate χ1 by +120° and check the applied angle. Invoke its existing single-site packing with refinement. Independently remeasure the resulting coordinates. Reject editor or display disagreements exceeding 0.00001°.
4. Score the shortest absolute circular difference from the deposited angle. A success is at most 30°. Of 179 completed trials all passed the angle arithmetic check, including those that missed the original rotamer. The other 13 lacked a unique measurement at one of the comparison steps.

## Results by structure

Each entry has 12 planned sites. The final column includes sites that could not be measured. Bound and unbound entries for the same protein share one group. The three Fab structures provide supplementary checks because the earlier baseline was estimated in Fabs.

| Group and deposited structure | Recovered | Outside 30° | Unscorable |
| --- | ---: | ---: | ---: |
| [MCPC603 Fab · 1MCP](https://www.rcsb.org/structure/1MCP) | 7 | 5 | 0 |
| [AN02 Fab with hapten · 1BAF](https://www.rcsb.org/structure/1BAF) | 6 | 6 | 0 |
| [J539 Fab · 2FBJ](https://www.rcsb.org/structure/2FBJ) | 7 | 5 | 0 |
| [Trypsin with benzamidine · 3PTB](https://www.rcsb.org/structure/3PTB) | 7 | 2 | 3 |
| [Trypsin without benzamidine · 3PTN](https://www.rcsb.org/structure/3PTN) | 7 | 2 | 3 |
| [Hen lysozyme · 1HEL](https://www.rcsb.org/structure/1HEL) | 6 | 6 | 0 |
| [Hen lysozyme with partially occupied sugar · 1HEW](https://www.rcsb.org/structure/1HEW) | 6 | 6 | 0 |
| [Carbonic anhydrase II with acetazolamide · 3HS4](https://www.rcsb.org/structure/3HS4) | 9 | 3 | 0 |
| [Carbonic anhydrase II without acetazolamide · 2CBA](https://www.rcsb.org/structure/2CBA) | 10 | 2 | 0 |
| [Myoglobin · 1MBN](https://www.rcsb.org/structure/1MBN) | 8 | 4 | 0 |
| [Ribonuclease A · 7RSA](https://www.rcsb.org/structure/7RSA) | 6 | 5 | 1 |
| [Plastocyanin · 1PLC](https://www.rcsb.org/structure/1PLC) | 5 | 4 | 3 |
| [Transthyretin · 1TTA](https://www.rcsb.org/structure/1TTA) | 8 | 2 | 2 |
| [Insulin · 2INS](https://www.rcsb.org/structure/2INS) | 8 | 4 | 0 |
| [Calmodulin · 1CLL](https://www.rcsb.org/structure/1CLL) | 6 | 5 | 1 |
| [Phosphoglycerate kinase · 3PGK](https://www.rcsb.org/structure/3PGK) | 5 | 7 | 0 |

## Check the baseline in Investigator 0.6

The [previous packing study](../independent-study/README.md) recovered 11 of 20 sites. We fixed that **55%** forecast for every new trial. This tests whether the old average carries over to a different collection. A single forecast has no ability to distinguish an easy case from a hard one.

In **Check predictions on held-out groups**, choose **Load CSV** and open [calibration.csv](calibration.csv). Review the fixed baseline and its two source groups before confirming and choosing **Check test groups**. The source is synthetic because we deliberately perturb each site. The reference coordinates come from experiments. The 20 training rows record all baseline outcomes. The 156 test rows cover 13 structures outside the Fab group.

* **91/156 recovered** across test sites (58.3%). Giving each of the ten groups equal weight gives **57.1%**. Averaging within each group first keeps paired structures together.
* Leaving out each whole group in turn gives **54.6–58.8%**. This range describes sensitivity to group choice.
* Investigator's mean group Brier score, the average squared probability error, was **0.2454**. Its exploratory 95% bootstrap interval was **0.2375–0.2525** across 1,000 resamples of whole groups, seed 197. Only one probability bin is occupied. Ten groups and one fixed forecast cannot validate a calibration curve or a ranking model. These results also depend on the small baseline study, whose uncertainty is outside that interval.

## Source integrity

The linked RCSB PDB entries identify the original depositors and citations. The [wwPDB archive policy](https://www.wwpdb.org/about/usage-policies) releases coordinate data under CC0. The bundled `atoms.json.gz` contains only the selected ATOM lines from each entry, LF-separated with an END record. The protocol records SHA-256 hashes of both the original PDB files and the excerpts.

For a separate archive check, save each original file from `https://files.rcsb.org/download/XXXX.pdb` under its uppercase entry ID. Run `node external-study/check.mjs --originals DIRECTORY` to check the raw hashes, rebuild the excerpts and reproduce the results. Revisions to a deposit or line endings will cause the original-file check to fail. The bundled check remains available offline.
