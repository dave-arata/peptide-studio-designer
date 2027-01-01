# Molecular library recovery and handoff

Use **Molecular library** in a campaign with a **Verified** or **Review** gate. Choose **Quarantine** when malformed structures must stay visible in the audit. Keep unique structures enabled to retain the first occurrence of a duplicate. The group comparison setting, such as **Canonical structure**, adds a separate registration table and does not change which rows survive.

## Read the result

- Match each original source record to its number in `records.csv`. A compound ID can occur more than once in the input. A skipped duplicate points to its first accepted record.
- Find duplicates and rejected rows in `issues.csv`. Only accepted structures appear in `compounds.sdf` and `compounds.csv`. Use that SDF as the next stage's input to preserve the molecular graph and stereochemistry.
- The property table contains calculated molecular weight, logP, polar surface area and heavy atom count. The units, RDKit version, options, source digest, counts and individual file checksums are in `summary.json`.

## Resume and verify

Keep the original source available through verification. An interrupted local import resumes from a verified batch in its existing task directory, subject to the campaign retry limit. If the interruption occurred during export, the worker rewrites the outputs from the committed records. Wait for the gate before using any files visible during export.

The first archive check compares the completed export and recorded inputs with the worker receipt. A missing file, changed checksum, incompatible settings, inconsistent total or regression behind the last verified checkpoint blocks the next stage. Restore the intact original output or start a separate run. Preserve the failed task for review. After verification the archive still has to match its recorded manifest.

These checks cover versioned local library receipts. The plain completion gate skips verification. Older plans without a chemistry fingerprint keep their previous archive checks. File hashes detect changes but cannot authenticate a receipt and all its files if both were replaced together.

## Reproduce the test

Run from a Scheduler source directory using its RDKit environment.

```
python -B -m unittest test_campaign_revisions.RevisionTests.test_interrupted_library_export_and_first_seal_reconcile_both_stages
```

The test uses a temporary queue and five synthetic records. It interrupts export after the SDF is published, resumes with no recomputed rows, and checks all six output files against a clean run. It damages two tables and three receipt fields independently before the initial archive check. After restoration a single successor reimports the three accepted structures. The test compares the exported properties and stereochemistry with the first stage. SSH and cloud execution require separate qualification.
