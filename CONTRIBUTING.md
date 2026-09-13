# Contributing

Useful contributions make the kit easier to understand, integrate or verify. A small reproducible fix is more useful than an extra layer of agents without a demonstrated benefit.

1. Describe the problem with a synthetic example and expected behavior.
2. Keep the patch focused. Preserve source/criteria binding, failed-dispatch identity, privacy gates, explicit availability and independent review boundaries.
3. Add a regression check for a meaningful behavior change. Run `npm test` and `npm run demo` with Node.js 22 or later.
4. Update the corresponding example or documentation. Include evidence for rendered-UI claims and measured baselines for performance or cost claims.
5. Confirm the patch contains no credentials, private files, account-specific configuration or copied proprietary prompt text.

Pull requests should explain the resulting behavior and how it was verified. Contributions are provided under the repository's MIT license; retain required notices.
