# @effected/yaml

YAML 1.2 parsing, editing, formatting and linting as Effect schemas. It peer-depends on `effect` only; its runtime dependencies are `@effected/telemetry` and the dependency-free `@effected/source`, whose `LineIndex` computes every position the package reports (diagnostics, tokens and lint lines, all with `\n`, `\r\n` and a bare `\r` as line breaks — never U+2028/U+2029). The engine breaks at a bare `\r` too: each entry point maps it to `\n` (`src/internal/line-breaks.ts`, offsets unchanged), so positions, lint fixes and parsed values agree; never scan the caller's original text for line structure inside the engine. No IO, no services. Never hand-roll an offset → line/character loop again. `src/internal/` holds a **vendored engine** ported with attribution from the `yaml` package; a format package owns its parser — never add `yaml` as a dependency.

## Knowledge bundle

Durable knowledge about this package lives in `okf/`, not here. Load the concept a task needs:

- Purpose, module layout and cycle firewall, Effect-wrapping policy, AST and value extraction, diagnostics and the error set, input hardening caps, jsonc/yaml parity, multi-document support, Equal/Hash, internal construction, fixture corpus and compliance harness, testing, build → `okf/modules/yaml.md` — Load when: changing the public API, the engine seams or the hardening guards.
- Comment model (which node owns a comment, forward attribution, trailing ownership, the three recorded divergences atop `src/internal/composer/comments.ts`) → `okf/interfaces/yaml-comment-model.md` — Load when: changing where a comment is captured, which node owns it, or how the stringifier puts it back.
- Emitter options (`indentSequences`, the explicit-key spill, `lineWidth` value-path-only folding, `requoteScalars`, `quoteCompat: "yaml-1.1"`) → `okf/interfaces/yaml-stringify-options.md`, `okf/gotchas/yaml-three-stringify-adapters.md`, `okf/limitations/yaml-explicit-key-spill.md` — Load when: changing an emitter option, or adding a call path into `internal/stringifier.ts` (a new adapter that omits `quoteCompat` silently no-ops).
- Token stream and lint system (`YamlToken.ts`, `YamlLint.ts`, `src/internal/lintRule.ts`, `src/internal/rules/`; the lint model declared apart from the functions, `parse-validity` always on, autofix only through `YamlEdit.applyAll`, the built-in catalog and its rulings, `infer` hooks and config inference, the rule harness and its mutants, token tiling) → `okf/interfaces/yaml-lint.md`, `okf/decisions/yaml-lint-pure-half-only.md` — Load when: touching tokens, rules, lint config, autofix, config inference or a rule test.
- Who decides what a YAML text means (the YAML 1.2.2 specification, then yaml-test-suite as a check of the reading, then the `yaml` npm package as a bulk comparison only) → `okf/decisions/yaml-behaviour-authority.md` — Load when: the reader, the suite and another parser disagree, or a suite case would be skipped.
- Format-package conventions and the fidelity guarantee → `okf/conventions/format-package-convention.md`, `okf/decisions/format-naming.md` — Load when: adding or renaming a public entry point.

## Operating instructions

- One namespace per module: `src/index.ts` lists `export * as X` lines only, and each module is also a subpath (`@effected/yaml/Yaml`). Kit source imports the subpath. What the engine or a sibling builds is declared under `src/internal/` (`node.ts`, `edit.ts`, `yamlDiagnostic.ts`, `yamlToken.ts`, `yamlOptions.ts`, `yamlError.ts`, `yamlDocument.ts`, `lintRule.ts`) and re-exported by name from its module; an internal file re-exports nothing and imports no public module.
- Leave these spellings alone: the schema identifiers that differ from the class name (`YamlParseOptions`, `YamlStringifyOptions`, `YamlDirective`, `YamlRange`, `YamlFormattingOptions`, `YamlLintConfig`, `YamlLintDiagnostic`), which `__test__/surface.test.ts` pins whole, every `effected.yaml.*` span name, and the raw types `YamlToken`, `YamlTokenKind` and `Yaml*ErrorCode` in `src/internal/token.ts` and `src/internal/diagnostics.ts`, which are the engine's and not public.
- `noImportCycles` is error-level — the engine returns raw records and never imports public modules, and mutual recursion threads through the dispatch record on state, never a direct import.
- Lint rules are tested through `__test__/rules/harness.ts` (input → expected diagnostics → expected fixed output), never a bespoke suite; a fixture input must parse cleanly unless it declares `expectsParseErrors`.
- The nine byte-pinned fixtures under `__test__/fixtures/explicit-key/` and the `yaml@2.9.0` literals in `__test__/comment-model-oracle.test.ts` are the contract — never regenerate them.
- The yaml-test-suite e2e harness stays at 100% with empty skip maps, and formatting is idempotent on every corpus input; a case that is not is a loss bug to fix, never a list of exceptions to add.
- The bundler's default config carries a narrow `{ messageId: "ae-forgotten-export", pattern: "_base" }` suppression — never widen it.

## Testing and building

Test conventions follow the root context file (`__test__/`, `it.effect`, `assert.*` never `expect`).

```bash
pnpm vitest run packages/yaml            # this package's tests
pnpm build --filter @effected/yaml   # from the repo root
```
