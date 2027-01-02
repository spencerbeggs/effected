---
type: Decision
title: The ajv engine lives in the effected tool, and the library returns to boundary tier
description: "The one shipped SchemaValidator engine is AjvValidator.layer — and the one shipped InstanceValidator engine AjvInstanceValidator.layer — both in @effected/engine's schema subpath, so ajv is a cost only the effected tool pays; @effected/schemastore keeps the contracts and their doubles, drops ajv and ajv-formats, and retiers from integrated back to boundary."
status: stable
x-okfit-supersedes: schemastore-retier-to-integrated.md
tags:
  - architecture
  - bundle
  - deps
sources:
  - id: owner
    resource: conversation with the repository owner
    author: human:spencerbeggs
    last_modified: 2026-09-15T00:00:00Z
  - id: library-package-json
    resource: ../../packages/schemastore/package.json
  - id: engine-package-json
    resource: ../../packages/engine/package.json
  - id: ajv-validator
    resource: ../../packages/engine/src/schema/AjvValidator.ts
  - id: ajv-instance-validator
    resource: ../../packages/engine/src/schema/AjvInstanceValidator.ts
  - id: schema-validator
    resource: ../../packages/schemastore/src/SchemaValidator.ts
generated:
  by: "okfit/claude-code"
  at: 2027-01-02T01:38:35Z
x-okfit-integrity:
  generated:
    body: 4b57df3a6cec8225
  verified:
    by: human:spencer
    at: 2027-01-02T02:06:56Z
    content: 4cafa8f77b10d162
verified:
  - by: human:spencer
    at: 2026-10-23T01:00:25Z
  - by: human:spencer
    at: 2026-11-05T14:25:52Z
  - by: human:spencer
    at: 2026-11-06T01:54:11Z
  - by: human:spencer
    at: 2026-11-25T21:38:57Z
  - by: human:spencer
    at: 2027-01-02T01:23:48Z
  - by: human:spencer
    at: 2027-01-02T02:06:56Z
---

# The ajv engine lives in the effected tool, and the library returns to boundary tier

## Context

`@effected/schemastore` retiered from boundary to integrated on
2026-08-04 to ship `SchemaValidator.layer`, a real ajv engine, as part
of the library ([the retier decision](schemastore-retier-to-integrated.md)).
The argument rested on one premise: the library was build-time tooling
every consumer installed as a devDependency of its own generator script,
so ajv's weight in a runtime graph was never on anyone's bill.

Two things changed that premise. The generator scripts collapsed into a
command, first a companion package and now the
[`effected schema`](../interfaces/schema-commands.md) command of the
[effected tool](schema-commands-live-in-the-tool.md), which is the only
consumer that composes the real engine — every other caller either drives
`SchemaPipeline` through the command or never validates at all. And applications began importing the library at
*runtime*: `HostedSchema` is the one value an application derives its
`$schema` URL from, so silk-release-action — a bundled GitHub Action —
moved `@effected/schemastore` from `devDependencies` to
`dependencies`.[^owner] With the engine in the library, that import
pulled `ajv` and `ajv-formats` into an install and a bundle that would
never run a validation.

## Decision

The one shipped `SchemaValidator` implementation is
`AjvValidator.layer`, exported from
[`@effected/engine`](../modules/engine.md)'s `./schema` subpath.[^ajv-validator][^engine-package-json] It is the same engine the
library shipped — ajv strict mode over the Draft-07 meta-schema, every
declared `KeywordFamilies` keyword registered, `ajv-formats` with
`keywords: false`, a fresh instance per call, findings as values and
mechanism failures as `SchemaValidatorError` — moved, not rewritten.
The command composes it at its edge where it composed
`SchemaValidator.layer`.

The same split governs the payload half, added with the `schemastore
validate` command: the library ships the `InstanceValidator` contract —
the service, its `Shape` and `Options`,
`InstanceValidatorError`, `Finding`, `layerNoop`, `makeTest` and
`layerTest` — and no engine; the engine's `./schema` subpath exports the one
shipped implementation, `AjvInstanceValidator.layer`. It builds through
the SAME shared setup as `AjvValidator` (`internal/ajv.ts` `makeAjv`),
pointed at a payload instance instead of the meta-schema, so a document
the `check` gate admits always compiles in the instance engine too and
the two verdicts cannot drift. The runtime-import argument is identical:
an application importing `@effected/schemastore` for `HostedSchema`
never pulls ajv to validate a payload either.[^ajv-instance-validator]

