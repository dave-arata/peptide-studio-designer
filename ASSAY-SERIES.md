# Assay series

Open **Compare → Assay series**, choose **Assay series** in Investigator or use the button in **Compound series**. These entry points share one local workspace. The active chart supplies no measurements, identifiers or model choices. **Example** uses invented concentrations and scores to illustrate the controls.

## Try a saved review

Select **Open CSV or review** and choose `examples/assay-review/assay-review.json` for an ambiguous identifier, a censored measurement and a linked Scheduler search. Use `grouped-review.json` to inspect a 12-structure training set and a four-structure test set. The [offline exercise](examples/assay-review/README.md) has a separate answer key. Both datasets are synthetic.

## Start with measurements

Use a UTF-8 CSV. Each line represents a measurement. The smallest useful table has a compound ID, target, endpoint, conditions, value, unit and a SMILES structure.

```csv
id,smiles,target,endpoint,value,unit,condition,source,replicate,score,split,family
A,Cc1ccccc1,T1,IC50,10,nM,buffer X,plate 4,1,0.9,test,F1
A,Cc1ccccc1,T1,IC50,0.012,uM,buffer X,plate 4,2,0.9,test,F1
B,Fc1ccccc1,T1,IC50,>5000,nM,buffer X,plate 4,1,0.3,test,F1
```

* Supply plain SMILES without names. Alternatively, open a compound collection first and turn on **Link collection IDs**. The opening screen lists available keys. A collection CSV uses its original ID if supplied. A project uses the displayed tab and residue or library key. Use the same ID plus SMILES to disambiguate different forms. A repeated ID with several possible matches remains unresolved until the input is corrected. Only IDs referenced by the CSV enter the chemistry preview.
* RDKit compares canonical isomeric graphs, retaining salt components, charge and supplied stereochemistry. Equivalent strings for the same graph can match. An unspecified stereocenter is not assigned, and a deposited ligand may have inferred bond orders. Check against the source before interpreting results.
* Keep target, endpoint and condition names consistent. Enter the buffer, matrix, temperature or other required conditions as one quoted field. The assay selector separates each distinct combination. A missing condition prevents comparison. Use pM, nM, µM, uM, mM or M. Bounds such as `>5000` or a separate qualifier column remain visible. Only exact positive concentrations contribute to the median for each graph.
* Local limits are 512 observation rows and 64 distinct structure inputs, including verification structures. The existing chemistry worker also limits molecular size, atom totals and preview time. Use Scheduler to screen large collections before loading a subset here.

## Inspect the evidence

**Measurements** lists inclusion and exclusion for every input. Open a row for its drawing, source, units, replicate and calculated descriptors. **Locate in Designer** returns to a linked bound ligand or library record. **Inspect 3D** opens Conformer lab. It does not automatically submit a new task. Generated conformers should be labeled as modeled structures.

**Properties** plots measured log₁₀(nM) against a calculated property. Choose a range or distribution bin to follow a subset. The table and chart select the same structures. **Similarity** uses chiral Morgan fingerprints with radius 2 and 2,048 bits. Choose a matrix cell to compare its row against the column reference. The contribution map measures the score change after masking a single atom’s fingerprint environments. Contributions can overlap and are not additive. For linked project ligands, selecting an atom number returns to that atom in Designer. Adjust the minimum similarity and fold difference to explore activity cliffs.

**Matched pairs** accepts a common core in SMILES and up to 32 compounds. The existing RDKit R-group worker verifies reconstruction before pairing compounds that differ at one labeled site. The concentration ratio runs from the left compound to the right. Check alignment warnings and the underlying assay before interpreting a difference.

## Keep related structures together

Try **Compare → Assay series → Try grouped split**. The example has 16 synthetic structures in four families. With **Test %** at 25, one entire family goes to the four-compound test set. Change the seed before viewing scores to see how equally good groupings are resolved. A seed does not change the number of eligible groups.

1. Before loading a measurement CSV, check **Plan split before viewing CSV**. The preview hides measurements and scores. The input still contains those fields. Do not use the preview as a substitute for blinding the people who generated the scores.
2. Review the groups across the entire table. Sharing any exact chemical identity, exact ring scaffold, target or family joins rows. Connections carry across groups. If molecule A shares a scaffold with B and B shares a family with C, all three stay on the same side. Case and repeated spaces do not distinguish family or target names for this check. Original target labels still define separate assay groups.
3. Rows with unidentified compounds, absent ring scaffolds or missing target or family information stay outside the proposed split. No split is possible if all eligible rows belong to one connected group. This is expected for many single-target studies. Keep the data exploratory or obtain independent reference data.
4. Set the desired test fraction **by distinct compound**. The planner finds the closest possible whole-group count while keeping both sides populated. The seed resolves ties using source row order. The bar counts **observation rows**, so repeats can change its proportions. The grouping code receives no scores or outcomes.
5. Choose **Apply split** to see a test assay. Use **Save split CSV** to keep assignments, source row numbers, seed, exclusions and previous labels. Keep the exact source table with this file to preserve row correspondence. **Restore original** recovers the input assignments even after saving and reopening the review. The first split is preserved across repeated proposals.

