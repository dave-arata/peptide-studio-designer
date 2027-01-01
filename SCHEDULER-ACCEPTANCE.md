# Scheduler acceptance · Peptide Studio 1.0.0 candidate

This Windows test compares the Scheduler included in the Designer source tree with the adjacent public Scheduler checkout. Each process opens the same temporary SQLite database. An inspection of two synthetic atom positions is the only task allowed to start. No personal data, live queue or remote device is required.

## Observed results

Windows x64, Python 3.11.4. The local checks below passed for the bundled → public → bundled sequence.

| Check | Result |
| --- | --- |
| Task definitions | The worker registry, public menu and Campaigns data contract matched across 44 task types and 315 menu fields, including defaults, option order, field dependencies and output rules. |
| Simultaneous requests | Two submitters read the same new Designer snapshot before either wrote. Both got the same task ID. Exactly one received a new-task receipt. The held task did not start. |
| Snapshot race | A deterministic stale lookup raced a file already open for reading. Identical bytes were reused. Different bytes were rejected. Both cases kept the original file and left no temporary copy. |
| Explicit retry | A cancellation stayed in history. A retry received a distinct ID. Releasing it twice refused the second release. |
| Restart | The public worker reopened the queue with its pause setting intact. An intentionally uncommitted change had rolled back. A separate local task missing its monitor moved to Interrupted and stayed there. |
| Dispatcher ownership | Holding the Windows dispatcher lock prevented a launch. Once released, two dispatcher cycles started one CPU worker for the intended retry. The report contained both synthetic positions. |
| Reopening evidence | The bundled worker reopened three records. Resubmitting the completed snapshot returned its original result. No extra jobs appeared. A mismatched revision and an altered report were both rejected. SQLite integrity checks passed. |

The rehearsal uncovered a Windows sharing violation when two submitters tried to replace the same frozen input. Both worker copies now use a publish-once operation. The Windows path uses a same-folder rename that refuses overwrite. The non-Windows hard-link path requires separate qualification.

The canonical schema SHA-256 was `779fbfd0c6f7ef53835ecef9b026c1f9a75691a3ff1e9b6d9f4628e09e404506`. The test sorts object keys, preserves ordered lists and replaces the temporary directory name. If a later release changes this digest, compare the affected definitions and review compatibility before changing the reference.

## Repeat from the source checkout

From the Designer directory, use Windows Python 3.11 or later with the normal Scheduler imports available. Leave at least 6 GiB free for the Scheduler's regular dispatch check.

```powershell
..\scheduler-public\.venv\Scripts\python.exe -I -B -X utf8 .\setup\scheduler-acceptance.py
```

The script copies worker source into a fresh directory under the Windows temporary directory, redirects profile paths to that location and creates a standard-library worker environment without pip. Automatic background wake-up is replaced by controlled calls to the dispatcher. The test uses separate Python processes for the three phases and removes the fixture on exit. It returns a nonzero exit code on failure.

## Scope

This is a source and local CPU check for R05 and G03. The fixture simulates an interrupted monitor and a rolled-back write. It does not interrupt an active scientific job. The test covers duplicate protection for the linked Designer request path. Separate user-created standalone tasks can intentionally repeat the same calculation. Worker execution for the other 43 task types, power loss, remote reconnects, live GPU or cloud jobs, checkpoint migration, and numerical agreement need separate evidence.
