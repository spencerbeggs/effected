---
id: "0059"
title: "manifest: BundleManifest and ManifestSource are module namespaces, and the flat decode, constant and part exports are gone"
kind: breaking
shows: typed
applies:
  "@effected/manifest": ">=0.4.0"
detect: ["(import|export)[^;]*[{,][[:space:]]*(type[[:space:]]+)?(decodeBundleManifest|encodeBundleManifest|decodeManifestSource|BUNDLE_MANIFEST_FILENAME|MANIFEST_SPEC|BundleManifestError|KNOWN_REGISTRY_TYPES|KnownRegistryType|isKnownRegistryType|OpenGraphConfig|OpenGraphImage|ProjectIdentity|RegistryRef|SbomRef)[^A-Za-z0-9_][^;]*from[[:space:]]+[\"']@effected/manifest[\"']", "^[[:space:]]*(type[[:space:]]+)?(decodeBundleManifest|encodeBundleManifest|decodeManifestSource|BUNDLE_MANIFEST_FILENAME|MANIFEST_SPEC)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?[[:space:]]*(,|\\}[[:space:]]*from[[:space:]]+[\"']@effected/manifest[\"'].*)?$"]
exclude: ["*.md"]
---

- `@effected/manifest` now exports two namespaces, `BundleManifest` and `ManifestSource`, in place of a flat list. Each namespace is also a subpath: `import * as BundleManifest from "@effected/manifest/BundleManifest"`. Check the names against the installed `.d.ts`.
- `BundleManifest` and `ManifestSource` are still names you can import from the root, but each is now a namespace. The schema is `BundleManifest.BundleManifest` and the authoring schema is `ManifestSource.ManifestSource`, and so are their types: write `BundleManifest.BundleManifest` where `BundleManifest` was a type, and `ManifestSource.ManifestSource` likewise. The compiler reports each such use; no search pattern finds them.
- An import of a part type on its own line of a multi-line import is not found by the search either, nor is one of `BundleManifestError`, `KNOWN_REGISTRY_TYPES`, `KnownRegistryType` or `isKnownRegistryType`. Let the typecheck report it.
- The error class keeps its name and its `_tag`, so a `catchTag` string is unchanged. It is reached as `BundleManifest.BundleManifestError`, and both decoders raise it.
- The names `@effected/bundler` exports are unchanged. Change only imports from `@effected/manifest`.
- Both modules also have `decodeResult`, the `Result` form of `decode`.
- Under esbuild, import the module subpath to drop the members you do not use. Rolldown drops them from a root import too.
- Rename:

| Was | Is |
| --- | --- |
| `BundleManifest` | `BundleManifest.BundleManifest` |
| `BundleManifestError` | `BundleManifest.BundleManifestError` |
| `decodeBundleManifest` | `BundleManifest.decode` |
| `encodeBundleManifest` | `BundleManifest.encode` |
| `BUNDLE_MANIFEST_FILENAME` | `BundleManifest.FILENAME` |
| `MANIFEST_SPEC` | `BundleManifest.SPEC` |
| `KNOWN_REGISTRY_TYPES` | `BundleManifest.knownRegistryTypes` |
| `KnownRegistryType` | `BundleManifest.KnownRegistryType` |
| `isKnownRegistryType` | `BundleManifest.isKnownRegistryType` |
| `OpenGraphConfig` | `BundleManifest.OpenGraphConfig` |
| `OpenGraphImage` | `BundleManifest.OpenGraphImage` |
| `ProjectIdentity` | `BundleManifest.ProjectIdentity` |
| `RegistryRef` | `BundleManifest.RegistryRef` |
| `SbomRef` | `BundleManifest.SbomRef` |
| `ManifestSource` | `ManifestSource.ManifestSource` |
| `decodeManifestSource` | `ManifestSource.decode` |
