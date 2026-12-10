# Reading inputs correctly

## `ActionInput`: a static namespace of `Config` factories

`ActionInput` is a static namespace of `Config.Config<A>` factories, not a
service:

| Accessor | Returns | Notes |
| --- | --- | --- |
| `ActionInput.string(name)` | `Config.Config<string>` | `Config.String(inputVariable(name))` |
| `ActionInput.trimmed(name)` | `Config.Config<string>` | Trims with `String.prototype.trim`, as the stock toolkit's `getInput` does; a whitespace-only value is **unsupplied**, so `Config.withDefault` and `Config.option` fall back from it as from `""` |
| `ActionInput.boolean(name)` | `Config.Config<boolean>` | YAML 1.2 core schema only: `true\|True\|TRUE\|false\|False\|FALSE` |
| `ActionInput.integer(name)` | `Config.Config<number>` | `Config.Int(inputVariable(name))` |
| `ActionInput.redacted(name)` | `Config.Config<Redacted.Redacted<string>>` | `Config.Redacted(inputVariable(name))` |
| `ActionInput.trimmedRedacted(name)` | `Config.Config<Redacted.Redacted<string>>` | `trimmed`'s rule for a secret: trimmed before it is wrapped, a whitespace-only value **unsupplied** |
| `ActionInput.lines(name)` | `Config.Config<ReadonlyArray<string>>` | Splits on `\n`, trims, drops blanks |
| `ActionInput.list(name)` | `Config.Config<ReadonlyArray<string>>` | Accepts a JSON array, a YAML bullet list, or comma/newline-separated values |
| `ActionInput.pairs(name, options?)` | `Config.Config<Record<string, string>>` | One `key=value` per line, `#` comments stripped, splits on the first `=` only. An **empty key** (`=value`, or a bare `=`) is always rejected; an empty **value** (`key=`) is accepted unless `options.requireValue` is `true`. Every rejection names the offending line |
| `ActionInput.schema(name, schema, options?)` | `Config.Config<A>` | JSON-parses the raw string, then decodes through `schema`; `options` are core parse options, e.g. `{ onExcessProperty: "error" }` to reject unnamed keys |

There is no `ActionInputs` service and no `ActionInputError` — an input
failure is a `Config.ConfigError`.

`PairsOptions` is the one options bag on this surface: `{ requireValue?:
boolean }`, defaulting to `false` because setting a property to the empty
string is legitimate. Reach for `requireValue: true` when an empty value
would be silently meaningless downstream. The empty-key rejection is
unconditional and needs no opt-in — `{ "": v }` cannot be what a workflow
meant, and the damage lands far from the typo: an empty key became a
repository filter that matched nothing, and the run reported zero results
with no indication why.

## The `inputVariable` mangling rule

Every accessor is keyed by `inputVariable(name)`:

```ts
export const inputVariable = (name: string): string => `INPUT_${name.replaceAll(" ", "_").toUpperCase()}`;
```

**GitHub uppercases and replaces spaces with underscores — dashes
survive.** The input `sbom-config` arrives as `INPUT_SBOM-CONFIG`, not
`INPUT_SBOM_CONFIG`; reading `process.env["INPUT_SBOM_CONFIG"]` directly
finds nothing. The same rule applies to a multi-word action name:
`upgrade-runtime-node` arrives as `INPUT_UPGRADE-RUNTIME-NODE`. A
hand-written test key of `INPUT_UPGRADE_RUNTIME_NODE` — underscores where
the dashes belong — reads nothing, and a test built that way passes for the
wrong reason: it never asks the runner's real key to resolve at all. Read
every input through `ActionInput` — no caller spells `INPUT_*` itself.

An **empty string reads as absent**, both for `ActionInput`'s accessors and
for the installed provider below: the runner sets an unsupplied optional
input to `""`, and treating that as present would make every unset
optional input look supplied. A whitespace-only value is **present** to
every accessor but `ActionInput.trimmed` and `ActionInput.trimmedRedacted`, which read it as absent too. Use
`trimmed` for a value whose surrounding whitespace never matters, such as a
label, a path or a ref; it composes with `Config.withDefault` and
`Config.option` exactly as `string` does. Never get the same effect with
`Config.mapEffect` failing on a blank value: a failure raised from a mapping is
a hard failure, and no default swallows it.

