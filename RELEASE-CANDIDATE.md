# Peptide Studio 1.0.0 · Windows release candidate

This is an evaluation build for Windows x64. Designer, Investigator, Campaigns and Compute Scheduler share one application and one version. Both [Windows installers](WINDOWS-PREVIEW.md) are unsigned. Stable release and independent scientific review are pending. Use synthetic or appropriately de-identified data when evaluating the app.

## First session

1. Open **File → Suite roadmap → Five-minute tour**. The [printable guide](BETA-TOUR.md) covers comparing an antibody, reviewing an assay and interpreting a saved comparison.
2. Try **Compare → Assay series → Open offline example**. Six plotted structures come from seven exact measurements. The first compound has two measurements, so the point uses the 11 nM median.
3. Press **Ctrl+Shift+G** to open Campaigns. Without an engine, choose **CPU check**, inspect the second stage and select **Review plan**. Save a local plan, close the app and reopen it. The plan can be reviewed or shared without starting a calculation.
4. After connecting Scheduler, **Copy offline draft** brings the saved work into the current queue as a separate draft. Check inputs, destinations and budgets again. Review and confirmation are required to launch from Campaigns.

## Cancer Hitman

Open **Agent → Settings → Provider**. Choose a provider, enter a model ID or use **Find models** where available, then choose **Reasoning level**. Saving a level applies it to the selected provider. The default sends no override. If a model has no known control, the dropdown explains why. Changing to a different model resets the override. Higher effort can take longer and consume more quota. The model and account determine which options work.

| Connection | Setup and reasoning |
| --- | --- |
| [Claude](https://platform.claude.com/docs/en/build-with-claude/effort) | Use an Anthropic API key. Sonnet 4.6 offers low, medium, high and max. Compatible models use adaptive thinking with a selected effort. |
| [Kimi](https://platform.kimi.ai/docs/get-your-api-key) | Use a Moonshot AI API key for api.moonshot.ai. K3.1 Pro offers low, high and max. K2.5 and K2.6 use an on/off choice. |
| [Codex](https://developers.openai.com/codex/config-reference/) | Sign into the Codex CLI. The selected effort is passed only to this invocation. |
| [Antigravity](https://antigravity.google/docs/business/models/) | Sign in with the CLI. Your installed version must accept the effort flag. Available levels depend on the model. |
| [Gemini](https://ai.google.dev/gemini-api/docs/thinking) | Use a Gemini API key. Gemini 3 uses thinking levels. For Gemini 2.5 the low, medium and high presets request 1,024, 4,096 and 8,192 thinking tokens. |
| [Ollama](https://docs.ollama.com/capabilities/thinking) | Choose a downloaded local model. GPT-OSS uses levels. Several other families expose an on/off switch. |
| Offline guide | Works locally without a language model. |

API keys are stored separately using Electron's encrypted storage. To forget one, select **Offline guide**, choose the key to remove and save. Model discovery contacts the selected provider without sending a conversation. Remote chat can transmit the conversation, structure summaries and results. Keep identifiable patient information and confidential research out of remote prompts. Provider responses pass through the same action checks in every mode. Provider tests use synthetic replies and establish request compatibility only. Live accounts, quotas and model availability vary.

## Changes since the beta

- An unconfigured computer can draft campaigns from the same 44 task definitions as Scheduler. Local drafts can use file paths. No live device, hardware estimate, job or validated input is implied. The general file export contains local paths. Use a template and inspect it before sharing.
- The engine connector recognizes completed 1.x installations and retains support for older installed engines. It refuses an incomplete engine marker when connecting a managed installation.
- Two simultaneous Designer submissions no longer replace each other's frozen coordinates. A conflicting copy is rejected. See the [queue checks](SCHEDULER-ACCEPTANCE.md).
- Older Easy-Scaffold reports through 0.42.0 remain readable. New exports record Designer 1.0.0.
- The [chemistry tests](CHEMISTRY-ACCEPTANCE.md) compare direct worker results and task output and include two 100,000-record scans. This input repeats ten structures. It measures streaming performance on one CPU.

## Scope of evidence

| Area | Where to check | Still open |
| --- | --- | --- |
| Windows installation | [Setup, verification, repair and rollback](WINDOWS-PREVIEW.md) | Publisher signing, independent clean-account and download checks |
| Workflow acceptance | [Observer script and blank score sheet](setup/first-use/README.md) | Five first-time participants, accessibility review and independent assay handoff |
| Scientific methods | [Inputs, examples and limitations](METHODS-AND-LIMITS.md) | Independent replication and scientific sign-off |
| Chemistry | [Operations and reference environment](RDKIT-SUPPORT.md) | Other runtimes, new devices and numerical checks beyond the sample |
| Scheduler | [Offline queue rehearsal](SCHEDULER-ACCEPTANCE.md) | New live GPU, SSH and cloud qualification with this build |
| Other products | [Task comparisons](COMPETITIVE-REVIEW.md) | Matched sessions with the same inputs and users |
| Data handling | [Privacy and replay](PRIVACY-AND-REPLAY.md) | Independent privacy review and approval before sensitive use |

Boltz-2 with physics potentials is the preferred prediction setting. A preference is not an accuracy claim. Consult the case counts and cutoffs in the methods document before interpreting any ranking.

The [unified roadmap](SUITE-ROADMAP.md#release-decision) preserves open acceptance items. Rehearsing a failure in a temporary profile does not demonstrate real power-loss recovery or live network reliability. This build does not establish clinical safety or effectiveness.

[Support and reporting](SUPPORT.md)
