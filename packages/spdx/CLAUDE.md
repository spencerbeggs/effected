# @effected/spdx

SPDX license identifiers, exceptions and license expressions as Effect Schema classes.

The one dependency is `@effected/telemetry` (which itself depends only on `effect`), peer-depends on `effect` only, no IO, `"sideEffects": false`. Never add a filesystem, network or clock dependency here; a consumer that does IO owns that.

**Design doc:** `@./okf/modules/spdx.md` — load when changing the public surface, the parser grammar, or regenerating the vendored datasets.

## Public surface

The package has [the module shape](../../okf/conventions/module-shape.md): one file per module, `export * as` lines in `src/index.ts`, a subpath per module. Outside the index, modules import explicitly — no barrels.

- `src/License.ts` — the class `License.License` (`Schema.Class`), with `catalog`, `parse` (Effect), `parseResult` (Result), `make(id, { deprecated })` and the predicates `isKnownId`, `isDeprecatedId`, `isLicenseRef`; the derived catalog-metadata getters `referenceUrl` / `name` / `osiApproved` / `fsfLibre` stay on the instance. It declares the single typed `InvalidSpdxExpressionError`, which all three modules raise and which is reached only as `License.InvalidSpdxExpressionError`.
- `src/LicenseException.ts` — the class `LicenseException.LicenseException`, with its own `catalog`, `parse`, `parseResult`, `make`, `isKnownId`, `isDeprecatedId`.
- `src/SpdxExpression.ts` — the recursive tagged-union AST (the type and the union schema are both `SpdxExpression.SpdxExpression`), the node classes `LicenseNode` / `LicenseRefNode` / `WithExceptionNode` / `AndNode` / `OrNode`, `parse`, `parseResult`, `FromString`, the sync predicate `isValid`, and the expression-reading pair `primaryLicense` / `licensesOf`.

`Schema.Class` reserves `License.License.make`, which builds from fields without validating; `License.make` builds from parts without validating; only `parse` / `parseResult` validate.

The parser is hardened and depth-capped: malformed or unknown input fails through `InvalidSpdxExpressionError`, never as a defect.

The class identifiers and node tags (`"License"`, `"LicenseException"`, `"LicenseRef"`, `"WithException"`, `"And"`, `"Or"`) and the `effected.spdx.*.parse` span names are spellings to leave alone; `__test__/surface.test.ts` asserts the identifiers.

## Conventions and gotchas

- **`WITH` binds to a simple *expression*, and a reference is one.** Per the SPDX ABNF, `LicenseRef-Foo WITH Bison-exception-2.2` is grammatical, so `WithExceptionNode.license` is a **union** of `LicenseNode` and `LicenseRefNode` — never narrow it back. The parser materializes all three simple-license forms into one internal leaf and applies **one** shared `WITH <known exception>` check; never re-branch that tail, which is how the reference forms drifted from the id form. The exception must still be cataloged, and only a cataloged id may carry `+` (`LicenseRef-Foo+` is rejected).
- **The metadata getters are derived, never stored.** `referenceUrl` / `name` / `osiApproved` / `fsfLibre` read `src/internal/licenseMeta.ts`; `name` and `referenceUrl` are `Option` (none for a `LicenseRef-*`), the two flags are plain booleans. `referenceUrl` is **templated** from the id rather than vendored, because every upstream entry's URL is exactly `https://spdx.org/licenses/<id>.html` — the generator asserts that template against upstream for every id, so it is a checked invariant, not an assumption. Entries are `[id, name, flags]` tuples with bit flags, not objects: three repeated keys across 734 ids would cost consumers ~20 KB for no information. Never "tidy" them into objects.
- **`primaryLicense` returns `Option.none()` for `AND`, and that is the whole point.** Simple, `WITH` and `OR` (leftmost) all have a defensible single answer; a conjunction does not, and picking a term would silently drop one that legally applies. A caller that lands on none uses `licensesOf` — the ordered, de-duplicated array — instead. Never "improve" `AND` into a first-term guess.
- **`parse` / `parseResult` validate, `make` does not.** The sync `Result` form is the primitive; the `Effect` twin derives from it — kit convention, `@./okf/conventions/sync-primitive-policy.md` and `@./okf/decisions/sync-form-named-result.md`.
- **Vendored datasets are real TypeScript under `src/internal/`** — 708 active + 26 deprecated license ids and 66 exceptions, committed as data literals (`licenseIds.ts`, `exceptions.ts`, `licenseMeta.ts`). Deprecated ids are valid-but-flagged, never rejected.
- **The datasets are devDep-only vendoring.** `spdx-license-ids`, `spdx-exceptions`, `spdx-expression-parse` and `oxc-parser` are **devDependencies only** — never import them from `src/**` at runtime. `lib/scripts/generate-data.ts` regenerates the literals by rewriting their byte-spans via `oxc-parser`; re-run it and diff when the upstream data bumps (it is idempotent).
- **The metadata generator reads a committed file, so refreshing it is an obligation.** `licenseMeta.ts` is generated from `lib/data/spdx-licenses.json` — SPDX's own published catalog at v3.29.0 (CC0-1.0), committed rather than submoduled because the upstream repo is 1.86 GB and this is the one 332 KB file we read from it. When the `spdx-license-ids` devDependency bumps, refresh that file from the SPDX release covering it **in the same commit** and re-run the generator; it fails loudly with that instruction when the catalog cannot cover an installed id.
- **Differential oracle test.** `__test__/oracle.int.test.ts` checks the engine against `spdx-expression-parse` and must agree on 708/708 ids. If the engine disagrees with the oracle, **fix the engine** — never pin the oracle back or exclude the case. **An oracle bump is a grammar review, not a version bump:** probe the new oracle's answers for the forms around the change and let the corpus record each accept and reject. A test-only ambient shim `types/spdx-expression-parse.d.ts` types the oracle dependency.
- `package.json` stays `"private": true`. The bundler emits the publishable manifest.

## Test and build

```bash
pnpm vitest run packages/spdx          # this package's tests
pnpm build --filter @effected/spdx   # from the repo root
```

Tests live in `__test__/` (`oracle.int.test.ts` is integration), use `@effect/vitest`, and assert with `assert.*` — **never `expect`**.
