# Break the workflow. Keep the evidence. Repair the right work.

Agent Workbench 2.0 adds an executable release-readiness lab. It drives the real local state engine through twelve dependent tasks, controlled failures, review, correction and replay. It produces inspectable JSON artifacts and a concise result.

```sh
npm test
npm run lab
node examples/release-lab.cjs --full > release-evidence.json
```

The lab is a deterministic consumer of the runtime. Its backend, frontend and review outputs are **test fixtures**. It does not build or deploy a real web product, call a model, install a service or send messages. The work tested here is coordination and recovery.

## One release, several branches

```mermaid
flowchart TD
    R[Requirements] --> A[API contract]
    R --> D[Data contract]
    R --> U[Interaction plan]
    A --> B[Backend fixture]
    D --> B
    A --> F[Frontend fixture]
    U --> F
    B --> S[Security checks]
    B --> I[Integration]
    F --> I
    F --> X[Accessibility checks]
    I --> P[Performance evidence]
    S --> O[Documentation]
    X --> O
    P --> V[Release review]
    O --> V
    classDef contract fill:#e8efff,stroke:#7a91c7,color:#172746
    classDef work fill:#e3f5ef,stroke:#70ab96,color:#133e31
    classDef check fill:#f0eaff,stroke:#aa93d2,color:#352354
    class R,A,D,U contract
    class B,F,I work
    class S,X,P,O,V check
```

The API contract sits above two implementation branches. Correcting it must reopen nine affected tasks while preserving Requirements, Data contract and Interaction plan. Re-running every task wastes verified work; keeping downstream approvals after the correction accepts stale work. The lab checks the intended middle path.

## Ten focused improvements

| Addition | Gap it closes | Evidence to inspect |
| --- | --- | --- |
| **Monotonic task time** | Actions could precede creation or move backward | Pre-creation, backward-time and deadline checks |
| **Exact action contracts** | Irrelevant fields and missing task identity were not handled consistently | Action-specific field checks and stable errors |
| **Restored-state integrity** | A recomputed checksum could cover impossible accounting or dependency state | Dispatch/turn totals and accepted-dependency invariants |
| **Candidate rejection** | An inadequate result had no correction transition | Wrong-source frontend fixture is rejected and replaced |
| **Dependent-work invalidation** | Upstream correction needed safe downstream reset | Nine affected tasks reopen; three independent tasks retain their hashes |
| **Reviewed escalation recovery** | Repeated failure ended at escalation without a controlled resume | Two injected backend failures, review and a bounded retry |
| **Ready-work inspection** | Coordinators had to reconstruct the graph and limits themselves | Critical-path ordering, capacity and remaining-turn checks |
| **Evidence-focused task briefs** | Every worker could receive unrelated state | Complete relevant evidence, peer context and controls within an explicit byte bound |
| **Checked event replay** | Serialized restart needed a reproducible state history | Ordered event fingerprints, restart equivalence and tampered-chain rejection |
| **Reusable stress lab** | Improvements needed a demanding consumer and repeatable counterexamples | Twelve-stage lab, five seeded DAGs and adversarial regression tests |

These additions are local library behavior and public operating guidance. They do not add remote access, provider authority or unattended Grok Bot execution.

## What failed before the changes

The preserved v1.0.0 baseline failed eleven preregistered counterexamples: two time-order cases, two ignored stale-binding cases, irrelevant action fields, missing task identity, a worker role supplied as reviewer, missing rejection, missing descendant correction, impossible dispatch accounting and an accepted child with a pending dependency. V2 regression cases keep those invariants while using the new explicit correction API.

All original 38 tests are retained. The expanded suite also checks input boundaries, peer-consumer invalidation, replay and CLI envelopes. Five seeded twelve-task graphs exercise 180 valid transitions and 60 serialized restorations. Seeded cases are repeatable regression coverage, not a statistical reliability guarantee or an unseen quality benchmark.

Independent review then found three additional accounting counterexamples: a failed attempt also counted as current work, two candidates backed by only one dispatch, and a retained peer edge with no recorded handoff. Those failures were preserved, repaired and added to the public suite. The affected independent review cases passed after the repair.

## What the advanced run proves

| Event | Checked response |
| --- | --- |
| Backend worker fails twice | Failed dispatch IDs stay spent; escalation needs lead-reviewer attestation to resume |
| A failed worker returns late | The result cannot attach to current work |
| Frontend candidate contains the wrong source identity | Fixture review rejects it; its hash never becomes accepted |
| The coordinator serializes and restarts | Replay recreates the same state fingerprint |
| An accepted API contract needs correction | Downstream results, reviews and running IDs are invalidated; independent branches remain unchanged |
| An old revision or corrupted event chain is replayed | Validation rejects the mismatched state |
| Work finishes | Twelve final candidates, 24 total dispatches and 72 events; `runtimeAccepted` remains false |

The full output retains candidate artifacts, review fixture bytes, action requests, failure injections, context measurements and final state. The tests independently rehash the artifact and review content and check the rejected candidate against accepted hashes.

## Efficiency with an explicit denominator

On this fixture, the 24 task briefs total **43,489 JSON UTF-8 bytes**, compared with **169,966 bytes** for the corresponding full state snapshots: **74.41% less context**. The check retains each task's objective and owner, complete source/criteria identity, deadline and remaining controls, accepted direct-dependency summaries, result hashes and review references. Oversized briefs block rather than omit required evidence.

This compares payload bytes on one deterministic workload. It does not measure model tokens, repeated orchestration context, provider billing, native membership use or general output quality. A full-state payload is a reference representation, not a measured optimized assistant baseline. A smaller brief is useful evidence for context selection, not proof of 50–90% lower task cost.

## Turn failures into candidate lessons

Use this cycle on your own project:

1. Freeze the acceptance criteria and a reproducible workload.
2. Save the failing input, source version and actual failure.
3. Name the violated invariant and affected tasks.
4. Apply the smallest repair; reopen affected verification and retain independent results.
5. Re-run the counterexample, original checks and an independent review.
6. Save a candidate lesson with its trigger, mechanism, scope, evidence and rollback condition.

Test lessons on different tasks and separate held-out cases before promoting general operating rules. Repeating the same test or adding more agents does not earn another improvement. The loop updates project code, tests and documented procedures; it does not update model weights or establish consciousness.

For replay completeness, keep a separately trusted final fingerprint. A valid earlier prefix is still a valid history. For production use, add and test your own storage transaction, reviewer authentication, evidence-file checks and provider adapter. See [the architecture and v2 migration notes](architecture.md).
