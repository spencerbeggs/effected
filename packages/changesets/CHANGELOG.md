# @effected/changesets

## 0.27.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.28.1 | 0.28.2 |
| @effected/markdown | dependency | updated | 0.46.1 | 0.46.2 |
| @effected/npm | dependency | updated | 0.42.1 | 0.42.2 |
| @effected/pnpm | dependency | updated | 0.11.1 | 0.11.2 |
| @effected/semver | dependency | updated | 0.27.1 | 0.27.2 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |
| @effected/workspaces | dependency | updated | 0.54.1 | 0.54.2 |
| @effected/yaml | dependency | updated | 0.36.1 | 0.36.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.27.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.28.0 | 0.28.1 |
| @effected/markdown | dependency | updated | 0.46.0 | 0.46.1 |
| @effected/markdown-lint | dependency | updated | 0.6.0 | 0.6.1 |
| @effected/npm | dependency | updated | 0.42.0 | 0.42.1 |
| @effected/pnpm | dependency | updated | 0.11.0 | 0.11.1 |
| @effected/semver | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |
| @effected/workspaces | dependency | updated | 0.54.0 | 0.54.1 |
| @effected/yaml | dependency | updated | 0.36.0 | 0.36.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.27.0

### Breaking Changes

- `ReleaseContext` has a new required field, `manager`, holding `"changesets"` or `"pnpm"`. Code that constructs a `ReleaseContext` itself must now supply it. Code that only reads a context is unaffected.

- **Migration:** pass `manager` with the value `ReleaseManager.detect` answers for the context's `root`.

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Features

- A release context now says which tool's rules its plan follows, so you no longer need to detect the release manager a second time [#1833][#1833]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.27.2 | 0.28.0 |
| @effected/markdown | dependency | updated | 0.45.0 | 0.46.0 |
| @effected/markdown-lint | dependency | updated | 0.5.9 | 0.6.0 |
| @effected/npm | dependency | updated | 0.41.4 | 0.42.0 |
| @effected/pnpm | dependency | updated | 0.10.0 | 0.11.0 |
| @effected/semver | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/workspaces | dependency | updated | 0.53.9 | 0.54.0 |
| @effected/yaml | dependency | updated | 0.35.0 | 0.36.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1833]: https://github.com/spencerbeggs/effected/pull/1833

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.26.0

### Breaking Changes

- `VersioningError.reason` has two new values: `epicCycle`, for epics that lead each other in a circle (with the new field `cycle`), and `prereleaseOverflow`, for a lane whose prerelease number cannot go higher (with the new field `lane`). A `switch` that covers every reason must handle them, and `VersioningErrorCode` has their two codes

### Bug Fixes

- `ReleasePlan` plans a pnpm workspace as pnpm 12.30.1 does. Epics inside epics settle whatever order they are declared in, a fixed group is recomputed together with the groups it is connected to, and prerelease numbers above 2^53 stay exact
- A private package listed in `publishedPrivatePackages` is looked up in the registry like a public one, so its first release is planned as a first release [#1810][#1810]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/markdown | dependency | updated | 0.44.0 | 0.45.0 |
| @effected/markdown-lint | dependency | updated | 0.5.8 | 0.5.9 |
| @effected/npm | dependency | updated | 0.41.3 | 0.41.4 |
| @effected/pnpm | dependency | updated | 0.9.3 | 0.10.0 |
| @effected/workspaces | dependency | updated | 0.53.8 | 0.53.9 |
| @effected/yaml | dependency | updated | 0.34.2 | 0.35.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1810]: https://github.com/spencerbeggs/effected/pull/1810

## 0.25.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.41.2 | 0.41.3 |
| @effected/pnpm | dependency | updated | 0.9.2 | 0.9.3 |
| @effected/workspaces | dependency | updated | 0.53.7 | 0.53.8 |

## 0.25.0

### Breaking Changes

