---
type: Convention
title: Import Effect modules by subpath in kit source
description: "In every package's src and lib, write `import * as Schema from \"effect/Schema\"`, never `import { Schema } from \"effect\"`: a root import makes an esbuild consumer's bundle more than three times as large. Tests, TSDoc examples, skills and scaffold templates keep the root import."
status: stable
stale_after: 2027-03-28T00:00:00Z
tags:
  - bundle
  - dx
sources:
  - id: codemod
    resource: ../../lib/scripts/effect-subpath-imports.ts
  - id: gate
    resource: ../../__test__/effect-subpath-imports.test.ts
  - id: mcp-main
    resource: ../../packages/mcp/src/main.ts
generated:
  by: "okfit/claude-code"
  at: 2027-01-02T03:39:44Z
x-okfit-integrity:
  generated:
    body: d9664714240c883b
---

# Import Effect modules by subpath in kit source

## Rule

In `packages/*/src` and `packages/*/lib`, import each Effect module as a namespace from its own subpath:

```ts
import * as Effect from "effect/Effect";
import type * as Layer from "effect/Layer";
import * as Arr from "effect/Array";
```

Never name a module in an import from the `"effect"` root, and never take the root whole (`import * as E from "effect"`, `import "effect"`). A function the root exports itself (`pipe`, `flow`, `identity`) may stay on the root.

Run `pnpm imports:effect` to rewrite a tree, then `pnpm lint:fix` for the import order.[^codemod] The rewrite keeps each local name.

The rule does not apply in four places, which show, write or test the code a consumer writes:

- TSDoc `@example` blocks.
- Plugin skills and agents.
- `__test__` files.
- Scaffold templates that emit a consumer's code, such as the `programTs` template in `packages/engine/src/build/ActionInit.ts`.

One root import is known and kept: `packages/mcp/src/main.ts` loads `Layer` with `await import("effect")`.[^mcp-main] It is a dynamic import because the server graph must load only after the process guards listen. The gate reads static imports and re-exports only, so it does not report this one.

## Why

esbuild keeps far more of Effect when a module comes through the root. A consumer of one `@effected/semver` member bundles to about 912 KB with root imports and about 250 KB with subpath imports. rolldown gives the same size for both. One kit dependency left on the root adds about 119 KB on its own, so the rule covers every package. The figures are in [the measurement](../measurements/effect-import-form-bundle-size.md).

## Where stated

The root test `__test__/effect-subpath-imports.test.ts` fails on a static root import that names a module, and checks that it scanned at least 56 packages.[^gate]

[^codemod]: `lib/scripts/effect-subpath-imports.ts`: `rewriteEffectImports` and `rootImportLines`, both read from tokens, so an import in a comment or a string is not one.
[^gate]: `__test__/effect-subpath-imports.test.ts`: the codemod's cases, the positive controls and the scan.
[^mcp-main]: `packages/mcp/src/main.ts`: the `load` function handed to `McpGuard.run`.
