> [!NOTE]
> **Moved to `agent-pipeline`.** Keep your current installation. For updates and new issues, use the maintained project. This repository preserves the previous version and its history.
>
> **[Open agent-pipeline](../../../agent-pipeline/tree/main/components/workbench)** · [Download this component only](../../../agent-pipeline/releases/download/standalone-2026.12/agent-workbench.zip)

<p align="center"><img src="assets/hero.svg" alt="Agent Workbench — four roles, one reviewable result" width="100%"></p>

<p align="center"><a href="#start-here">Start here</a> · <a href="docs/grok-bot-setup.md">Get the Bots</a> · <a href="docs/use-cases.md">Use cases</a> · <a href="docs/architecture.md">How it works</a> · <a href="docs/white-label.md">Make it yours</a></p>

# Give your agents a job. Give the work a finish line.

**Agent Workbench is an open starter kit for coordinating focused AI teammates.** It combines four ready-made Grok Bot profiles with a small local JavaScript runtime for routing work, tracking dependencies, binding evidence and keeping review separate from execution.

Use distinct AI roles for a job that needs more than one perspective. Agent Workbench lets you rehearse how tasks depend on one another and how to recover when a reviewer finds a mistake.

## When a requirement changes, whose work needs another look?

A release involves an API, data rules and a user interface. If the API agreement changes after the interface was reviewed, the old review may no longer apply. The included twelve-task exercise shows how a team can revisit affected work while keeping track of earlier decisions.

- **Prepare a launch** — Assign the implementation and the review to different roles. Check what each person or assistant must provide before the release can move on.
- **Practice failure recovery** — Run a known failure through the sample workflow. Trace which steps need another review before accepting the corrected result.

> [!TIP]
> Run `npm run lab` and follow the branches in [the release walkthrough](docs/stress-lab.md).

The local exercise simulates the work. Its routing decisions do not launch external assistants, build the example product or publish it.

| You get | Why it helps |
| --- | --- |
| **Four ready-made roles** | Evidence gathering, system analysis, design and challenge have distinct owners. |
| **Copyable setup and task prompts** | A newcomer can create the team and run a bounded first task without writing the instructions from scratch. |
| **A dependency-aware local runtime** | Stale state, duplicate dispatches, missing dependencies and budget overruns become explicit failures. |
| **Evidence-bound candidates** | Results keep their source and acceptance identity. A confident answer is still a candidate. |
| **Generic model capability slots** | Connect the supported tools and models you already use; no particular premium model is required. |
| **MIT-licensed code and editable assets** | Rebrand the kit, change the roles and use it in your own projects while retaining license notices. |

## Start here

### New in 2.0: recover, then prove it

Run a **12-stage release-readiness lab** with parallel branches, failed workers, a rejected candidate, an upstream correction and a serialized restart:

```sh
npm run lab
```

The lab rebuilds nine affected tasks while preserving three independent ones. New controls include reviewed correction, dependency invalidation, critical-path readiness, bounded evidence briefs and checked event replay. Read [the ten improvements, fault cases and measured limits](docs/stress-lab.md).