- Requires `@effected/markdown` 0.44.0 (`peerDependencies`: `^0.44.0`), a breaking release from 0.43.0. A consumer still on 0.43.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/markdown` to 0.44.0 in the same install as this release. [#1787][#1787]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.27.1 | 0.27.2 |
| @effected/markdown | dependency | updated | 0.43.0 | 0.44.0 |
| @effected/markdown-lint | dependency | updated | 0.5.7 | 0.5.8 |
| @effected/npm | dependency | updated | 0.41.1 | 0.41.2 |
| @effected/pnpm | dependency | updated | 0.9.1 | 0.9.2 |
| @effected/workspaces | dependency | updated | 0.53.6 | 0.53.7 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1787]: https://github.com/spencerbeggs/effected/pull/1787

## 0.24.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/workspaces | dependency | updated | 0.53.5 | 0.53.6 |

## 0.24.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.41.0 | 0.41.1 |
| @effected/pnpm | dependency | updated | 0.9.0 | 0.9.1 |
| @effected/workspaces | dependency | updated | 0.53.4 | 0.53.5 |

## 0.24.0

### Breaking Changes

- Requires `@effected/npm` 0.41.0 (`peerDependencies`: `^0.41.0`), a breaking release from 0.40.4. A consumer still on 0.40.4 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/npm` to 0.41.0 in the same install as this release. [#1761][#1761]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.40.4 | 0.41.0 |
| @effected/pnpm | dependency | updated | 0.8.1 | 0.9.0 |
| @effected/workspaces | dependency | updated | 0.53.3 | 0.53.4 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1761]: https://github.com/spencerbeggs/effected/pull/1761

## 0.23.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/npm | dependency | updated | 0.40.3 | 0.40.4 |
| @effected/pnpm | dependency | updated | 0.8.0 | 0.8.1 |
| @effected/workspaces | dependency | updated | 0.53.2 | 0.53.3 |

## 0.23.0

### Breaking Changes

- Requires `@effected/markdown` 0.43.0 (`peerDependencies`: `^0.43.0`), a breaking release from 0.42.0. A consumer still on 0.42.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/markdown` to 0.43.0 in the same install as this release. [#1750][#1750]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/markdown | dependency | updated | 0.42.0 | 0.43.0 |
| @effected/markdown-lint | dependency | updated | 0.5.6 | 0.5.7 |
| @effected/npm | dependency | updated | 0.40.2 | 0.40.3 |
| @effected/pnpm | dependency | updated | 0.7.2 | 0.8.0 |
| @effected/workspaces | dependency | updated | 0.53.1 | 0.53.2 |
| @effected/yaml | dependency | updated | 0.34.1 | 0.34.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1750]: https://github.com/spencerbeggs/effected/pull/1750

## 0.22.0

### Breaking Changes

- Requires `@effected/markdown` 0.42.0 (`peerDependencies`: `^0.42.0`), a breaking release from 0.41.0. A consumer still on 0.41.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/markdown` to 0.42.0 in the same install as this release. [#1744][#1744]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/markdown | dependency | updated | 0.41.0 | 0.42.0 |
| @effected/markdown-lint | dependency | updated | 0.5.5 | 0.5.6 |
| @effected/workspaces | dependency | updated | 0.53.0 | 0.53.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1744]: https://github.com/spencerbeggs/effected/pull/1744

## 0.21.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/workspaces | dependency | updated | 0.52.6 | 0.53.0 |

## 0.21.0

### Breaking Changes

- Requires `@effected/markdown` 0.41.0 (`peerDependencies`: `^0.41.0`), a breaking release from 0.40.0. A consumer still on 0.40.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/markdown` to 0.41.0 in the same install as this release. [#1727][#1727]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.26.1 | 0.27.0 |
| @effected/markdown | dependency | updated | 0.40.0 | 0.41.0 |
| @effected/markdown-lint | dependency | updated | 0.5.4 | 0.5.5 |
| @effected/npm | dependency | updated | 0.40.1 | 0.40.2 |
| @effected/pnpm | dependency | updated | 0.7.1 | 0.7.2 |
| @effected/workspaces | dependency | updated | 0.52.5 | 0.52.6 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1727]: https://github.com/spencerbeggs/effected/pull/1727

## 0.20.0

### Breaking Changes

- Requires `@effected/markdown` 0.40.0 (`peerDependencies`: `^0.40.0`), a breaking release from 0.39.1. A consumer still on 0.39.1 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/markdown` to 0.40.0 in the same install as this release. [#1716][#1716]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/markdown | dependency | updated | 0.39.1 | 0.40.0 |
| @effected/markdown-lint | dependency | updated | 0.5.3 | 0.5.4 |
| @effected/npm | dependency | updated | 0.40.0 | 0.40.1 |
| @effected/pnpm | dependency | updated | 0.7.0 | 0.7.1 |
| @effected/workspaces | dependency | updated | 0.52.4 | 0.52.5 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1716]: https://github.com/spencerbeggs/effected/pull/1716

