---
id: "0042"
title: "runBounded runs a child under a deadline without loading the Effect runtime"
kind: adopt
shows: none
applies:
  "@effected/commands": ">=0.25.0"
detect:
  - "maxBuffer"
  - "SIGKILL"
exclude:
  - "**/__test__/**"
  - "*.md"
closes: [1561]
changesets: ["commands-node-bounded"]
---

Consider `runBounded` from the new `@effected/commands/node-bounded` subpath where the search finds a hook, a monitor or a launcher that spawns a child with its own timeout, `SIGTERM` then `SIGKILL` escalation or output cap. The subpath imports only `node:` built-ins. Check it against the installed package's `.d.ts`.

- `runBounded(command, args, { timeoutMs })` returns a promise that never rejects. It resolves with a tagged value saying how the child ended: `Exited`, `Killed`, `TimedOut`, `Stopped` or `SpawnFailed`.
- It takes an argv and never a shell. stdin is the null device. stdout and stderr are captured, each capped at `maxOutputBytes` and flagged when cut.
- At the deadline the child gets `SIGTERM`, then `SIGKILL` after `graceMs`. Outside Windows both go to the child's whole process group.
- An `AbortSignal` and the parent's own `SIGTERM` and `SIGINT` stop the child the same way.
- It is asynchronous. A caller built on `execFileSync` or `spawnSync` has to become asynchronous to use it, so leave a synchronous site alone unless that change is wanted.
- A program that already runs on Effect uses `Run` from the package's main entry instead.
