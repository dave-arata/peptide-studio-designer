# Agent tools in Designer 0.41

## Work with the active structure

- Ask “What are the chain names?” to see the current labels and their deposited names. Use IDs such as H or L in commands.
- In Agent mode, try “Rename chain H to Heavy chain”, “Rename chains H=Heavy chain; L=Light chain” or “Reset chain H name”. Each batch is one undoable change. Use the review button or enable Full access on that tab. Use **Undo chain names** in the receipt, or **Ctrl+Z**, to revert.
- Try “Select hydrophobic residues in chain H” or “Select ligands”. Selection uses residue identity and component records. For finer control, “Open sidebar byProperty” opens **Select by property**. A background run offers a button to switch tools when you are busy elsewhere.
- The agent can open the 25 sidebar tools and use the currently available controls. Private settings, account changes and native file dialogs still need your input. Treat display names as model metadata and avoid entering personal data if you use a remote provider.

## Compare compounds without changing the project

1. Open **Agent → Agent tools**. Pick the current selection, a saved selection or the project library and choose **Pin**. Alternatively, check one to eight results in **Compound search** and choose **Pin to Agent**.
2. Check the entry, revision, query and affected count in the drawer. **Record key** links the temporary C1–C8 labels to the original sites or source rows. The first pinned compound is the similarity reference. The order follows the source list, independent of how the results were sorted.
3. Choose **Calculate properties**, **Compare similarity** or **Compare scaffolds** to draft a request. Read it and press **Send**. The offline guide supports these commands. Chat can explain them. In Agent mode, turning off automatic execution lets you approve each proposed command.
4. Check the receipt in the conversation or open **Action log**. The log is scoped to this entry, provider and model. The search field also lists commands relevant to your selection, their review status and enabled plugin shortcuts.

The preview uses the same local RDKit compound search as Designer. The five properties are molecular weight (g/mol), topological polar surface area (Å²), calculated log P, and donor and acceptor counts. Similarity is the Tanimoto coefficient between chiral Morgan bit vectors (radius 2, 2048 bits). Murcko grouping compares the exact framework strings returned by the series tool. Failed and acyclic records are labeled separately. A shared scaffold or high similarity does not establish biological activity.

The scan has a five-second budget checked between records. Process startup and finishing a molecule can take longer. Use Scheduler for larger sets. Stop discards an in-flight preview and prevents further agent steps. A running local RDKit operation may finish before it exits. These three commands create no jobs or edits. Full access is unnecessary. A structural edit or preview disables a pin and an old approval cannot run on a replacement pin. A background run finishes on its original copy. Its receipt carries the original revision.

## Sharing and controls

- **Offline guide** and downloaded **Ollama** models work locally. For a cloud provider the Designer conversation requires affirmative consent for the active tab, provider and model. The grant is in memory only. Clear the conversation or uncheck the permission to revoke it. Full access does not provide this grant.
- Connected providers can receive messages, structural summaries and numeric results. Avoid private details in prompts and model annotations. The pin query, record names, chart fields, raw compound files and source paths are excluded from the pin context sent to providers. The local RDKit call uses generated identifiers and plain SMILES or V2000 graphs with title, comment and SD metadata removed. Other formats require prior review in the molecule editor.
- Open **Settings → Plugins** to inspect, disable or remove individual workflows or disable every installed workflow. These are lists of allowlisted tools. They cannot add code, grant access, change consent or supply their own molecule records.

## Reproduce the checks

Run `node --test agent-chemistry.test.js assistant.test.cjs` in the Designer source directory. The provider tests use simulations. For the isolated Windows desktop test, set `PEPTIDE_STUDIO_OFFLINE=1`, `DESIGNER_TEST_PYTHON` to the test Scheduler Python and `DESIGNER_TEST_DOCK` to the environment containing RDKit, then run `npm.cmd run proof -- --agent-chemistry`. It uses synthetic compounds and a temporary queue.