## 0.19.0

### Breaking Changes

- Requires `@effected/npm` 0.40.0 (`peerDependencies`: `^0.40.0`), a breaking release from 0.39.0. A consumer still on 0.39.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/npm` to 0.40.0 in the same install as this release. [#1682][#1682]

### Bug Fixes

#### No control character reaches a consumer's bundle as a raw byte

- A control character that the source spells as an escape can come out of a bundler as the raw byte. rolldown writes most C0 controls and DEL in a string literal raw, and from 1.5.0 its minifier writes every control in a template raw, `\0` included. A NUL byte makes git treat a committed bundle, such as a GitHub Action's `dist`, as binary, and a text lint refuses any of them.

- Every control character these packages need is now built at run time with `String.fromCodePoint`: the NUL separators of internal keys and of `git`'s `-z` input, the ESC of SGR colours and OSC 8 links, the record and unit separators of `git log` and `git stash list` output, and DEL and ETX in key handling. The strings they make are the same as before, so every key, cache key, hash input and colour sequence is unchanged. [#1682][#1682]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.26.0 | 0.26.1 |
| @effected/markdown | dependency | updated | 0.39.0 | 0.39.1 |
| @effected/markdown-lint | dependency | updated | 0.5.2 | 0.5.3 |
| @effected/npm | dependency | updated | 0.39.0 | 0.40.0 |
| @effected/pnpm | dependency | updated | 0.6.0 | 0.7.0 |
| @effected/workspaces | dependency | updated | 0.52.3 | 0.52.4 |
| @effected/yaml | dependency | updated | 0.34.0 | 0.34.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1682]: https://github.com/spencerbeggs/effected/pull/1682

## 0.18.0

### Breaking Changes

- Requires `@effected/markdown` 0.39.0 (`peerDependencies`: `^0.39.0`), a breaking release from 0.38.0. A consumer still on 0.38.0 cannot install this version beside it, so this release leaves its own version line too.

- Requires `@effected/npm` 0.39.0 (`peerDependencies`: `^0.39.0`), a breaking release from 0.38.1. A consumer still on 0.38.1 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/markdown` to 0.39.0, `@effected/npm` to 0.39.0 in the same install as this release. [#1679][#1679]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/markdown | dependency | updated | 0.38.0 | 0.39.0 |
| @effected/markdown-lint | dependency | updated | 0.5.1 | 0.5.2 |
| @effected/npm | dependency | updated | 0.38.1 | 0.39.0 |
| @effected/pnpm | dependency | updated | 0.5.1 | 0.6.0 |
| @effected/workspaces | dependency | updated | 0.52.2 | 0.52.3 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1679]: https://github.com/spencerbeggs/effected/pull/1679

## 0.17.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/workspaces | dependency | updated | 0.52.1 | 0.52.2 |

## 0.17.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/npm | dependency | updated | 0.38.0 | 0.38.1 |
| @effected/pnpm | dependency | updated | 0.5.0 | 0.5.1 |
| @effected/workspaces | dependency | updated | 0.52.0 | 0.52.1 |

## 0.17.0

### Breaking Changes

- Requires `@effected/npm` 0.38.0 (`peerDependencies`: `^0.38.0`), a breaking release from 0.37.2. A consumer still on 0.37.2 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/npm` to 0.38.0 in the same install as this release. [#1620][#1620]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/markdown-lint | dependency | updated | 0.5.1 | 0.5.1 |
| @effected/npm | dependency | updated | 0.37.2 | 0.38.0 |
| @effected/pnpm | dependency | updated | 0.4.2 | 0.5.0 |
| @effected/workspaces | dependency | updated | 0.51.2 | 0.52.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1620]: https://github.com/spencerbeggs/effected/pull/1620

## 0.16.0

### Breaking Changes

- Requires `@effected/markdown` 0.38.0 (`peerDependencies`: `^0.38.0`), a breaking release from 0.37.0. A consumer still on 0.37.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/markdown` to 0.38.0 in the same install as this release. [#1591][#1591]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/markdown | dependency | updated | 0.37.0 | 0.38.0 |
| @effected/markdown-lint | dependency | updated | 0.5.0 | 0.5.1 |
| @effected/npm | dependency | updated | 0.37.1 | 0.37.2 |
| @effected/pnpm | dependency | updated | 0.4.1 | 0.4.2 |
| @effected/workspaces | dependency | updated | 0.51.1 | 0.51.2 |
| @effected/yaml | dependency | updated | 0.33.0 | 0.34.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1591]: https://github.com/spencerbeggs/effected/pull/1591

