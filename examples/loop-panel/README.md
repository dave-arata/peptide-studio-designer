# H3 benchmark structures

Seven experimental Fab complexes were selected by antigen, sequence, length and coordinate availability before testing loop recovery. Three have 13–16 H3 residues. Treat each complex as one example. Repeated seeds measure sampling variation within a complex.

| PDB | Antibody and antigen | Heavy / light / antigen chains | IMGT H3 length |
| --- | --- | --- | ---: |
| [1MLC](https://www.rcsb.org/structure/1MLC) | D44.1 and hen egg lysozyme | B / A / E | 9 |
| [4G3Y](https://www.rcsb.org/structure/4G3Y) | Infliximab and TNF-alpha | H / L / C | 11 |
| [5TRU](https://www.rcsb.org/structure/5TRU) | Ipilimumab and CTLA-4 | H / L / C | 11 |
| [3SQO](https://www.rcsb.org/structure/3SQO) | J16 and PCSK9 | H / L / A,P | 11 |
| [1YY9](https://www.rcsb.org/structure/1YY9) | Cetuximab and EGFR | D / C / A | 13 |
| [1FBI](https://www.rcsb.org/structure/1FBI) | F9.13.7 and guinea fowl lysozyme | Q / P / Y | 15 |
| [1BJ1](https://www.rcsb.org/structure/1BJ1) | Anti-VEGF Fab and VEGF | H / L / V,W | 16 |

## Split and limitations

The comparison set comprises 1FDL, 3HFM, 1N8Z, 1JHL and 1BVK. No H3 or heavy variable sequence repeats within the panel or across that split. Maximum H3 similarity to the comparison set was 54.55%, and maximum heavy variable similarity was 78.69%. The manifest gives nearest neighbors using one minus Levenshtein distance divided by the longer sequence length. Paired comparisons join the numbered heavy and light variable sequences with a single colon. These checks do not establish independence from public model training sets. Lysozyme appears on both sides.

Selection required a protein antigen, a distinct Fab and an observed H3 of 9–18 residues with flanking anchors. Exclusions included short H3s (3D85), haptens (1FLR) and repeat copies. In 1FBI we selected Q/P/Y because heavy chain H lacks side-chain coordinates at Tyr111. H3 lengths include insertion codes, so subtracting PDB residue numbers can give a wrong count. The fixed bound environment is available for reconstruction. The panel addresses local recovery in that context and cannot establish performance on unbound antibodies.

## Reproduction and attribution

The coordinate excerpts come from the [wwPDB archive](https://www.wwpdb.org/about/usage-policies) under CC0. Cite the entry and its primary publication when using a structure. [manifest.json](manifest.json) records publication DOIs, resolutions, original and excerpt SHA-256 hashes, H3 labels and split comparisons. Original files came from `https://files.rcsb.org/download/CODE.pdb`. Each excerpt retains ATOM, TER and within-selection SSBOND records for the listed chains, with new header and END records and LF endings. Waters, nonprotein components and other copies are omitted. No coordinates were repaired. Outside H3, incomplete residues or alternate locations may remain.

[domains.json](domains.json) contains ANARCII 2.0.8 maps computed by isolated local Scheduler CPU jobs. The IMGT CDR3 indices refer to observed chain sequences. For an offline integrity and split check, run `python loop_panel.py` in Designer. Supply `--archive DIRECTORY` for an additional byte comparison to the original files. On Windows, `--scheduler PATH` repeats numbering with an installed Scheduler checkout in a disposable queue. These checks do not run loop sampling.
