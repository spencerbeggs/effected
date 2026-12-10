---
id: "0036"
title: "github-actions: Checkout reads a narrower set of runner variables, GITHUB_SERVER_URL is optional, and refused credentials are not retried"
kind: behaviour
shows: behavioural
applies:
  "@effected/github-actions": ">=0.42.0"
detect: ["GITHUB_SERVER_URL", "Checkout\\.(layer|use)([^A-Za-z]|$)", "CheckoutAuthError"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["sturdy-installers-check-archives"]
closes: [1643]
---

`checkout` in `@effected/github-actions` no longer reads the whole GitHub context. It requires `GITHUB_REPOSITORY`, `GITHUB_REPOSITORY_OWNER`, `GITHUB_REF`, `GITHUB_SHA`, `GITHUB_EVENT_NAME`, `GITHUB_WORKSPACE` and `RUNNER_TEMP`; `GITHUB_EVENT_PATH` only under `pull_request_target` and `workflow_run`; and reads `GITHUB_SERVER_URL` where present, else `https://github.com`. The `checkout` TSDoc lists the rest.

Nothing breaks. Where a bundle test, a local-run script or a `CLAUDE.md` seeds every `GITHUB_*` variable so a checkout can run, trim it to that list. A missing `GITHUB_SERVER_URL` is no longer a failure.

The network steps take a `retry: Schedule` option. A test of a failing remote that waited out the internal delays passes `retry: Schedule.recurs(0)`.

Refused credentials are never retried, under the default schedule or a `retry` you pass: the remote listing, the fetch and the LFS fetch each fail `CheckoutAuthError` on the first attempt, so a bad token fails in seconds instead of after two delayed retries. A bare HTTP 403 is still retried, because GitHub also answers one when throttling, and fails `CheckoutAuthError` once the retries are spent. The LFS fetch's refusal is now `CheckoutAuthError` too, where it was a `GitCommandError`: a handler that caught it by `GitCommandError` should catch `CheckoutAuthError`, or match `Checkout.classify`'s `"auth"`.

Check the list against the installed `.d.ts` TSDoc.