## 0.15.0

### Breaking Changes

#### Span names carry the `effected.changesets` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.changesets.Module.operation`: `Changelog.entry` is now `effected.changesets.Changelog.entry`. The new names are unique across the kit, so a trace shows which package a span came from.

- **Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.changesets.`; nothing else in the name changed. [#1569][#1569]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/markdown | dependency | updated | 0.36.0 | 0.37.0 |
| @effected/markdown-lint | dependency | updated | 0.4.0 | 0.5.0 |
| @effected/npm | dependency | updated | 0.36.0 | 0.37.0 |
| @effected/pnpm | dependency | updated | 0.3.0 | 0.4.0 |
| @effected/semver | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/workspaces | dependency | updated | 0.50.0 | 0.51.0 |
| @effected/yaml | dependency | updated | 0.32.0 | 0.33.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.14.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.23.2 | 0.24.0 |
| @effected/markdown | dependency | updated | 0.35.0 | 0.36.0 |
| @effected/markdown-lint | dependency | updated | 0.3.5 | 0.4.0 |
| @effected/npm | dependency | updated | 0.35.1 | 0.36.0 |
| @effected/pnpm | dependency | updated | 0.2.0 | 0.3.0 |
| @effected/semver | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/workspaces | dependency | updated | 0.49.9 | 0.50.0 |
| @effected/yaml | dependency | updated | 0.31.0 | 0.32.0 |

## 0.13.0

### Breaking Changes

- Requires `@effected/markdown` 0.35.0 (`peerDependencies`: `^0.35.0`), a breaking release from 0.34.0. A consumer still on 0.34.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/markdown` to 0.35.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/markdown | dependency | updated | 0.34.0 | 0.35.0 |
| @effected/markdown-lint | dependency | updated | 0.3.4 | 0.3.5 |
| @effected/npm | dependency | updated | 0.35.1 | 0.35.1 |
| @effected/workspaces | dependency | updated | 0.49.6 | 0.49.7 |

## 0.12.0

### Breaking Changes