```ts
import { ActionInput } from "@effected/github-actions";
import { Effect } from "effect";

const program = Effect.gen(function* () {
  const dryRun = yield* ActionInput.boolean("dry-run");
  const paths = yield* ActionInput.list("paths");
  const token = yield* ActionInput.redacted("token");
});
```

## Two providers: `layerDefault` is in the runtime, `layer()` never is

`ActionInput.layerDefault` **is** composed into `ActionRuntime.layer`. Its
provider, `ActionInput.providerOver(ambient)`, touches only a **flat,
single string-segment** name — the only shape the runner could have set —
trying `inputVariable(name)` through the ambient provider first, then the
name unchanged; nested and numeric paths pass through untouched. Pinned
consequences: a supplied input **shadows** an env var of the same bare name
in any casing of the read (the derivation uppercases); an unsupplied input
(`""`) does not shadow, because the attempt resolves through the ambient
provider's empty-is-absent rule; and `ActionInput.*` accessors are
unchanged — their `INPUT_` names re-mangle to `INPUT_INPUT_…`, never match,
and fall through to the ambient lookup they always used.

`ActionInput.layer(env?)` installs a different `ConfigProvider` — one that
joins a path with `_`, replaces spaces with underscores, and uppercases the
whole. It is **never** composed into `ActionRuntime.layer`:
`ActionInput`'s own `inputVariable` already fully mangles the key before
any `Config` read happens, and the ambient default `ConfigProvider`
resolves that exact variable with the same empty-string-is-absent
semantics — so installing this provider in production buys nothing for
inputs, while its uppercasing would silently re-mangle the key of every
**other** `Config` a program reads. `ActionInput.layer` stays exported for
the one case it was built for: resolving inputs from an explicit record in
a test, without mutating `process.env`.

```ts
// Test-only — never composed into a running action's default layer:
const value = yield* Effect.provide(ActionInput.string("dry-run"), ActionInput.layer({ "INPUT_DRY-RUN": "true" }));
```

## The `Config.withDefault` trap that no longer exists

`Config.withDefault` and `Config.option` fall back only for **missing**
data. `Config` judges missing-vs-invalid from its own evaluator's input
evidence, not from the issue — `SchemaIssue`s carry no `actual: Option`
(`InvalidValue`'s constructor is `(annotations?, input?, options?)`, input
retained only under `reportInput: true`). Probed: a present-but-malformed
value **fails** through `withDefault`, and so does a hand-built
`new Config.ConfigError(new Schema.SchemaError(new SchemaIssue.InvalidValue({ message })))`
with no input attached — neither silently defaults. Do not construct an
issue with `Option.some(actual)` to try to force this — that shape does not
type-check, because the field it targeted does not exist.
The regression test is still worth keeping: assert that
`yourConfig.pipe(Config.withDefault(fallback))` still **fails** — not falls
back — when fed a present-but-malformed value.

## Designing an inputs module: decode once, validate across fields

Model every action input over `ActionInput`, decoded **once** and exported
separately from an `INPUT_NAMES` const tuple (names as data, not scattered
string literals), with defaults matching `action.yml` exactly. Cross-field
interaction validation — an enum-or-range choice, two inputs that must stay
disjoint, "at least one of these must be active" — belongs in that same
decode step, not scattered across the steps that consume the values later:
a caller reading `steps/lint.ts` should never have to also read
`steps/format.ts` to know whether their two inputs can legally combine.

Plan a **three-legged sync test** between `action.yml`'s declared inputs, the
`INPUT_NAMES` tuple, and **what `readInputs` actually asks for**, recorded
by `ActionInput.recording`. The first two legs are
declarations that drift together — someone updates both and neither matches
the code — so the recorded leg is the one that finds an input declared but
never read, or read but never declared. [structuring an action](../structuring.md)'s tests
reference carries the executable form.