## Read a screening comparison

**Screening** reads a supplied numeric score separately from the measurement. Set the direction and concentration cutoff in advance. One graph contributes one ranked item. Conflicting scores or split assignments across exact replicates exclude that graph. You can also supply train and test labels directly in the CSV. With both supplied, the application checks all assigned rows for shared structures, exact ring scaffolds, targets and family names. It withholds metrics on overlap, unknown membership or unresolved assignments. Scores may have been calculated before this split. The app neither fits a model nor establishes the provenance of the supplied scores. External training sets and broader homology are unknown. An exploratory or test-only set cannot establish independent performance.

The ROC curve processes whole score ties. Expected enrichment, RIE and BEDROC average ranks within tied blocks. Enrichment uses the ceiling of the chosen fraction times the number of ranked structures. RIE divides the exponentially weighted active count by its random-order expectation. BEDROC scales the same weighted count between its worst and best arrangements. Increasing α increases early-rank emphasis. Both classes must be present.

## Save and review

**Share** accepts up to eight **Compound search and comparison** tasks from Scheduler. Choose `summary.json` and then the original `results.csv` for each task. The number shows the order you linked the searches. The short checksum distinguishes similar runs. Expand a search to check its parameters, matches and full checksums. **Remove from review** leaves the original task intact. Adding another search resets the option to include visible patterns. Matching uses the results SHA-256 and canonical graphs. The report records counts, limits, input and result digests, search settings, rank and original input atom numbers. Search scores stay separate from assay scores. The saved summary cannot authenticate its origin or recreate an entire job queue.

Select **Preview contents** before saving the JSON. The review substitutes consistent aliases for compound IDs, source labels, families, conditions, targets, replicates and unfamiliar endpoints. It includes chemical graphs, descriptors, versions, exclusions, score data, thresholds and a similarity matrix. Optional 2D drawings increase its size. Explicitly include coordinates to preserve atom order for supported V2000 molecules. Some coordinates are 2D drawings. Optional search patterns are off by default. Review scientific contents for identifying information before sharing.

**Review contents** lists operations supported by this file. The v2 JSON carries assignment groups, per-row inclusion and scoring reasons, descriptor versions, sparse Morgan bits when available, reported metrics and the data underlying the plots. It records the selected assay and settings at the time of export. For a linked search, it keeps the task summary, checksums, selected descriptors, numeric filters and matched source atom numbers. Only the searches you link are shared. Other queue entries and worker paths are excluded. The included settings and matched rows let you review what was reported. Repeating a full search requires the original collection.

On reopening, Designer rebuilds the proposed split and compares its assignments, checks the similarity matrix against the saved fingerprints, checks any included search patterns, and recomputes the analysis. It rejects stale rows, figures or statistics even if the file checksum has been regenerated. These checks assess internal consistency. They cannot verify what a researcher entered or validate a model. Saved analysis stays visible when you change settings. Preview again before saving a new analysis. Earlier v1 reports remain readable but lack the new evidence and group register. Open v2 reports in this build or newer.

**Results only CSV** omits structures and source labels. The local measurement CSV and printable report retain original labels. The SDF contains the selected assay's included structures and median concentrations. SVG plots include text labels. PNG exports use twice the displayed figure's intrinsic dimensions.

Open JSON through **Open CSV or review** in a separate profile. The reviewer can reproduce the inclusion table, plots, cliffs and rank metrics without a worker. **Recalculate and compare** uses local RDKit to check exact canonical graphs, scaffolds, descriptors within 10⁻⁶ and similarity within 10⁻¹². Pair assignments and atom contributions also need RDKit. Atom order can differ if only SMILES were shared. Project links stay on the originating computer. A matching checksum detects accidental changes. It cannot establish authorship.

## Quality checks

Run `node --test assay-series-model.test.js assay-split.test.js assay-replay-acceptance.test.js series-model.test.js series-workspace.test.js` and `electron assay-series-proof.cjs` from the Designer directory. The proof uses the adjacent docking environment or the interpreter named by `PS_ASSAY_PYTHON`. Use `node build-assay-examples.mjs` to check both samples and `electron . --proof --assay-handoff` with `PEPTIDE_STUDIO_OFFLINE=1` to test the app menus, help, import, save and Agent review. The intentionally invalid structure produces a parser warning. The fixture uses synthetic rows and local workers. No patient record or live Scheduler queue is required.