- Requires `@effected/markdown` 0.34.0 (`peerDependencies`: `^0.34.0`), a breaking release from 0.33.0. A consumer still on 0.33.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/markdown` to 0.34.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/markdown | dependency | updated | 0.33.0 | 0.34.0 |
| @effected/markdown-lint | dependency | updated | 0.3.3 | 0.3.4 |
| @effected/npm | dependency | updated | 0.35.1 | 0.35.1 |
| @effected/pnpm | dependency | updated | 0.1.4 | 0.2.0 |
| @effected/workspaces | dependency | updated | 0.49.5 | 0.49.6 |

## 0.11.0

### Features

#### Render and write changeset files

- `ChangesetFile.renderResult`, `ChangesetFile.render` and `ChangesetFile.write` produce the text `@changesets/write` writes for the same releases and summary. The text is parsed back before it is returned, so a changeset that would not read back as given (a refused package name, a bad release type, metadata whose YAML holds a `---` line) fails instead of being written.
- `ChangesetFile.write(dir, name, changeset)` creates `dir` when missing, replaces a file already there, and refuses a name that is not one file directly inside `dir`.
- New `ChangesetRenderError` carries the reason, and `ChangesetFileInput` describes the releases, summary and optional `_` metadata to write.

#### parseResult replaces parseSync

- `ChangesetFile.parseResult` is the synchronous parser, spelled as the kit spells every synchronous `Result` primitive. `ChangesetFile.parseSync` stays as a deprecated alias that answers the same, scheduled for removal in a later minor.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/markdown-lint | dependency | updated | 0.3.3 | 0.3.3 |
| @effected/npm | dependency | updated | 0.35.1 | 0.35.1 |
| @effected/pnpm | dependency | updated | 0.1.3 | 0.1.4 |
| @effected/workspaces | dependency | updated | 0.49.4 | 0.49.5 |

## 0.10.0

### Breaking Changes

- The changeset reader and the `ChangesetLint` defaults now give the same verdicts as `@changesets/parse` 1.1.0, the parser the changesets 3.1.0 CLI uses. Both read through one frontmatter reader, so they can no longer disagree.

- A frontmatter block that is a scalar (`false`, `0`, `''`, a bare word) is refused. An empty or `null` block still reads as no releases.

- A package name may be any string of 1 to 214 characters, so a whitespace name such as `" "` is accepted and a longer name is refused.

- The fences no longer have to open on line 1: leading whitespace and text before the block are accepted, as the parser accepts them.

- A `_` key that is not a mapping is refused.

### Features

- Changesets carry their `_` frontmatter metadata. `ParsedChangeset`, `PendingChangeset` and the changelog's `NewChangeset` gain an optional `metadata` record, described by the new `ChangesetMetadata` schema. It reaches the release plan and both changelog functions, as it does in changesets 3.1.0.
- `ChangesetConfig` reads `stagedPublishing` (default `false`). A `format` of `"biome"` is accepted and kept on `extra`, since the package formats nothing.

### Bug Fixes

- Reading a changeset's fences is linear. The parser's own fence regular expression backtracks quadratically on an unclosed `---`, and the lint had used it.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/markdown | dependency | updated | 0.32.0 | 0.33.0 |
| @effected/markdown-lint | dependency | updated | 0.3.2 | 0.3.3 |
| @effected/workspaces | dependency | updated | 0.49.3 | 0.49.4 |

## 0.9.0

### Breaking Changes

- Requires `@effected/markdown` 0.32.0 (`peerDependencies`: `^0.32.0`), a breaking release from 0.31.0. A consumer still on 0.31.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/markdown` to 0.32.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/markdown | dependency | updated | 0.31.0 | 0.32.0 |
| @effected/markdown-lint | dependency | updated | 0.3.1 | 0.3.2 |

## 0.8.0

### Breaking Changes

- Requires `@effected/markdown` 0.31.0 (`peerDependencies`: `^0.31.0`), a breaking release from 0.30.0. A consumer still on 0.30.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/markdown` to 0.31.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/markdown | dependency | updated | 0.30.0 | 0.31.0 |
| @effected/markdown-lint | dependency | updated | 0.3.0 | 0.3.1 |
| @effected/npm | dependency | updated | 0.35.1 | 0.35.1 |
| @effected/pnpm | dependency | updated | 0.1.2 | 0.1.3 |
| @effected/workspaces | dependency | updated | 0.49.2 | 0.49.3 |
| @effected/yaml | dependency | updated | 0.30.0 | 0.31.0 |

## 0.7.0

### Breaking Changes

- Requires `@effected/markdown` 0.30.0 (`peerDependencies`: `^0.30.0`), a breaking release from 0.29.0. A consumer still on 0.29.0 cannot install this version beside it, so this release leaves its own version line too.

- Requires `@effected/markdown-lint` 0.3.0 (`peerDependencies`: `^0.3.0`), a breaking release from 0.2.0. A consumer still on 0.2.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/markdown` to 0.30.0, `@effected/markdown-lint` to 0.3.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.23.0 | 0.23.1 |
| @effected/markdown | dependency | updated | 0.29.0 | 0.30.0 |
| @effected/markdown-lint | dependency | updated | 0.2.0 | 0.3.0 |

## 0.6.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/workspaces | dependency | updated | 0.48.2 | 0.49.0 |

## 0.6.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/npm | dependency | updated | 0.35.0 | 0.35.1 |
| @effected/pnpm | dependency | updated | 0.1.0 | 0.1.1 |
| @effected/workspaces | dependency | updated | 0.48.0 | 0.48.1 |

## 0.6.0

### Breaking Changes

