---
id: "0054"
title: "makeRootCommand from @effected/cli is typed, where its published type was any"
kind: behaviour
shows: typed
applies:
  "@effected/cli": ">=0.38.0"
detect:
  - "makeRootCommand"
exclude:
  - "*.md"
changesets: ["cli-typed-root-command"]
---

`makeRootCommand` was published as `any`, so everything built on its result was unchecked. It now has its real type: a function from the command dependencies to an `effect/cli` command named `effected`, with the audience flags as its input and declared error and service types.

- Run the typecheck. Code that composed on the result (added subcommands, ran it, provided layers to it) is checked for the first time and can report errors that were always there: a missing service, an unhandled error type, a wrong flag shape. Fix each one; they are real.
- Remove any cast or annotation written to get past the `any`.
- The entry now exports the types a front end needs to name: `CommandError`, `CommandServices`, the per-command error unions, and the `ConflictingLevelError` and `WatchUnderCiError` classes. Import those in place of a hand-written union.

Check the declaration in the installed package's `.d.ts`.
