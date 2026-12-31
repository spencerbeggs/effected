---
type: Interface
title: "@effected/yaml lint system"
description: The yamllint-class rule engine, public token stream, autofix, config schema and config-inference surface built on the yaml engine.
status: stable
x-okfit-kind: api
resource: ../../packages/yaml/src/YamlLint.ts
tags: [architecture]
generated:
  by: "okfit/claude-code"
  at: 2026-12-31T04:07:11Z
verified:
  - by: human:spencer
    at: 2026-09-24T00:12:11.119Z
  - by: human:spencer
    at: 2026-10-13T21:42:59Z
  - by: human:spencer
    at: 2026-10-29T00:43:21Z
  - by: human:spencer
    at: 2026-11-25T21:38:57Z
  - by: human:spencer
    at: 2026-12-10T01:35:52Z
  - by: human:spencer
    at: 2026-12-30T16:14:36Z
  - by: human:spencer
    at: 2026-12-31T23:16:26Z
x-okfit-integrity:
  generated:
    body: aa100cce01f3c500
  verified:
    by: human:spencer
    at: 2026-12-31T23:16:26Z
    content: 2fdff0afaef51661
---

# @effected/yaml lint system

A yamllint-class lint system inside [`@effected/yaml`](../modules/yaml.md):
a public positioned token stream, a rule engine whose first built-in rule is
parse-validity, surgical comment-safe autofix, and config inference that
reads a corpus's existing style back out as a config. It lives in
`packages/yaml/src/YamlToken.ts`, `YamlLint.ts`, `src/internal/lintRule.ts`
and `src/internal/rules/`.

The shape is "both, layered": not a bare validity checker and not a
formatter dressed up as a linter, but a rule engine with validity as rule
one. Consumers register custom rules alongside the built-ins; config
references rules by id; a subset of rules carries a surgical fix.

## What it builds on

The lint system is mostly composition over surfaces the package already
ships — the engine already tokenizes, composes an AST, streams SAX events
and applies positioned edits, so the linter adds a rule layer, not a second
parser. It builds on the lex → CST → compose → stringify engine under
`src/internal/`, `Yaml.parse` / `Yaml.parseResult`, the composed
`YamlDocument.YamlDocument` / `YamlNode.YamlNode` AST, `YamlVisitor.visit`,
`YamlEdit.YamlEdit` (the positioned replacement) with `YamlEdit.applyAll`, the
fix substrate, and `YamlDiagnostic.YamlDiagnostic`, the engine's structured diagnostic — wrapped, not reused,
by parse-validity. The lint system is the consumer that earned the internal
lexer token (`src/internal/token.ts`) a public surface, `YamlToken.YamlToken`; the
engine underneath is unchanged.

## The governing constraint: the pure half only

The lint system stays inside `@effected/yaml`, which does no IO: the rule engine,
the built-in rule catalog, and a config *schema* — a validating
`Schema.Struct`, not a config-file loader. Everything that does IO
belongs to a later, separate package, or to the
host: file discovery, config-file loading, reading and writing files, a
CLI, and autofix-to-disk.

This is the load-bearing decision — see [the pure-half-only
Decision](../decisions/yaml-lint-pure-half-only.md). A pure package that owns
its parser must not also own its runner. The pure engine stays pure —
strings in, diagnostics or edits out — and the runner is someone else's
job.

## The four verbs, composed

The system is four verbs over one document, two of which predate it:

- **build** — `Yaml.parse` / `YamlToken.tokenizeResult` (text → document /
  tokens).
- **check** — `YamlLint.lint` → an array of `YamlLint.Diagnostic`, sorted
  by position.
- **format** — `YamlFormat.formatToString` (canonical emit).
- **fix** — `YamlLint.fixResult` → `Result<string, YamlParseError>`, applying
  surgical rule edits, and `YamlLint.fixReportResult` →
  `Result<YamlLint.FixReport, YamlParseError>`, the same run with the
  findings it applied and the fixes it withheld.