- `ReleasePlan.read` detects the release manager first. A malformed `versioning` block now fails a changesets-only workspace with `PnpmSettingsError`.
- Edits and floors refuse a plan that releases two same-named projects.
- `ReleasePlan.read`'s error channel widens to `VersioningError`, `AmbiguousPackageError`, `PnpmSettingsError`, `LedgerError` and `RegistryReadError`.
- `@effected/npm` is now a required peer dependency rather than a regular dependency, because `NpmConfig` crosses into `RegistryVersions.layerFrom` and must be the same copy the caller holds. Install it beside this package.

### Features

#### pnpm-native release planning

- Releases can be planned from pnpm's own `versioning` settings, closing #1316. `ReleaseManager` detects which system a workspace uses. The planner supports lanes, epics, `maxBump`, `ignore`, `fixed` and debut releases.

- Intent files may key a package by directory with `./dir` keys.

- `Ledger` tracks consumption in three states, and `PendingChangesets.unconsumed` and `laneConsumed` read it.

- `PlannedRelease.causes` explains why each package is released, and carries the directory in pnpm mode.

- `VersioningError` reports the pnpm planner's failure codes, and `VersioningCheck` validates a `versioning` block.

- `RegistryVersions.layerFrom` builds the registry-version lookup from an `NpmConfig`, requiring `NpmRegistry`. `ReleasePlan.read` reads it optionally, so it never appears in `R`: provide it whenever the plan feeds a publish, or no release debuts.

- In a pnpm-native repository, a `.changeset/config.json` that is not JSON or has a malformed value plans as the defaults, as a missing one does, because pnpm never reads the file.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.34.1 | 0.35.0 |
| @effected/pnpm | dependency | updated | 0.0.0 | 0.1.0 |
| @effected/workspaces | dependency | updated | 0.47.1 | 0.48.0 |

## 0.5.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/workspaces | dependency | updated | 0.47.0 | 0.47.1 |

## 0.5.0

### Features

#### Breaking-floor detection

- `ReleasePlan.breakingFloors(plan, { packages, config })` reports each release that stays on its own caret line while a peer range it publishes stops admitting a dependency's version on the old line, as `BreakingFloor` values with their `FloorCause`s and the smallest bump that leaves the line. Each range is read as `ReleasePlan.edits` would write it, so a held peer range the config rewrites counts as rewritten. It returns a `Result` and fails as `edits` fails. Changesets bumps such a dependent `patch`, so a consumer on the old line of both resolved a release it could not run.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/workspaces | dependency | updated | 0.46.0 | 0.47.0 |

## 0.4.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/workspaces | dependency | updated | 0.45.0 | 0.46.0 |

## 0.4.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.20.0 | 0.21.0 |
| @effected/markdown | dependency | updated | 0.28.0 | 0.29.0 |
| @effected/markdown-lint | dependency | updated | 0.1.1 | 0.2.0 |
| @effected/semver | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/workspaces | dependency | updated | 0.44.2 | 0.45.0 |
| @effected/yaml | dependency | updated | 0.29.0 | 0.30.0 |

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.3.0

### Breaking Changes

#### `changelog` and `snapshot` leave `extra`

- `ChangesetConfig` now decodes `changelog` and `snapshot` as fields of their own, so neither is copied onto `extra` any more. Code that read `config.extra.changelog` or `config.extra.snapshot` reads `undefined` there, and the compiler does not flag it, because `extra` holds `unknown` values.

- Read `config.changelog`: `false`, a module id or a `[moduleId, options]` pair, as the file writes it. It defaults to `"@changesets/cli/changelog"`.

- Read `config.snapshot`: `{ useCalculatedVersion, prereleaseTemplate? }`, where `useCalculatedVersion` defaults to `false`.

- Decoding accepts every shape `@changesets/config` accepts for the two keys, and refuses `changelog: true` or an empty `prereleaseTemplate` with `ChangesetConfigError`, as it does. One difference is deliberate: the options element of a `changelog` pair is carried as `unknown`, so `["x", 5]` and `["x", "s"]` decode here though `@changesets/config` rejects them, and `["x", []]` stays as written where it gives `["x", {}]`. Validating the options is the generator's job.

- `ChangesetConfig.make` fills both fields with their defaults, so existing calls compile unchanged.

#### The lint subpath ships style-neutral rules

