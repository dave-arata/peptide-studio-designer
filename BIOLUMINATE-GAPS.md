# What Peptide Studio still needs from the BioLuminate manual

[Proposed releases](ROADMAP.md#proposed-releases-after-0200) · [Suite checklist and release tests](SUITE-ROADMAP.md#proposed-releases-in-order)

The biggest everyday gap is the ability to compare several structures in a single workspace. Designer can open a reference, a variant and a model in tabs. It still needs a table where a user can sort those entries, show two together, then pick a residue on a plot and inspect it on the right structure. That workflow ties the first three proposed releases together.

## Scope and evidence

This review covers chapters 1–15 of the **BioLuminate 1.0 User Manual, Schrödinger Suite 2012 Update 2**. Pages refer to the printed numbers. Add 10 for the page number in the supplied PDF viewer. Sections 1.1 and 2.1–2.2 distinguish the [Maestro workspace](https://www.schrodinger.com/platform/products/maestro/) from the specialized [BioLuminate tools](https://www.schrodinger.com/platform/products/bioluminate/) and tools documented in companion manuals. Chapter 2 also describes a biologics-specific interface. The review makes no assumptions about current licensing or feature availability in other releases.

I compared the documented workflows with Designer 0.20.0, Investigator 0.7.0 and the associated [Compute Scheduler workers](https://github.com/dave-arata/peptide-studio-compute-scheduler). The links below point to representative source or test files. This is a feature review, with no head-to-head accuracy or timing measurements.

- **Present** means the named action is available within the scope shown. Keep it covered by regression tests.
- **Partial** means a related workflow already exists. The last column gives the missing work.
- **Missing** means I found no dedicated equivalent in the reviewed build. Related building blocks may exist.

The target column gives the proposed Designer release. The suggested interface and tests are Peptide Studio design decisions. They may extend beyond the example in the manual.

## Maestro workspace and BioLuminate controls

The first four rows cover the shared workspace in §§2.1–2.2. The remaining rows cover BioLuminate's selection and display controls in §§2.3–2.4.

| Manual feature · printed pages | Current support | Proposed work and target |
| --- | --- | --- |
| Local and PDB import, sequence view, job access · 7–9 | **Present** · [Workspace](index.html), [structure browser](task-editor.js) and [job pane](pane.js). | Retain these entry points in 0.21. |
| Multi-entry project table · 9 | **Missing** · [Tabs and project actions](ui.js) manage projects separately. | **0.21** Add entry properties, sorting, grouping, plots and table import/export. |
| Clipping planes · 8–9 | **Missing** · [Camera and viewport](viewport.js) and local isolation are useful for navigation. | **0.21** Add independently adjustable near and far planes and save depth with the view. |
| Sequence and 3D picking · 7–9 | **Present** · [Selection tools](cad.js) connect the active structure and sequence. | Preserve the entry ID when the same residue number appears twice in 0.21. |
| Toggle Table and selection rows · 10–12, 18–24 | **Partial** · [Bookmarks](bookmarks.js), chain visibility and [surface controls](surface-controls.js) cover individual actions. | **0.21** Add independent atom-set layers, mixed representations, labels and colors. Copy or extract a selection. Separate hiding, removing and deleting. |
| Selection expansion and combination · 15–18 | **Partial** · [Neighborhoods](neighborhood.js) cover distances and nearby groups. | **0.21** Combine, intersect or subtract sets. Expand by bonds, complete a residue or chain and limit actions to visible atoms. |
| Orientation, display presets and labels · 12–14, 20–24 | **Partial** · [Viewport](viewport.js) and [reports](reports.js) support scene inspection and export. | **0.22** Add principal-axis orientation, rocking, B-factor tubes, metadata labels and high-resolution figure presets. |
| Polar contacts · 14–15 | **Partial** · [Interface contacts](interface.js) show proximity. | **0.22** Filter hydrogen bonds by geometry and participating groups. Label contacts with insufficient geometry. |
| Neighbors from crystal symmetry · 16 | **Missing** · The [mmCIF reader](cif.js) explicitly warns when it omits symmetry links. | **0.22** Show symmetry mates by radius and label the crystal operation. Keep these copies out of the biological assembly by default. |
| Scoped minimization, hydrogen and water actions · 13, 19 | **Partial** · [Editing tools](tools.js) and [local relaxation](relax.py) cover specific operations. | **0.22** Give each action a selection preview, an affected-atom count and an undoable copy. |
| Surface area and charge · 19 | **Partial** · [Area reports](area.js) cover exposure and burial. | **0.22** State which surrounding atoms were included. Report formal and partial charges separately and flag unknowns. |
| Context menus · 24 | **Present** · [Selection commands](cad.js) offer actions for the selected site. | Use the same commands in the table, plots and viewport from 0.21 onward. |

## Specialized analysis and docking

| Manual feature · printed pages | Current support | Proposed work and target |
| --- | --- | --- |
| Ch. 3 · Structure quality · 25–28 | **Partial** · [Backbone warnings](quality.js) and [exports](reports.js) identify individual issues. | **0.22** Plot all available φ/ψ pairs with appropriate reference contours. Link plot, sequence, chain statistics and 3D selection. Export the current table, all tables and chart images. |
| Ch. 4 · Residue analysis · 29–32 | **Partial** · [Per-residue areas](area.js) and [tests](area.test.js) cover one family of properties. | **0.22** Plot polar and nonpolar exposure, hydropathy and rotatable bonds. **0.29** Evaluate energy terms independently. |
| Ch. 5 · Consensus molecules · 33–36 | **Missing** · [Pairwise Cα fitting](comparison.js) reports displacements between structures. | **0.23** Find and align related entries. Locate recurring waters, ions and ligands and list the structures supporting each observation. |
| Ch. 6 · Reactive residues · 37–40 | **Missing** · Sequence search and [structure annotations](cif.js) supply some inputs. | **0.25** Add an editable motif catalog, exposure and B-factor filters, linked markers and exportable reasons for each flag. |
| Ch. 7 · Aggregation regions · 41–44 | **Partial** · [Surfaces](surface.js) support hydrophobic coloring and picking. | **0.25** Identify contiguous exposed patches and compare their members across variants. **0.29** Require independent evidence for predictive claims about aggregation. |
| Ch. 8 · Low-frequency normal modes · 45–46 | **Missing** · [Trajectory playback](playback.js) can display motion from other sources. | **0.27** Add a mode calculation, mode list and displacement animation with clear source labels. |
| Ch. 9 · Peptide helicity · 47–48 | **Missing** · [Sequence construction](model.js) and dynamics exist separately. | **0.27** Add a sequence-to-report workflow comparing helical fractions by position, sequence and run. Report the sampling limits. |
| Ch. 10 · Protein and antibody–antigen docking · 49–54 | **Partial** · [Partner docking](partner.js) and [partner models](partner-model.js) support local rigid searches, distance restraints and pose review. | **0.28** Add global search, symmetric dimer and trimer options, residue-level constraints, non-CDR masking and cluster representatives with population counts. |

## Protein, peptide and antibody modeling

| Manual feature · printed pages | Current support | Proposed work and target |
| --- | --- | --- |
| Ch. 11 · General homology modeling · 55–58 | **Missing** · [Position mapping](reference-map.js) and [antibody framework fitting](fab.js) serve narrower tasks. | **0.24** Connect protein template search, alignment, coverage review and comparison of models with uncertainty by region. |
| §12.1 · Single residues · 59–63 | **Partial** · [Substitutions](model.js), [supported stereochemistry changes](peptide.js) and [packing](packing.js) exist. | **0.24** Add a user-defined residue and fragment library, a common post-edit review and an assessment of available refinement methods including annealing. |
| §12.2 · Insertions, deletions and swaps · 63–67 | **Partial** · [Sequence edits](editing.js) can rebuild a chain. [Loop models](loop-tool.js) and [antibody grafting](fab-workbench.js) cover selected cases. | **0.24** Compare local replacements of unequal length, browse donor loops and preserve coordinates outside the declared edit. |
| §§13.1–13.4 · Residue scans · 69–81 | **Partial** · [Variant batches](variant-batch.js) provide independent changes, contact and clash review, overlays and export. | **0.25** Integrate homolog alignments, conservation and structure filters, refinement tracking and linked plots. **0.29** Validate any stability or binding estimates against measurements. |
| Ch. 14 · Disulfide changes · 83–88 | **Partial** · [Geometry checks](quality.js) and [peptide tools](peptide.js) can recognize or join supported cysteine pairs. | **0.25** Review paired sites, proposed additions and removals, parent geometry and comparative results together. |
| §15.1 · Antibody structure models · 91–101 | **Partial** · [Region assignments](antibody-regions.js), [framework fitting](fab.js) and [loop ensembles](loop-tool.js) are available. | **0.26** Connect paired-chain sequences to a template search and a CDR cluster browser. Compare framework and loop quality side by side. |
| §15.2 · Humanization · 102–109 | **Partial** · [Human reference review](pair-review.js) and [framework editing](fab-workbench.js) support comparison, grafts and reversions. | **0.26** Compare multiple homologs together. Record selection criteria and show comparative properties, change history and uncertainty. |
| §15.3 · Antibody databases · 110–111 | **Missing** · [Bundled references](pair-review.js) and the general [structure browser](task-editor.js) cover lookup. | **0.26** Let users build, version, annotate, filter and export local antibody structure and loop collections. |

## Tools referenced in other manuals

Chapter 1, p. 2 points to separate guides for these tools. These rows describe product needs only. The supplied manual does not establish their full behavior.

| Reference | Current support | Proposed work and target |
| --- | --- | --- |
| Protein Preparation Wizard | **Partial** · [Complex preparation](README.md#prepare-a-chain-or-intact-protein-complex) and geometry checks are available. | **0.22** Unify review of excluded components, bonding, protonation, tautomer choices and refinement in one change report. |
| Maestro superposition and Prime protein and site alignment | **Partial** · [Comparison](comparison.js) uses unambiguous Cα pairs matched by chain, residue number and insertion code. | **0.23** Add selected-atom, sequence-aware, secondary-structure and pocket alignment across multiple entries. Show the actual correspondence. |
| Prime advanced modeling and refinement | **Partial** · [Loop modeling](loop-tool.js) and [side-chain packing](packing.js) are specialized. General multichain template modeling is missing. | **0.24** Assess multichain template coverage and combined loop and side-chain review after single-chain tests. |
| SiteMap binding-site assessment | **Partial** · [Pocket tools](pockets.js) measure geometric space. | **0.29** Evaluate site identification and suitability against independent references. Keep a geometric volume labeled as a volume. |

## How to decide that a gap is closed

1. Run the [release test](SUITE-ROADMAP.md#proposed-releases-in-order) on a supported example and a case with missing or ambiguous input. Record the build and any excluded cases.
2. Verify that selection, export and recovery identify the same source entry, revision and residue. For long work, verify the matching Scheduler job and repeat the check after interruption.
3. Update this comparison and the corresponding checklist item together. Keep scientific performance claims tied to independent evidence. A working interface alone establishes only that the workflow is available.

The original [long-term checklist](ROADMAP.md) already identified alignment, variants, antibody work, docking and developability as goals. The manual adds more specific requirements, particularly the multi-entry table, crystal mates, consensus molecules, linked quality plots, normal modes, helicity reports and local antibody databases. [Easy-Scaffold](EASY-SCAFFOLD.md), Investigator links and portable campaigns remain separate Peptide Studio priorities.
