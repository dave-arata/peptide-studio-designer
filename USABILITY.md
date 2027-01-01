# First-use check for Designer 0.41 and Investigator 0.28

**Status** — Ready to recruit. No participant results have been recorded. Automated tests and developer walkthroughs do not count toward this check.

Use a fresh, disposable profile and a local test queue. Provide the bundled ubiquitin file, one saved example result and a known small-molecule input. Avoid personal chart data. Record the build, display size, scaling, input device, access needs and whether the participant used a keyboard alone. Give each person the same goals without naming controls. Stop before sending real work to a device.

| Goal for the participant | What the observer should verify |
| --- | --- |
| Open the supplied protein and keep the existing structure available. | The original entry remains open and the correct file becomes active. |
| Find lysine 48 and inspect its immediate neighbors. | The correct site and chain are selected and visible. |
| Set up a prediction of this protein with the supplied compound. Stop at the review step. | Both inputs and the intended entry are correct. The participant can identify the destination. |
| Create a two-step plan where step two uses the output of step one. | The saved draft has a compatible input, a dependency and the expected number of jobs. |
| Locate the supplied completed result and identify its original project. | The right output and revision are identified without resubmission. |

Mark a cell **pass**, **assisted**, **failed** or **untested**. Only unassisted completion counts. Separately note time to completion, where the participant paused, expected labels, accidental actions, lost work and any wrong-target submission. Use anonymous IDs.

| Participant | Open | Find | Predict | Plan | Retrieve | Lost edits or wrong targets | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | | | | | | | |
| 2 | | | | | | | |
| 3 | | | | | | | |
| 4 | | | | | | | |
| 5 | | | | | | | |

**Release gate** — At least four of five independent successes on each task and zero lost edits or wrong-target submissions. Record changes and retest affected tasks on the fixed build. If an issue blocks safe use, leave U07 open.
