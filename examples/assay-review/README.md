# Offline assay review · Peptide Studio 0.41

Use a fresh profile or a second computer. Keep the original files unchanged. The examples contain invented measurements and scores. No patient chart, network access or queue submission is needed. Keep **ANSWER-KEY.md** closed until you record your observations.

1. Open **Compare → Assay series → Open CSV or review** and load **assay-review.json**. Record the verification message. In **Measurements**, list the included and excluded rows for the selected assay. Explain the handling of repeat values, bounds and ambiguous identifiers.
2. Open **Properties** and **Similarity**. Count the plotted compounds. Choose a point and find the corresponding measurement and drawing. In **Screening**, record the ranking settings, class counts, ties, ROC AUC, enrichment, RIE and BEDROC.
3. Under **Share**, inspect **Saved analysis**, the matched structures, input atoms, search settings and checksums. Identify which atoms matched and explain the numbering. Inspect the original JSON for identifiers, source labels, local paths, project links and chart data. If local RDKit is installed, run **Recalculate and compare** and record any differences.
4. Open **grouped-review.json**. Record the split settings, held-out rows, group assignments and rank metrics. Which checks are unavailable here? Use **Screening → Restore original**, then **Plan a grouped split** with the settings you recorded. Apply it, save the split CSV in a separate folder and compare its rows to **assay-split.csv**.
5. In a disposable copy of either JSON, change a numerical measurement while keeping the JSON valid. Leave its checksum untouched. Try opening the copy and record the outcome. Reopen the original.

Record the build, platform, elapsed time, any errors and what you could verify offline. Compare with **ANSWER-KEY.md**. Report any discrepancy separately from the calculated values.
