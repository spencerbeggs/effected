# @effected/spdx

[![npm](https://img.shields.io/npm/v/@effected%2Fspdx?label=npm&color=cb3837)](https://www.npmjs.com/package/@effected/spdx)
[![License: MIT](https://img.shields.io/badge/License-MIT-4caf50.svg)](https://opensource.org/licenses/MIT)
[![Node.js %3E%3D24.11.0](https://img.shields.io/badge/Node.js-%3E%3D24.11.0-5fa04e.svg)](https://nodejs.org/)
[![TypeScript 7.0](https://img.shields.io/badge/TypeScript-7.0-3178c6.svg)](https://www.typescriptlang.org/)

SPDX license identifiers, exceptions and license expressions as Effect Schema classes. `License.parse` validates a single identifier against the full SPDX License List; `SpdxExpression.parse` validates and parses a whole expression — `(MIT OR Apache-2.0)`, `GPL-2.0-only WITH Classpath-exception-2.0` — into a typed AST rather than a string you re-parse at every call site. No third-party runtime dependencies: the SPDX datasets are vendored as generated TypeScript, not read from a CJS package at runtime.

> **Pre-`1.0.0`.** This package is part of the `@effected/*` kit, built on stable
> Effect v4 (`effect` `~4.1.0`) and still in `0.x` development. Stable Effect
> makes a kit `1.0.0` possible, not automatic. To keep your `effect` and
> `@effect/*` versions on the line the kit is built and tested against, install
> [`@effected/pnpm-plugin-effected`](https://www.npmjs.com/package/@effected/pnpm-plugin-effected).
>
> **Stability: unstable.** This package's API surface is not yet considered
> complete and may change across `0.x` releases. Pin an exact version — even a
> package marked *stable* before `1.0.0` can introduce a breaking change by
> accident, and an exact pin turns that into a type-check error rather than a
> runtime surprise. Full policy: [release strategy](https://github.com/spencerbeggs/effected#release-strategy).

## Why @effected/spdx

Validating a `license` field usually means importing a small CJS parser at runtime and trusting it to keep working across module systems — a foreign dependency for a grammar that rarely changes. This package vendors the SPDX license and exception datasets as real, committed TypeScript instead: 708 active and 26 deprecated license identifiers, plus 66 exceptions, built once from static data with no parsing cost at load time. Validation only runs against actual user input, through `parse` / `parseResult`, never against the ~734 known-good catalog entries.

The grammar itself is hardened the same way: malformed input and an unknown identifier both fail through one typed `InvalidSpdxExpressionError`, never as a thrown exception, and the recursive-descent parser is depth-capped so a hostile or accidentally-nested expression cannot blow the stack. A differential test suite checks the engine against the canonical `spdx-expression-parse` package on all 708 known license ids — if the two ever disagree, the rule is to fix this engine, not the test.

## Install

```bash
npm install @effected/spdx effect
```

```bash
pnpm add @effected/spdx effect
```

Requires Node.js >=24.11.0. `effect` v4 is the only peer dependency, and the one runtime dependency is `@effected/telemetry`, which itself depends only on `effect` — no IO, no filesystem, no network.

All `@effected/*` packages are ESM-only: the exports maps publish only `import` conditions, so `require()` — including tools that resolve in CJS mode — fails with Node's `ERR_PACKAGE_PATH_NOT_EXPORTED` rather than loading a CJS build that does not exist. Import from an ES module.

## Quick start

Validate a single license identifier:

```ts
import { License } from "@effected/spdx";
import { Effect } from "effect";

const program = Effect.gen(function* () {
  const mit = yield* License.parse("MIT");
  return [mit.id, mit.deprecated] as const;
});

console.log(Effect.runSync(program));
// => ["MIT", false]
```

Check a whole license expression synchronously, with no `Effect` runtime needed:

```ts
import { SpdxExpression } from "@effected/spdx";

console.log(SpdxExpression.isValid("(MIT OR Apache-2.0)"));
// => true
console.log(SpdxExpression.isValid("MIT AND"));
// => false
```

## Modules

The package publishes one namespace per module, from the root (`import { License } from "@effected/spdx"`) and as a subpath (`import * as License from "@effected/spdx/License"`). An esbuild consumer imports the subpath to drop the members it does not use.

## Features

- `License` — `License.License`, a validated SPDX license identifier (`Schema.Class`), with `License.parse` (Effect) and `License.parseResult` (sync `Result`), a `License.make(id, { deprecated })` convenience for known-good values, the `License.catalog` map and the predicates `isKnownId`, `isDeprecatedId` and `isLicenseRef`.
- License metadata from the vendored dataset, as getters on a `License.License`: `name` and `referenceUrl` (both `Option`, `none` for a `LicenseRef-` identifier the list does not describe) and the `osiApproved` / `fsfLibre` flags, for a UI or a policy gate that needs more than the identifier.
- `LicenseException` — the same pattern over the SPDX exception identifiers, with its own `catalog` and `parse` / `parseResult` / `make`.
- `SpdxExpression` — the recursive license-expression AST (`LicenseNode`, `LicenseRefNode`, `WithExceptionNode`, `AndNode`, `OrNode`, with the union schema `SpdxExpression.SpdxExpression`), an Effect `parse`, the sync `isValid` predicate, a `FromString` codec for embedding in your own schemas, and a canonical, fully-parenthesized `.toString()`.
- `SpdxExpression.licensesOf` / `SpdxExpression.primaryLicense` — every license an expression names, in written order and deduplicated, and the single one to display where only one fits. `primaryLicense` is deliberately `none` for an `AND` expression: a conjunction imposes all of its terms at once, so no one of them stands for the whole, and picking a side would misstate the obligations. Reach for `licensesOf` wherever more than one can be shown.
- `License.InvalidSpdxExpressionError` — the package's single typed error; malformed grammar and an unknown identifier both fail through it, never as a defect.
- Deprecated license and exception identifiers parse successfully and carry `deprecated: true` rather than being rejected outright.

## License

[MIT](LICENSE)
