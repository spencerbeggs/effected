---
id: "0019"
title: "Adopt the Effect language service: @effect/tsgo with the kit's rule profile"
kind: adopt
shows: none
applies:
  "@effected/plugin": ">=0.8.0"
  "@effected/pnpm-plugin-effected": ">=0.29.0"
closes: [1484]
changesets: ["effect-language-service-profile", "effect-language-service-skill", "effect-language-service-pnpm-plugin-effected"]
---

Move the typecheck onto the Effect language service this round. `@effected/plugin` now peers `@effect/tsgo` and ships a rule profile, `@effected/plugin/tsconfig/effect.json`; the catalog plugin serves `@effect/tsgo` and `typescript` as an exact pair and hoists the `effect-tsgo` bin to the workspace root. The `effect` skill's language-service page has the detail; do these three things.

- In each `tsconfig.json` that extends a kit preset, extend the profile after it: `"extends": ["@effected/plugin/tsconfig/ecma.json", "@effected/plugin/tsconfig/effect.json"]`. A config that lists `compilerOptions.plugins` of its own must copy the profile's entry instead, because `plugins` replaces on `extends`.
- Change each package's `types:check` from `tsc --noEmit` to `effect-tsgo tsc --noEmit`. Run `effect-tsgo tsc -v` once after the install: the version before `+effect-tsgo` must be the installed `typescript`. If it is not, the two were not both taken from `catalog:effected`; fix that before anything else, because the typecheck is otherwise running an older compiler.
- Do not run `effect-tsgo patch` or `effect-tsgo setup` under pnpm: both end in rewriting `node_modules`.

The typecheck is where the findings arrive this round. Leave the editor and agent language server as it is: a second server for `.ts` files is only used when no other enabled server claims them, and VS Code's integration needs `patch`.

Then run the typecheck and read it before you fix anything. An Effect error now fails it. Fix one that is a real defect; silence a deliberate one with `// @effect-diagnostics-next-line <rule>:off` and a comment that says why. `@ts-expect-error` does not silence an Effect rule. Warnings do not fail the run: leave them as a backlog and say how many there are. The commonest is `schemaClassObjectLiteral` on a plain literal passed where a kit function takes an options class; pass `YamlStringifyOptions.make({ indent: 2 })` in place of `{ indent: 2 }`, and likewise for the other kit options classes.
