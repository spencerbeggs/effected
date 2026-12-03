# @effected/bun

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
