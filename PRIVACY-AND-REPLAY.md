# Sharing work from Peptide Studio

Use a disposable profile and synthetic inputs when learning the tools. The application stores local research data. Do not assume an exported structure or a scrubbed report is anonymous. A rare variant, the combination of measurements or a sequence can identify a participant.

## What stays on the device

| Store | Typical content | Review before sharing |
| --- | --- | --- |
| Designer profile in %APPDATA%\Peptide Studio Designer | workspace.json, cached picks, referenced structures and workspace recovery | The active model, tabs, imported names and selection can survive a restart. Remove sensitive text in a copy. Avoid distributing the profile. |
| Investigator research-charts.sqlite | Research record, images, annotations, local imports and scan volumes | Use **Review & share** on one finding. Do not send the database, SQLite side files or the older Investigator project store. |
| Electron storage and settings | Preferences, assistant-v1.json, scheduler-location.json, local extensions and pane state | Keep account settings, provider paths and device configuration private. |
| Logs and temporary folders | designer.log, individual task logs, errors, local paths, temporary provider and preview files | Inspect a support extract. Logs can contain input names or failure messages. |
| Selected Scheduler workspace | Queue database, task inputs, artifacts, recovery checkpoints, model caches, campaign snapshots | Changing the selected backend does not delete prior records. A task can include a complete sequence, molecule or structure. Avoid sharing the entire jobs folder. |
| Explicit saves | User-chosen model, workspace, campaign, report, image and table destinations | Originals and earlier copies can remain in backups and synchronized folders. Check exported filenames as well as file contents. |

## What can leave the device

- **Explorer** sends the selected query and filters to the public archive. Opening remote records requests structures and annotations. UniProt searches can reveal a target of interest. Region checks compare returned sequence mappings locally. Do not paste case identifiers into search.
- **Agent** can operate with the offline guide. A connected provider can see prompts, molecular context and past messages or outputs for a request. Check the data consent for the active tab. Local command review and network consent serve different purposes. A configured endpoint may itself forward a request. Provider-side history is outside the app.
- **Scheduler** passes task-dependent inputs to the chosen route. Paired Linux CPU inference sends the model input, sampling settings, worker scripts and a task identifier. Reference coordinates stay on the coordinator. The worker retains its files under PeptideStudio/boltz-034/paired-v1. Local cancellation cannot revoke an already transmitted file. Check the worker if connectivity was lost. Other SSH, notebook and cloud tasks can have different payloads.
- **Campaign templates** can include settings and fixed choices. Review the input slots and notes. Verify a template is suitable for the recipient before assigning their own files or devices.

## Make the smallest useful package

1. For measurements choose **Compare → Assay series** and check the source aliases, qualifiers and excluded records. Choose a results-only table when geometry and mappings are unnecessary. A portable assay review includes molecular identities, fingerprints when available, numerical results and row-level training and test assignments. Each linked Scheduler search includes ranks, filters, mapped atom indices and file checksums. Check all linked searches before sharing. Remove any unrelated runs from the review. Search strings and V2000 coordinates are opt-in. The grouping CSV is keyed to row order. A recipient with the original table can link those rows back to the source. Check the full preview before sharing.
2. For a finding choose **Investigator → Review & share** and inspect each included field, coordinate choice and campaign relationship. Document which links were made manually.
3. For validation choose **Review & save** in the paired evaluation. The portable audit records the frozen settings and scoring rows. The additional structure checks are separate diagnostics. Replaying a summary does not remeasure coordinates or authenticate the original author.
4. Open the saved copy in a separate profile, check the model identity and try the supported recalculation. Mark any missing endpoint or omitted input in the handoff. Do not infer an affinity or treatment effect from pose overlap.

This is an inventory of the desktop workflows, not a compliance certification or a guarantee that every provider and third-party runtime removes temporary data.