**Existing integrations:** saved team state now uses schema v2. [Review the migration instructions](docs/architecture.md#state-v2-and-migration) before upgrading. The four public Bot templates remain compatible; local runtime changes do not alter their remote permissions.

### I want the Bots

Open **[the Grok Bot setup guide](docs/grok-bot-setup.md)**. Add the starter templates to your own account, or paste **[setup-team.txt](prompts/setup-team.txt)** into an existing Bot. The guide explains the group setup, an example task and the checks to make before starting a public task.

No Node.js installation is needed for the copyable Bot profiles. A Grok Bot account and applicable provider access are required; the download does not include a subscription or credits.

### I want the code

**[Download the complete v2.0.0 kit](../../releases/download/v2.0.0/agent-workbench-v2.0.0.zip)**, extract it, and open a terminal inside the folder. With Node.js 22 or later:

```sh
npm test
npm run demo
npm run lab
node bin/workbench.cjs team list
```

The package has **zero runtime dependencies**. These commands run locally without provider calls, account login or charges. The demo walks through a complete candidate/review lifecycle with synthetic inputs. It demonstrates the mechanism; it is not a live AI benchmark.

## Meet the team

| Role | Give it | Get back | Example |
| --- | --- | --- | --- |
| [Research](bots/research.md) | A precise question and public sources | Cited facts, dates and uncertainty | Compare two documented API approaches. |
| [Systems](bots/systems.md) | Interfaces, a task brief and the evidence | Dependencies, failure cases and proposed checks | Find what a migration plan is missing. |
| [Design](bots/design.md) | A public page, screenshot or product explanation | Prioritized usability findings and a clearer draft | Make an onboarding explanation easier to follow. |
| [Critic](bots/critic.md) | The draft and original acceptance criteria | Supported challenges and missing evidence | Catch an unsupported claim before it reaches a README. |

The coordinator chooses the workers and remains outside the four-Bot group. The independent lead reviewer decides whether the result is acceptable. Those are responsibilities you assign to your own human or agent workflow.

<img src="assets/flow.svg" alt="Coordinator → Research → Systems → Design → Critic → checks and lead review" width="100%">

## What changes in practice?

| Without a shared task contract | With this kit |
| --- | --- |
| Repeating context across disconnected chats | One task identity, named inputs and concise deltas |
| Several agents doing the same work | Explicit ownership and dependency checks |
| A retry accepts a late result from a failed attempt | Failed dispatch IDs stay spent |
| Correcting an upstream result leaves stale downstream approval | A reviewed reopen clears affected candidates, reviews and running dispatches |
| Every worker receives the full team state | A bounded brief retains the task, controls and relevant dependency evidence |
| A polished draft is mistaken for verification | Candidate, challenge and acceptance are separate |
| More agents are treated as more progress | Handoffs and state transitions have budgets and a stop condition |

These are workflow differences, not a claim that this kit beats every agent framework. It is a useful small layer when you want visible cooperation without installing a memory server or an always-running agent service. See [the comparison and boundaries](docs/architecture.md).

## Good first tasks

- **A better product explanation:** Research checks the supplied facts, Systems maps prerequisites, Design drafts the guide, and Critic catches overclaims.
- **A public API migration:** Research finds documented changes, Systems proposes interface checks, and Critic challenges the risky assumptions.
- **A repository onboarding review:** Systems maps the setup flow and Design makes it easier to follow; the maintainer verifies the actual commands.

See [worked prompts, expected outputs and acceptance examples](docs/use-cases.md). The [coordinator prompt](prompts/coordinator.md) helps adapt the workflow to another project.

## What is—and is not—automated

The local runtime **prepares decisions and validates task state**. It does not launch models, message Grok Bots, enforce remote concurrency, store credentials or run schedules. Actual Bot handoffs happen in the Grok Bot app under your supervision and provider controls. Single-worker packets intentionally prohibit peer messaging; a separate explicit team packet names any permitted handoffs.

The release is checked through executable tests, a clean consumer install and an independent review. See [verification and limitations](docs/verification.md). No universal quality multiplier, token-savings percentage, sentience or model-weight learning is claimed.

## Explore the kit

| Path | Contents |
| --- | --- |
| `bots/` | Neutral profiles, role catalog and template links |
| `prompts/` | Setup, coordinator and first-task instructions |
| `lib/` · `bin/` | Local runtime and CLI |
| `examples/` · `test/` | Synthetic inputs, lifecycle demo and regression checks |
| `docs/` · `assets/` | Setup, use cases, architecture, verification and editable SVGs |

[Contribute](CONTRIBUTING.md) · [Security](SECURITY.md) · [MIT license](LICENSE) · [Notices](NOTICE)

Independent community project. Grok Bot and Cursor access and terms are provided by their respective providers.