- `@effected/changesets/lint` no longer ships savvy-web's changeset house style, rules CSH001 to CSH005. That style belongs to savvy-web, and its silk provides those rules. `ChangesetLint.rules` and the five rule statics are removed. `ChangesetLint.lint(text)` now runs only the new defaults, so a call that relied on it for the style rules stops reporting them.

- `ChangesetLint.defaults` holds rules that are right under any style. They check only what the changesets tool itself refuses a file for, and they agree with `@changesets/parse`:

  - `CF001`: the front matter is present, parses as YAML, and is a mapping;
  - `CF002`: each key names a package;
  - `CF003`: each value is `major`, `minor`, `patch` or `none`.

- `ChangesetLint.knownPackages(names)` adds `CF004`, which checks that each named package exists in the workspace.

- `ChangesetLint.lint(text, { rules, packages, defaults })` runs the defaults first, then `CF004` when `packages` is given, then your own rules. `defaults` replaces the default set.

- Migrate by passing your house rules through `rules`, or to `MarkdownlintAdapter.rules` beside `ChangesetLint.defaults`.

#### `PlannedRelease.changesets` lists changeset ids

- A release's `changesets` now holds each changeset's **id**, as `@changesets/get-release-plan` lists it: the file name without `.md`, and `pre/<name>` for a changeset under `.changeset/pre/`. It held file names with `.md` before. The type is still `ReadonlyArray<string>`, so the compiler flags nothing.

- Code that stripped `.md` from these entries can drop the strip; code that compared them with file names compares with `PendingChangeset.id` instead.

- `PendingChangeset` gains an `id` getter, the same id, so a plan's changesets match its releases without string handling.

- `ReleasePlan.changesets` still holds the `PendingChangeset`s, whose `file` is unchanged.

#### `PendingChangeset.summary` is trimmed

- `ChangesetFile.parse`, `parseSync` and `PendingChangesets.read` trim the summary, as `@changesets/parse` does. Leading blank lines and trailing newlines are gone; a caller that compared or printed the raw text sees the trimmed form.

### Features

#### Snapshot plans

- `ReleasePlan.assemble` and `ReleasePlan.read(root, { snapshot })` take a snapshot input of `{ tag?, commit?, timestamp, useCalculatedVersion?, prereleaseTemplate? }` and plan `changeset version --snapshot`'s versions. The oracle is `@changesets/assemble-release-plan`'s snapshot argument.

- Templates fill `{tag}`, `{commit}`, `{commit-short}`, `{timestamp}` and `{datetime}` as the changesets engine fills them, taking the time from `timestamp` rather than a clock.

- A snapshot in pre mode fails `SnapshotPreModeError`, as `changeset version` refuses one. A template placeholder with no value, or a tag with no `{tag}` to hold it, fails `SnapshotTemplateError`.

- An empty `tag` or `commit` is treated as absent.

- The plan records `snapshot: true`.

#### Planning from anywhere in the workspace

- `ReleasePlan.read(directory)` accepts any directory inside the workspace and climbs to the root, as `@changesets/get-release-plan` does: to the nearest workspace root, or for a repository with no workspace file to the nearest `package.json`. Before, a package subdirectory failed.
- `ReleasePlan.readWithContext(directory)` reads the same plan and returns a `ReleaseContext` of `{ root, plan, packages, config }`. `packages` is every package discovery lists, the root or lone package included, so `ReleasePlan.edits(plan, { packages, config })` and `Changelog.entry` take it directly.
- `WorkspaceDiscovery` memoizes each root's packages. A long-lived host that plans again after applying a release calls its `refreshIn(root)` first.

#### Release application as data

- `ReleasePlan.edits(plan, { packages, config })` returns a `Result` holding a `ReleaseEdits`: what `changeset version` writes, apart from changelogs, as data. The package still writes nothing.

- Each changed `package.json` gets a `ManifestEdit` with its new `version` and each rewritten `RangeEdit`. The edits follow `updateInternalDependencies`, the `workspace:` protocol forms, `onlyUpdatePeerDependentsWhenOutOfRange`, `bumpVersionsWithWorkspaceProtocolOnly`, and exact pins for a snapshot.

- The changeset files to delete, or in pre mode to move under `.changeset/pre/` as `ChangesetMove`s.

- The `pre.json` the release leaves behind: deleted on exit unless the plan is a snapshot, and otherwise unchanged. In pre mode no ids are added to it.

