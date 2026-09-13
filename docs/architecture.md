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
| `validateTeam(state)` | Restores and validates a v2 snapshot without taking an action. |
| `inspectTeam(state, options)` | Lists ready work by remaining critical-path length, capacity and budget, with blocking reasons. |
| `buildTaskBrief(state, taskId, options)` | Returns complete relevant evidence and controls within a byte ceiling, or an explicit blocked result. |
| `replayTeam(input)` | Replays up to 200 ordered events against their expected revisions and state fingerprints. |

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

### State v2 and migration

Version 2.0 emits `agent-workbench-team-state-v2` with an `updatedAt` timestamp. Actions cannot precede creation, move time backward or occur at/after the deadline. Restored state checks dispatch accounting, dependency acceptance and candidate/review consistency before accepting a transition. These checks detect inconsistent data; a checksum is not an authenticated signature or a trusted latest-state store.

The plan and advance input schemas remain v1. **Persisted v1 snapshots are rejected.** Finish an existing v1 run using the v1 package, or create a new v2 plan from the original requirements and revalidate its evidence. Do not edit a snapshot's schema field or import old acceptance as new approval. Keep the old version and journal available for rollback. The standard plan, dispatch, result and accept calls remain usable when they pass the documented fields.

Each action now has its own allowed and required fields. Failure and peer-hop actions still allow their original minimal input; if either source/criteria fingerprint is supplied, both must match. An explicit reviewer `actorRoleId` must be `lead-reviewer`, outside the worker roles. Omitting that optional field preserves the earlier coordinator-attestation API; neither form proves the reviewer's identity.

### Review and correction

`reject` returns a candidate for correction. `reopen` revisits a candidate or accepted candidate. `resume` returns escalated work to pending after review. Each needs current source/criteria bindings, `reason`, `reviewerCapability: "lead-reviewer"`, `coordinatorAttested: true` and `reviewEvidence: {path, sha256}`. These are references whose actual bytes and reviewer identity your executor must verify.

Correction clears affected candidates, reviews and active dispatches through both dependency edges and peer-evidence consumers. Independent work remains intact. Spent dispatch IDs, failure history and consumed budgets stay spent. Late results cannot reattach to an invalidated dispatch. Changed sources or acceptance criteria require a new plan; reopening is for correction under the same contract.

### Inspection, briefs and replay

```js
const { inspectTeam, buildTaskBrief, replayTeam } = require('./lib/index.cjs');
const view = inspectTeam(state, { maxConcurrent: 3 });
const next = view.schedule[0];
if (next) {
  const brief = buildTaskBrief(state, next.id, { maxBytes: 8192 });
  // Dispatch through your own executor only after checking brief.ok.
}
```

Inspection is advisory: it does not reserve a remote worker or lock shared state. It schedules no more than free capacity and remaining turns, and exposes unmet dependencies and exhausted limits. The byte ceiling covers the full task brief excluding only its self-referential `bytes` field. Required evidence is never silently truncated. Briefs include source/criteria identity, deadline, remaining controls, direct accepted dependencies and any peer evidence. An unmet dependency or oversized payload produces a blocked result.

Replay input is `{schema:"agent-workbench-replay-input-v1", plan, events}`. Each event contains `expectedRevision`, `expectedStateFingerprint`, `now` and `action`; state is supplied by replay itself. Persist that JSON using your own storage. Reordered or mismatched events reject. A missing tail can describe an earlier valid prefix, so compare against a separately trusted final fingerprint when completeness matters. Replay supplies neither durable storage nor a cross-process transaction lock.

The CLI accepts `team validate state.json`, `team replay journal.json`, `team inspect request.json` and `team brief request.json`. Inspection requests contain `{state, options?}`; brief requests contain `{state, taskId, options?}`. See [the advanced consumer](../examples/release-lab.cjs) for actual transitions and replay.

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
