# @effected/manifest

## 0.3.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.3.1

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.3.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

## 0.2.0

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.1.0

### Features

#### Initial release

- `@effected/manifest` is the documentation-bundle manifest as a pure Effect schema, written to a platform-neutral `bundle.json`. `effect` is its only peer, so a documentation site decodes the manifest without installing the build toolchain.

- `BundleManifest` (spec 1) and its parts `RegistryRef`, `OpenGraphImage`, `OpenGraphConfig`, `SbomRef` and `ProjectIdentity`

- `decodeBundleManifest` and `encodeBundleManifest`, failing `BundleManifestError` on a manifest that is present but invalid

- `MANIFEST_SPEC`, `BUNDLE_MANIFEST_FILENAME` (`"bundle.json"`), `KNOWN_REGISTRY_TYPES` and `isKnownRegistryType`

- `ManifestSource` and `decodeManifestSource`, the shape of the `bundle.json` an author checks in

```ts
import { decodeBundleManifest, isKnownRegistryType } from "@effected/manifest";
import { Effect } from "effect";

// `parsed` is the file's JSON, already parsed: this package does no IO
const readManifest = (parsed: unknown) =>
  Effect.gen(function* () {
    const manifest = yield* decodeBundleManifest(parsed, "meta/bundle.json");
    for (const registry of manifest.registries ?? []) {
      // an unknown registry type decodes, and renders as a plain link
      yield* Effect.log(registry.name, isKnownRegistryType(registry.type) ? "install" : "link only");
    }
    return manifest;
  });
```

- A reader ignores unknown top-level fields and accepts unknown registry types and SBOM formats, so an older reader still reads a newer bundle. [#1310][#1310]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1310]: https://github.com/spencerbeggs/effected/pull/1310
