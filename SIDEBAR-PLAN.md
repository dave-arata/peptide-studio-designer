# Peptide Studio | Designer sidebar checklist

**0.41.0 workspace review** · 25 sidebar tools · 25 further candidates

Hover for names and select a tool to work in place. Use **?** or **F1** to read its options. Collapse the grid with the chevron to make room for longer forms. The toolbar begins with **File**, **Edit** and **Prepare**. Start a new peptide or change Preferences under **File**. Use the chain list pencil to label a chain. Each toolbar command has inline help.

The numbers below identify workflows. Several share an existing window or a set of related commands. The list distinguishes tools that can move in full from those where only setup, navigation or a single result belongs in the sidebar. Items 01–10 are available in the sidebar. Items 11–35 remain proposals. The tables describe the design intent, including which detailed views to keep.

## Already in the right sidebar

| Row | Left to right |
| --- | --- |
| 1 | Inspect · Design · Structure review · Measure · Find site |
| 2 | Selections & views · Annotate chain · Select by property · Molecular surface · Revision history |
| 3 | Peptide chemistry · Peptide formats · mmCIF & assemblies · Compare structures · Solvent-accessible area |
| 4 | Scene layers · Contacts and neighbors · Conformation · Find binding pockets · Preview preparation |
| 5 | Hydrogen bonds · Crystal and assembly contacts · Atom and structure information · Chain interfaces · Repair geometry |

The fourth and fifth rows keep the main workspace visible, including the live structure previews. Select an individual pocket to view its box. Use **Save site** to keep the box in the project or **Use for next docking** to pass it to the next normal docking setup on this revision. Neither action starts a docking calculation.

The third row reuses the same commands as the menus and command search. Use the diagonal arrow to expand and **Dock** to return. In Compare structures and Solvent-accessible area, select successive rows to focus residues without dismissing the results.

## A. Implemented in the sidebar

| # | Tool | Put beside the model | Preserve when expanding or switching | Existing entry |
| --- | --- | --- | --- | --- |
| 01 | Scene layers | Show or hide chains and saved atom sets, change styles and adjust clipping. | Keep the layer order, overlays and clip values for this tab. Replace the current flyout. | `layers` |
| 02 | Contacts and neighbors | Choose the radius, show a 5 or 8 Å shell, select neighbors or isolate the site. | Add this to Inspect. Keep the original selection and a clear way back to the full model. | `shell5` `shell8` `contacts5` `isolate` |
| 03 | Conformation | Adjust a torsion while watching the structure move. Include the current angle, presets, Apply and Cancel. | Extend Design. Preserve the unedited coordinates until Apply and retain one-step undo. | `conformation` `chiMinus60` `phiHelix` |
| 04 | Find binding pockets | List pockets with site counts, highlight one pocket, adjust the search box and select its lining residues. | Keep the candidate library and pose comparisons in the docking workspace. Pass the chosen pocket and box through unchanged. | `pockets` `selectPocket` |
| 05 | Preview preparation | Choose the whole structure, selected sites or one residue. Review waters, hydrogens and alternative positions with each change highlighted. | Keep the original intact. Expand for a full change list and create a separate prepared copy. | `prepareCopy` |
| 06 | Hydrogen bonds | Choose distance, angle, backbone, side-chain or water filters. Click a pair to locate both atoms. | Show geometric assumptions and missing-hydrogen warnings. Allow an expanded contact list. | `inspectStructure` |
| 07 | Crystal and assembly contacts | Switch between crystal neighbors and assembly contacts around the selected residue. | Identify the chain copy and symmetry operation. Keep generated neighbors distinct from deposited atoms. | `inspectStructure` `cifReview` |
| 08 | Atom and structure information | Show source, atom identity, occupancy, B factor, serial number and label options as the user picks atoms. | Extend Inspect and keep principal axes, camera controls and high-resolution export available. | `inspectStructure` |
| 09 | Chain interfaces | Pick partners, highlight contacting residues, navigate residue pairs and export contacts. | Keep the instant interface toggle and full CSV. Link to buried area when a matching report exists. | `interfaceView` `interface` |
| 10 | Repair geometry | Start from a Structure review finding, locate the affected site, preview the proposed correction and recheck. | Expand for multi-site edits, keep explicit Apply and undo, and flag unresolved findings. | `repair` `review` |

