---
name: effected-tool
description: >-
  Use when building a package with `effected package build` or its effected.toml, reading dist/prod/issues.json,
  fixing TSDoc or an ae-*/tsdoc-* API Extractor diagnostic, or publishing JSON Schema documents with
  `effected schema` and schemastore.config.ts.
---

# The effected tool

`@effected/plugin` installs the `effected` command and the `effected-mcp` server. This skill covers three jobs a
package author does with them:

- Build a library with `effected package build`.
- Document its public surface so the API Extractor pass is clean.
- Publish JSON Schema documents with `effected schema`.

A GitHub Action builds with `effected action build`, which the `actions` skill covers.

The installed declarations decide every shape. Read `@effected/bundler`'s `index.d.ts` for a build key and
`@effected/schemastore`'s for a config field. These pages restate them.

## Rules for every task

- **Build through the package's turbo `build` task:** `pnpm build --filter <pkg>`. It runs the typecheck first and
  caches the result. A direct `effected package build` and the `package_build` MCP tool skip the typecheck.
- **Read `dist/prod/issues.json`'s `buildOk` before any bucket.** A crashed build leaves every bucket empty, the
  same as a clean one. Read `ciFatal` next, then the warnings.
- **Check that a build ran before you trust its output.** A turbo cache hit replays a clean log and restores the old
  `issues.json`. Its `generatedAt` must postdate your last source edit.
- **Know which build you ran.** With `CI` or a provider marker such as `GITHUB_ACTIONS` set, an
  `ae-forgotten-export` or an `inferred-any-export` fails the build and no API model is written. Locally each is a
  warning marked `ciFatal: true`. Treat that warning as the CI failure.
- **Write only the `effected.toml` keys you change.** The document decodes strictly, so a misspelled key fails
  `EffectedConfigError` with its dotted path.
- **Fix a diagnostic at its cause and rebuild to prove it.** An `ae-*` or `tsdoc-*` code is fixed in a doc comment
  or the export surface. Leave a new `suppressWarnings` rule to a human. The default `_base` rule is the one
  suppression an agent keeps, and a list you write replaces it.
- **Give every export one release tag and a one-line summary.** Use `@public` for consumer API and every type a
  `@public` signature names. Use `@internal` for a test seam. `@beta` and `@alpha` are a human's call.
- **`{@link}` resolves only to a name the entry point exports.** Everything else is a backtick span.
  `issues.json`'s `line` indexes the generated `.d.ts`, so find a TSDoc defect by its text.
- **Run `schema:check` in CI and read its exit code.** `0` is clean, `1` is drift or a stale document, `2` is a
  config problem or a schema that cannot become a document, `3` is a file or an engine that failed the run, and `64`
  is a usage error. Answer a `drift` row that says `needs a version bump` by bumping the version in
  the config, never with `--force`.
- **An agent uses the MCP tools when the session has them:** `package_build`, `schema_check`, `schema_build` and
  `schema_validate`. A failed build or a drift arrives as a verdict, not as a tool error.

The `tsdoc-fixer` agent runs the whole build-and-fix loop for one package.

## Pages

Read the topic page first. It sends you to a deeper page when the task needs one.

### Building a package

| Page | Load when |
| :-- | :-- |
| [building-a-package.md](references/building-a-package.md) | Building a library package, choosing its build keys, or reading what the build left in `dist/prod` |
| [effected-toml.md](references/building-a-package/effected-toml.md) | Writing or reviewing an `effected.toml`, or reading an `EffectedConfigError` or `ConfigValidationError` |
| [targets-and-groups.md](references/building-a-package/targets-and-groups.md) | Publishing to more than one registry or under more than one name, or reading `targets.json` |
| [outputs.md](references/building-a-package/outputs.md) | Shipping assets, adding a rolldown plugin, a standalone file, a framework runtime, a single-executable binary, or renaming the emitted package |
| [workspace-wiring.md](references/building-a-package/workspace-wiring.md) | Setting up a workspace on the kit, a test that reads `dist`, or a plain-Node consumer that cannot load a workspace sibling |
| [reading-issues.md](references/building-a-package/reading-issues.md) | Deciding whether a build passed, or before fixing anything it reported |

### TSDoc and API Extractor

| Page | Load when |
| :-- | :-- |
| [tsdoc.md](references/tsdoc.md) | Writing or fixing TSDoc, or any `ae-*` or `tsdoc-*` code in `issues.json`: the fix-it map |
| [release-tags.md](references/tsdoc/release-tags.md) | Choosing a release tag, or clearing `ae-missing-release-tag` |
| [diagnostics.md](references/tsdoc/diagnostics.md) | An `ae-*` or `tsdoc-*` entry the fix-it map does not settle, including a `typeof local` forgotten export |
| [supported-tags.md](references/tsdoc/supported-tags.md) | Reaching for a tag, or reading `tsdoc-undefined-tag` |
| [custom-tags-and-suppression.md](references/tsdoc/custom-tags-and-suppression.md) | Registering a project tag, reviewing a suppression, or a package that overrides the default list |
| [doc-quality.md](references/tsdoc/doc-quality.md) | Documenting a `@public` export beyond what the build demands: `@remarks`, `@example`, barrels |
| [api-extractor-bases.md](references/api-extractor-bases.md) | An `ae-forgotten-export` on an `X_base` of a `Schema.Class`, `TaggedError` or `Context.Service`, an `ae-unresolved-link`, or a second entry point |
| [class-factory-bases.md](references/api-extractor-bases/class-factory-bases.md) | A forgotten export that is not `X_base`, a challenged suppression, or a `@public X_base` const |
| [link-resolution.md](references/api-extractor-bases/link-resolution.md) | `ae-unresolved-link`, a `tsdoc-*` code, an overloaded export, or a `{@link}` to a field, an inherited member or another package |
| [entry-points.md](references/api-extractor-bases/entry-points.md) | Adding a subpath export, a subpath forgotten export the root already exports, or `Cannot merge zero API models` |
| [reading-the-gate.md](references/api-extractor-bases/reading-the-gate.md) | Deciding whether a package build passed, a flaky-looking build, or before you report a gate result |

### SchemaStore schemas

| Page | Load when |
| :-- | :-- |
| [schemastore.md](references/schemastore.md) | Publishing JSON Schema from Effect Schemas: `schemastore.config.ts`, drift rules, `drift` or `held` rows, version labels, editor annotations, the CI gate |
| [config.md](references/schemastore/config.md) | Writing or debugging a `schemastore.config.ts`, a `HostedSchema`, or a catalog entry that looks wrong |
| [drift-and-versioning.md](references/schemastore/drift-and-versioning.md) | A run reports `drift` or `held`, choosing a label, or deciding whether to bump |
| [document-authoring.md](references/schemastore/document-authoring.md) | Annotating a schema for an editor, an `UndeclaredAnnotationKeyError`, or whether an edit costs a version |
| [ci-gate.md](references/schemastore/ci-gate.md) | Wiring `schema:check` into a workflow, parsing its output, the `schema_*` tools, or a version-mismatch failure |
| [multi-config.md](references/schemastore/multi-config.md) | A monorepo with more than one config, or configs that share an `outputDir` |
| [migrating-a-generator-script.md](references/schemastore/migrating-a-generator-script.md) | A repository that still owns a hand-rolled `generate-schema.ts` or calls the retired `schemastore` bin |
