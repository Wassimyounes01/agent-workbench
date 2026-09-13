# Security and data boundaries

Use synthetic or explicitly public input for the starter Bots. The router relies on the caller's public/private classification. URL validation rejects several non-public host forms, but it does not resolve DNS, inspect redirects or scan free text for secrets. Inspect the complete outgoing packet yourself; a syntactically valid public URL or a public input label is not proof that the content is safe to share.

The runtime does not execute provider calls, authenticate reviewers, inspect evidence files or sandbox an agent. Bot profiles do not override the provider's permissions. Bots within one Grok Bot account can share that account's cloud computer and sessions; a separate recipient's template copy runs in that recipient's account. See the [official sharing documentation](https://cursor.com/docs/grok-bot/work).

Do not post credentials, customer data, exploit payloads containing private data, or conversation transcripts in public issues. Use GitHub's private vulnerability reporting option if it is enabled. Otherwise, open a minimal issue requesting a private contact channel, without the sensitive details.

For a suspected defect, include the version, expected boundary, a synthetic reproducer and the observed result. Treat generated findings as hypotheses until reproduced. No paid bug bounty or response-time guarantee is offered.
