# Put the team to work

Start with public, non-sensitive material and one concrete deliverable. The examples below require your own source URLs; placeholders are not evidence.

## Turn a confusing product explanation into a quickstart

**Useful when:** the facts exist, but readers still do not understand the product or what to do first.

Give Research two public documentation pages. Ask for three cited facts and one caveat. Systems names the prerequisites and failure paths. Design writes a four-step quickstart. Critic challenges the strongest unsupported statement and returns a corrected candidate.

**Acceptance:** every product claim links to a supplied source; the steps have an explicit starting point and finish line; no pricing or performance claim is invented; the maintainer verifies the commands before publication.

**Example return:** “The draft called the group an isolation boundary. The documentation supports shared context, not isolation between these Bots. Replace that sentence and keep private sources outside this public task.”

This illustrates a correction, not a precomputed review of your product.

## Review a public API migration

**Useful when:** version changes can break more than the file being edited.

Use Research and Systems first. Supply the old and new public docs plus a sanitized interface description. Ask for a dependency map, changed contracts and concrete failure examples. Use Critic if a risky assumption remains; a Design stage is optional.

**Acceptance:** separate documented changes from hypotheses; identify affected consumers; propose executable checks; the code owner runs the actual migration tests. Use a suitable code worker for implementation outside the public Bot packet.

## Improve repository onboarding

**Useful when:** people can download the code but cannot run it reliably.

Systems traces the documented install/run path. Design rewrites it around the first successful result. Critic checks whether platform requirements, credentials and unsupported claims are clear.

**Acceptance:** a fresh checkout can run the exact documented commands; required access and costs are stated; links resolve; screenshots or test logs show what was actually checked.

## When one worker is enough

A typo, a short structured extraction or a known one-file fix rarely needs four Bots. Use the local tool or one eligible specialist, then do the relevant check. Handoff overhead is part of the task cost.

## A useful packet

```text
Task: public-onboarding-001
Outcome: a four-step quickstart, at most 150 words
Sources: [two exact public URLs]
Acceptance: source every factual product claim; expose prerequisites;
            separate observations from suggestions; return a candidate
Current owner: Workbench Research
Allowed chain: Research -> Systems -> Design -> Critic
Budget: four stages, three peer handoffs, ten minutes
Handoff: publish the group delta first; invoke only the next owner;
         send no further messages after invoking that owner
Stop: Critic returns final candidate; coordinator reviews; no publication
```

Define what the word “turn” means in your own integration. This kit's local state transitions, role stages and provider-internal inference turns are different counts.
