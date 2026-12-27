# Independent panel for long CDR-H3 sampling

These nine experimental Fabs test reconstruction of long heavy-chain loops. The panel contains three loops of each length (16, 17 and 18 residues), with five antibody–antigen complexes and four unbound Fabs. Input selection and IMGT numbering preceded any candidate generation. No model score or reconstruction error was used to select a structure.

| PDB | Fab and target, if present | Heavy / light / target chains | H3 residues | Resolution (Å) |
| --- | --- | --- | ---: | ---: |
| [1FNS](https://www.rcsb.org/structure/1FNS) | NMC-4 and von Willebrand factor A1 | H / L / A | 16 | 2.00 |
| [5IT2](https://www.rcsb.org/structure/5IT2) | 693-10-B06, unbound | H / L / — | 16 | 1.70 |
| [5GGT](https://www.rcsb.org/structure/5GGT) | BMS-936559 and PD-L1 | H / L / A | 16 | 2.80 |
| [8B7H](https://www.rcsb.org/structure/8B7H) | Fab and gremlin-1 | H / L / A | 17 | 1.95 |
| [5ODB](https://www.rcsb.org/structure/5ODB) | D10, unbound | A / B / — | 17 | 1.53 |
| [2YMX](https://www.rcsb.org/structure/2YMX) | Fab408, unbound | H / L / — | 17 | 1.90 |
| [6WGK](https://www.rcsb.org/structure/6WGK) | Dupilumab Fab with engineered framework, unbound | E / F / — | 18 | 1.62 |
| [8U32](https://www.rcsb.org/structure/8U32) | Fab and PD-1 | C / B / A | 18 | 2.51 |
| [9PIW](https://www.rcsb.org/structure/9PIW) | Synthetic Fab 1A and the FRB domain of mTOR | A / B / C | 18 | 1.90 |

## Selection and scope

We used [SAbDab](https://sabdab.opig.stats.ox.ac.uk/) to identify X-ray structures with human protein targets or unbound Fabs. We selected one heavy/light pair per PDB entry, prioritizing distinct sequences, resolved side chains, a mix of bound and unbound examples and equal representation of the three loop lengths. Examples of exclusions were incomplete heavy atoms in 4HCR and an additional covalent link in 5BV7. For 6WGK we used E/F because the other heavy chains lacked a complete, eligible H3. The disulfide in the engineered framework remains outside the mobile loop. The offline check requires a pair of Cα atoms less than 8 Å apart between the two variable domains and, in complexes, between the variable domains and antigen. This verifies chain proximity.

No exact H3, heavy variable or light variable sequence recurs within the panel or in the 21 earlier Designer examples. The highest similarities to earlier examples were 55.56% for H3 and 90.40% for the heavy variable sequence. The [manifest](manifest.json) records the nearest prior and within-panel sequence for each H3, heavy variable domain and heavy/light pair. Similarity is one minus the Levenshtein distance divided by the longer sequence length. These checks allow related frameworks and shared antigens. For example, the earlier 6JBT complex also contains PD-1.

All positions outside the selected interval remain in their observed context. For an unbound example, the reference is its own crystal loop in the unbound framework. These are different antibodies, so a difference between groups cannot establish the effect of antigen binding. The sample is small, includes engineered Fabs and does not represent the population of antibody sequences. Length counts observed IMGT CDR3 residues including insertions.

## Files and verification

[wwPDB](https://www.wwpdb.org/about/usage-policies) supplies PDB coordinates under CC0. Please cite each structure and its primary paper when reusing it. The manifest records source links, publication DOIs, resolutions and SHA-256 digests for the original and extracted coordinates. Each excerpt retains the ATOM, TER and within-selection SSBOND records for the specified chains. Its header and END records are new. Waters, heterogens and other copies are omitted. No coordinates were fitted or repaired. Incomplete residues and alternate positions may occur outside the loop.

[domains.json](domains.json) contains the ANARCII 2.0.8 IMGT maps obtained from isolated local Compute Scheduler CPU jobs. From the Designer source directory run `python -B sampling_panel.py` for offline validation. Add `--archive DIRECTORY` to compare the excerpts with original CODE.pdb files downloaded from the PDB. On Windows, `--scheduler PATH` repeats numbering in a temporary Scheduler environment. These input checks do not sample loop conformations.
