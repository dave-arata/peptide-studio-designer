# Long CDR-H3 reconstruction at equal CPU budgets

The two samplers each received **six seconds of process CPU time per seed**, three seeds per antibody. The test reuses the [nine experimental Fab structures](../examples/sampling-panel/README.md) from the earlier fixed-start study. These are new runs of previously studied structures. The sample includes 16–18 residue H3 loops, five complexes and four unbound Fabs. This comparison cannot establish performance on new antibody families.

## What happened

| Measure | Guided | Long loop |
| --- | ---: | ---: |
| Measured search CPU seconds, all cases | 164.83 | 164.81 |
| Antibodies with a selection | 7/9 | 8/9 |
| Selections based on only two successful seeds | 1 | 1 |
| Median selected Cα RMSD, six matched antibodies | 7.02 Å | 4.31 Å |
| Median closest retained Cα RMSD on the same six | 3.67 Å | 3.22 Å |
| Selected models at or below 2 Å | 0/7 | 0/8 |
| Median distance to other seeds, all selections | 5.04 Å | 3.05 Å |
| Mean estimated probability of a selection within 2 Å | 20.0% | 16.7% |
| Brier score, all selections | 0.040 | 0.028 |

On the six antibodies with a selection by both methods, the median paired change (Long loop minus Guided) was **−1.91 Å**. The 95% grouped bootstrap interval ran from **−5.91 to +1.72 Å**. It includes zero. Only four groups contributed matched outcomes. The interval describes this small comparison and provides little evidence for a general advantage.

Guided could not select a model for 2YMX or 8U32. Long loop could not select one for 6WGK. One seed fell short for Guided on 8B7H and for Long loop on 5GGT. These cases remain in the [report](report.json) with their reasons and measured CPU times. A timing failure does not imply that the underlying structure cannot be reconstructed.

## Frozen design

[panel.json](panel.json) fixes the case order, source coordinate digests, primary citations, methods, seeds, CPU allowance, grouping thresholds and analysis policy before sampling. The evaluator checks this file and the decompressed input digest. The [preparation script](prepare.py) uses the same IMGT numbering and ideal heavy-atom templates as Designer. The compressed fixtures include masked PDB excerpts derived from the Protein Data Bank archive under the [wwPDB usage policy](https://www.wwpdb.org/about/usage-policies). Please cite each original structure and paper using the PDB links and DOIs in the manifest.

The solver receives the fixed framework, the masked H3 atom identities and ideal templates. Artificial coordinates replace every mobile atom in its PDB copy. The solver and contact scorer exclude those positions. The experimental Cα trace is separate. Both methods finish ranking before either winning pose is compared against the reference. Cα RMSD is calculated in the fixed parent frame without fitting the loop.

Each method uses seeds 13, 14 and 15. The search runs in 16-start batches, adding 1,009 to the seed for each additional batch. It retains up to five lowest-penalty models per seed from batches completed before the deadline. The deadline uses process CPU time. A timing check inside the solver and another at batch completion discard late work. Last-batch cleanup adds measurable overhead to the nominal 162 CPU seconds per method. Import, cross-seed ranking and reference scoring are outside the timed search. The saved run used two Windows worker processes on an Intel Core i5-9300H. Method order alternates by case. Different processors and background load can change the number of completed batches and the result. A smoke check deliberately uses a smaller allowance and only two structures. It is unsuitable for accuracy claims.

Selections require at least two successful seeds. Consensus ranking uses the existing Scheduler algorithm. Each method's cross-seed agreement is the root mean square of distances from its winner to the closest retained model from each other successful seed. A low distance measures repeatability. Only a comparison against the experimental trace measures reconstruction error.

## Confidence and uncertainty

Related structures remain together. Two entries share a group if their H3 sequence similarity reaches 60%, heavy variable similarity reaches 75% or paired variable similarity reaches 70%. Similarity is one minus Levenshtein distance divided by the longer sequence length. Transitive links also count. These rules give five groups, including a five-entry component. They do not exclude all possible homology. The interval resamples whole groups among matched cases 3,000 times with seed 1800 and reports the 2.5th and 97.5th percentiles of the median paired change.

The exploratory confidence check asks whether a selected model is within 2 Å of the experimental Cα trace. For each method, it excludes the target's entire group and separates selections by geometry. The first category requires zero clashes and closure error ≤0.10 Å. The second includes all other selections. The estimate uses the other groups in the same category or, if empty, all other available groups. Each group contributes its fraction of successful selections. Add one to the sum of these fractions and divide by the number of groups plus two, equivalent to a uniform beta prior with fractional group counts. With no other groups the estimate is unavailable. Cross-seed agreement never enters the estimator. The Brier score is mean squared error between this estimate and the binary reference outcome.

**No selected model reached 2 Å.** Consequently the reported probabilities depend heavily on prior smoothing and the number of available groups. This panel cannot verify discrimination or establish usable model confidence. A lower Brier score here does not validate a confidence model. Neither reconstruction error nor agreement demonstrates binding affinity.

## Reproduction

From the Designer source directory with Python 3.11, check the saved analysis and its negative controls.

```powershell
python -B -X utf8 cpu_study.py
python -B -X utf8 cpu-study/test_cpu_study.py
```

For a fresh comparison use the Scheduler workflow or its local Python environment and a new output path. The offline command runs the fixed benchmark directly in one worker, without touching a queue.

```powershell
..\scheduler-public\.venv\Scripts\python.exe -B -X utf8 cpu_study.py --scheduler ..\scheduler-public --run new-report.json
python -B -X utf8 cpu_study.py --verify new-report.json
```

To rebuild the input archive from Designer's bundled structures, install the Designer Node dependencies and run `python -B -X utf8 cpu-study/prepare.py new-fixtures`. Compare the new manifest and the decompressed input digest to the frozen copies. Compression headers can differ. The stored checks verify panel identity, accounting, group exclusions and outcome statistics. Independent numerical reproduction requires fresh searches.
