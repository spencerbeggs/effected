---
type: Decision
title: "Format-package naming is `*Format`, not `*Unvalidated`"
description: "The `*Format` concept class with total statics is the kit's naming convention; `*Unvalidated` is rejected."
status: stable
tags:
  - architecture
  - dx
generated:
  by: "okfit/claude-code"
  at: 2026-12-31T04:46:43Z
x-okfit-integrity:
  generated:
    body: c7337e9bd0fe72c0
  verified:
    by: human:spencer
    at: 2026-12-31T23:16:15Z
    content: 6fee1fbd2b2c46d9
verified:
  - by: human:spencer
    at: 2026-10-23T01:00:25Z
  - by: human:spencer
    at: 2026-10-25T20:04:29Z
  - by: human:spencer
    at: 2026-12-30T16:14:26Z
  - by: human:spencer
    at: 2026-12-31T23:16:15Z
---

# Format-package naming is `*Format`, not `*Unvalidated`

## Context

Four of the kit's five format packages — `jsonc`, `yaml`, `toml`, `markdown`
— converged independently on a `*Format`/`*Formatter` concept class exposing
`format` (edits) and `formatToString` (bytes→bytes), per the [format-package
convention](../conventions/format-package-convention.md). The fifth,
`package-json`, differs because it alone decodes against a schema. A naming
convention was needed for the shared shape before any of these surfaces
shipped and became unchangeable.

## Decision

The `*Format` concept class with total statics is the kit's naming
convention. `formatToString` is the shared name for the bytes→bytes shape, so
a consumer who has met one kit formatter has met them all
(`packages/jsonc/src/JsoncFormat.ts`, `packages/yaml/src/YamlFormat.ts:913`,
`packages/toml/src/TomlFormat.ts:819`, `packages/markdown/src/MarkdownFormat.ts:722`,
`packages/package-json/src/PackageJsonFormat.ts:309`). A package-specific
shape gets a package-specific name instead of being forced into the shared
one — `package-json`'s value-path entry point is `sortValue`
(`packages/package-json/src/PackageJsonFormat.ts:272`), not `format`, because
its shape (`T → T`) differs from the other four's (`string →
ReadonlyArray<Edit>`).

The guarantee a formatter makes lives in the class's doc comment, where it
can be stated precisely, rather than compressed into a name prefix.

## Alternatives rejected

**`*Unvalidated`.** Accurate for `package-json`, which has a decode step to
skip, and wrong everywhere else. `yaml`, `toml`, `jsonc` and `markdown` have
no validation to be un-done — their tolerant/strict distinction is about
fidelity and error tolerance, not schema decoding. The axis worth naming is
not "validated" but whether the path decodes at all: a decode-free path
cannot normalize, because it never looks at the field, and *source-preserving*
is the guarantee a consumer is actually shopping for.

## Consequences

A reader who has used `JsoncFormat.formatToString` recognizes
`YamlFormat.formatToString` on sight, and can predict that a package with a
genuinely different shape (`package-json`) will diverge in the value-path
name while keeping the shared text-path name. New format surfaces added to
the kit are checked against this naming before they ship, since renaming a
published static is a breaking change.
