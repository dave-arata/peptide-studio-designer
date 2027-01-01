# Paired PDB benchmark · three targets

Open **Predict complex → Evaluation plan → Open PDB benchmark**. Designer validates the references and the matching CPU plan locally before it shows the queue controls. No prediction starts when you open the plan. The checks require the matching RDKit environment. Boltz-2 and its model cache are required to run the predictions.

## Research question

Does adding physics potentials change the recovery of the crystallographic ligand position for these three human protein domains? The primary outcome is one hit or miss for each structure under each setting. There are no prediction outcomes bundled with these inputs. This small panel tests a workflow and cannot establish a general recovery rate.

| PDB and depositor record | Protein | Ligand | Resolution | Observed residues | Closest protein in another crystal copy |
|---|---|---|---:|---:|---:|
| [9I9G](https://www.rcsb.org/structure/9I9G) | eIF4A1 C-terminal domain | [Hippuristanol](https://www.rcsb.org/ligand/A1I1L) | 1.70 Å | 167/170 | 4.925 Å |
| [9X53](https://www.rcsb.org/structure/9X53) | RhoGDI2 | [HR3119](https://www.rcsb.org/ligand/A1EY6) | 1.85 Å | 137/141 | 3.315 Å |
| [9M3N](https://www.rcsb.org/structure/9M3N) | TRIM21 PRYSPRY domain | [T-02](https://www.rcsb.org/ligand/A1EMT) | 2.08 Å | 180/180 | 3.405 Å |

Two ligands have protein contacts within 4 Å across a crystal boundary. These crystal neighbors are absent from the single-chain prediction. Keep all three cases in the denominator and report the contact caveat alongside any result.

## How the structures were chosen

The [RCSB PDB search](https://search.rcsb.org/) covered human X-ray structures released from 1 July 2025 through 30 June 2026. The search required one protein entity, a nonpolymer, resolution of 2.2 Å or better and a sequence of at most 260 residues. [Screening records](paired-screen.csv) give the first exclusion reason for each of 799 entries. These are study choices. A screening exclusion does not imply an error in the deposited structure.

The screen checked the number of protein copies, assembly, accession, earlier use, selected family and component exclusions, and the presence of a single ligand above 155 Da and up to 565 Da. For 15 entries, the [deposited coordinates and component dictionary](https://www.rcsb.org/docs/programmatic-access/file-download-services) were checked in detail. Ligands needed a single graph with 10–40 heavy atoms, matching component and coordinate atom order, at least 90% occupancy, no alternate positions and no recorded covalent or coordination link. Exclude a nearby non-water component within 6 Å, ligand contacts below 2 Å or fewer than three same-chain residue contacts within 4 Å.

Require at least 85% observed alpha carbons, one continuous standard segment with backbone atoms, no alternate selected protein atoms within 4 Å, and a usable stereochemical assignment. Reference PDB files use label residue numbers and observed heavy atoms. Terminal unresolved residues are omitted. Outside the contact region the highest-occupancy atom was chosen with atom label as a tie breaker. Bound SDF files use the component graph and the measured heavy-atom coordinates. All six qualifying entries were grouped by UniProt accession. The best resolution per accession was retained, with PDB ID as the tie breaker. The plan records the three retained entries, the 12 detailed exclusions and five earlier development controls.

[Overlap checks](paired-overlap.csv) compare each selected entry with 44 local development cases and the two other selected entries. No exact sequence, canonical isomeric SMILES or nonempty Murcko framework matched. The table also gives five-residue word-set Jaccard similarity and radius-2 Morgan fingerprint Tanimoto similarity (2,048 bits with chirality). Those descriptive comparisons did not select the winners. The local history is incomplete and does not identify the model’s training data. Training exposure is **unknown** for every target.

## Frozen comparison

The original CPU plan is [PDB-3-CPU.psplan](PDB-3-CPU.psplan). Its protocol digest is `0593a402a19ee10b018a31cfdd664be55303cfa6f56fc487893e75619dd2adc7`. The [reference panel](paired-inputs.pspanel) carries the source sequences, ligand graphs and experimental reference files. The model receives only the observed sequence and ligand graph. No template coordinates, multiple sequence alignment or docking poses are provided.

Use direct Boltz-2, seed 149, three recycling steps and 200 sampling steps. Each target receives one sample with potentials off and one with potentials on. The runner limits the CPU thread environment to four threads and sets a 12-hour timeout per inference process. The six inference calls therefore have a combined ceiling of 72 hours when run in series. Setup, analysis and queue waits are separate.

Superpose the predicted receptor on all observed reference alpha carbons. Evaluate symmetry-aware ligand heavy-atom RMSD without fitting the ligand. The primary cutoff is the unrounded value ≤2 Å. The first submitted pair counts. Report failures, missing or unverified outputs, retained contacts, transfer clashes, time and memory separately. Rates use all three planned targets. Missing arms count as failures in that analysis and remain explicitly labeled. Report targets gained or lost and marginal 95% Wilson intervals. No binding affinity, selectivity or clinical claim follows from pose recovery.

## Other panels

Choose **Use PDB inputs** to start an editable draft or **Import panel** to load your own .pspanel. An imported panel is a UTF-8 JSON object with format `peptide-studio-reference-panel/1`, a scope of 8–240 characters and up to 32 rows. Use the bundled file as an example. Each active row supplies code, role, family, series, training, reason, sequence, smiles and chain. Include both proteinPdb and ligandSdf as embedded texts for each held-out row. Development rows can omit both. Excluded rows use only code, role and reason. Local file paths are rejected.

Reference pairs are cached by content under the local profile’s evaluation-inputs folder so saved tasks can reopen the same files. The separate plan omits sequences and coordinates but includes labels, notes, hashes and settings. Review the contents before sharing. Reopen a saved plan and use **Import panel** to reconnect its exact rows. Each submitted pair starts on hold. An ordinary duplicate is a separate prediction outside the benchmark.
