---
type: Decision
title: github-actions errors are per-reason tagged unions, not one class with a reason field
description: ActionOutputError, BlobEnvelopeError, CacheKeyError and DetachedProcessError split into a union of classes rather than carrying a shared reason literal, and OidcTokenError and PackageManagerInstallerError are the same-tag variant, two classes sharing one _tag so a reason's own field is required while callers keep catching one tag.
status: stable
tags:
  - architecture
sources:
  - id: oidc-source
    resource: ../../packages/github-actions/src/OidcTokenIssuer.ts
  - id: installer-source
    resource: ../../packages/github-actions/src/PackageManagerInstaller.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-10T06:41:09Z
x-okfit-integrity:
  generated:
    body: 1db10a7906952297
  verified:
    by: human:spencer
    at: 2026-12-10T07:17:26Z
    content: 561baab166efa088
verified:
  - by: human:spencer
    at: 2026-10-23T01:00:25Z
  - by: human:spencer
    at: 2026-12-10T01:35:52Z
  - by: human:spencer
    at: 2026-12-10T07:17:26Z
---

# github-actions errors are per-reason tagged unions, not one class with a reason field

## Context

`@effected/github-actions` originally modelled a module's failure modes
as one error class carrying a `reason` string literal plus the one or two
fields whichever reason needed. `ActionOutputs`, `BlobEnvelope`,
`CacheKey` and `DetachedProcess` moved off that shape in favour of a
per-reason tagged union, while other modules in the same package remain
on the collapsed shape today.

## Decision

Split an error into a union of classes — one per reason — when the
reasons carry different fields, or when a caller plausibly recovers from
one reason alone. `ActionOutputError`, `BlobEnvelopeError`,
`CacheKeyError` and `DetachedProcessError` are all per-reason unions under
this test. Every exported *name* survives the split as a union type
alias (for example `CacheKeyError` is the union of its members), so no
signature changes and no consumer import breaks — a consumer that never
matched on `reason` never notices the split happened.

Under the split shape, every member carries exactly the fields its own
message needs, **non-optional**. Under the collapsed shape those fields
are all `optionalKey`, because different reasons need different fields on
one class, so a value constructed short a field is not a compile error —
it is a message that renders `"undefined"` at the exact moment someone is
reading logs to find out what broke. `ToolInstallerError.subject` being
required rather than optional is the same fix applied to a single field
rather than a full split.

`Effect.catchTag` can recover from one reason without catching the
others under the split shape; under the collapsed shape a caller
recovering from one reason has to write a `catchTag` plus an inner
`reason` check plus a re-fail, and the re-fail is the part that gets
forgotten.

An error whose reasons are a closed set over one shared field set stays
one class — there the discriminant *is* the whole information, and
splitting buys nothing but names.

### The same-tag union variant

A collapsed error whose callers already match its one `_tag`, but where
one reason carries a field the others lack, may split into classes that
**share** that `_tag` instead of taking one each. `OidcTokenError` is the
first case: it is the union of `OidcTokenRefusedError` (`reason`
`refused`, with a required `status`) and `OidcTokenFailedError` (the
other five reasons, no status), both tagged
`"OidcTokenError"`.[^oidc-source] `PackageManagerInstallerError` is the
second: `PackageManagerIntegrityError` (the three integrity reasons, with a
required `artifact` of `"package"` or `"native"`) and
`PackageManagerInstallFailedError` (every other reason, `artifact` always
absent), both tagged `"PackageManagerInstallerError"`, with the same
dispatching constructor value and `schema`.[^installer-source] What it keeps from the collapsed shape is
the routing: `Effect.catchTag("OidcTokenError", …)` still catches every
token failure, and a `switch` on `reason` with no `default` is exhaustive
and reads `status` as a `number` in its `refused` arm. What it takes from
the split is the field rule above: a refusal without a status, or a status
on another reason, no longer compiles.

The name survives as a type **and** a value. The value is a dispatching
constructor (`new OidcTokenError({ reason, … })` builds the member its
`reason` names), an `instanceof` test that holds for either member, and
`OidcTokenError.isTransient(error)`, the kit's one definition of a token
failure worth retrying (`unreachable`, or `refused` with a 429 or a 5xx),
and `OidcTokenError.schema`, the union's schema
(`Schema.Union([OidcTokenRefusedError, OidcTokenFailedError])`), so a
consumer carrying the error inside a schema of its own does not restate the
members.
The members declare `status` on both sides, the failed one as
`undefined`, so `error.status` reads on an un-narrowed value.

Use it only where both hold: callers recover from the whole family as one
tag, and the field difference is between reasons, not a reason a caller
recovers from alone. A caller that wants one reason alone, as a tag of its
own, is the plain per-reason split. The variant costs what the plain split
does not (the same two costs for either name): the value is a function, not a class, so it cannot be extended
and is not itself a schema (its `schema` member stands in where a class
would have been passed);
the members' `name` is their own class name, not `OidcTokenError`; and
`catchTag` cannot separate the members, so partial recovery is a `reason`
check inside the catch.

## Alternatives rejected

**Split every error in the package uniformly, in one pass.** Rejected as
premature: the modules still on the collapsed shape are split candidates
by the same test as their own consumers grow, not before. `TarballError`
in `@effected/npm` is recorded as the same situation one package over —
the divergence is sequencing, not a second convention.

**Keep the collapsed shape and rely on documentation to warn about
optional fields.** Rejected because the failure mode is silent by
construction: a value constructed short a field is not a compile error,
so documentation cannot prevent the class of bug that a type-level split
prevents structurally.

## Consequences

A reader encountering a new error class in this package checks whether
its reasons share a field set before reaching for the collapsed shape by
default; a closed set over one shared field set stays one class, and a
set with per-reason fields or plausible partial recovery gets split from
the start rather than migrated later. The package carries both shapes
simultaneously by design during the transition, and a reviewer should not
read the collapsed modules as an oversight — they are split candidates
whose consumers have not yet demanded the split. A collapsed error whose
callers catch it by one tag, and whose reasons differ in a field, takes the
same-tag variant rather than the plain split, so those callers keep
compiling.

[^oidc-source]: `packages/github-actions/src/OidcTokenIssuer.ts` — the two
    member classes, the `OidcTokenError` union type and its
    `OidcTokenErrorConstructor` value.
[^installer-source]: `packages/github-actions/src/PackageManagerInstaller.ts` — the
    two member classes, the `PackageManagerInstallerError` union type and its
    `PackageManagerInstallerErrorConstructor` value.
