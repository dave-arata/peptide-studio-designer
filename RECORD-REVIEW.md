# Investigator · Review and share a research finding

Open **Review & share** below the record name in either Imaging & anatomy or Proteins & NGS. The local column shows collection day, assay, specimen, source, unit, variant and any missing fields. Search across genes, tests and specimens. Use **Find structures** to review public models in Peptide Explorer. A supplied accession must agree exactly with the relevant PDB DBREF before a numbered candidate is suggested. Mixed accessions at that position block suggestions. Check isoform and sequence alignment manually.

MRI locations are specimen markers. Bulk assay results describe the specimen. The imaging summary shows the active coordinate frame, native or reviewed registration, transform-derived voxel spacing where available and one-based marker coordinates. An incompatible or unapproved secondary image cannot show a transferred marker. A molecular import can include a positive **uncertainty_mm** value with native x, y and z fractions. An omitted uncertainty stays unknown. Marker size does not encode that uncertainty.

## Prepare a copy

1. Choose an observation. By default only its type and broad origin are included. Opt in to supported biological labels and numeric results. Check the preview because unrecognized tests, unsupported units, qualitative values and readings with zero depth can be omitted.
2. To examine contacts, first select a protein residue in Designer. Include its exact revision, choose a cutoff from 1 to 10 Å and optionally compare another tab at the same chain, residue number and insertion code. Confirm that both sites correspond biologically. A missing contact can mean an unresolved residue. Distances include adjacent protein residues.
3. Optionally include coordinates and supported edit history. This allows the recipient to reconstruct each original revision in a new tab. Unsupported edits or lossy coordinate round trips block that attachment. Omit the coordinates to share recorded measurements only.
4. Optionally choose a local Scheduler campaign run. A snapshot of its stages, dependencies, gates, fixed settings and hashed identities is included. Local paths, free-text inputs and file references become named inputs. The association with the finding and model is selected by the researcher. It does not verify that the selected run produced the selected model.
5. Preview the fields, hashes and attachments before saving a JSON report of at most 32 MiB. Save a text methods summary if needed. No identifiers, private annotations or scan files are requested for this report. A variant, sequence, measurement or unusual combination of settings may still be identifying. Inspect every field before distributing a copy.

## Offline review

In a separate profile use **Review & share → Open report** from any research chart, including the synthetic example. This reads the report locally without changing the chart. Check the digest against a separately trusted copy. File checks detect changes and do not prove the identity of the author or the relationship between sources. A changed report, changed coordinate attachment or unreproducible contact calculation stops replay. A missing coordinate attachment labels the affected values as recorded only. Other available attachments remain reviewable.

Use **Open model in Designer** for a verified source. The contact calculation uses the shortest heavy-atom protein distance in the PDB precision frame, blank or A alternate position. It excludes ligands, waters and deuterium. Contacts cannot establish affinity or clinical benefit. A saved template can be imported into Campaigns for review. Rebind inputs, prerequisite file references and available devices. No job runs automatically.

## Local data and boundaries

The main workspace recovery, patient chart database, cached structures, queue history, campaign drafts and agent history have separate lifecycles. This export does not erase them. It builds a new allowlisted record and never copies those stores. Reading a report and replaying contact geometry require no account, external provider or Scheduler. Viewing compatible campaign types and exporting a template require a local Scheduler. Browsing public structures can send a gene query to public services. Avoid sensitive searches and review external requests separately.

Run `node --test record-review.test.js` and `npm.cmd run proof -- --record41` from Designer. Automated tests exercise changed files, omitted coordinates, a two-model comparison, template rebinding and opt-in redaction. The desktop proof uses a disposable profile and a synthetic chart. It does not establish a clean-machine install or an independent biological review.
