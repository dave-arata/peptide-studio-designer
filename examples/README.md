# Example structures

[Paired PDB benchmark, methods and reference-panel format](paired-benchmark.md)

[Long-loop benchmark and test commands](sampling-validation.md) · [Nine experimental structures and IMGT mappings](sampling-panel/README.md)

The supplied protein structures come from the [wwPDB archive](https://www.wwpdb.org/about/usage-policies) under CC0. Original atom records, depositor credits and literature references are in each file.

`ethanol-test.sdf` is a synthetic 3D software fixture. Its position is arbitrary. Use it for the docking walkthrough with Trp-cage. It provides no experimental reference pose or evidence of binding.

- [1FDL](https://www.rcsb.org/structure/1FDL) is the Fab D1.3–lysozyme complex reported by Fischmann and colleagues. L is the light chain, H the heavy chain and Y the lysozyme antigen.
- [1UBQ](https://www.rcsb.org/structure/1UBQ) is ubiquitin reported by Vijay-Kumar and colleagues.
- [1L2Y](https://www.rcsb.org/structure/1L2Y) is the TC5b Trp-cage miniprotein reported by Neidigh and colleagues. The viewer uses model 1.

## Fab example annotations

On December 19, 2026 the six loop sequences for this Fab were checked against the heavy and light segments in the [SAbDab2 entry for 1FDL](https://sabdab.opig.stats.ox.ac.uk/api/frontend/pdb/pdb_00001fdl) using the [published API](https://sabdab.opig.stats.ox.ac.uk/api/docs). Each matched exactly once within its own chain. The positions below refer to the deposited 1FDL residue numbers, inclusive. Designer loads these selections only for the bundled example and its saved projects.

| Chain | CDR1 | CDR2 | CDR3 |
| --- | --- | --- | --- |
| H | 26–33 | 51–57 | 96–105 |
| L | 27–32 | 50–52 | 89–97 |

There are 43 highlighted positions. The example opens on H Asp100 within CDR3. Its OD2 atom is 2.631 Å from Y Ser24 OG in the deposited coordinates. At a 4 Å cutoff the complete structure has 110 unique interchain residue pairs, including heavy–light contacts. Filter the contact CSV for role Antigen on either side to inspect only the Fab–lysozyme interface. A contact is a geometric observation. It does not by itself measure binding energy or establish a hydrogen bond.

CDR definitions and numbering schemes vary. No automatic CDR assignment is attempted for newly opened structures. For a new project use Annotate to set the role and enter ranges in that file's author numbering. Check insertions and incomplete coordinates first.

## Experimental docking panels

The [BRD4](https://github.com/dave-arata/peptide-studio-compute-scheduler/tree/main/benchmarks) and [CDK2](https://github.com/dave-arata/peptide-studio-compute-scheduler/tree/main/benchmarks/cdk2) folders contain the input manifests, scripts and results used for the two pose-recovery examples. The CDK2 structures [1E1V](https://www.rcsb.org/structure/1E1V) and [1E1X](https://www.rcsb.org/structure/1E1X) were deposited with [Arris et al.](https://doi.org/10.1021/jm990628o). Coordinate and chemical component records are derived from the [wwPDB archive under CC0](https://www.wwpdb.org/about/usage-policies).

The [CDK2 diagnosis](https://github.com/dave-arata/peptide-studio-compute-scheduler/tree/main/benchmarks/cdk2/diagnosis) includes the original eight searches and sixteen paired controls. The copy in `cdk2-controls.json` contains the measurements and closest geometry for each search. It preserves the original receptor coordinate frame and seed. The bound-shape control uses experimental internal coordinates and is excluded from independent validation.