Autofix is deliberately *not* `format` — see [autofix](#autofix-surgical-and-comment-safe).

## The public positioned token stream

The `YamlToken` module promotes the internal lexer token. A
`YamlToken.YamlToken` is a `Schema.Class` carrying `kind` (a
`YamlToken.Kind` literal union of 22 members), `offset`, `length`, `line`,
`character` and `text`.

The primitive follows the kit's [sync-primitive
policy](../conventions/sync-primitive-policy.md): `YamlToken.tokenizeResult`
returns a sync `Result` of an array, and `YamlToken.stream` derives a `Stream` from it,
parallel to the existing `YamlVisitor.visit`. The primitive is the sync
array, not a `Stream`, and the reasoning is the policy's own: tokenizing is
a pure batch transform with no async step and no IO. A `Stream` primitive
would invert that — forcing every synchronous consumer (a lint host) to
drive a stream to completion to get an array it could have had directly.
The `Stream` form still exists for genuinely incremental consumers; it is
the derived shape, not the source of truth.

Neither entry point takes an options parameter, because the lexer takes
none.

### Two properties the promotion forced

**Positions and text are derived, not copied — and the engine was not
touched.** The public `line`/`character` are computed from each token's
`offset` against `@effected/source`'s `LineIndex` (`\n`, `\r\n` and a bare
`\r` as line breaks, the rule every yaml position uses), and `text` is the
raw source slice. Neither is the internal token's own field, and
that is the point: the internal `column` is CST-parser vocabulary carrying
the *construct's* indent on the synthetic block-start markers rather than
the token's own position, and the internal `value` is the *processed* form
on quoted scalars. The public contract is the position and the bytes.
Deriving keeps the promotion additive — the lexer and CST parser are
unchanged, so nothing in the engine can regress behind the new surface.

**`tokenizeResult` always succeeds; the failure channel is reserved.** The lexer
is total, and lexical errors surface as `"error"`-kind tokens inside the
success array. This is a ruling, not an accident: parse-validity exists
precisely for documents that do not parse, so a `tokenizeResult` that failed on
malformed input would make exactly the documents the linter is for
unlintable. The `Result` return type is kept for the reserved channel —
future input-hardening guards, matching the rest of the package's hardening
posture — and is documented as never firing today. The derived `stream`
inherits the contract: error tokens arrive as elements, never as a stream
failure. Do not "fix" either to fail on error tokens.

## The rule model

The model is the lint context, the rule interface, the lint diagnostic and
the functions that run rules. All of it is public from the `YamlLint` module
and declared across two files (`src/internal/lintRule.ts` and
`YamlLint.ts`) — see [module layout](#module-layout) for why.

### `YamlLint.Context`

The context handed to every rule carries the source
`text`, a `lines` array of `YamlLint.Line` records, the materialized `tokens`
and the composed `document`.

`lines`, `tokens` and the document's diagnostics are positioned against ONE
`LineIndex` built per lint run, so they share one line-break rule and a rule
may index `ctx.lines` by any token's `line` (document-start and document-end
do). A bare `\r` splits a line like `\n` does, and a trailing one is a final
line break (`endsWithLineBreak`): a bare-CR document lints as its LF twin.
That is safe because the composer breaks at a bare `\r` too, so a fix
computed from these positions lands where the parsed value expects it. While
the composer read a bare `\r` as content, the same rule put fixes inside
scalars (`YamlLint.fixResult("a: 1\r")` with `document-end` appended `...` to the
value `1`), and tokens and lines had to stay on `"lf"`.

The engine tokenizes once and every rule shares the one materialized
`tokens` array. It materializes rather than streaming on purpose: linting
is inherently multi-pass and random-access. N rules each traverse the
input, and layout rules need lookahead and lookbehind — colon-spacing
inspects the token after the key, empty-lines counts runs of newline
tokens. There is no early-exit to exploit and no memory to win, because the
full `text` and the composed AST are already resident; a single-pass stream
would only force re-tokenization per rule or hand-rolled windowing. The
streaming token form exists for *other* consumers; the lint context is
eager by nature.

