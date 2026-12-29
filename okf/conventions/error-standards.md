---
type: Convention
title: Error handling standards
description: The error-type preference order, where errors are defined, the Failure/Defect/Interrupt distinction, the rule that every declared error channel must be demonstrated fireable, Effect.try in place of a hand-written try/catch inside Effect code, and the one guarded, never-throwing cause-message read every error that renders a preserved cause imports.
status: stable
stale_after: "2027-03-13T00:00:00Z"
tags:
  - architecture
sources:
  - id: effect-schema
    resource: ../../.repos/effect/packages/effect/src/Schema.ts
  - id: config-file-file
    resource: ../../packages/config-file/src/ConfigFile.ts
  - id: effect-try
    resource: ../../.repos/effect/packages/effect/src/Effect.ts
  - id: effect-catch-tag
    resource: ../../.repos/effect/packages/effect/src/Effect.ts
  - id: result-try
    resource: ../../.repos/effect/packages/effect/src/Result.ts
  - id: effect-predicate
    resource: ../../.repos/effect/packages/effect/src/Predicate.ts
  - id: cause-message
    resource: ../../packages/telemetry/src/CauseMessage.ts
  - id: store-lifecycle-test
    resource: ../../packages/store/__test__/StoreLifecycle.test.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-29T01:39:52Z
x-okfit-integrity:
  generated:
    body: 0b472b99ba715ac2
---

# Error handling standards

- Preference order: `Schema.TaggedError` (default — schema-backed, `_tag`
  routing, serializable, yieldable)[^effect-schema] →
  `Schema.Error` (schema-backed, no tag matching; infrastructure
  errors)[^effect-schema] → `Data.TaggedError` (fallback, reserved for
  truly local in-memory-only failures with non-serializable payloads).
- Errors are defined in the module file of the concept that raises them
  (see [module-per-concept layout](module-per-concept-layout.md)), never
  in a central `errors/` directory. `@effected/config-file`'s
  `ConfigFile.ts` defines `ConfigFileNotFoundError`,
  `ConfigFileReadError`, `ConfigFileWriteError`,
  `ConfigDefaultPathMissingError` and `ConfigValidationError` in the same
  module as the `ConfigFile` service that raises them.[^config-file-file]
- Three failure modes stay distinct: Failure (the typed `E` channel —
  expected, recoverable), Defect (`Cause.Die` — invariant violations,
  programmer error), and Interrupt (cooperative cancellation). Never
  model an expected business failure as a defect; reach for `orDie` only
  when the failure is validated as unrecoverable, and never to silence a
  type error.
- Wrap a foreign (third-party or runtime) error in a typed schema-backed
  error with a `cause: Schema.Defect()` field (the call, not the bare
  `Schema.Defect`, which throws at construction); never leak a raw `Error` as
  part of a public contract.
- Normalize `SchemaError` to a domain error at the boundary via
  `Effect.catchTag("SchemaError", ...)`; never let `SchemaError` leak
  deep into application logic.
- Recovery operators: `catchTag` / `catchTags` for tagged recovery,
  `catchIf` for predicates, `match` to fold, `sandbox` / `catchCause` /
  `matchCause` to distinguish failure from defect from interrupt,
  `onInterrupt` for cleanup.
- Keep `_tag` names stable and descriptive; never collapse an error to
  `string` or `unknown` early.

## Every declared error channel is demonstrated fireable by a test, or deleted from the signature

A channel that cannot fire forces every caller to handle a case that does
not exist, and makes the type lie in the one direction the compiler
cannot check. Ported code is where these accumulate: a can't-fire channel
is typically a residue of something the port changed underneath it — a
validated construction that made formatting total, or an owned emitter
that removed the library whose failures the channel used to model. Treat
an error case with no failing test as a defect to fix, not a case to
leave documented for a future caller.

**Deleting a channel from a public signature is a breaking change**, even
when it could never fire, so it ships as a minor on `0.x` (a major past
`1.0.0`). `Effect.catchTag` constrains its tag to `Tags<E>` and
`Effect.catchTags` maps every case key outside the union to
`never`,[^effect-catch-tag] so a caller's existing
`catchTag("RemovedError", ...)` stops compiling once `RemovedError` leaves
`E`. The changeset tells callers to delete the now-dead handler. Widening
`E` is breaking too, the other way: a caller that handled every member now
lets the new one through to its own error channel.

