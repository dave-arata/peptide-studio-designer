# Structural recovery checks

Can the current tools recover positions in previously unused structures? Recovery depends on the task. The light chain was close to its starting experimental position in three of four searches. The antigen was close in one of four. Overlap-based packing recovered just over half the χ1 angles. These results are useful for checking geometric error. They cannot establish prospective accuracy, predict potency or justify affinity ranking.

## Frozen panel

The [protocol](panel.json) fixed the deposited files, groups, challenge sites, seeds, thresholds and search settings before execution. Its SHA-256 is `e6c9e150e5e5bb27c114cc88827e14b45d1bebc63de3dc93718321fa1ebea185`. The three PDB IDs did not appear in prior Designer or Scheduler benchmark panels. We checked chain assignments and coordinate availability before freezing. All three entries are test cases. All copies, sites, seeds and methods for one complex stay in one group. We did not fit parameters on these cases. No independence from external model training or related antibody families is assumed.

| PDB and source | Group and experimental reference |
| --- | --- |
| [1AHW](https://www.rcsb.org/structure/1AHW) · [Huang et al.](https://doi.org/10.1006/jmbi.1997.1512) | 5G9 Fab with tissue factor. Use the first assembly, chains B, A and C. |
| [1IQD](https://www.rcsb.org/structure/1IQD) · [Spiegel et al.](https://doi.org/10.1182/blood.V98.1.13) | BO2C11 Fab with factor VIII C2, chains B, A and C. |
| [181L](https://www.rcsb.org/structure/181L) · [Morton and Matthews](https://doi.org/10.1021/bi00027a007) | T4 lysozyme with benzene, chain A, ligand BNZ 400. |

The unmodified PDB archive files were downloaded from files.rcsb.org. They are available under the [wwPDB CC0 policy](https://www.wwpdb.org/about/usage-policies). Cite the corresponding PDB entry and original investigators. Leave file bytes and line endings intact to preserve the checksums.

## What was measured

| Primary outcome | 1AHW | 1IQD | 181L |
| --- | --- | --- | --- |
| Light chain RMSD ≤ 2 Å | 2/2 | 1/2 | — |
| Antigen RMSD ≤ 2 Å | 0/2 | 1/2 | — |
| χ1 error ≤ 30° | 5/10 | 6/10 | — |
| Ligand RMSD ≤ 2 Å | — | — | 2/2 |

**Assembly and partner docking.** The Scheduler moves light chain A relative to fixed heavy chain B. For antigen recovery it instead fixes B and A together and moves C. The initial model is the experimental assembly displaced by 5 Å and rotated by 20°. Two seeds per group drive the existing local rigid-body recovery procedure with 128 samples and at most five returned poses. Measure rank 1 mobile Cα RMSD in the fixed frame without refitting. The best of five uses the answer and is diagnostic only. For example, the 1IQD antigen placements were 10.44 and 0.74 Å from the experimental pose. Even the closer pose contained one heavy-atom clash under 2.2 Å. This tests local recovery of bound components. It does not assemble an antibody from sequence or independently solved chains.

**Flexible side-chain packing.** In each Fab complex use the same ten heavy-chain residue numbers with a unique measurable χ1. Start every site independently from a +120° rotation of its observed angle. Keep the remaining coordinates in the bound environment fixed. Compare the existing Designer packer with and without its bounded torsion refinement. Score the absolute shortest circular χ1 difference from the reference. Both variants recovered 11 of 20 angles. Low overlap alone can leave the wrong rotamer in place. Sites on one protein are correlated and the bound environment supplies substantial information.

**Ligand redocking.** The installed Scheduler prepares the single protein chain with Meeko and generates eight benzene conformers from a 2D molecular graph. The 22 Å cubic search region is centered on the mean Cα position of protein residues 87, 99, 118 and 153. This is a known-site check. The measured ligand coordinates are withheld from docking. Run Vina with two seeds, one CPU thread and exhaustiveness 2. Score the first returned pose in the receptor frame using the minimum heavy-atom RMSD over the 12 ring symmetries. The errors were 0.90 and 1.04 Å. Two starts on one small symmetric ligand cannot establish performance on larger flexible ligands or unfamiliar pockets.

## Reproduce on Windows

Use a trusted Scheduler installation with NumPy and SciPy, Node.js 22 or later on PATH and the optional Scheduler docking environment. From the Designer source folder, adjusting the relative Scheduler path if needed, run

~~~powershell
..\scheduler-public\.venv\Scripts\python.exe -B -X utf8 independent_study.py --scheduler ..\scheduler-public --out "$env:TEMP\studio-geometry-reproduction"
..\scheduler-public\.venv\Scripts\python.exe -B -X utf8 independent_study.test.py
~~~

The [integrated report](results.json) contains all 30 predeclared measurements, including misses, input identifiers, engine versions and hashes. An initial integration check used an incorrect JavaScript argument and lacked an import path in an older docking installation. The [initial attempt](initial-attempt.json) retains all 22 adapter failures and eight measurements. Correcting those calls left the panel, engine parameters and outcome rules unchanged. The full repeated CPU run matched the separately verified component measurements. Different numerical libraries may affect returned poses.

The six offline tests check the panel and coordinate hashes, edited or omitted cases, failure retention, symmetry handling without refitting, and a direct replay of packing. The runner keeps unavailable engine results as failed rows. Distinguish those from a successfully measured pose that misses the cutoff. Inspect the output before drawing conclusions.
