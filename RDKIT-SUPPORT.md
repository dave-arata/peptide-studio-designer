# RDKit support in the 1.0.0 release candidate

Use this guide to find a command and check the chemistry runtime on a new installation. The [suite checklist](SUITE-ROADMAP.md#launch-roadmap) tracks qualification. The [coverage table](ROADMAP.md#rdkit-coverage) maps specialist API families and remaining work.

## Which tools can I use?

**Built-in** uses saved data locally. **Optional** requires the chemistry environment for new calculations. **Experimental** denotes a limited research workflow. **Unavailable** means no supported command in this build, including when the underlying extension loads. **Superseded** identifies the supported alternative to an older entry point. Evidence names below point to test sources, not promises that every API or device was tested.

| Status | Menu and command | Scope and limits | Worker | Test |
| --- | --- | --- | --- | --- |
| Built-in | Compare → Assay series (`assaySeries`) | Reopen included plots, split assignments, rankings and mapped search history offline. Recalculation requires RDKit. | — | `assay-replay-acceptance.test.js` |
| Optional | File → New molecule (`newMolecule`) | Draw, validate and convert a single graph. Recheck assigned stereochemistry after transfer. | `studio_chem_editor.py` | `chem-editor.test.js` |
| Optional | Edit → Edit selected ligand in 2D (`chemEditor`) | Inspect a copy, review bonds and compare structures. Query graphs have export limits. | `studio_chem_editor.py` | `chem-editor.test.js` |
| Optional | Run → Compute Scheduler (`scheduler`) | Molecular library registration, file streaming and duplicate policies. Retain the source ledger. | `studio_library.py` | `record-review.test.js` |
| Optional | Compare → Search & compare compounds (`series`) | SMARTS, fingerprints, property filters, common cores, framework grouping and selection. Preview 64 structures, retain up to 512 ranked hits from queued search. | `studio_series.py` | `series-model.test.js` |
| Optional | File → Sequence, FASTA & HELM (`peptideFormats`) | Convert a supported single-chain record. Keep original unsupported annotations. | `studio_peptide_formats.py` | `peptide-review.test.js` |
| Optional | Prepare → Functional groups & structural alerts (`chemAlerts`) | Catalog flags and matched atoms. A flag alone cannot establish toxicity. | `studio_chem_alerts.py` | `chem-alerts.test.js` |
| Optional | Edit → Fragments & R-groups (`fragments`) | Site-specific fragment cuts, R-groups and matched pairs. Full fragment catalogs remain open. | `studio_fragments.py` | `fragment-review.test.js` |
| Optional | Edit → Reaction editor & atom mapping (`reactionReview`) | Reaction inspection, conversion and mapping checks. | `studio_reaction_review.py` | `reaction-review.test.js` |
| Optional | Edit → Multi-site library (`combinations`) | Bounded previews and queued batches. | `studio_combinations.py` | `combination-review.test.js` |
| Optional | Edit → Structure variations (`variations`) | Review the configured rule set, caps and rejected rows. | `studio_variations.py` | `variation-review.test.js` |
| Optional | Prepare → Conformer lab (`conformers`) | State preparation, ETKDG embeddings, MMFF and UFF minimization with convergence reporting. | `studio_conformers.py` | `conformer-lab.test.js` |
| Optional | Compare → Compare poses & shapes (`poseCompare`) | Pair alignment, RMSD, shape and feature comparisons. Inspect mapping and symmetry limits. | `studio_pose_compare.py` | `pose-compare-model.test.js` |
| Optional | Compare → 3D properties & charges (`properties3d`) | Geometric descriptors, surface area and supported charge models. | `studio_properties3d.py` | `properties3d-model.test.js` |
| Optional | Compare → Pharmacophore builder (`pharmacophore`) | Feature matching and exclusions. Custom feature definitions remain open. | `studio_pharmacophore.py` | `pharmacophore-model.test.js` |
| Experimental | Compare → Track trajectory features (`featureTrack`) | Completed Designer trajectories with a validated atom map. Other trajectory sources remain open. | `studio_track_metrics.py` | `feature-track-model.test.js` |
| Superseded | Compare → Search & compare compounds (`series`) | Use rdFMCS or the supported alternative for common-core review. No separate legacy MCS or fmcs command. | `studio_series.py` | `series-model.test.js` |
| Unavailable | Field, database and notebook adapters | No qualified Gaussian-field, extended Hückel, synthon-space, PostgreSQL or notebook command. See K57–K68. | — | — |

## Reference environment

The Windows x64 development environment used CPython 3.11.4, RDKit 2026.09.3 (distribution 2026.9.3, BSD-3-Clause), Boost 1.85, NumPy 2.4.6, Pillow 13.0.0, SciPy 1.17.1, Gemmi 0.7.5 and Meeko 0.9.0. Pandas, matplotlib, IPython, psycopg and scikit-learn were absent from this interpreter. These are measured values. The general installer still admits other versions.

The [reference inventory](rdkit-inventory.json) records 312 modules, 4,063 public API names including class methods, 217 registered descriptors and 665 file hashes. All 63 discovered native extensions loaded. Python source definitions were read statically to avoid running optional integrations. Compiled modules were inspected for callables and docstring signatures. Name counts include aliases and overlap. Dynamic exports, undocumented native defaults and algorithm behavior need separate tests.

The file list covers installed package code, native libraries, contributed files, data tables, fonts and license texts. It omits generated bytecode and installer metadata except license files. Contributed code and data scripts are hashed without executing them. File hashes identify local content. They cannot authenticate a distributor or grant redistribution rights.

## Verify an upgrade offline

From the Designer source directory use the chemistry interpreter that will actually run the work. The default public checkout is the sibling `scheduler-public` folder. Pass `--public` for another checkout. Use a trusted local installation. The check imports compiled modules.

```powershell
..\.dockenv\Scripts\python.exe -I -B rdkit-inventory.py
node --test rdkit-inventory.test.js
```

1. Run the check before an upgrade. Exit status 0 means the inventory matches. A mismatch or missing runtime returns a nonzero status. The check needs no chart, patient, queue or network connection.
2. Use the candidate interpreter with `-I -B rdkit-inventory.py --output candidate.json --details`. Use a new filename. The comparison lists added and removed APIs, changed signature fingerprints, descriptors, modules, runtime packages, task names and file hashes. Inspect the source or native documentation for each changed default. Compare to a different reference with `--baseline`.
3. Check the 36 direct RDKit worker sources plus seven worker entry, dispatch, queue, bridge, protocol and dependency files. The audit compares bundled and public source bytes after CRLF normalization and compares the ordered 44 public task identifiers. This does not exercise task execution on other devices.
4. Repeat the corresponding application, CLI and queued tests. Review license changes and affected saved projects. Only adopt a candidate baseline after reviewing the differences and keeping a rollback copy of the previous runtime.

The next checks under K51–K53 include clean installation and downgrade, data and wheel distribution rights, non-Windows environments, changed-default interpretation, existing projects and numerical parity at scale. API discovery alone cannot close these items.
