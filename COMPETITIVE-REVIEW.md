# Comparing research workflows · Peptide Studio 1.0.0 candidate

**Evidence available for G05.** The [manual audit](BIOLUMINATE-GAPS.md) identifies tasks in BioLuminate 1.0, Schrödinger Suite 2012 Update 2. It originally compared Designer 0.20. This review uses later Peptide Studio records for each task. Page numbers below refer to printed pages. Chapter 2 includes Maestro workspace functions. Separate companion tools mentioned on page 2 require their own documentation.

No matched BioLuminate or Maestro run was available for this review. The commercial product column describes the historical manual only. Relative correctness, completion time, ease of use and cost are **unmeasured for every row**. These examples cannot support a claim of parity or superiority.

## Task-by-task record

The release numbers refer to the [suite study and test records](SUITE-ROADMAP.md). A successful file or selection check establishes software behavior in the stated test. It cannot substitute for a scientific endpoint.

| Task | Historical manual | Peptide Studio evidence | Remaining comparison |
| --- | --- | --- | --- |
| Return to the right structure after editing | Ch. 2, pp. 7–24 · entry table, sequence and atom selections | 0.21 reopened a three-entry workspace with overlapping residue numbers, two layers, a selection and a saved observation. | Compare wrong-entry errors, recovery and keyboard effort on the same edits. |
| Inspect a large structure | Ch. 2, pp. 7–24 · display, orientation and clipping | The [0.37 laptop test](SCALE-RESULTS.md) recorded a 3.23 s median to the first rendered frame for 99,999 synthetic atoms across three processes. | Measure visible interaction on a dense biological assembly. The recorded test used an in-memory input and hidden window. |
| Trace an unusual residue to its coordinates | Chs. 3–4, pp. 25–32 · quality and residue plots | 0.22 checked that a plotted point, sequence, 3D site and exported row retained the same insertion code. Missing angles stayed missing. | Compare outlier classifications against the same independent reference and contour definitions. |
| Find a recurring water or ligand | Ch. 5, pp. 33–36 · consensus molecules | 0.23 reordered and renumbered entries, omitted a water and added an unmatched chain. The saved comparison preserved matches and exclusions. | Compare site assignments and denominators under alternate conformations and incomplete coverage. |
| Flag reactive sites and exposed patches | Chs. 6–7, pp. 37–44 · reactive residues and aggregation regions | 0.25 traced the residues of a changed patch back to the parent and export. Motif flags retain their rule. | Compare annotations and measured outcomes separately. The seven retrospective panels under V06 remain on hold. |
| Explore collective motion and helicity | Chs. 8–9, pp. 45–48 | 0.27 restored mode 3 of 6 from a ubiquitin run. Two synthetic helicity replicas retained four and two measured frames and a mean fraction of 0.375. | Use the same topology, solvent assumptions, production windows and replicate weighting. Mode playback has no physical time scale. |
| Place an antibody against its partner | Ch. 10, pp. 49–54 · protein docking | 0.38 reopened a cluster from a 64-trial example with heavy and light chains fixed. In the separate [0.28 recovery panel](recovery-reference.json), 1WEJ and 3MXW yielded 0/6 successful first poses at 2 Å. The ligand track also scored 0/6. | Each track contains two held-out complexes with three seeds apiece. Test more families with equal budgets and fixed constraints. |
| Rebuild a missing region | Ch. 11, pp. 55–58 · homology modeling | 0.25 reported 8/10 masked short segments within 2 Å first-ranked Cα RMSD. Both six-residue cases missed. | Test single-chain gaps and complete multichain models separately. Retain unmodeled residues and ambiguous matches. |
| Edit a residue or swap a segment | Ch. 12, pp. 59–67 | 0.24 checked parent coordinates outside the edit and undo. 0.38 exported a ubiquitin versus K48A alignment. | Compare join geometry and preservation of other chains, ligands and unsupported chemistry. |
| Scan variants or disulfide changes | Chs. 13–14, pp. 69–88 | 0.25 added paired-site review and per-variant plots. Failed variants remain visible. | Compare site coverage, failures and measured effects on independent examples. A feasible bond geometry is insufficient to predict stability. |
| Model an antibody recognition loop | §15.1, pp. 91–101 | In the [nine-case reconstruction](examples/sampling-validation.md), Long-loop achieved median first-pick error of 4.28 Å and median closest retained error of 2.60 Å. No retained loop met 2 Å. | Freeze family assignments and compare bound and unbound cases separately. Report first choice and best retained result. |
| Compare frameworks and retrieve a donor | §§15.2–15.3, pp. 102–111 · humanization and databases | 0.26 replayed a saved 1FDL/3HFM comparison after the donor was removed from a later library. An insertion-code fixture preserved 82A. | Compare paired-chain coverage and library provenance. Sequence similarity cannot establish immunogenicity. |

**Recount.** In the [recovery report](recovery-reference.json), keep only rows with `split` equal to `test`. Add `summary.hits` and `summary.planned` separately for each track. For the [loop results](examples/sampling-validation.json), use one `selection.selected` value per antibody and method. Calculate each method's median across the nine antibodies. A separate median of the lowest retained Cα error per antibody describes the best available choice after revealing the answer.

## Tasks outside the direct comparison

The supplied manual does not define an equivalent test for every suite feature. The [methods guide](METHODS-AND-LIMITS.md) documents direct Boltz-2 prediction, Vina reranking, conformer analysis, Easy-Scaffold, RDKit search, assay review and case-linked reports. The [five-minute tour](BETA-TOUR.md) includes an unsubmitted campaign. These remain Peptide Studio examples until equivalent methods and inputs are agreed for both products.

## How to complete G05

1. Record the installed product versions, enabled modules and compute environments. Mark each task available, unavailable in the tested configuration or untested. A missing module is not a failed prediction.
2. Use identical public inputs, fixed output criteria and a documented compute budget. Alternate order within each experience group. Preserve anonymous results for **both** products, including failures and cases where the comparator performs better.
3. For workflow tests record unassisted completion, elapsed time, clicks, help requests, mis-selections, data loss and recovered work. For science tests score against a withheld reference. Keep targets, seeds, replicates and retries separate. Use the [first-use protocol](USABILITY.md) for the suite's own acceptance threshold.
4. Collect three maintenance priorities from actual participants. For each, record an anonymous report reference, blocked task, impact and reproducible acceptance check. No participant priorities or comparative scores have been entered yet.

**Status.** G05 remains open pending matched sessions and user reports. No comparative winner has been established.
