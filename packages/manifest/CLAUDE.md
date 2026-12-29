# @effected/manifest

The `bundle.json` bundle manifest as a pure schema, in two modules. `BundleManifest` holds the spec-1 schema and its parts (`RegistryRef`, `OpenGraphImage`, `OpenGraphConfig`, `SbomRef`, `ProjectIdentity`), `decode` / `decodeResult` / `encode`, `BundleManifestError`, `SPEC`, `FILENAME` and the registry-family helpers. `ManifestSource` holds the authoring-file shape a writer decodes, with `decode` / `decodeResult`. `src/index.ts` is only `export * as` lines. `@effected/bundler` writes the file; doc-site readers such as `@tsdoctor/bundle` decode it.

`effect` is the only peer, there is no dependency of any kind, no `node:` import, no IO and no service, `"sideEffects": false`. Never add one: the point of the package is that a reader running inside an RSPress or VitePress build can take it without installing the build toolchain. `__test__/surface.test.ts` pins each module's export list; `__test__/entrypoints.test.ts` pins the index, the import set and the manifest; `__test__/integration/built-package.int.test.ts` reads the built package.

**Design doc:** `@./okf/modules/manifest.md`. Load when: changing a field, the decode tolerance rules, or the spec version. The package split itself: `@./okf/decisions/manifest-package.md`.

## Rules that are load-bearing

- **`bundle.json` is a wire format with readers outside this repository.** Fields grow additively; an additive field is a minor spec revision and keeps `spec: 1`. Removing or retyping a field is a spec bump and a breaking release of this package.
- **Readers must tolerate a newer writer.** Unknown top-level fields are ignored on decode, and `registries[].type` and `sbom.format` stay plain strings, never literal unions: an unknown value degrades to link-only rendering, it does not reject the manifest. `BundleManifest.isKnownRegistryType` is how a reader branches.
- **An Open Graph image has exactly one of `path` or `url`** — the schema's filter, not a reader convention.
- **Absence is never `BundleManifestError`.** A missing sidecar is the normal case; the error is for a present file that fails to parse or decode. Its `path` key is set only when a path was given, never as explicit `undefined`.
- **`@effected/bundler` re-exports the values it has always carried from its root, as the same values,** under names that carry the module (`decodeBundleManifest`, `MANIFEST_SPEC`). It gains no name when this package does: it does not carry `decodeResult`. `packages/bundler/__test__/meta/manifest-reexport.test.ts` pins the identity and the name table; a new export here is a new entry in that test's `OMITTED` list, not a new re-export line.

```bash
pnpm exec vitest run --project @effected/manifest --coverage.enabled=false
pnpm build --filter @effected/manifest
```
