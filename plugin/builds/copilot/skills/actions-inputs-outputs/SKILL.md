---
name: actions-inputs-outputs
description: "Use when reading a GitHub Action's inputs through ActionInput, writing outputs through ActionOutputs, or designing a machine-readable, schema-backed output contract for a workflow or LLM consumer. Also use when: action input, action output, INPUT_ mangling, action.yml sync, ActionManifest, runner-shaped inputs, ConfigError, dry-run silently defaulted, runner file delimiter, setJson, output contract, JSON Schema drift test, ActionInputs service, ActionInputError, schemastore, SchemaPipeline, published output schema, versioned schema"
---

# Actions inputs & outputs

The runner-file I/O surface of `@effected/github-actions`: reading what a workflow author configured, and publishing what the action produced. Both modules fail through structured errors, and neither ever spells a runner variable name — that mangling lives in exactly one function per direction.

Load the owning skill before you cross into its territory: `actions-runtime` for everything else the runtime provides (`ActionState`, `Secret`, `GitHubToken`, the default layer composition), `actions-state-and-secrets` for `Redacted`/masking and cross-phase state, `actions-reporting` for the job summary and log annotations beyond `setFailed`/`setSecret`, and `testing-actions` before you write a test double. General Effect v4 `Config`/`Schema` rules live in `effect-v4-schema` and `effect-v4-idioms`; this skill carries only the Actions-specific instance of those rules.

## What you have

| Construct | Import | Reach for it when |
| --- | --- | --- |
| `ActionInput.string` / `.boolean` / `.integer` / `.redacted` | `import { ActionInput } from "@effected/github-actions"` | reading a single-value input with the runner's own parsing rules |
| `ActionInput.lines` / `.list` / `.pairs` | same | reading a multi-value or key/value input without hand-rolling a splitter |
| `ActionInput.schema(name, schema)` | same | an input carries genuinely nested structure and is worth decoding as JSON |
| `ActionOutputs.set` / `.exportVariable` / `.addPath` | `import { ActionOutputs } from "@effected/github-actions"` | publishing a plain output, an env var for later steps, or a PATH prefix |
| `ActionOutputs.setJson` | same | publishing a structured output through a `Schema` codec |
| `ActionOutputs.summary` | same | appending to the job summary (full sink detail in `actions-reporting`) |
| `ActionOutputs.setFailed` / `.setSecret` | same | rendering `::error::`/`::add-mask::` directly, outside the normal failure path |

## Standards

- **Read every input through `ActionInput`'s accessors — never a bare `Config.String`/`Config.Boolean` spelled by hand.** The accessors own the `INPUT_` name mangling (uppercase, spaces to underscores, dashes survive) and carry the parsing and typed `ConfigError`s a bare read cannot. `ActionRuntime.layer` installs a provider that also resolves a bare flat name through the same derivation, but a program that reads inputs directly still owns none of the parsing — write `ActionInput.boolean("dry-run")`, not `INPUT_DRY-RUN` spelled anywhere.
- **Prove a present-but-malformed input fails through `withDefault`.** `Config.withDefault`/`Config.option` classify a *missing* key as absent, but a present, unparseable value still fails — `Config` tracks input evidence itself, not the issue (`InvalidValue` carries no `actual` field to build a stale "missing" classification from; its constructor is `(annotations?, input?, options?)`). A present-but-malformed value fails even under a default: keep the regression test (`config.pipe(Config.withDefault(x))` fails, not falls back, on malformed input). Before you put a default on an input, load [input-validation.md](references/input-validation.md).
- **Design a state or output field's encoded form as plain JSON before deciding how to test it.** A `setJson` payload, a runner-file write, and cross-phase state all round-trip through `JSON.stringify`/`parse`; a value whose encoded form isn't a JSON primitive fails one step later than the mistake.
- **Build a `CheckRunOutput`/`ActionOutputs` object with a conditional spread when a field is `optionalKey`.** The key may be omitted; the value must never be an explicit `undefined` passed to it.
- **Publish a `setJson` contract from a schema the projection also produces from — never duplicate the shape.** Before you emit a `setJson` output a downstream job, bot or model will parse, load [output-contracts.md](references/output-contracts.md).
- **An empty string reads as absent, everywhere in this surface.** The runner sets an unsupplied optional input to `""`; treat that the same as a missing key, not a supplied empty value.

## Footguns

- A bare `Config.String("dry-run")` can typecheck, compile clean, and pass a test suite whose injected `ConfigProvider` is keyed by the plain name — and still read nothing against the real runner, silently falling back to a default. Before you read an input with a bare `Config` call or key a test provider by hand, load [input-validation.md](references/input-validation.md).
- GitHub uppercases and replaces spaces with underscores in a runner variable name, but dashes survive — a hand-written test key with underscores where dashes belong reads nothing and passes for the wrong reason. Before you write a runner-variable name into a test, load [input-validation.md](references/input-validation.md).
- `ActionEnvironment` snapshots `process.env` once at layer construction, so a value exported mid-run through `exportVariable` is never observed by the same process's own reader — that's GitHub's model, not a bug. Assert against the written `GITHUB_ENV` file, not a same-process readback.
- A runner-file block write uses a derived delimiter, never a fixed or random one — a value containing an un-derived delimiter would terminate its own block early and corrupt every entry written after it in the same file.

## Additional resources

- [references/input-validation.md](references/input-validation.md) — the `Config.withDefault` trap in full, the `inputVariable` mangling rule with its dash/underscore trap, the two config providers (`layerDefault` vs the record-backed `layer()`), the three-way sync discipline between `action.yml`, an input names tuple and the decoded shape, and `ActionManifest` (`diff` for the name check, `runnerInputs` for the runner-shaped test environment) so none of it is hand-rolled. Load when: designing or reviewing an inputs module, or chasing why a malformed input silently defaulted.
- [references/output-contracts.md](references/output-contracts.md) — `ActionOutputs`' full member table, the runner-file delimiter and name-validation rules, and the pattern for a `setJson` payload consumed outside the action: schema as encoder, pure projections, where the document's title and description go on a `Schema.Class`, publication through a `HostedSchema` identity and `lib/scripts/schemastore.config.ts` with the `schemastore` command (a schema under the default `"semantic"` drift rules refuses a contract change at its current label), versioned publication, which custom annotation keys survive, and `schema:check` as the drift gate. Load when: authoring or reviewing `ActionOutputs` usage, or a `setJson` output meant for a downstream job, a bot, or an LLM reader.
- [references/json-contracts.md](references/json-contracts.md) — when a JSON-shaped input earns a published, `@effected/schemastore`-generated JSON Schema versus staying an internal `ActionInput.schema` decode. Load when: an input is genuinely nested structure rather than a flat or line-list value, and workflow authors would benefit from editor completion on it.
