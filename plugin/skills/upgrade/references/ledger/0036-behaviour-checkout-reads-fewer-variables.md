---
id: "0036"
title: "github-actions: Checkout reads a narrower set of runner variables, and GITHUB_SERVER_URL is optional"
kind: behaviour
shows: none
applies:
  "@effected/github-actions": ">=0.42.0"
detect: ["GITHUB_SERVER_URL", "Checkout\\.(layer|use)([^A-Za-z]|$)"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["sturdy-installers-check-archives"]
closes: [1643]
---

`checkout` in `@effected/github-actions` no longer reads the whole GitHub context. It requires `GITHUB_REPOSITORY`, `GITHUB_REPOSITORY_OWNER`, `GITHUB_REF`, `GITHUB_SHA`, `GITHUB_EVENT_NAME`, `GITHUB_WORKSPACE` and `RUNNER_TEMP`; `GITHUB_EVENT_PATH` only under `pull_request_target` and `workflow_run`; and reads `GITHUB_SERVER_URL` where present, else `https://github.com`. The `checkout` TSDoc lists the rest.

Nothing breaks. Where a bundle test, a local-run script or a `CLAUDE.md` seeds every `GITHUB_*` variable so a checkout can run, trim it to that list. A missing `GITHUB_SERVER_URL` is no longer a failure.

The network steps take a `retry: Schedule` option. A test of a failing remote that waited out the internal delays passes `retry: Schedule.recurs(0)`.

Check the list against the installed `.d.ts` TSDoc.