**Do not hand-roll the manifest half.** `ActionManifest` decodes
`action.yml` (`ActionManifest.read(path)` over `FileSystem`, or
`decode`/`decodeResult` over text), and two statics replace the parse,
compare and default-mirroring code every action used to write:

- `ActionManifest.diff(manifest, { inputs, outputs })` reports
  `unreadInputs` (declared, never read), `undeclaredInputs` (read, never
  declared — absent on a real runner), and the same pair for outputs, with
  `inSync` true when all four are empty. Inputs match by runner variable, as
  the runner connects them; omitting `outputs` skips that comparison. Feed
  it the reads `ActionInput.recording` journaled, not the tuple, or it
  compares two declarations.
- `ActionManifest.runnerInputs(manifest, supplied?)` builds the input
  environment the runner builds: **every** declared input present under its
  `INPUT_` variable, carrying the `with:` value, else the manifest default,
  else `""`. That is the baseline for every input test — feed it to
  `ActionInput.layer(...)` or spread it into `ActionEnvironment.layerTest`'s
  overrides. A bare `ActionInput.layer({})` tests the genuinely-absent case
  no runner produces, so it exercises the code's `Config.withDefault`
  fallbacks instead of the manifest defaults. Supplied names match declared
  inputs by runner variable (`write summary` supplies `write_summary`), and
  a supplied name the manifest does not declare is passed through as one
  more `INPUT_` variable, as the runner does; it never throws. A test that
  supplies values builds them with
  `ActionManifest.runnerInputsStrict(manifest, supplied)` instead, a
  `Result` that fails `ActionManifestUndeclaredInputsError` on an
  undeclared name, so a typo fails rather than leaving the input on its
  default; never restate that check over `diff` by hand. **A composite action gets no `INPUT_` environment** from
  the runner, so the builder is for node and docker actions and for a
  composite test that drives the inputs into its steps explicitly.

```ts
import { assert, it } from "@effect/vitest";
import { ActionInput, ActionManifest } from "@effected/github-actions";
import { NodeSyncFileSystem } from "@effected/memfs/node-sync";
import { Effect } from "effect";
import { readInputs } from "../src/schema/inputs.js";

// Read the real action.yml through FileSystem, synchronously; a loud throw is
// the right failure for a missing or broken manifest in a test.
const manifest = Effect.runSync(ActionManifest.read("action.yml").pipe(Effect.provide(NodeSyncFileSystem.layer)));

it.effect("the code's defaults ARE the manifest's defaults", () =>
  Effect.gen(function* () {
    // Change a default in either file alone and these disagree.
    const fromManifest = yield* readInputs.pipe(Effect.provide(ActionInput.layer(ActionManifest.runnerInputs(manifest))));
    const fromCode = yield* readInputs.pipe(Effect.provide(ActionInput.layer({})));
    assert.deepStrictEqual(fromCode, fromManifest);
  }),
);

it.effect("action.yml declares exactly what the code reads", () =>
  Effect.gen(function* () {
    const recording = ActionInput.recording(ActionManifest.runnerInputs(manifest));
    yield* readInputs.pipe(Effect.provide(recording.layer));
    const diff = ActionManifest.diff(manifest, { inputs: yield* recording.names, outputs: ["greeting", "result"] });
    assert.isTrue(diff.inSync, JSON.stringify(diff));
  }),
);
```

`runnerInputs` passes an expression default (`${{ github.token }}`) through
as unevaluated text, since only the runner evaluates it — supply the value
explicitly when the code parses it. An unquoted YAML scalar default
(`default: false`, `default: 3`) decodes to the text the runner publishes
(`"false"`, `"3"`), a bare `default:` to `""`, and `.inf`/`.nan` to those
spellings; `required: "true"` decodes as a boolean. A number spelled
non-canonically (`1.0`, `0x10`) reads as JavaScript prints it, so quote it
to pin its text.