## B. Compact editors and focused reviews

| # | Tool | Put beside the model | Preserve when expanding or switching | Existing entry |
| --- | --- | --- | --- | --- |
| 11 | Functional groups and structural alerts | Inspect the selected ligand, choose a rule set and step through matches with atom highlighting. | Preserve matched atom IDs, rule details, override reasons and exports. | `chemAlerts` |
| 12 | Investigator observation link | Identify the linked observation, source entry, chain, residue and isoform. Preview the proposed mapping. | Keep provenance, uncertainty and explicit creation of a linked copy. Leave the patient chart in Investigator. | `observation` |
| 13 | Peptide chemistry and topology | Show the current residue, caps, links, chain breaks, unsupported units and readiness warnings. | Expand for complete residue and linkage tables, definitions and export. Reuse Peptide formats for conversion. | `peptideReview` |
| 14 | Edit structure and sequence | Choose a site or range from the sequence strip. Show the relevant edit fields and a 3D preview. | Keep sequence-wide operations, multi-residue previews and full alignment in the larger editor. | `workbench` |
| 15 | Structure variations | Pick a rule, input, limit and small preview. Show how many variants would be requested. | Expand for the full product list and exact rule settings. Keep large runs in Scheduler. | `variations` |
| 16 | Portable project check | List missing inputs, verified files, revision mismatches and export readiness. | Expand for file-by-file differences and coordinate or pose comparison. | `portableCheck` |
| 17 | Antibody chain numbering | Pick chains, numbering scheme and CDR definition. Preview labels on the sequence strip. | Retain every author-to-numbered position, unresolved sites and explicit approval before applying labels. | `numbering` |
| 18 | Pairing and germline review | Choose heavy and light chains, inspect contacts and navigate problem sites. | Keep alignments, identity calculations, germline references and comparison tables at full width. | `pairReview` |
| 19 | CDR-H3 and interface results | Show results for the current structure. Select an alternative or locate the loop and nearby contacts. | Keep full benchmark columns, failed samples, seed-level results and export available. | `loopAnalysis` |
| 20 | Paired result review | Show two recovery rates, case counts and the currently selected pair. Navigate differences one case at a time. | Keep paired eligibility rules, missing cases, saved comparisons, CSV and full case tables. | `pairedReview` |

## C. Set up work in the sidebar and expand for full results

