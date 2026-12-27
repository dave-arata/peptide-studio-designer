# Antibody loop recovery in Designer 0.13.0

The question is how closely the search can reconstruct one observed loop given its sequence, fixed flanks and crystal environment. The test leaves the other five loops, framework, partner domain and antigen in place. It cannot establish accuracy for an unbound antibody, an unseen scaffold or a sequence-only prediction.

## Inputs

- [1JHL, D11.15 Fv with pheasant egg lysozyme](https://www.rcsb.org/structure/1JHL) is the held-out test. The method was frozen before running these six loops. The original [PDB file](1JHL.pdb) has SHA-256 c5f395f98351cf820e39265e49a4029ad184be83b283100172db67d65ed58774. Chains H and L are the variable domains.
- [1BVK, HuLys11 with lysozyme](https://www.rcsb.org/structure/1BVK) is a related-framework control. All six IMGT loop sequences match 1FDL, which was used in development. Report this control separately. The original PDB file has SHA-256 a62064415a6629c35710cb7f597a6940c2f6e22022ad548285b716e386832e02. The [excerpt](1BVK.pdb) retains the original ATOM and TER records for the first complex (A light, B heavy, C lysozyme) with a new title and provenance remark. It omits the second copy, waters and nonprotein records.
- Coordinates are from the [wwPDB archive](https://www.wwpdb.org/about/usage-policies) under CC0. [1JHL numbering](1JHL-domains.json) and [1BVK numbering](1BVK-domains.json) were computed on observed sequences with ANARCII 2.0.8 through isolated Scheduler CPU jobs. CDRs use IMGT ranges 27–38, 56–65 and 105–117 including observed insertions. The PDB and numbering file hashes are checked in the reproduction script.

## Method

The UI first checks the observed topology and occupancy. The solver omits all mobile coordinates from initialization and ranking. It receives ideal heavy-atom templates from isolated tripeptides. A regression test scrambles the original loop coordinates and checks that the predicted coordinates remain identical.

Each search uses seed 13, 128 starts and at most five models. The worker samples eight backbone torsion basins, sets proline φ to −65°, constrains ω near trans and closes the chain by damped least squares. The left anchor defines the carbonyl plane. The predicted right N and Cα must fit the fixed atoms with an RMS error of at most 0.04 Å. The worker jointly compares discrete side-chain orientations across the loop, retaining a bounded set of partial assignments. It refines promising backbones, closes and packs them again, and sorts by a penalty for torsions, closure and steric overlap. Models within 0.5 Å Cα RMSD of an earlier retained model are omitted. Details are in [the CPU worker](https://github.com/dave-arata/peptide-studio-compute-scheduler/blob/main/studio_loop_model.py).

After ranking, Designer evaluates displacement against the experimental loop in the fixed framework coordinate system. There is no separate loop fit. Cα RMSD uses one point per residue. Backbone RMSD uses N, Cα, C and O. The closest of five is retrospective and unavailable for a new prediction. Clashes are counted heavy-atom pairs below 2 Å subject to the worker's covalent exclusions. These counts are a limited screen for severe overlap.

## Observations

All distances are in Å. The last column records clashes for model 1.

| Structure | Loop | Length | First Cα | First backbone | Closest Cα | Clashes |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1JHL | H1 | 8 | 4.26 | 4.26 | 2.92 | 0 |
| 1JHL | H2 | 8 | 1.86 | 1.91 | 1.86 | 0 |
| 1JHL | H3 | 11 | 6.55 | 6.52 | 5.93 | 1 |
| 1JHL | L1 | 6 | 2.94 | 3.01 | 2.33 | 0 |
| 1JHL | L2 | 3 | 0.85 | 1.21 | 0.72 | 0 |
| 1JHL | L3 | 9 | 4.79 | 4.76 | 3.33 | 4 |
| 1BVK | H1 | 8 | 3.46 | 3.49 | 3.46 | 0 |
| 1BVK | H2 | 7 | 1.72 | 1.79 | 1.72 | 0 |
| 1BVK | H3 | 10 | 3.45 | 3.57 | 3.45 | 0 |
| 1BVK | L1 | 6 | 2.44 | 2.47 | 0.96 | 0 |
| 1BVK | L2 | 3 | 0.66 | 1.09 | 0.19 | 0 |
| 1BVK | L3 | 9 | 3.92 | 4.03 | 2.63 | 0 |

On 1JHL, median first-model Cα RMSD was 3.60 Å. Only H2 and L2 were within 2 Å. Even the closest H3 model missed by 5.93 Å, so changing the ranking alone would not recover it. On 1BVK the median was 2.94 Å. L1 illustrates a ranking error because the ensemble contained a solution within 1 Å but its top model was 2.44 Å away. The sample is too small and correlated to estimate general accuracy. Model rank is neither a confidence interval nor a physical energy.

## Reproduction

The bundled [1JHL results](loop-validation.json) and [1BVK results](loop-validation-1BVK.json) retain every rank. From Designer run the following with an installed Windows Scheduler. Substitute the path to its source directory. Each command creates a fresh disposable queue, submits six held CPU tasks, releases them locally and prints the results. Add `--write` only to replace the bundled results in your own copy. Numerical differences between CPU libraries may change marginal rankings.

~~~powershell
python -B loop_validation.py --scheduler ..\peptide-studio-compute-scheduler
python -B loop_validation.py --scheduler ..\peptide-studio-compute-scheduler --code 1BVK
~~~

Running without `--scheduler` checks input hashes and prints the saved summary. For background on evaluating loop recovery in a fixed crystal environment, see [the homology modeling and loop prediction study](https://pubmed.ncbi.nlm.nih.gov/24619874/) and the [RosettaAntibody assessment](https://pubmed.ncbi.nlm.nih.gov/24519881/). This small test does not reproduce those protocols or compare their performance.
