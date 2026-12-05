---
id: "0062"
title: "Read Effect language-service warnings from a direct run, and prove the rules are running"
kind: adopt
shows: none
applies:
  "@effected/plugin": ">=0.9.0"
detect:
  - "effect-tsgo"
exclude:
  - "*.md"
closes: [1544]
changesets: ["ai-plugins-okfit-bundles"]
---

For a project that already typechecks with `effect-tsgo` and the kit's rule profile, `@effected/plugin/tsconfig/effect.json`. Nothing in the profile changed at this version; these are two checks the adoption steps did not give.

Count the warnings from the compiler's own output, never from a task runner's. The profile sets `ignoreEffectWarningsInTscExitCode`, so a run with warnings exits 0, and a turbo task that passed can print nothing or replay a cached log: a repository can look warning-free when it is not. In each package directory run `effect-tsgo tsc --noEmit --incremental false --pretty false` directly, outside turbo, and read every line that ends in `effect(<rule>)`. `--incremental false` keeps the run from reading or writing the build info `types:check` keeps.

Then prove the rules are running, because a run with no findings and a run with no language service look the same. Add a scratch file under one package's `src/` (the profile turns several rules off under `__test__/` and in `*.test.ts`, so a control there reports nothing) holding two things: an effect piped through two `Effect.provide` calls in a row, and a bare `Effect.log("x")` statement inside an `Effect.gen` body that is neither yielded nor assigned. The same command must print a `warning` ending `effect(multipleEffectProvide)` and an `error` ending `effect(floatingEffect)`, and exit non-zero. If it prints neither, the profile is not in that `tsconfig.json`'s `extends`, or its `plugins` entry was replaced. Delete the scratch file afterwards.
