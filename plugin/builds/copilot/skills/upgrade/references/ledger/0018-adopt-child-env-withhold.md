---
id: "0018"
title: "github-actions: build a spawned command's environment by removal with ChildEnv.withhold"
kind: adopt
shows: none
applies:
  "@effected/github-actions": ">=0.41.0"
detect: ["extendEnv: true"]
exclude: ["*.md", "**/__test__/**"]
changesets: ["steady-checkout-serves-well"]
closes: [1632]
---

An action that spawns a command which is not its own code (a user-supplied script, a package manager running a third party's lifecycle scripts) hands that command every `INPUT_*`, every `STATE_*` and the job's `ACTIONS_*` service tokens unless it builds the child's environment by removal. Overriding a variable to `""` under `extendEnv: true` does not unset it: the name is still set, and an override cannot reach an input the action never declared.

Read each match and decide whether the spawned command should see the action's own variables. Where it should not:

- Take the base from `ActionEnvironment`'s `all`: every variable verbatim, empty values included, with any enclosing `withEnv` merged. Do not read `process.env` for it.
- Build the child's environment with `ChildEnv.withhold(base, { ...ChildEnv.actionPrivate, platform })` and spread the whole answer, `{ env, extendEnv: false }`, into the command options. `ChildEnv.actionPrivate` is the runner's `ACTIONS_*` credential and endpoint names plus the prefixes `INPUT_` and `STATE_`.
- Add the names of any secret the workflow passes through `env:` (`names: [...ChildEnv.actionPrivate.names, "NPM_TOKEN"]`); the ready-made set lists only what the runner sets.
- A command that legitimately uses the Actions cache or results service needs those `ACTIONS_*` names back: pass your own `names` instead of the ready-made set.
- Add or replace variables for the child through `set` on the same call, never by rebuilding the pair by hand: `set: { CI: "true" }`. An `undefined` value removes a variable, and an entry may hand back a withheld name on purpose. `set` takes `ChildEnv.prependPath(dirs, { base, platform }).env` as it is, which makes "withheld, with `PATH` prepended" one call.
- A child that must not write the action's outputs, environment file or job summary also needs the runner's file-command variables withheld: add `...ChildEnv.runnerFiles` to `names`, and give the child its own files through `set` if it expects them.

A match that only prepends to `PATH` for the action's own tool needs no change. Check each shape against the installed `.d.ts`.
