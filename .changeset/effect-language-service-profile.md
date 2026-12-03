---
"@effected/plugin": minor
---

## Features

### Effect language service rule profile

`@effected/plugin/tsconfig/effect.json` is the kit's rule profile for the Effect language service (`@effect/tsgo`), reachable through the existing `./tsconfig/*` export. It adds one `@effect/language-service` entry to `compilerOptions.plugins`: the `unstableApiUsage` and `experimentalApiUsage` rules are off, suggestions stay out of `tsc` output, warnings do not fail the exit code, and test files turn off the rules that only restate a type error. Its override patterns are rooted. Add it after the base preset through array `extends`:

```json
{
	"extends": ["@effected/plugin/tsconfig/ecma.json", "@effected/plugin/tsconfig/effect.json"]
}
```

Run the typecheck as `effect-tsgo tsc --noEmit`: an Effect error then fails it and a warning does not. Plain `tsc` ignores the profile's block. Because `compilerOptions.plugins` replaces on `extends`, a config that lists plugins of its own must copy this entry (#1484).

## Breaking Changes

### `@effect/tsgo` is a required peer dependency

`@effected/plugin` now declares `@effect/tsgo` as a required peer dependency (`^0.74.0`), because a consumer's `types:check` runs `effect-tsgo tsc --noEmit`. A project that installs `@effected/plugin` must also have `@effect/tsgo`. A repository on `catalog:effected` already gets it, at the exact version the catalog pairs with `typescript`; add `"@effect/tsgo": "catalog:effected:peers"` to a project that resolves its peers by hand.