- A plan naming a package missing from `packages` fails `MissingPackageError`.

#### Changelogs

- `ChangelogFunctions`, `GetReleaseLine`, `GetDependencyReleaseLine` and the types they take are structurally identical to `@changesets/types`, so one changelog module loads under `@changesets/cli` and here.
- The data shapes those functions take are Effect schemas under the same names: `NewChangeset`, `NewChangesetWithCommit`, `ComprehensiveRelease`, `ModCompWithPackage`, `PackageJSON` and `VersionType`. A module can decode what it is handed, and `PackageJSON` keeps a manifest's unknown keys.
- `Changelog.entry` renders one release's block. It groups lines by bump type and adds the dependency-update lines, as `@changesets/apply-release-plan` does, and fails `ChangelogError` when the module's functions throw. You load the module and pass its functions.
- Each updated dependency's `packageJson` is its whole manifest as discovery read it (`WorkspacePackage.manifestRecord`), as `@changesets/cli` passes it, so a module can read any key.
- `Changelog.insert` places a block in a `CHANGELOG.md`'s text.

### Documentation

- `PlannedRelease.changesets` now documents when an empty list can occur: an empty list always means the package's own changeset did not set its bump. A non-empty list does not prove that it did. [#1318][#1318]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/workspaces | dependency | updated | 0.44.1 | 0.44.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1318]: https://github.com/spencerbeggs/effected/pull/1318

## 0.2.0

### Features

#### A settled read of `.changeset/`

- `PendingChangesets.readSettled(root)` and `readSettledSync(root)` read `.changeset/` as `read` and `readSync` do, but a file that does not read or parse is reported instead of failing the whole read.

- They answer `{ changesets, failures }`, where each failure is `{ file, error }` and `error` is the typed `ChangesetParseError` or `PlatformError`

- Only a directory that cannot be listed fails them. A missing directory answers empty

- `read` and `readSync` are unchanged: keep them where versioning correctness depends on every file

- New exported types: `PendingChangesetFailure` and `SettledChangesets` [#1310][#1310]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/markdown-lint | dependency | updated | 0.1.0 | 0.1.1 |
| @effected/workspaces | dependency | updated | 0.44.0 | 0.44.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1310]: https://github.com/spencerbeggs/effected/pull/1310

## 0.1.0

### Breaking Changes

- `UnsupportedChangesetModeError` is removed: there is nothing to catch, because every mode now plans. Snapshot is a version-time flag outside the plan. [#1295][#1295]

### Features

#### Release planning

- `fixed` and `linked` groups and `pre` and `exit` modes plan as `@changesets/get-release-plan` does. `ReleasePlan` exposes `changesets` and `preState`, `PendingChangesets.read` also returns the `.changeset/pre/` entries, and `ChangesetConfig.read` no longer fails on `pre.json`. A `v1.0.0` version is normalised as node-semver does.

#### `./lint` subpath

- `@effected/changesets/lint` ships `ChangesetLint`, the CSH001–CSH005 rules as a custom rule for MarkdownLint and markdownlint-cli2, matching the markdownlint engine. `@effected/markdown` and `@effected/markdown-lint` are optional peers of this subpath only.
- Adds `@effected/changesets`, an Effect-native reader and planner for changesets
- `ChangesetFile` and `ParsedChangeset` parse a changeset file; `PendingChangesets` lists a repository's pending changesets, in both Effect and synchronous forms
- `ChangesetConfig` reads `.changeset/config.json`
- `ReleasePlan.assemble` and `ReleasePlan.read` compute the release plan, including the ripple bumps for dependents, and single-package repositories are planned too
- `ReleaseType` includes `none`, so a changeset can name a package without releasing it
- The planner is checked against `@changesets/get-release-plan` as a test oracle [#1249][#1249]

### Bug Fixes

- A version such as `=1.2.0`, which changesets cannot bump, fails typed

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/markdown | dependency | updated | 0.27.0 | 0.28.0 |
| @effected/markdown-lint | dependency | updated | 0.0.0 | 0.1.0 |
| @effected/workspaces | dependency | updated | 0.43.0 | 0.44.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1249]: https://github.com/spencerbeggs/effected/pull/1249

[#1295]: https://github.com/spencerbeggs/effected/pull/1295
