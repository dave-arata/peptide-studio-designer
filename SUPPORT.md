# Support and contributions

This build is for local research evaluation. There is no guaranteed response time. Keep an unchanged copy of every important project and its original inputs.

## Troubleshooting

- **An older window opens.** Finish any edits and exit Peptide Studio. Use the current desktop shortcut. Check the version in **File → Suite roadmap**.
- **Campaigns says Planning only.** This means the configured compute environment is absent or unavailable. Your queue can be on an external volume. Restore the original location or choose a trusted workspace in Compute settings. Refresh Campaigns. Copy the offline draft into the connected editor if needed.
- **A file or menu is missing.** Verify the matching Windows setup and installed files. The [setup guide](WINDOWS-PREVIEW.md) explains repair and rollback. Preserve the original project if a reader rejects it.
- **A job seems stuck.** Check the job history and last saved checkpoint before submitting anything else. Leave the original inputs unchanged. An interrupted job may need review before it can be resumed on a different device.

## Reports

For a repeatable problem, record the app version, Windows build, device type and exact steps. Include expected and observed behavior and a minimal synthetic example. Use the project maintainer's private contact for sensitive reports. Do not upload identifying records, logs containing paths or account details, credentials, tokens, SSH material or undisclosed security problems to a public tracker. A dedicated private disclosure channel is still pending.

The [Scheduler project](https://github.com/dave-arata/peptide-studio-compute-scheduler) is the source project for worker issues. No public issue or report is sent by setup or these checks.

## Contributing

Use a local source copy. Keep user profiles and generated task output outside the source tree. Include a regression test, identify the exact software versions, explain whether a format or result has changed and document backward compatibility. Changes to task definitions should update both worker copies and the offline task snapshot. Keep scientific benchmarks separate from software checks and label synthetic data explicitly. Review the [methods](METHODS-AND-LIMITS.md) and [roadmap](SUITE-ROADMAP.md) before changing a default. Run the tests described in the [build guide](WINDOWS-PREVIEW.md) before proposing an update.
