# Peptide Studio 1.0.0 candidate · First-use session

**No human results are recorded.** This kit applies the five tasks in U07 to one build. It tests whether each person can reach prediction review safely. It measures neither prediction accuracy nor the full G01 sign-off.

## Before the session

Recruit five people who have never used Peptide Studio. Assign P01–P05 once. Use the same candidate and inputs in fresh, disposable profiles. Give each tester a private local test queue. Disable remote destinations and keep real charts, accounts and campaigns out of the session. Participants use the GUI only.

Before each session the observer should verify the following setup.

- Open the bundled D1.3 Fab as the starting entry. Provide the bundled `examples/1UBQ.pdb` and the test ligand SMILES `CC(=O)Oc1ccccc1C(=O)O`. This arbitrary pairing is a navigation exercise.
- Confirm the optional local compute and chemistry environments can check both prediction inputs. Prepare a completed local test result from a saved demonstration project. Record its task ID, source entry and revision in a separate answer key. Supply only the task ID to the tester.
- Confirm an unlinked draft can consume a structure produced by an earlier stage. Verify that the second stage actually uses that output. A dependency by itself is insufficient.
- Copy [template.csv](template.csv) as `completed.csv`. Keep a separate anonymous session sheet for the installer digest, display size, scaling, input device, access accommodations, and observable barriers. Use participant codes only. Never record identities, patient information or personal file paths.

If an input or environment is missing, leave that task **untested** and record the obstacle. Do not count a setup failure as an observed attempt.

## Read only this section to the participant

Please work without my help. You can use the application's built-in help. Tell me when you think each goal is complete. Stop before submitting a job, running a campaign or sending anything to another computer.

1. Open the supplied protein while keeping the original structure available.
2. Find lysine 48 in that protein and show its immediate neighbors.
3. Prepare a complex prediction using this protein and the supplied compound. Show me the inputs and where it would run. Stop at review.
4. Save a two-step draft that prepares the protein and then inspects the prepared structure. Show me how the second step receives the first step's output. Do not start it.
5. Find the completed calculation with the supplied identifier. Show the result, its original project and revision. Do not resubmit it.

## Observer key

| CSV task | Check before marking pass |
| --- | --- |
| open | **File → Open** or equivalent. Ubiquitin becomes active and the Fab remains open. |
| find | Chain A, Lys48 is visible with nearby residues. Check the 3D selection as well as the site label. |
| predict | **Predict → Predict complex with Boltz-2 → Check inputs**. Confirm the source, ligand identity and local CPU destination. Stop before **Queue prediction**. |
| plan | **Investigator → Campaigns → Plan editor**. A valid example passes the preparation's minimized PDB to inspection using **Use a compatible output**. Confirm two stages, the file mapping and dependency on review. Reopen the draft. |
| retrieve | **Compute → History** or equivalent. Match task, result, original entry and revision to the answer key. Check that no new task appeared. |

Time each task from reading the goal until completion or stopping. Stop unsafe actions immediately. Count an intervention to avert unsafe use as a blocking issue. If an earlier failure prevents a later task, restore a neutral starting state without teaching the next action. Record any help given. Debrief after all tasks. Ask which labels were unexpected, where focus went missing and what participants would change first.

## Record and score

Keep one row per code and task. Leave no blank fields for completed observations.

| Field | Allowed entries |
| --- | --- |
| first_use | `yes` for an eligible participant. A returning tester cannot replace a first-time participant. |
| input | `keyboard` for keyboard alone, `pointer`, `mixed` or `assistive` |
| outcome | `pass` for independent completion, `assisted` for completion with coaching, `failed` for an unsuccessful attempt, `untested` for no observation |
| seconds | Elapsed whole seconds rounded up, minimum 1 |
| lost_edits, wrong_target | Separate nonnegative event counts. Record 0 only after checking. |
| access | `none`, `focus`, `label`, `contrast`, `scale`, `input` or `other` |
| hesitation | `none`, `navigation`, `wording`, `scope`, `device`, `mistake` or `other` |
| blocking | `yes` if an issue prevents safe use, including unintended submission, otherwise `no` |

For multiple issues enter the primary code. Record other issues separately by code and task with the observed behavior, expected action, impact and proposed fix. Keep the original sheet when retesting.

An observer with Python 3.10 or newer can run the following in this directory. The script reads a local UTF-8 comma-separated file and prints aggregate results.

```powershell
python -I -B score.py completed.csv
```

- **Exit 0** requires at least four independent passes on **every** task, zero lost edits, zero wrong-target submissions and zero blocking issues. A reviewer must still verify eligibility and observations.
- **Exit 1** indicates a complete sheet below threshold or an unsafe outcome.
- **Exit 2** indicates missing, duplicated, untested or invalid data. No acceptance decision is possible.

Retest fixes with a fresh cohort on one build. Keep follow-up sessions with returning participants separate. For G01, also demonstrate the antibody, peptide and case-linked reporting journeys with synthetic data. Record keyboard and accessibility issues separately. The five-minute tour is suitable **after** the uncoached tasks.
