# How well does Designer reconstruct CDR-H3?

**The first-ranked model improved on five of seven antibodies.** The median Cα error across antibodies was 6.55 Å with Classic and 4.84 Å with Guided. Lower is better. The 15-residue loop improved by 4.84 Å, while the 16-residue loop got worse by 0.36 Å. Even after the improvement, the median first-ranked error exceeded 5 Å for every loop of 13 or more residues.

## Results on previously unused H3 sequences

Each cell reports the median over three seeds, in Å. **First** uses the model the program ranked first. **Closest** uses the lowest Cα RMSD among the retained models in each run. Choosing that model requires the reference coordinates. **Spread** compares all three first-ranked predictions with one another. It is computed once per antibody and method.

| PDB | Length | Classic first | Guided first | Classic closest | Guided closest | Classic spread | Guided spread |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [1MLC](https://www.rcsb.org/structure/1MLC) | 9 | 4.47 | 1.79 | 3.06 | 0.92 | 3.52 | 1.63 |
| [4G3Y](https://www.rcsb.org/structure/4G3Y) | 11 | 4.84 | 4.84 | 4.84 | 2.63 | 5.43 | 3.98 |
| [5TRU](https://www.rcsb.org/structure/5TRU) | 11 | 5.87 | 2.66 | 4.84 | 1.98 | 5.01 | 3.58 |
| [3SQO](https://www.rcsb.org/structure/3SQO) | 11 | 6.55 | 4.36 | 5.47 | 4.01 | 6.84 | 4.59 |
| [1YY9](https://www.rcsb.org/structure/1YY9) | 13 | 6.84 | 5.74 | 5.06 | 3.74 | 7.52 | 3.31 |
| [1FBI](https://www.rcsb.org/structure/1FBI) | 15 | 9.97 | 5.13 | 5.66 | 2.91 | 6.74 | 5.39 |
| [1BJ1](https://www.rcsb.org/structure/1BJ1) | 16 | 10.80 | 11.16 | 7.59 | 4.27 | 6.86 | 7.60 |

The median **paired** change in first-ranked Cα error was −2.18 Å. We calculated Guided minus Classic separately for each antibody before taking the median. The central 95% bootstrap interval was −3.21 to 0.00 Å using 10,000 resamples of seven antibodies with replacement, random seed 1400. The interval includes zero. The panel is small, and the three runs per antibody do not count as three independent antibodies. A difference between the two group medians answers a different question.

1BJ1 shows the main problem. Guided sampled a closer alternative in the retained set, but ranked a poor model first in two runs. Its first-ranked Cα errors were 11.37, 11.16 and 4.10 Å. The next validation should test ranking on new, long loops. All 21 Guided first-ranked models passed the worker's count of severe overlaps, compared with 17 of 21 Classic models. A zero count cannot establish that the loop is correct.

## What the comparison measures

- The [panel and split](loop-panel/README.md) were fixed before scoring. No H3 sequence repeats among the seven antibodies or matches the five earlier complexes. Similar frameworks and shared antigens remain possible. The earlier 1JHL development control is in the [raw results](h3-validation.json) and excluded from every panel estimate.
- Designer selects the IMGT heavy-chain CDR3 interval. It checks the input for intact bonds and complete atom names and supplies idealized residue templates. The search uses the sequence, fixed anchors and surrounding bound complex. It omits all positional coordinates of the selected loop from sampling and packing. This is local reconstruction with an observed environment. It does not evaluate prediction from sequence alone, an unbound structure or a missing segment.
- Both methods used seeds 13, 14 and 15 with 128 backbone starts and up to five distinct models per seed. Classic used three individual Scheduler jobs per antibody. Guided used one three-seed job. Both methods used the same starting budget. Guided can spend more time on refinement. All 42 panel runs and six control runs returned models. An antibody missing any of its six results would be shown separately and excluded from the paired summary.
- Guided mixes ordinary backbone starts with hairpin starts for segments of at least seven residues whose anchor Cα atoms are under 9 Å apart. The fraction is approximately 60%, or 80% for the cysteine/tryptophan flank pattern. For those flanks it adds soft preferences for a bend at the return strand. The geometric descriptors draw on [Weitzner, Dunbrack and Gray, The origin of CDR H3 structural diversity](https://pmc.ncbi.nlm.nih.gov/articles/PMC4318709/). The mixture, weights, thresholds and application to these flanks are implementation choices. Extended shapes remain possible. Guided refines a larger set and can repeat refinement and packing after an overlap.
- Ranking uses a geometric penalty, with no observed-loop RMSD term. Nonlocal heavy-atom pairs closer than 2 Å contribute to the reported clash count. Scores are meaningful within a search. For the error calculation the fixed framework already defines the common coordinate frame. We compute the root mean square of corresponding Cα distances with no additional fit of the loop. Backbone errors use N, Cα, C and O. Spread is the root mean square of all pairwise first-ranked Cα RMSDs in that frame. It describes repeatability and has no calibrated confidence interpretation.

## Reproduce the comparison

Open **Tools → Predict loop conformations → CDR-H3 accuracy** in Designer. Click any PDB code to load its experimental complex and select the measured H3. For a manual comparison, run Guided with three seeds starting at 13 and Classic separately at 13, 14 and 15. Use 128 starts and keep five. Release each held job in Compute Scheduler. Review the first row for each seed in the Cα column. The reference complex stays unchanged.

From a Designer source checkout, run the first two commands to verify the included data offline. The third command runs the full experiment on Windows using Node, Python 3.10+ and a configured [Scheduler checkout](https://github.com/dave-arata/peptide-studio-compute-scheduler) with its own virtual environment. Adjust the path as needed. Jobs are released only in temporary copies of the Scheduler. Use `--write` to replace the saved JSON after a deliberate rerun.

```powershell
python -B loop_panel.py
python -B h3_validation.py
python -B h3_validation.py --scheduler ..\peptide-studio-compute-scheduler --parallel 2
```

The JSON records the coordinate hashes, engine SHA-256 with LF line endings, seed plan, every retained rank, backbone and Cα errors, closure errors, scores, clash counts and spread. Numeric values near a tie can change with the numerical environment. [Earlier Classic controls](loop-validation.md) use a different test set and should be reported separately.
