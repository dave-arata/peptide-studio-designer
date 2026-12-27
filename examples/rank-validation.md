# Choosing among long CDR-H3 models

The question for 0.15 was whether a different ranking could select a better loop from the same candidates. **The median decreased in all three seed groups, but the primary test was mixed.** In the primary group, the new choice was closer to the experimental structure for four antibodies, farther away for four and identical for one. A few large errors increased the mean from 5.14 to 5.38 Å. The nine antibodies provide limited evidence about performance on a new target.

## Primary test

The [independent panel](rank-panel/README.md) includes six complexes with antigen and three unbound Fabs. The measured loops have 15, 16 or 18 residues. No H3, heavy variable or light variable sequence is identical to a sequence from the twelve earlier examples. Related sequences and antigens remain possible.

All errors below are Cα RMSD in Å, measured in the fixed framework frame. Lower values are better. The first three columns of errors show actual selection strategies. **Closest available** uses the reference to find the best possible choice after the search. It estimates the remaining opportunity for ranking improvement.

| PDB | H3 length | 0.14 first shown | Lowest penalty across runs | 0.15 overall pick | Closest available | Picked seed / model |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [3GIZ](https://www.rcsb.org/structure/3GIZ) | 15 | 5.41 | 4.26 | 4.26 | 4.08 | 15 / 1 |
| [6YIO](https://www.rcsb.org/structure/6YIO) | 15 | 4.45 | 2.73 | 2.73 | 2.19 | 15 / 1 |
| [4UV7](https://www.rcsb.org/structure/4UV7) | 15 | 5.72 | 5.17 | 3.97 | 3.97 | 13 / 3 |
| [1DQD](https://www.rcsb.org/structure/1DQD) | 16 | 6.21 | 9.15 | 9.15 | 5.49 | 14 / 1 |
| [5E94](https://www.rcsb.org/structure/5E94) | 16 | 3.94 | 15.54 | 3.94 | 2.93 | 13 / 1 |
| [5Y9J](https://www.rcsb.org/structure/5Y9J) | 16 | 4.30 | 4.30 | 7.54 | 4.08 | 13 / 3 |
| [8JEO](https://www.rcsb.org/structure/8JEO) | 16 | 8.22 | 6.90 | 3.97 | 3.95 | 15 / 1 |
| [5GGU](https://www.rcsb.org/structure/5GGU) | 18 | 4.42 | 4.42 | 6.95 | 4.42 | 15 / 5 |
| [6JBT](https://www.rcsb.org/structure/6JBT) | 18 | 3.60 | 5.96 | 5.92 | 2.80 | 14 / 1 |
| **Median** | | **4.45** | **5.17** | **4.26** | **3.97** | |

The largest improvement was 8JEO. For 5Y9J, the new choice missed a substantially better model already present in the pool. In 1DQD even the closest available loop had 5.49 Å error. Those last two cases point to separate problems in ranking and sampling.

## Repeated searches

The initial group used seeds 13–15. After seeing that result we repeated the test on the same nine structures with seeds 16–18 and 19–21, without changing the ranking rule. Each row below compares nine antibodies. The repeats test sensitivity to the random starts. They do not increase the sample size to 27 antibodies.

| Seeds and raw results | Median 0.14 | Median 0.15 | Mean 0.14 | Mean 0.15 | Better / tied / worse | Median paired change and 95% interval |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [13–15](rank-validation.json) | 4.45 | 4.26 | 5.14 | 5.38 | 4 / 1 / 4 | 0.00 [−1.76, 2.94] |
| [16–18](rank-validation-16.json) | 6.42 | 5.63 | 6.62 | 5.49 | 5 / 1 / 3 | −0.87 [−2.07, 0.59] |
| [19–21](rank-validation-19.json) | 4.68 | 3.87 | 5.82 | 4.66 | 5 / 0 / 4 | −0.70 [−4.96, 1.07] |

For the paired change we subtract the original pick's error from the overall pick's error for each antibody, then take the median. This can differ from subtracting the two medians. We resampled the nine pairs with replacement 10,000 times using seed 1500. Every interval includes zero. Taking the median across groups for each antibody first gives an exploratory panel median of 5.28 Å with the original pick and 4.26 Å with the overall pick.

Only one of the 27 overall picks had another seed within 2 Å. This cutoff is a descriptive flag. With so little close agreement we cannot estimate a useful probability of correctness from it. Even the closest primary model for each antibody exceeded 2 Å. Treat the shapes as exploratory, particularly when no other run supports the pick.

## Design and controls

1. We used the [seven earlier structures](loop-panel/README.md) for development. We fixed the ranking formula before inspecting the independent results. Neither antibody identifiers nor the coordinates of the original mobile residues are scoring inputs. Complete, observed, standard residue templates and both flanking anchors are required.
2. Each job uses three Guided seeds, 128 starts and five retained models per seed. The primary comparison reruns the original job separately and requires exact agreement of the returned per-seed lists, including all coordinates, penalties and clashes. For the sensitivity groups we read the original and pooled choices from a single job. Each comparison shares the same search budget and candidate pool. Ranking adds a scoring pass. We did not enforce equal elapsed time.
3. Version 0.14 opened the first model of the first successful seed. This is the primary baseline. The lowest geometry penalty over all seeds is an additional comparison. The 0.14 release report used a median of first-ranked errors across three runs for its sampler study. That statistic cannot select a single model without experimental coordinates.
4. The worker counts mobile and fixed protein residue pairs with a minimum heavy-atom separation of at least 3 Å and below 4.5 Å, excluding the anchors and heterogens. Each pair contributes once. For each candidate, take the closest Cα trace from each other successful seed and calculate the root mean square of those distances, D. Support counts how many other seeds have a match within 2 Å.
5. The score is the difference between the maximum contact count in the pool and the candidate's count, plus its geometry penalty divided by loop length, plus 2 × D, plus 100 × the count of severe clashes. Lower scores rank first. Ties break by seed and original rank. This heuristic uses structural agreement, a general idea also explored in [protein model clustering](https://pubmed.ncbi.nlm.nih.gov/15011258/). The formula and thresholds are specific to Designer. The score has no binding energy or affinity interpretation.
6. The reference positions are used for evaluation after scoring. We use the root mean square of corresponding Cα distances without fitting the mobile residues. Backbone distances include N, Cα, C and O. No seed failed. The three groups contain 405 retained predictions across 81 seed searches, excluding the primary duplication check. The environment is fixed to each structure's observed context. Unbound Fab tests reconstruct the unbound loop.

## Reproduce

Open **Tools → Predict loop conformations → Long CDR-H3 · test the ranking**. Select a seed group and a PDB code. The tool opens the structure separately with its CDR-H3 and starting seed selected. Leave **Rank models across runs** enabled. Release the held task in Compute Scheduler. Compare **Top pick** with **0.14 pick**. Selecting a seed under **View** restores its original order.

From the Designer source folder, validate all stored results offline with Python 3.10+.

```powershell
python -B rank_panel.py
foreach ($seed in 13,16,19) { python -B rank_validation.py --seed $seed }
```

To rerun the predictions on Windows, use Node and an installed [0.15 Scheduler checkout](https://github.com/dave-arata/peptide-studio-compute-scheduler/tree/ec9d28c8cc94b62f11e00b43a20015b47c5207ee) with its configured virtual environment. The runner deliberately rejects newer sampler digests. Use a separate checkout to reproduce the archived study. Adjust the path as needed. Only temporary local CPU queues are used.

```powershell
foreach ($seed in 13,16,19) {
  python -B rank_validation.py --scheduler ..\peptide-studio-compute-scheduler --seed $seed --parallel 2
}
```

The runner checks the sampler digest against the 0.14 release, verifies both engine hashes throughout the run, then compares the new report with the saved JSON. Numerical environments can change low-order floating-point values or break near ties differently. Use `--write` only to deliberately replace a report. The JSON includes a digest of each pool, all retained ranks, errors, scores, seed identities, support and clash counts.
