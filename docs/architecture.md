# Small runtime, explicit responsibilities

Agent Workbench has two complementary parts: editable Grok Bot instructions and a standalone local state library. You can use either part independently. Connecting them to a live executor is an integration you build and verify in your own environment.

![Task flow](../assets/flow.svg)

## What the library does

| Export | Responsibility |
| --- | --- |
| `listRoles()` | Returns the four role contracts and public catalog IDs. |
| `selectCapability(input)` | Selects a configured capability using task type, complexity, failure count and explicit slot availability. |
| `selectBrowserFeature(input)` | Decides whether a public browser task is eligible for a supervised Bot handoff. |
| `buildPublicHandoff(input)` | Builds a constrained public work packet when validation passes. |
| `routeTask(input)` | Combines role, task, privacy, readiness and capability decisions. |
| `planTeam(input)` | Creates a bounded dependency graph with source and acceptance fingerprints. |
| `advanceTeam(input)` | Validates a requested state transition and returns the next immutable state. |

The Node module can be loaded with `require('./lib/index.cjs')`. Read [the runnable demo](../examples/demo.cjs) for complete input objects and transitions; it is the executable API example.

```sh
node bin/workbench.cjs team list
node bin/workbench.cjs team route examples/route-public.json
node bin/workbench.cjs team route examples/route-private.json
npm run demo
```

Route fixtures contain synthetic readiness times and account states. They demonstrate decisions; they do not inspect your current provider account. Replace them with freshly observed state in a real integration. CLI input paths must refer to bounded regular JSON files beneath the current directory.

## Model choice is configured, not assumed

| Capability | Intended work |
| --- | --- |
| `lead-reviewer` | Planning, final review, difficult implementation and repeated failure escalation |
| `native-analyst` | Host-dependent analysis, audits and synthesis |
| `native-coder` | Code work when an eligible external worker is unavailable |
| `native-small` | Small extraction and formatting tasks |
| `external-worker` | Bounded implementation or public research through an external tool |

These are labels for your own supported tools. No vendor model, subscription, quota, token price or quality level is inferred. Supply both native and external slot state explicitly. Missing, busy or unavailable capabilities do not silently become usable. Deterministic work can use local tools. Review still needs its own configured capability and evidence.

## The state boundary

A task progresses from pending to running to a candidate and then to an accepted candidate, or through a bounded failure/retry path. Dependencies must complete before dependent work starts. State revisions and fingerprints reject stale updates. Source and criteria identities stay bound to the task; used dispatch IDs cannot be recycled after failure.

Acceptance records the coordinator's attestation and an evidence reference. The library does **not** authenticate a reviewer, open the evidence file, verify its content or prove that a model ran. `runtimeAccepted` remains false. Your executor must independently check the referenced artifact, actual test result and reviewer identity before treating the result as production-ready.

The local `maxTurns` counter counts dispatches and peer-hop actions; result, failure and acceptance actions advance the revision without spending that counter. Logical role stages and provider-internal turns are different measurements. The four-role Bot prompt defaults to four stages, three peer handoffs and ten minutes. The local demo uses its own explicit dispatch/handoff budget. Neither setting constrains remote execution by itself.

## Where the Grok Bots fit

Each profile has a narrow specialty and a shared task contract. A coordinator sends a public task with named sources, criteria and a deadline. Each assigned Bot posts a concise group delta before invoking its explicitly named successor, then stops messaging. Critic returns the final candidate and stops. An independent reviewer checks it.

That ordering is a prompt instruction, not a remote mutex. The app's actual behavior, access controls, quotas and logs remain the authority for execution. An unattended dispatcher, provider SDK integration, account login flow and background scheduler are deliberately absent from this release.

## Which approach fits?

| Approach | Good fit | What you still need |
| --- | --- | --- |
| One assistant or script | A clear, small job with little benefit from another perspective | A concrete success check |
| Workbench profiles | Public research or drafts that benefit from separate roles | Supervision, actual sources and independent review |
| Workbench local runtime | You need inspectable routing and dependency state in an existing harness | Transport integration, real evidence checks and persistence |
| A larger agent framework | Durable queues, distributed execution, provider integrations or production observability | Your own evaluation, permissions and operations |

This kit offers a small, readable starting point. It does not replace the infrastructure or guarantees of a production orchestration platform.