Two properties of how the context is built are load-bearing:

- **`document` is always present, including for input that does not
  parse.** The context is built through the engine's recovered compose
  path, so a malformed document still reaches every rule carrying its
  `errors` / `warnings`, which is what parse-validity reports. That
  materializer stays internal: it builds a document from raw records, and
  exporting it would put a second, unvalidated document constructor on the
  public surface next to `Yaml.parse`. The lint layer is in-package, so it
  can use the internal path without widening anything.
- **The context composes with `uniqueKeys: false`.** Duplicate-key
  *policy* belongs to the configurable `key-duplicates` rule, so the
  engine's own duplicate warnings are switched off when building the
  context and parse-validity never double-reports what `key-duplicates`
  already owns.

### `YamlLint.Rule`

The public rule interface is `id`, a `check`
function from context and options to an iterable of diagnostics, and an
optional `infer` hook — the mirror image of `check`, feeding [config
inference](#config-inference). Built-ins and custom rules are the same
shape: a consumer registers a custom rule by putting it in the array
alongside them, and config references any rule by `id`. There is no
privileged built-in mechanism a custom rule cannot reach.

### `YamlLint.Diagnostic`

A separate `Schema.Class` from the engine's `YamlDiagnostic.YamlDiagnostic`, carrying `rule`, `severity`, `message`, position and an
optional `fix: YamlEdit.YamlEdit`.

It is separate because `YamlDiagnostic.code` is the
lexer/parser/composer/stringifier error-code union — it carries no severity
and no fix, and it is the single source of truth for engine fatality. See
[the yaml Module](../modules/yaml.md#diagnostics-and-the-error-set). Forcing
rule id, severity and fix onto it would pollute an engine type with
lint-layer concerns it has no business modelling. So the two stay distinct,
and parse-validity bridges them: rule #1 runs the engine parse and **maps**
each engine diagnostic into a `YamlLint.Diagnostic` with
`rule: "parse-validity"`, `severity: "error"` and no fix.

## Autofix: surgical and comment-safe

A diagnostic may carry a `fix`. `YamlEdit.YamlEdit` already models a positioned
replacement, and `YamlEdit.applyAll` applies edits in reverse-offset order,
preserves comments and whitespace, and throws on overlaps. So
`YamlLint.fixResult` applies non-overlapping rule fixes and is comment-safe by
construction.

**Autofix must never route through `YamlFormat.formatToString`.** Surgical
per-rule edits replace exactly the span a rule flagged; a linter that
reflows the whole file to fix one flagged span is not fixing, it is
formatting under another name. The constraint is structurally tested — a
test asserts `YamlLint.ts` contains no import of `YamlFormat` — so it
cannot be violated by a well-meaning refactor rather than only by a
reviewer noticing. Rules omit `fix` when no safe surgical edit exists;
`line-length` and `indentation` are the two that ship without one, because
satisfying either means reformatting.

**Conflict resolution is deterministic.** Fixes are collected in `lint`
order — position, then length, then rule id — and a fix is dropped when it
overlaps the previously accepted one or starts at the same offset. The
same-offset clause is not redundant with overlap: two zero-length
insertions at one position do not overlap yet would apply in arbitrary
order, so the tie is broken by the same total order everything else uses.
A dropped fix is still **reported** by `lint`; only its application is
skipped, and a second `fixResult` pass applies it. `fixReportResult` lists it under
`withheld` with the reason `"overlap"`.

**A fix never changes the parsed value, and `fixResult` guarantees it by
construction.** A fix is a style edit, so applying it must leave
`Yaml.parseAll` answering exactly as before. Two lines hold that. The
first is the rules: where a rule cannot fix a finding without changing the
value it **declines**, reporting the finding and omitting `fix`. The second
is `fixResult` itself, which [composes its output again](#the-re-composition-backstop)
and withholds whatever fix changed it, so a case no rule foresaw still
keeps its value. Keep both: the rules' checks cost nothing extra and settle
the common case, and a rule that declines says so in its own finding, where
the backstop can only withhold after the fact.

Two sources of value-changing fixes shaped the rules:

- **The lexer and the composer disagree.** Tokens are the lexer's view, and
  it mints indicators and comments on lines the composer folds into a
  multi-line plain scalar (`b\n -  a` is the scalar `"b -  a"`, yet carries
  a `block-seq-entry` token). It also splits such a scalar into one token
  per line, so its blank lines sit between tokens. A rule that must stay off
  content asks the composer instead: `composedScalars` and
  `insideComposedScalar` in `src/internal/rules/util.ts` index every scalar
  the composer reads, across all documents, once per lint context.
  `colon-spacing`, `hyphen-spacing` and `comments-spacing` skip a token
  inside one (it is not structure, so there is nothing to report), and
  `trailing-spaces` and `empty-lines` skip its whitespace and blank lines.
- **Moving content across columns re-parents lines.** Deleting spaces after
  a `-` or around a `:` moves the content behind them left, and block
  structure is read off columns. `hyphen-spacing` and `colon-spacing`
  decline when a later line of the entry starts in the window the content
  moves across (`laterLineInWindow`): `-   a: 1\n    b: 2` keeps its
  spaces. `colon-spacing` also declines to delete the space before a colon
  unless a composed key scalar with text ends there, because after a `-`,
  another `:`, an alias, or the anchor or tag of an empty key the space is
  separation (`- : 1` is not `-: 1`, and `- &x : 1` is not `- &x: 1`, whose
  anchor is `x:`). An empty key is a zero-length scalar the composer places
  at the end of its anchor or tag, so the scalar must have length to count.

`__test__/lint-fix-values.property.test.ts` holds the property over every
built-in rule, with every rule on, for documents from a YAML-shaped alphabet
holding `\n`, `\r\n` and a bare `\r`, plus a second alphabet with flow,
block scalar, anchor, tag and marker indicators and a third made mostly of
anchors, aliases, tags, colons and the spaces between them; the fixed cases,
one per fix that once broke it, are in `__test__/lint-fix-values.test.ts`.
A fuzz of up to 30 pieces, held
to documents yaml 2.9 accepts (LF only, since yaml 2.9 reads a bare `\r` as
content), finds no value change across 188,783 fixed documents, where the
rules as they stood before these rulings changed 0.38% of them. What the
rules' checks still let through is confined to inputs yaml 2.9 rejects and
the composer accepts leniently, a few in 100,000 (`" - :\na  :"`, where
deleting the spaces before the second colon merges two keys into one). The
backstop withholds those.

### The re-composition backstop

`YamlLint.fixResult` composes the fixed text and compares it with the input. What
it compares is the **composition**, `compositionOf` in `YamlLint.ts`:

- every document of the stream, in order (the rules see the first
  document; the comparison sees all of them);
- each node's kind, its anchor and its tag, a scalar's resolved value with
  its type (`1` is not `"1"`), a mapping's pairs in order, an alias's name;
- the diagnostics that make `Yaml.parseAll` fail: fatal codes, stream-level
  ones included, and duplicate keys.

Positions, comments, quoting style and document markers are not compared:
those are what a style fix is for. Equal compositions give `Yaml.parseAll`
the same answer, the same values or a failure both times, so the
composition is at least as strict as the parsed value the property checks.
It is stricter where the value cannot see: `- &x : 1` to `- &x: 1` renames
an anchor, and a tag's name never reaches the value. A fixed text that no
longer parses always differs.

**When the fixes together change the composition, only the fixes
responsible are withheld.** `settleEdits`
(`src/internal/settle-edits.ts`, which a format of a range uses for its
entries too) tries the whole set first. If that fails it halves the set and tries each half on top of what it has
already kept, down to single fixes. Every trial applies a subset of the
original edits to the *original* text through `YamlEdit.applyAll`, so no
offset is ever re-derived against edited text, and the set it keeps is
always one a trial verified. A half is not tried when its outcome is
known: once the left half is kept whole, the right half on top of it is
the set that just failed.

**The work is bounded.** For `n` non-overlapping fixes, `fixResult` composes the
input once more and then spends at most `min(2n - 1, 128)` trials, each one
composition of the whole text: one trial when no fix changes the value,
about `1 + 2 * d * log2(n)` when `d` fixes do. No fix means no extra
composition at all. The cap (`MAX_TRIALS`) is what keeps a text built
so that every fix changes the value linear rather than quadratic; past it
the fixes not yet tried are withheld unverified. Kept fixes are still
verified, so the guarantee does not depend on the budget.
`__test__/lint-fix-guard.hostile.test.ts` holds the growth checks.

**A withheld fix does not vanish.** Its finding stays reported by `lint`,
on the input and on the fixed text. `fixReportResult` returns
`{ text, applied, withheld }`, where `applied` is the findings whose fix
went in and each `withheld` entry is the finding with a reason:

| Reason | Meaning |
| --- | --- |
| `"overlap"` | it overlaps, or starts at the same offset as, an earlier fix |
| `"value-change"` | applying it on top of the fixes kept changes the composition, or it reaches outside the text |
| `"unverified"` | the trial budget ran out before it was tried |

**A fix that reaches outside the text is never tried.** A custom rule computes
its own offsets; one whose `offset` or `length` is not an integer of zero or
more, or whose end is past the text, is listed as `"value-change"` before the
overlap comparison, so it takes no span from a later fix.

**A custom rule's fix is held to the same rule.** A rule whose fix rewrites
a scalar's value (`TODO` to `DONE`) reports its finding and has its fix
withheld as `"value-change"`; requoting the scalar is a style edit and
applies. A rule that means to change content is not a lint fix: apply its
edits with `YamlEdit.applyAll`.

**An input `Yaml.parseAll` rejects is still guarded when `fixResult` accepts
it.** `fixResult` refuses only a fatal error in the first document. A duplicate key, or
a fatal error in a later document, fails `Yaml.parseAll` and yet is fixed:
there the composition still compares every node, so a fix cannot change
what a lenient reader sees, and cannot turn the failure into a success or
into a different failure.

**`fixResult` fails with `YamlParseError` when the input carries a fatal parse
error.** A document the engine cannot compose has no trustworthy offsets to
edit against, so refusing to fix is the honest answer; `lint` still works on
that input, because reporting is exactly what parse-validity is for.

## The functions

The `YamlLint` module exports `lint`, `fixResult` and `fixReportResult`, the
`builtins` catalog, and the config-inference surface (`observe`,
`resolveStrictResult`, `resolveLenient`, `inferStrictResult`, `inferLenient`). Custom usage is array
concatenation, nothing more:

```ts
YamlLint.lint(text, [...YamlLint.builtins, myRule], config);
```

## Module layout

- `packages/yaml/src/YamlToken.ts` — the public positioned token stream.
- `packages/yaml/src/YamlLint.ts` — the whole public surface: the
  rule-setting and config schemas, the presets, the aggregate inference
  vocabulary and the functions, with the model re-exported by name.
- `packages/yaml/src/internal/lintRule.ts` — where the model is declared:
  `Severity`, `Diagnostic`, `Line`, `Context`, `Rule`, and the
  per-occurrence inference vocabulary.
- `packages/yaml/src/internal/rules/` — one file per built-in rule, plus
  `catalog.ts` (the ordered rule array and the id → options-schema map) and
  `util.ts` (shared token/scalar-span helpers).

**The split into two files is a cycle-firewall requirement, not taste.**
Built-in rules must construct `Diagnostic`, and `YamlLint.ts` must
import the built-in catalog, so a single file would close the cycle
`YamlLint → rules → YamlLint`, and `noImportCycles` is error-level in this
package. Splitting the model out breaks it: `lintRule.ts` imports
nothing back, `src/internal/rules/*` import the model, and `YamlLint.ts`
imports both.

## Config schema and severity model

The config schema is fresh and Effect-native, owing Python yamllint
nothing — designed for kit DX, not for wire compatibility with a
`.yamllint` file.

- `YamlLint.Config` is a `Schema.Class` whose single load-bearing field is a
  `rules` map.
- Each entry keys a **rule id** to either a bare severity literal —
  `"error" | "warning" | "off"` — or a typed per-rule options object. The
  bare literal is the common case; the options object is the tuning case.
- Every built-in rule exports its own options schema, and the `rules` map
  is assembled from that catalog, so config validation is rule-aware,
  never unknown-shaped: a typo'd or mistyped option fails schema
  validation with a typed error naming the field, rather than being
  carried as an opaque `unknown` into the rule's `check`.
- A custom rule id — one not in the built-in catalog — is accepted with a
  bare severity or an opaque options object the custom rule validates
  itself. Rule-aware validation is a property of the built-in catalog, not
  a barrier to registering a rule the catalog has never heard of.
- `"off"` is a config-level disable only. It never reaches a diagnostic:
  severity stays `"error" | "warning"`, and a rule set to `"off"` is not
  run.

Presets ship as values — `YamlLint.defaultConfig` and
`YamlLint.relaxedConfig` — not as an `extends` string mechanism. An
`extends: "default"` string is a resolution step that only exists to
survive serialization into a config file, and this package deliberately
owns no config-file loader. In TypeScript a preset is a value; composing
one is object spread over it, which typechecks and needs no
resolver.

Three rules close ways a config could otherwise lie:

- **Unknown option keys are rejected.** Per-rule options decode with
  `onExcessProperty: "error"`, because v4 `Struct`s strip unknown keys by
  default — without the flag a typo'd option would decode cleanly to `{}`
  and the rule would silently run on its defaults.
- **Numeric options are bounded, not merely numeric.** Options like
  `line-length`'s `max` take a shared non-negative-integer schema, so `-1`
  or `2.5` fails at config validation rather than producing a rule that
  never fires or fires on every line.
- **Overriding parse-validity fails loud.** It is rule #1 and always-on,
  so setting it to `"off"` or `"warning"`, or handing it an options
  object, is a config error rather than a silently ignored entry.

**Severity may also be embedded in the options object.** Resolution order
is: `severity` in the options object, else the bare literal, else
`"error"`. parse-validity is exempt — its bridged engine diagnostics keep
the engine's own grading, since fatality is the `YamlDiagnostic` module's to declare,
not the config's.

## The built-in rule set

The catalog is parse-validity plus a YAGNI-filtered set of mechanical
rules — whitespace and line shape, `---` / `...` markers, duplicate keys,
scalar style and the YAML 1.1 truthy trap, token adjacency, and
indentation. `src/internal/rules/catalog.ts` is the roster; each rule is
one file beside it. As of this writing the fourteen built-ins are:
`parse-validity`, `line-length`, `trailing-spaces`, `empty-lines`,
`eof-newline`, `document-start`, `document-end`, `key-duplicates`,
`quoted-strings`, `truthy`, `colon-spacing`, `hyphen-spacing`,
`comments-spacing` and `indentation`.

Rulings that hold across the catalog:

- **Layout rules skip scalar content — a recorded divergence from
  yamllint.** Trailing whitespace inside a scalar is part of the parsed
  *value*, and lines inside a scalar or a flow collection are value or flow
  syntax rather than block indentation. yamllint flags them; this package
  does not, because a layout rule that reports content is noise and a
  layout *fix* that edits content is data corruption.
- **`line-length` defaults to 120, not yamllint's 80.** The rule ids are
  the compatibility surface; the option surface and defaults are the
  kit's own.
- **The marker rules (`document-start`, `document-end`) ship outside both
  presets.** Whether a file leads with `---` is a house convention, not a
  defect, and a preset that flagged every unmarked file by default would
  train users to disable presets.
- **`quoted-strings` defaults to `"double"`**, and its fix delegates to
  the shared `src/internal/requote.ts` helper in `"conservative"` mode —
  byte-exact, bailing whenever escapes are in play — while the format
  path's `requoteScalars` uses the same helper in `"escaping"` mode; see
  [the stringify options](yaml-stringify-options.md).
- **`key-duplicates` owns duplicate policy outright**, which is why
  [`YamlLint.Context`](#yamllintcontext) composes with `uniqueKeys: false`.
- **`indentation` checks indent style only** — a consistent unit per
  level, and one sequence-under-key policy — because structural *legality*
  is the parser's job and parse-validity already reports it. It is the
  only rule that reasons about block structure rather than about a token
  and its neighbours, and it does so over the same `YamlLint.Context` as the
  rest.

## Config inference

The inverse of `lint`: read existing YAML and produce the config its style
already follows. This is the adoption story for a repo that has never had a
lint config — point the linter at your workflows, get the config out — and
the machinery it needs (the eager context, rule-owned option semantics) is
exactly what the rule engine already built.

### One primitive, two resolution policies

The surface is one primitive and two resolvers, deliberately not a mode
enum:

- **`observe`** returns `StyleEvidence` — pure, per-dimension evidence:
  histograms and measurements (quote types seen, indent widths, marker
  presence, spacing before `#`, longest line, max blank run). Evidence is a
  monoid: observing N files and merging their evidence gives multi-file
  inference for free, and the N-file loop stays the caller's — so the
  pure-half-only constraint holds untouched, strings in, config out, no IO
  enters the package.
- **`resolveStrictResult`** requires every *observed* dimension to be unanimous
  and yields an exact config; conflicting evidence fails with
  `YamlStyleConflictError`, a `Schema.TaggedError` carrying structured
  conflicts, dominant spelling first. A "mode that fails" is this
  resolver's error channel, not a separate mode. One nuance is pinned
  explicitly: unobserved ≠ conflicting. A document with no comments says
  nothing about `comments-spacing`; it falls back to defaults rather than
  failing. The return is a sync `Result`, per [the sync-primitive
  policy](../conventions/sync-primitive-policy.md).
- **`resolveLenient`** takes the dominant style per dimension with
  base-config defaults for the unobserved rest. It is total, with no
  thresholding — plurality wins outright, and ties break deterministically
  to canonical value order rather than by a tunable cutoff.

The residual report — the diagnostics the inferred config would still
produce, "here is your config, and the three places that do not match it"
— lives on `inferLenient`, which returns a `YamlLint.Inference` of config
plus residual. It reuses the same context and engine, so the whole round
costs one tokenize/compose. `inferStrictResult` returns the config alone:
unanimous evidence, or the conflicts as its failure.

The evidence vocabulary is Schema classes across the two lint files.
`internal/lintRule.ts` holds the per-occurrence side — `StyleVote` and
`StyleFloor`, with `StyleObservation` their union. Both are `Schema.TaggedClass`, not plain
`Schema.Class`, and aggregation branches on the runtime `_tag`, never
`instanceof`: Schema class instances are structurally assignable, so a
custom rule returning a plain object that type-checks as a `StyleVote`
would fail `instanceof` and silently fall into the floor branch.
`YamlLint.ts` holds the aggregate side — the canonically-sorted tallies and
`StyleEvidence`, with `emptyEvidence` and an associative `combineEvidence`
(counts add, left first-seen position wins, floors max, output
canonicalized) plus `fromObservations`, the homomorphism from
observation lists into the monoid. Monoid laws are generative tests over Schema-derived arbitraries.
Value keys are type-discriminating: `"2"` ≠ `2`.

### Ownership: an `infer` hook on the rule

Detection logic lives beside check logic. A rule's optional `infer`
hook is the mirror image of `check`, so each rule owns its own style
detection with the same fixtures its `check` already has, and custom rules
participate in inference for free, on the same no-privileged-built-ins
principle as [the rule model](#the-rule-model).

The key refinement is that a vote's `dimension` IS the rule's option key
and its `value` IS the option value — so the resolvers turn votes into
config entries with zero per-rule knowledge, and a custom rule's hook feeds
the same machinery untranslated. An emergent property rode in for free:
rule-aware config validation means a hook voting a bogus dimension on a
built-in fails config validation loudly.

Strict overlay semantics are pinned: unanimity is required per *observed*
dimension; unobserved dimensions fall to the base config; base `"off"`
outranks inference; a base `"warning"` severity survives the overlay;
observed rules absent from the base are added.

### Honesty about detectability

Some rules have no detectable *style* and must say so rather than guess:

- `truthy` and `key-duplicates` are policy rules — their only evidence is
  violations, so nothing about a clean corpus reveals what the policy
  should be.
- `line-length` and `empty-lines` are inferable only as a floor: the
  longest observed line, or the longest observed blank run, proves the
  limit is *at least* N, not what N is.

Floor-only dimensions stay default-driven under both resolvers — floors
are informational, never resolved into config. The remaining
max-constraint rules (`trailing-spaces`, `eof-newline`, `colon-spacing`,
`hyphen-spacing`) have no hook for the same reason as the policy rules:
their only evidence is violations. Seven built-ins carry `infer` hooks in
total: five vote (`quoted-strings`, `indentation`, `document-start`,
`document-end`, `comments-spacing`), two emit floor-only evidence
(`line-length`, `empty-lines`).

## Testing

Three pieces, and no Python-yamllint differential.

- **A shared per-rule fixture harness** (`__test__/rules/harness.ts`),
  driving fixture sets grouped by rule family. Each fixture is a triple:
  input → expected diagnostics → expected fixed output where a fix exists.
  Uniform structure is the point — a per-rule bespoke test file is how a
  rule set drifts into N dialects of "tested".
- **Every rule proven falsifiable by mutation.** A deliberately mutated
  implementation must make its fixtures fail. The mutants are automated
  and two-sided — a dead-rule mutant, which reports nothing, and an
  unfixing mutant, which reports but declines to fix. The second half
  catches the failure the first cannot: a rule whose diagnostics are right
  and whose `fix` is inert. The harness carries a dead-infer mutant per
  rule set too, so a hook that silently stops observing fails its
  fixtures.
- **A token-stream position-fidelity conformance check** across the
  vendored yaml-test-suite corpus. This is the one invariant the whole
  rule layer rests on — every diagnostic position and every autofix span is
  a token position. It is a tiling check rather than mere slice-equality:
  tokens must be ordered, non-overlapping, and every gap between
  consecutive tokens must be horizontal-whitespace-only, so the walk
  proves the stream *covers* the source rather than merely quoting it
  correctly where it happens to speak. A floor assertion stops a
  silently-empty walk passing as green.

**The harness guards its own fixtures.** Every fixture input is asserted to
parse cleanly, with an explicit `expectsParseErrors: true` opt-out for the
fixtures that are *about* malformed input. The guard is bidirectional —
declaring the opt-out on an input that parses fine fails too.

**Strict-mode inference over our own emitted output is a self-consistency
test of the stringifier** — unanimous evidence out of our own emit, or the
stringifier is inconsistent with itself. It runs as an e2e suite and pins
the stringifier's voice.

A differential against Python yamllint is explicitly rejected. It would
install a Python toolchain into a TypeScript monorepo's test path, and it
would bind diagnostics to another tool's message text and off-by-one
conventions — pinning the package to bug-for-bug agreement with an
implementation whose config schema it just decided not to copy. The
mutation proofs give the falsifiability a differential was wanted for,
without the second toolchain.

## Dependence on the comment model

`comments-spacing` needs to know whether a comment is an own-line comment
or a trailing one to say anything true about the space before its `#`.
That distinction lives in the [node-level comment
model](yaml-comment-model.md), which the rule is written against.

The same model is why autofix is surgical by design rather than by
necessity: `YamlFormat.formatToString` preserves per-node comments too, and
autofix still must not route through it — surgical edits are the right
shape for a linter, not merely the safe one.
