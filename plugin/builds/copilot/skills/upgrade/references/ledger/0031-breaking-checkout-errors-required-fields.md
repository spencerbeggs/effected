---
id: "0031"
title: "github-actions: CheckoutDefaultBranchError needs reason, CheckoutServerUrlError needs origin"
kind: breaking
shows: typed
applies:
  "@effected/github-actions": ">=0.41.0"
detect: ["new CheckoutDefaultBranchError[(]", "new CheckoutServerUrlError[(]"]
exclude: ["*.md"]
changesets: ["steady-checkout-serves-well"]
closes: []
---

Two checkout errors in `@effected/github-actions` gained a required field, so code that constructs them stops compiling:

- `CheckoutDefaultBranchError` needs `reason`: `"noHead"` when the remote answered and names no default branch, `"listingFailed"` when the listing itself failed. It may also carry `access` when git reported one.
- `CheckoutServerUrlError` needs `origin`: `"option"` when the caller passed `serverUrl`, `"runner"` when the value came from the runner's `GITHUB_SERVER_URL`.

Only code that builds these errors is affected, which in practice is a test handing one to `Checkout.recording` or a hand-built double. Supply the field the scenario means. Code that only catches them needs no change, and `Checkout.classify` reads both fields for you. Check each shape against the installed `.d.ts`.
