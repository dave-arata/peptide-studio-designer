# Independent software check of the assay review examples

The [handoff exercise](examples/assay-review/README.md) uses synthetic measurements. A separate Python reader reproduced both reports offline. The first calculations were recorded before checking the answer key. The human review in K50 remains open.

## Repeat the check

Run from the Designer directory with Python 3.10 or later.

```powershell
python -I -B assay-review-check.py --test
```

To check an extracted copy, pass the folder containing both JSON files and `assay-split.csv` as the final argument. The checker uses the standard library. It reads only these three files from the kit. It never opens a chart, starts a worker or modifies a report. A failed check returns a nonzero exit code.

## Results

Windows, Python 3.14.3, Peptide Studio 0.41 synthetic v2 kit. The measured verification time was 0.146 s inside Python, including the negative tests. Both payload digests and all three whole-file hashes matched the [answer key](examples/assay-review/ANSWER-KEY.md). No discrepancies were found in the figures or statistics checked.

| Check | Assay review | Grouped review |
| --- | --- | --- |
| Included rows for the selected assay | 1–4, 6–8 | 9–12 |
| Property points | 6 | 4 |
| Active / inactive | 3 / 3 | 2 / 2 |
| Structures sharing a score | 2 | 2 |
| ROC AUC | 0.944444 | 0.875 |
| Enrichment at top 10% | 2 | 2 |
| RIE | 1.998726 | 1.993262 |
| BEDROC | 0.999408 | 0.996676 |

**Measurements.** In the first report, 10 nM and 0.012 µM give a median of 11 nM for m1. The property point is (92.141, 1.04139) using saved molecular weight and the base-10 logarithm of the median in nM. Row 5 is a bound. Row 9 has no exact structure and could refer to either stereoisomer in rows 7 and 8. Row 10 is a different assay. Row 11 references a failed structure. The reader preserves all four exclusions.

**Figures and ranking.** The reader reconstructed similarity from stored bit sets, identified the 225-fold difference between m6 and m7 and checked every plot point and ROC vertex. It counted active–inactive pairs, giving tied pairs half credit. An active compound has a median of at most 100 nM. Scores rank highest first. Averaging exponential weights across tied slots with α = 20 reproduces the reported early-ranking metrics. The top 10% rounds up to one compound in both examples.

**Atoms.** The first search returned m1. The stored zero-based indices 1–6 correspond to displayed atoms 2–7. In this example the saved V2000 bonds form an alternating six-carbon ring at those positions. Displayed atom 1 is the methyl substituent. Other files can use different atom orders. Only digests of the original Scheduler files are available, so the reader can compare references and verify the included query string. It cannot independently authenticate the original job.

**Grouping.** Shared graph, ring scaffold, target or family connects each set of four structures. The checker reconstructed those components without scores. It checked the saved seed of 9, 25% fraction, original exploratory labels, B3 holdout and every CSV assignment against this fixed example. It does not reproduce Designer’s seed selection algorithm. The grouped file omits source coordinates and Scheduler history.

**Privacy and failure checks.** The reader checked alias formats, reference fields and common chart, email and local path markers. These limited checks cannot guarantee anonymity. Structures, concentrations, scores and the first query remain visible. Seven deliberate changes in memory were rejected, covering a measurement checksum, source alias, rank metric, plot, ambiguous inclusion, atom mapping and split CSV.

This software check uses saved structure descriptors and fingerprints. It does not recalculate chemistry with RDKit, assess the interface, verify model training independence or establish scientific validity.
