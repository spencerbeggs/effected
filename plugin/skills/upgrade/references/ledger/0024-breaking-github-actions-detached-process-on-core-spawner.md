---
id: "0024"
title: "github-actions: DetachedProcess starts its child through core's spawner"
kind: breaking
shows: behavioural
applies:
  "@effected/github-actions": ">=0.47.0"
detect: ["DetachedProcess"]
exclude: ["*.md"]
closes: ["#1806"]
changesets: ["github-actions-oidc-token-and-detached-spawn"]
---

- Find every `DetachedProcess.spawn` run with `Effect.runSync`: it now fails there, because the start is asynchronous. Run it with `Effect.runPromise`, or yield it inside the action's program.
- Check code that reads a failed start's `cause`: it is an `Error` naming the program and the errno code, not Node's spawn error object. Read the installed `.d.ts` before matching on its fields.
- The signature and `R` are unchanged, and a `ChildProcessSpawner` in the caller's context is not used.
