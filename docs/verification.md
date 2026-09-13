# Verification you can repeat

The v1.0.0 core has **38 executable tests** covering routing, input validation, team state and consumer behavior. The release also includes a synthetic lifecycle demo and a GitHub Actions matrix for Node.js 22/24 on Linux and Windows.

```sh
npm test
npm run demo
node bin/workbench.cjs team list
node bin/workbench.cjs team route examples/route-public.json
node bin/workbench.cjs team route examples/route-private.json
```

No provider calls or secrets are needed. The demo should finish with all three candidates accepted and `runtimeAccepted: false`. That false value is intentional: local state records are not proof of real model execution or final production acceptance.

## What is checked

| Area | Representative checks |
| --- | --- |
| Input boundary | Proxies/accessors, malformed fields, invalid roles and bounded JSON inputs |
| Privacy and readiness | Private work stays out of the public handoff route; stale readiness, pause, quota and missing capabilities are explicit |
| URL syntax | Loopback/private address forms, mapped IPv6 and local hostnames with a terminal DNS dot |
| Team state | Cycles, ownership, dependencies, stale revisions, immutable state, fingerprints and budget limits |
| Recovery | Spent dispatch IDs, late results, repeated-failure escalation and bounded retry behavior |
| Acceptance | Evidence references, source/criteria binding and the distinction between a candidate and runtime verification |
| Consumer use | CLI JSON output, local package imports and a complete synthetic lifecycle |

Release preparation includes an independent review, a fresh-copy consumer check, an explicit file inventory, a private-data/credential scan and rendered SVG inspection. The repository's **Actions** tab shows actual hosted matrix results; the presence of a workflow file alone is not a passing result. The release provides a SHA-256 checksum for the downloadable ZIP.

## What the Bot checks prove

The neutral profiles are created and their template configurations are inspected before sharing. Each public landing page is checked for the intended Bot name, description and recipient add link. The downloadable catalog records the public URLs and observed date.

This does not claim that a new recipient's account was created, that their provider terms were accepted, or that their copied Bots completed a live team task. The setup guide gives a first public task and concrete transcript checks for that step. The local runtime does not supervise the Grok Bot app automatically.

## Limits of the evidence

These are regression and integration checks, not a proof against every malicious input or a benchmark of model quality. URL validation is syntactic: an executor must handle DNS resolution, redirects and network permissions. Public/private classification is supplied by the caller; free text is not automatically sanitized.

Reviewer evidence in local state is coordinator-attested. The library validates its shape and binding, not the contents of an evidence file or the identity of the person/model behind it. There is no token-savings claim, lossless-quality claim or model-weight reinforcement training in this release.

If you change a role, model route or adapter, rerun the relevant checks and compare a fixed task against the previous version. Record actual failures and unresolved limits alongside improvements.
