---
id: "0026"
title: "github-actions: Checkout reads the default branch and object format with git, not the GitHub API"
kind: behaviour
shows: behavioural
applies:
  "@effected/github-actions": ">=0.41.0"
detect: ["Checkout\\.(checkout|cleanup|layer|use)([^A-Za-z]|$)", "Retrieving the default branch name"]
exclude: ["*.md"]
changesets: ["steady-checkout-serves-well"]
closes: []
---

A checkout in `@effected/github-actions` no longer calls the GitHub REST API. It lists the remote once with git (`ls-remote --symref`), using the same credential and transport as the fetch, and takes both the default branch and the repository's object format from that listing. `Checkout` no longer imports `@effected/github`.

Nothing fails to compile unless your code named `HttpClient` as a requirement of `Checkout.layer`. Check each match for these:

- **A `GitHubClient` provided for the checkout's sake.** It is no longer consulted. Remove a `GitHubClient` layer or `Effect.provideService` that existed only so a checkout could look up the default branch; keep it if the program calls the API itself.
- **`HttpClient` provided only for `Checkout.layer`.** The layer no longer requires it. `Action.run` still provides one, so an entry built on it needs no change.
- **A bundle-size or bundle-content test.** An entry that only checks out no longer contains octokit, `@effected/github`'s client or the YAML engine. A test that asserted their presence, or allowed for it, should now assert their absence.
- **A test that matches the log line `Retrieving the default branch name`.** The line is gone. The listing appears in the prepare step's transcript, and `Default branch '<name>'` is still logged.
- **A wiki checkout.** It lands on the remote's real `HEAD`; nothing falls back to `master`.
- **A checkout of an empty repository, or of the default branch of an unreachable remote.** It fails `CheckoutDefaultBranchError` before the repository is initialised, and leaves no `.git` and no credential file. Code that cleaned up after a later failure there has nothing to clean.
- **Recovery that relied on a failed lookup being ignored.** A failed listing now fails the checkout with git's own error.

To branch on why a checkout failed, call `Checkout.classify(error)` and switch on its result in place of `_tag` strings. Check each shape against the installed `.d.ts`.
