# Reviewer key · Peptide Studio 0.41

Use after recording the replay. All scores and concentrations are invented. This exercise checks software behavior and cannot establish predictive accuracy.

## Measurements and search

- The first review has 11 input rows. Ten belong to the selected IC50 assay. Rows 1, 2, 3, 4, 6, 7 and 8 contribute to the ranking. Rows 1 and 2 measure the same graph at 10 and 12 nM, giving a median of 11 nM. The property plot has six points.
- Row 5 is a lower bound (>5000 nM). Row 9 lacks a structure and its identifier matches both stereoisomers in rows 7 and 8. It remains ambiguous. Row 10 belongs to another assay (Ki). Row 11 has an invalid structure.
- The search returned one of two input records. Search rank 1 is source row 1, structure m1. The six ring atoms are 2, 3, 4, 5, 6, 7 as displayed, or 1, 2, 3, 4, 5, 6 in the zero-based JSON. Atom 1 in the displayed input is the methyl carbon. Search atom IDs refer to the search input. The saved V2000 records retain their own order and 2D coordinates.
- The query was [#6]1:[#6]:[#6]:[#6]:[#6]:[#6]:1 with a molecular weight filter from 50 to 200. This search did not assign the assay scores. Only test labels were supplied. The comparison is exploratory.

## Grouped screening

- A 25% holdout with seed 9 keeps four groups intact. Twelve rows are assigned to training and four to testing. No rows are omitted. Block B3 holds out rows 9, 10, 11, 12. Restoring the imported assignments returns every row to explore. Reapplying the same settings reproduces the CSV.
- The second review has drawings and fingerprint bits. It contains no source coordinates or linked Scheduler search. The saved figures and metrics can be recounted. The original atom order cannot be inferred from the graphs alone. Separation applies only to the supplied table.

## Rank checks

Both use activity ≤100 nM, higher scores first, top 10% rounded up to one structure, and α = 20. The Ties column counts structures sharing a score. Values below are rounded.

| Review | Scored | Active | Inactive | Ties | ROC AUC | Enrichment | RIE | BEDROC |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| First | 6 | 3 | 3 | 2 | 0.9444444 | 2 | 1.998726 | 0.9994082 |
| Grouped | 4 | 2 | 2 | 2 | 0.875 | 2 | 1.993262 | 0.996676 |

## Provenance and integrity

RDKit 2026.09.3 · chiral Morgan fingerprints, radius 2, 2,048 bits · Tanimoto similarity. Labels use aliases. Neither package contains a chart identifier, chart notes, local path, active project link or original source label. The structures, numerical data and explicitly included search pattern are still visible. Changing a saved number without updating the package should produce a checksum error.

Compare the top-level sha256 in each JSON with its payload digest below. Whole-file digests cover the original bytes and differ from those embedded payload digests. The CSV uses CRLF. Reformatting a file can change its byte digest. These checks establish consistency. Authorship requires separate verification.

| SHA-256 input | Digest |
| --- | --- |
| assay-review.json bytes | 95ea4fbda7eb7ca8abe791ddf9b6372c427a4563a6c8d10940827bd220ff5c22 |
| grouped-review.json bytes | 6c95ad6e113263f7267cd0e2189356776e0164708f8fec3faf59e897bc4ee1d8 |
| assay-split.csv bytes | a078447d34b1a118c34f700167675bf06827f38859553b4d46e5b2b9a1d00fa7 |
| First payload | 7d4091008de669e332847f31c6b02cd3c2cc98fc9e15cd440cc89f32b69ef08a |
| Grouped payload | 1213c11c8f7b0ce73632f14bfb09573f0dcf11c625acd3bea6206211f26840ac |
| Scheduler input | 019ab580f471032004d7733602fecbebb6c08a91124b7a66cb37caab8384800d |
| Scheduler summary | 23544bc5ffbd1a8001022b009eafee802de1a290827cb7fc47f3917ffd5a36c8 |
| Scheduler results | 69c0edb3914f19a581704ae34972c6640407d92a753353bf3220e946bf92f9d7 |
| Query pattern | cb3cc1a0852684b49d21423a439bed7d468d757129e8661c1045de907a1a91dd |

The review carries the Scheduler digests, settings and matches. The raw Scheduler files stay outside the handoff.
