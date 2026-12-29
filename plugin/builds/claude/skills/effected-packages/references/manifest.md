# @effected/manifest

The documentation-bundle manifest as an Effect schema: the platform-neutral `bundle.json` sidecar that `@effected/bundler` writes into each package's `meta/` folder beside its API Extractor model, and the source files an author checks in at a package or workspace root. `effect` is the only peer, with no dependency, no `node:` import and no IO, so a docs site (an RSPress or VitePress build, a bundle reader) decodes the manifest without installing the build toolchain. `@effected/bundler` depends on it and re-exports its values, all but the two `decodeResult`, from its root as the same values, under names that say which module they come from (`decodeBundleManifest`, `MANIFEST_SPEC`).

## Import

```ts
import { BundleManifest, ManifestSource } from "@effected/manifest";
```

The root is two namespaces, and each is also a subpath. Rolldown drops the members you do not use when you import from the package root. Under esbuild, import the module subpath (`@effected/manifest/BundleManifest`) to get the same.

## Core API

- **`BundleManifest.BundleManifest`**: the spec-1 manifest as a `Schema.Struct`. `spec: 1` is the only required field; `name`, `tagline`, `description`, `project` (`ProjectIdentity`), `openGraph` (`OpenGraphConfig` of `OpenGraphImage`s), `sbom` (`SbomRef`) and `registries` (`RegistryRef[]`) enrich. Those parts are schemas of the same namespace.
- **`BundleManifest.decode(input, path?)`**: the reader's boundary over an already-parsed value. Fails `BundleManifest.BundleManifestError`, which carries `path` only when one was given. Parse the file yourself: the package does no IO. `BundleManifest.decodeResult` answers the same as a `Result`.
- **`BundleManifest.encode(manifest)`**: the writer's boundary. Encoding through the schema means a written file is one the decoder accepts.
- **`BundleManifest.FILENAME`** (`"bundle.json"`) and **`BundleManifest.SPEC`** (`1`).
- **`BundleManifest.KNOWN_REGISTRY_TYPES`** (`npm`, `jsr`) and **`BundleManifest.isKnownRegistryType(type)`**: branch on this. An unknown registry type is not an error; render it as a plain link.
- **`ManifestSource.ManifestSource`**, with **`ManifestSource.decode`** and **`ManifestSource.decodeResult`**: the authoring shape, the manifest minus `spec` and `project`, which the writer supplies when it flattens the tiers. Only writers decode it.

## Rules

- A reader tolerates a newer writer: unknown top-level fields are ignored on decode, and `registries[].type` and `sbom.format` are plain strings.
- An Open Graph image has exactly one of `path` or `url`; the schema rejects both or neither.
- A missing manifest is the normal case, never `BundleManifestError`. Treat absence as `Option.none()`.
- Fields grow additively under `spec: 1`; a removed or retyped field would be a spec bump.
- The file is `bundle.json`. There is no `tsdoctor.json` alias, and the bundler deletes a leftover file of that name rather than writing one.

## Usage

```ts
import * as BundleManifest from "@effected/manifest/BundleManifest";
import { Effect } from "effect";

const registriesOf = (parsed: unknown) =>
  Effect.gen(function* () {
    const manifest = yield* BundleManifest.decode(parsed, "meta/bundle.json");
    return (manifest.registries ?? []).map((registry) => ({
      name: registry.name,
      url: registry.url,
      installable: BundleManifest.isKnownRegistryType(registry.type),
    }));
  });
```