`@effected/schemastore` keeps the contract and nothing of the engine:
the `SchemaValidator` service, its `Shape` and `Options`,
`SchemaValidatorError`, `Finding`,
`layerNoop`, `makeTest` and `layerTest`.[^schema-validator] `ajv` and
`ajv-formats` leave its dependencies; `@effected/semver` is its only
runtime dependency.[^library-package-json] Under
[R1](../conventions/dependency-policy.md#r1-external-runtime-dependencies-are-a-recorded-decision)
that is a boundary package, and the tier flips back.

The engine package is an application package with no library tier:
its canonical use is the command, and its `./schema` exports —
`AjvValidator` and `AjvInstanceValidator` — exist so a program that
drives `SchemaPipeline` or validates payloads itself can compose the same
engines the commands run — nothing is hidden from a consumer with a
reason to wire the layers differently. Both exports are engine layers over
the library's own contracts, not surfaces of their own. `@effected/schemastore`
is the engine's pinned dependency rather than a peer
([why](schema-commands-live-in-the-tool.md)).

## Alternatives rejected

**Keep the engine in the library and accept the runtime weight.** The
2026-08-04 argument no longer holds. A library an application depends
on at runtime for `HostedSchema` is not devDependency-only tooling, and
an engine that runs only under the command is the textbook case of an
edge every importer pays for and one consumer uses.

**A third package, `@effected/schemastore-ajv`.** Declined twice now.
The retier decision declined it because the library already owned the
shape; this decision declines it because the command's package already
exists, is the only real-engine consumer, and an export from it costs
nothing a new package would not also cost.

**Contract inversion with the engine as an optional peer of the
library.** An optional peer still surfaces on every install that does
not want it, and leaves the library's own module reaching for an engine
it does not ship. The tool as the engine's home gives the same "library
declares, another package implements" shape without a peer.

## Consequences

- The retier decision is superseded. Its two admissibility facts —
  nothing in the kit depends on the package, and the engine is
  build-time tooling — are still the test a future retier must pass;
  the second one is what stopped holding here.
- [Ajv ships closed](schemastore-ajv-ships-closed.md) is unchanged in
  substance: every registration rule it records (declared families
  before compiling, `ajv-formats` vocabulary only, an unknown format
  still a strict-mode rejection) now describes `AjvValidator`, and its
  "in this package itself" wording is read as the engine package.
- [No layerDefault](schemastore-no-layer-default.md) still holds, with
  the real layer named `AjvValidator.layer` rather than
  `SchemaValidator.layer`; the library's `SchemaValidator` ships the
  contract and the doubles only.
- A consumer that composed `SchemaValidator.layer` from the library
  imports `AjvValidator` from `@effected/engine/schema` instead; a
  consumer that only builds documents, derives URLs or lints never
  installs ajv again.
- The engines live with the commands, in the engine package's `./schema`
  subpath; the choice that the library ships no engine stands wherever
  they are.

[^owner]: The owner's design conversation of 2026-09-15: silk-release-action
    moving `@effected/schemastore` to `dependencies` for `HostedSchema`,
    the CLI as the only real-engine consumer, and the "nothing is
    hidden" reason for exporting the layer.
[^ajv-validator]: `packages/engine/src/schema/AjvValidator.ts` —
    `AjvValidator.layer`, the strict-mode engine with `KeywordFamilies`
    registration and `addFormats(ajv, { keywords: false })`.
[^ajv-instance-validator]: `packages/engine/src/schema/AjvInstanceValidator.ts` —
    `AjvInstanceValidator.layer`, the payload engine over the shared
    `internal/ajv.ts` `makeAjv`; findings as `InstanceValidator.Finding` values,
    compile failures as `InstanceValidatorError`.
[^engine-package-json]: `packages/engine/package.json` — the `./schema`
    export, and `ajv` / `ajv-formats` as regular dependencies.
[^schema-validator]: `packages/schemastore/src/SchemaValidator.ts` — the
    contract, the error and finding classes, `layerNoop`, `makeTest` and
    `layerTest`; no `layer` and no ajv import.
[^library-package-json]: `packages/schemastore/package.json` —
    `@effected/semver` as the only runtime dependency.