| # | Tool | Put beside the model | Preserve when expanding or switching | Existing entry |
| --- | --- | --- | --- | --- |
| 21 | OpenMM minimization | Confirm the selected residue, scope, device and job status. Preview the returned displacement. | Keep before and after values and apply only to the submitted revision. | `relax` |
| 22 | Prepare complex | Pick chains and components from the scene. Review water, ion and preparation settings. | Retain complete atom mapping, replacement warnings and the full Scheduler form. | `prepare` |
| 23 | Molecular dynamics | Choose the prepared model, duration, replicas and compute source. Return to playback from the job. | Keep advanced parameters, checkpoints, device history, resume controls and event logs in Compute. | `scheduler` |
| 24 | Boltz-2 complex prediction | Set chains, ligand, physics options, sample count and destination. Summarize the input before queuing. | Keep reference comparisons, prediction confidence, ranking and campaign handoff at full width. | `boltzReview` |
| 25 | Ligand docking | Set the receptor, ligand, search box and flexible residues while viewing the site. | Expand for library screening, pose clusters, scores, export and diagnostics. Share pocket setup with 04. | `docking` |
| 26 | Protein and antibody partner docking | Select partners, mark interface constraints, inspect a pose and move between poses. | Keep the full search configuration, contact matrices and ranked clusters. | `partner` |
| 27 | Loop prediction | Pick the span in the sequence, set anchors and sampling, then step through candidates over the model. | Preserve uncertainty, seeds, scoring components and reference benchmarks. | `loops` |
| 28 | Batch variant design | Choose sites and substitutions, show the number of combinations and inspect one variant. | Expand for the complete variant table, filters, provenance and creation of a separate entry. | `variantBatch` |
| 29 | Fab workbench | Pick parent and donor, set CDR boundaries and review one changed site at a time. | Keep framework and paired-chain alignments, graft comparisons and change approval in the larger view. | `fab` |
| 30 | Conformer lab | Choose a ligand, state, constraints and sampling options. Step through conformers in the viewport. | Preserve state enumeration, energy and clustering tables and overlay inspection. | `conformers` |
| 31 | Multi-site library | Pick a core and attachment sites, select fragment lists and preview the combination count and cap. | Keep spreadsheet import, invalid rows, product grids and full library export in the larger editor. | `combinations` |
| 32 | Trajectory feature tracking | Define one distance, angle, contact or pocket measure from selected sites. Jump to a matching frame. | Keep the time axis, replica overlays, sampling settings and full plots in the analysis workspace. | `featureTrack` |
| 33 | Pose and shape comparison | Pick a reference, compare one pose, toggle an overlay and locate matched or displaced atoms. | Preserve symmetry, atom mappings, fit settings and multi-pose comparisons at full width. | `poseCompare` |
| 34 | Alignment and correspondence | Pick entries and chains, select a fit range and preview the overlay in the viewport. | Expand for the residue correspondence table, sequence gaps, exclusions and manual corrections. | `correspondence` |
| 35 | Blinded recovery review | Display one case and seed, its result, status and reason for exclusion or failure. | Keep held-out references protected until scoring and retain full cross-case analysis. | `recoveryReview` |

## Keep the large workspace

These tools need room for two or more visualizations, extensive tables or a drawing surface. A sidebar shortcut can focus the relevant selection in the existing workspace.

| Area | Keep wide | Why |
| --- | --- | --- |
| Discovery | Browse Peptide Database, Fetch from PDB, antibody reference library | Search facets, structure previews, alignments, metadata and chat need simultaneous space. |
| Drawing | New molecule, Edit selected ligand in 2D, Easy-Scaffold, reaction editor and atom mapping, fragments and R-groups | Drawing and mapping require direct manipulation with room to see both sides of the edit. |
| Design and screening | Templates and refinement, pharmacophore builder, 3D properties and charges, ligand states and site preparation | Retain the scene, editable definitions, linked plots and supporting tables together. |
| Cross-entry comparisons | Project table, protein and antibody comparisons, compound search, assay series, variants and surface patches, scaffold grid review | Users compare multiple entries at once. A narrow list hides the differences. |
| Evidence | Evaluate predictions, predictions versus measurements, motion and helicity, experimental pose recovery, docking diagnostics, flexibility and ranking, receptor ensembles and rescoring, ligand geometry and ranking | Multiple cases, plots, controls and failed cases need to remain visible together. |
| Suite-wide tools | Investigator, Research Campaigns, Compute Scheduler, agent chat, suite roadmap | Preserve their existing workspaces. Deep-link to the relevant patient, campaign, task or section. |

Keep residue plots and playback in their current workspace panes. Keep file open, save, reload, export, examples, undo, redo, duplicate, fit, focus and before/after overlay as direct commands.

## Future usability work

- Keep the first two rows stable. Let people pin preferred tools in the third row. Offer the rest in Commands → Sidebar and selection-specific right-click menus.
- Give related operations a shared home. A selected ligand could offer **Alerts**, **Pockets** and **Docking**. A selected CDR could offer **Numbering**, **Loop prediction** and **Results**.
- Reuse the same controller across the menu, shortcut, agent, sidebar and expanded view. A command should open one instance with the same target, draft and options.
- Treat browsing and committing as separate actions. Picking a new site should update read-only controls. Edits, submitted jobs and saved results retain their actual target and revision.
- Keep lists linked to the viewport. Clicking an item focuses that site, highlights the row and preserves the selected filters. Expansion should keep the same row in view.
- Test keyboard navigation and scrolling at 125% zoom, a narrow sidebar, both side panes open, a project change and an interrupted operation. Confirm that opening a panel never starts a job.
