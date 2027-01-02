# @effected/bun

## 0.4.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.28.1 | 0.28.2 |
| @effected/npm | dependency | updated | 0.42.1 | 0.42.2 |
| @effected/semver | dependency | updated | 0.27.1 | 0.27.2 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.4.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.28.0 | 0.28.1 |
| @effected/npm | dependency | updated | 0.42.0 | 0.42.1 |
| @effected/semver | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.4.0

### Breaking Changes

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.27.0 | 0.28.0 |
| @effected/npm | dependency | updated | 0.41.4 | 0.42.0 |
| @effected/semver | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.3.13

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.41.3 | 0.41.4 |

## 0.3.12

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.41.2 | 0.41.3 |

## 0.3.11

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.41.1 | 0.41.2 |

## 0.3.10

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.41.0 | 0.41.1 |

## 0.3.9

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.40.4 | 0.41.0 |

## 0.3.8

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.40.3 | 0.40.4 |

## 0.3.7

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.40.2 | 0.40.3 |

## 0.3.6

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.40.1 | 0.40.2 |

## 0.3.5

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.40.0 | 0.40.1 |

## 0.3.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.39.0 | 0.40.0 |

## 0.3.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.38.1 | 0.39.0 |

## 0.3.2

### Bug Fixes

- Republished so its `@effected/npm` range floors on the current release, `^0.38.1`. A fresh install of this package beside `@effected/pnpm` now resolves one copy of `@effected/npm` instead of two, which had drawn `effect(duplicatePackage)` warnings. Refs #1653. [#1661][#1661]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1661]: https://github.com/spencerbeggs/effected/pull/1661

## 0.3.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.37.2 | 0.38.0 |

## 0.3.0

### Breaking Changes

#### Span names carry the `effected.bun` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.bun.Module.operation`: `BunLockDocument.parse` is now `effected.bun.BunLockDocument.parse`. The new names are unique across the kit, so a trace shows which package a span came from.

- **Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.bun.`; nothing else in the name changed. [#1569][#1569]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/npm | dependency | updated | 0.36.0 | 0.37.0 |
| @effected/semver | dependency | updated | 0.25.0 | 0.26.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.2.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/npm | dependency | updated | 0.35.1 | 0.36.0 |
| @effected/semver | dependency | updated | 0.24.0 | 0.25.0 |

## 0.1.0

### Features

#### Initial release

- `@effected/bun` is the kit's bun package. It holds `BunLockDocument` and `BunExtension`, the models of bun's lockfile, which moved here from `@effected/lockfiles`.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.34.1 | 0.35.0 |