## A throwing call inside Effect code goes through `Effect.try({ try, catch })`

When Effect code calls something that can throw (a fatal `TextDecoder`,
`new URL(...)`, `JSON.parse`), wrap the call in
`Effect.try({ try: () => ..., catch: (cause) => typedError(cause) })`.
Do not write a try/catch block that assigns to a `let` and then yields a
failure from the catch. `Effect.try` puts the throw straight into the
typed `E` channel, keeps the cause, and reads as one expression in a
`pipe` or a `yield*`.[^effect-try]

- Always pass the `{ try, catch }` form. The bare `Effect.try(thunk)`
  fails with `Cause.UnknownError`, which leaks an untyped error into the
  public channel.
- In pure code that already returns a `Result`, `Result.try` is the
  equivalent.[^result-try] Use it only where it reads better than the
  plain try/catch that builds `Result.fail` or `Result.succeed`. Leaving
  such a pure helper as it is is fine.
- For JSON text, decode through a Schema rather than wrapping
  `JSON.parse` (see the
  [input-hardening standards](input-hardening-standards.md#json-text-is-decoded-through-a-schema-never-parsed-and-cast)).

## An error that renders a preserved cause reads it through the one guarded `CauseMessage.fromUnknown`

A `cause: Schema.Defect()` field holds whatever was thrown: an `Error`, an
`Error` from another realm (which fails `instanceof Error`), a plain
`{ message }` object, a string, or nothing useful. A `message` getter that
splices the cause's text therefore reads it through `Predicate.hasProperty`
and `Predicate.isString`,[^effect-predicate] never `instanceof Error`, and
treats an empty or whitespace-only message as none. The read walks `cause`
links and joins every distinct message it finds, nearest first, with a colon and a space,
because a wrapper's text is often the generic summary and the text underneath
is the actionable detail (a `SqlError` says "Failed to prepare statement";
SQLite, one link down, says "no such table: t", and the error renders
both),[^store-lifecycle-test] yet a wrapper that composes its own context
(a remediation such as "run pnpm add --config x") must not lose it either.
Neither innermost-wins nor nearest-wins keeps both, so the join is the one
shape. Its two rules: a deeper text the accumulated message already contains
is skipped, so a wrapper that spliced its cause's text does not repeat it;
a deeper text that contains the accumulated message replaces it. The walk is
bounded so a cyclic chain terminates. Every property read is guarded: a
`message` getter (or proxy trap) that throws leaves that link without text, and
a `cause` getter that throws ends the walk with what was found, so the helper
never throws.

The helper is `CauseMessage.fromUnknown` from
[`@effected/telemetry`](../modules/telemetry.md),[^cause-message] a pure
package on `effect` alone, taken as a regular dependency. Import it; never
copy it, and never write a site-local variant (an `instanceof Error` read, a
different empty-message rule, a different depth): that is a defect to
converge, not a dialect. It was copied into thirteen packages until
[the shared telemetry package](../decisions/shared-telemetry-package.md) gave
it a home. `@effected/kit` re-publishes the same function object as
`ErrorText.causeMessage` (see [`kit.md`](../modules/kit.md)) and
`@effected/cli-kit` as `Fmt.causeMessage` (see
[`cli-kit.md`](../modules/cli-kit.md)).

- The helper returns `string | undefined`; the site decides the fallback.
  A `message` getter renders its summary alone when `CauseMessage.fromUnknown` returns
  `undefined`, and `summary: detail` otherwise, rather than printing
  `undefined` or `[object Object]`. A site that must produce a string for
  splicing names its own fallback: `?? String(cause)`, or a constant such as
  `"value is not JSON-serializable"`.
- A site that needs more than the message (the schemastore command prefers an
  import failure's `stack`, which names the module and line that threw)
  reads that property through the same `hasProperty` + `isString` guard and
  falls through to `CauseMessage.fromUnknown`.
- `packages/telemetry/__test__/CauseMessage.test.ts` pins it: a plain
  `{ message }` object, an empty and a whitespace-only message, a thrown
  string, a chain joined nearest first, a chain whose nearer node already
  splices the deeper text (not repeated), a deeper text that contains the
  nearer one (replaces it), a chain whose deeper nodes are empty, a cycle,
  a message past the depth bound, and a throwing `message` getter, a throwing
  `cause` getter and a throwing getter deep in the chain (each yields the
  partial text, never a throw).
- Two site-local `instanceof Error` reads remain in `@effected/engine`
  outside the sites #1082 named, `src/schema/AjvValidator.ts` (the ajv compile
  catch) and `src/schema/SchemaValidate.ts` (the `JSON.parse` catch); both
  are pending convergence onto `CauseMessage.fromUnknown`.
  `@effected/jsonc`'s `JsoncFingerprint.ts` (the thrown-digest catch)
  converged in the same wave. The other
  `instanceof Error` reads in the kit sit outside this rule's subject — they
  render a value caught at a boundary, a defect's stack or an `Error`'s
  identity, not a preserved `cause: Schema.Defect()` field — and are listed
  so the inventory is complete, not as debt: in `@effected/cli-kit`
  `src/CliRuntime.ts`, `src/CliFailure.ts`, `src/ui/CliUiLive.ts`,
  `src/ui/internal/inkConsole.ts` and `src/internal/fileSink.ts`;
  `@effected/kit`'s `src/ProcessGuard.ts`; and `@effected/github-actions`'
  `src/Action.ts`. Of the message-from-`cause` sites #1082 named, the one
  read that stays is `REPLAY_SCRIPT` in
  `packages/workspaces/src/ConfigDependencyHooks.ts`: it is JavaScript source
  text run in a bare `node` subprocess with no `effect` on its module path,
  so it cannot import `Predicate`; the parent decodes its serialized failure
  through a `Schema` and rebuilds it as an `Error`, so every render downstream
  of it goes through the guarded helper.

[^effect-schema]: `.repos/effect/packages/effect/src/Schema.ts` —
    `TaggedError` (line ~16646) and `Error` (line ~16585) constructors.
[^config-file-file]: `packages/config-file/src/ConfigFile.ts:21-125` —
    five `Schema.TaggedError` classes defined in the same module as the
    `ConfigFile` service.
[^effect-try]: `.repos/effect/packages/effect/src/Effect.ts` — `try_`,
    exported as `try`: the bare-thunk overload fails with
    `Cause.UnknownError`; the `{ try, catch }` overload gives `Effect<A, E>`.
[^effect-catch-tag]: `.repos/effect/packages/effect/src/Effect.ts` —
    `catchTag`'s `const K extends Tags<E> | Arr.NonEmptyReadonlyArray<Tags<E>>`
    constraint; `catchTags`' `Cases` maps each key outside
    `Extract<E, { _tag: string }>["_tag"]` to `never`.
[^result-try]: `.repos/effect/packages/effect/src/Result.ts` — `try_`,
    exported as `try`, the synchronous `Result` equivalent.
[^effect-predicate]: `.repos/effect/packages/effect/src/Predicate.ts` —
    `hasProperty` (`isObjectKeyword(self) && property in self`) and
    `isString`, the two guards the read is built from.
[^cause-message]: `packages/telemetry/src/CauseMessage.ts`.
[^store-lifecycle-test]: `packages/store/__test__/StoreLifecycle.test.ts` —
    `StoreError.message carries the cause`: the direct cause's own message is
    "Failed to prepare statement" and the rendered text is "Store setup
    failed: Failed to prepare statement: no such table: no_such_table".

## A kept HTTP cause goes through `HttpRedaction.cause`

Core's `HttpClientError` keeps the request it failed on, `authorization`,
`cookie` and every other header included, as plain readable fields. Core
redacts them only when it renders the error (`toJSON`, inspect), so an error
that keeps one as its `cause` hands the live credential to any logger,
serializer or consumer code that walks the object. Any kit error that keeps an
HTTP error, request, response or URL keeps it through
`@effected/crypto`'s `HttpRedaction.cause` (or `.url` for a bare URL string).
The copy keeps the method, the redacted URL, the status and the
non-sensitive headers a person needs to debug, and drops the body. The same
call holds for the `SyntaxError` of a kit site that runs `JSON.parse` on a
response or a token: its message quotes the text it refused, so
`HttpRedaction.cause` replaces it with one that reads `invalid JSON`. A
`Schema.fromJsonString` decode needs no scrub, because its `SchemaError` holds
no input.
`HttpRedaction` is pure and depends on `effect` alone, so taking it as a
regular dependency adds no transitive weight. Test such a site by walking
every string reachable from the error, core `Headers` included, against a
planted token, with a positive control on core's unscrubbed error.
