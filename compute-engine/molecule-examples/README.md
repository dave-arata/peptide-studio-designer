# Molecules included with Peptide Studio

In the peptide database browser, use **Suggested molecules** for the seven local structures below. Search by name, feature, source organism or PDB ID. Combine filters for molecule type, method, number of polymer chains and maximum reported resolution. Resolution filters exclude NMR examples without a reported value.

| Example | Structure | Primary publication |
| --- | --- | --- |
| [1UBQ](https://www.rcsb.org/structure/1UBQ) | Ubiquitin | [Vijay-Kumar et al., 1987](https://pubmed.ncbi.nlm.nih.gov/3041007/) |
| [1L2Y](https://www.rcsb.org/structure/1L2Y) | Trp-cage, TC5b | [Neidigh et al., 2002](https://pubmed.ncbi.nlm.nih.gov/11979279/) |
| [4INS](https://www.rcsb.org/structure/4INS) | Porcine insulin | [Baker et al., 1988](https://pubmed.ncbi.nlm.nih.gov/2905485/) |
| [1CRN](https://www.rcsb.org/structure/1CRN) | Crambin | [Teeter, 1984](https://pubmed.ncbi.nlm.nih.gov/16593516/) |
| [1E1V](https://www.rcsb.org/structure/1E1V) | Human CDK2 and NU2058 | [Arris et al., 2000](https://pubmed.ncbi.nlm.nih.gov/10956187/) |
| [1FDL](https://www.rcsb.org/structure/1FDL) | D1.3 Fab and lysozyme | [Fischmann et al., 1991](https://pubmed.ncbi.nlm.nih.gov/1712773/) |
| [1N8Z](https://www.rcsb.org/structure/1N8Z) | HER2 and trastuzumab Fab | [Cho et al., 2003](https://pubmed.ncbi.nlm.nih.gov/12610629/) |

The PDB coordinate files come from the Protein Data Bank archive under the [wwPDB CC0 usage policy](https://www.wwpdb.org/about/usage-policies). Please cite the corresponding PDB entry and its original paper when using these structures. Peptide Studio checks each file against its SHA-256 digest. Keep the deposited bytes intact, including the line endings.

The preview draws a rotating view of the first model’s Cα positions. Colors distinguish chains. Lines break at chain boundaries, TER records and gaps above 4.5 Å. Reported chain lengths can include positions absent from the coordinates. Side chains, ligands and solvent are omitted from this view. **Use structure** keeps the complete file.

**Search RCSB** sends the entered terms and applicable filters to the [RCSB Search API](https://search.rcsb.org/). Entry identifiers are used for [metadata](https://data.rcsb.org/) and coordinate requests. Local project files and sequences are never uploaded by the browser. Avoid entering private data into an online search. The archive search includes protein-containing entries. Chain counts include every deposited polymer chain, including nucleic acids where present. Molecule type is a local teaching category.

**Load preview** downloads coordinates for an archive entry when needed. The same coordinates are reused for import. Public downloads are stored in the scheduler’s local structure cache with a digest and a separate index for each PDB ID. Local imports with similar filenames cannot substitute for an archive download. A new version of an archive record may differ from an existing cached or bundled copy.
