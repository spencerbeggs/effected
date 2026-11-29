# @effected/git

## 0.35.0

### Features

#### A canonical identity for a remote

- `GitRemote.identity` derives the key of the repository a network remote names, `<host>/<path>`, as an `Option` of the new branded `GitRemoteIdentity`. The https, ssh-URL, scp and transport forms of one repository give one key: `https://github.com/O/N.git/` and `git@github.com:o/n.git` both give `github.com/o/n`.
- The path is lowercased only on `github.com`, `gitlab.com` and `bitbucket.org`, which route paths case-insensitively; any other host keeps its case. Ports, userinfo and tokens never reach the key.
- `GitRemote.equals` compares two remotes by identity, and a remote with no identity equals nothing.

## 0.34.1

### Documentation

- `Git.lsRemote` and `GitCommand.lsRemote` now say that git matches a pattern against the end of a refname at a `/`, so `pkg@1.0.0` also lists `@scope/pkg@1.0.0`. Pass a qualified `refs/tags/<tag>`, or compare `LsRemoteEntry.shortName` exactly.

## 0.34.0

### Features

- Adds `Git.layerRunOptions(options)`, a `Layer<never>` that installs `GitRunOptions` for every `git` spawn a whole program or test suite makes. It is the layer-level form of `Git.withRunOptions`: `env` and `config` merge key by key over the options already in force and `timeout` is replaced. A `withRunOptions` call inside the program still overrides the layer key by key.

```ts
import { Git } from "@effected/git";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Layer } from "effect";

const Isolated = Git.layerRunOptions({ env: { GIT_CONFIG_GLOBAL: "/dev/null" } });
const AppLayer = Layer.mergeAll(Git.layer, Isolated).pipe(Layer.provideMerge(NodeServices.layer));
```

## 0.33.0

### Breaking Changes

- `GitShape` gained members (listed under Features), so a hand-built `Git` double that implements the shape must add them. Build test doubles with `Git.makeTest`, which fills every member you do not override, instead of writing the whole shape by hand.

### Features

#### Per-call run options

- `Git.withRunOptions(effect, options)` scopes extra settings to every `git` spawn inside `effect`. `GitRunOptions` carries `env` (extra environment variables), `config` (git config entries, passed through `GIT_CONFIG_COUNT` and its key and value variables) and `timeout` (replaces the per-run ceiling). The service's own locale, prompt and askpass pins always win over a per-call `env`. Scoped `config` is appended after any inherited `GIT_CONFIG_COUNT` entries, so an inherited runtime config survives, and a per-call `GIT_SSH` or `GIT_SSH_VARIANT` takes its ambient counterpart's place in the ssh resolution.

```ts
Git.withRunOptions(git.revParse(cwd, "HEAD"), {
	env: { GIT_LFS_SKIP_SMUDGE: "1" },
	config: { "advice.detachedHead": "false" },
});
```

#### Redacted debug transcript

- Every `git` invocation now writes a Debug-level transcript with secrets redacted. The stdout of any `git config` invocation is never logged, only its size.

#### Version and new commands

- `GitVersion` and `Git.version` report the installed git version
- New members: `init`, `configAdd`, `fetchRefspecs`, `sparseCheckoutDisable`, `lfsInstall`, `lfsFetch` and `remoteHead`. `init` passes `--object-format` whenever `objectFormat` is set, `sha1` included
- `checkout` takes `force` and `branch` options, `clean` takes `nested`, `branchDelete` takes `remote`, and `submoduleUpdate` takes `protocolVersion`

## 0.32.0

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.31.0

### Features

- `Git.commitsThatAdd(cwd, paths, options?)` finds the commit that added each path, replacing `@changesets/git`'s `getCommitsThatAddFiles`. It runs `git log --diff-filter=AC --follow --max-count=1` once per path, so a renamed file resolves to the commit that added it under its first name. The result is aligned with `paths`, each entry an `Option` of the commit sha; `Option.none()` means no commit in the history reachable from `HEAD` added the path.
- In a shallow clone the boundary commit is never credited. Git reports it as adding every file it contains, so a hit with no parents counts only once the repository is complete. By default the lookup fails with the new `ShallowHistoryError`, which names the unresolved paths.
- Deepening is opt-in through `deepen: { by, maxRounds, remote }`, because it fetches from the network and adds history to the clone. It retries the unresolved paths after each `git fetch --deepen=<by>` until they resolve, the clone becomes complete, or `maxRounds` rounds have run. `by` defaults to 50, as upstream deepens; `maxRounds` defaults to 20, where upstream has no limit.
- The path always goes after a literal `--`. A path that has since left the working tree therefore still resolves, where upstream returns `undefined`, and a path beginning with `-` is never read as an option.
- `GitCommand.addingCommit(path)` and `GitCommand.fetchDeepen(by, remote?)` build the two invocations. `fetchDeepen` masks a credential in a URL remote. [#1318][#1318]

### Documentation

- Examples import `@effect/platform-node` by subpath, such as `import * as NodeServices from "@effect/platform-node/NodeServices"`, instead of from the package root. The root re-exports `NodeRedis`, so copying a root import fails wherever the `redis` peer is not installed. [#1318][#1318]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1318]: https://github.com/spencerbeggs/effected/pull/1318

## 0.30.0

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.29.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported. [#1168][#1168]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.28.0

### Features

- Added `Git.diffFile(cwd, ref, path, options?)`, which returns the patch text of one file, working tree against `ref`. Color, external diff, textconv, the `a/` `b/` prefixes, relative paths, context length and the diff algorithm are pinned by flag, so the diff keys in user git config cannot change the bytes.
- An unchanged file yields `""`. A path found neither at the ref nor in the index fails with the new `FileNotFoundError`; pass `{ allowMissing: true }` to get `""` instead. An unresolvable ref fails `UnknownRefError`.
- `diffFile` accepts `ignoreRepositoryEnv` like `repoRoot`, so it is safe inside a git hook. [#1161][#1161]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1161]: https://github.com/spencerbeggs/effected/pull/1161

## 0.27.0

### Features

- `repoRoot`, `commonDir` and `treeIdentity` take `GitLocateOptions`. With `ignoreRepositoryEnv`, git's `--local-env-vars` are dropped from the child environment, so a hook's inherited `GIT_DIR` no longer reports the cwd as the toplevel (#1123).
- `GitFile.parse` and `parseResult` read a worktree or submodule `.git` pointer file by git's own rules, with a typed `GitFileParseError` (#1137).

### Documentation

- `GitRemote.parse` keeps its no-trim contract; the TSDoc now says to trim first, since git treats surrounding whitespace as significant. [#1151][#1151]

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

[#1151]: https://github.com/spencerbeggs/effected/pull/1151

## 0.26.0

### Breaking Changes

- Redaction of command arguments now goes through the same parser. A URL such as `https://host:8080/a@b` is over-redacted to `https://<redacted>@b`, and query strings in URL arguments are masked. If you derive a persisted key from a redacted remote, compare it against stored keys before upgrading. [#1111][#1111]

### Features

- `Git.treeIdentity(cwd)` returns the physical toplevel and common dir in one call, and `TreeIdentity.relation(a, b)` answers `same-tree`, `sibling-worktree` or `different-repo`.
- `Git.upstream(cwd)` returns an `UpstreamBranch` with `ref`, `name`, `gone`, `ahead` and `behind`. A deleted upstream reports `gone: true` instead of failing as an unknown ref.
- `GitRemote` parses a remote into `GitRemoteUrl`, `GitRemoteScp`, `GitRemotePath` or `GitRemoteTransport` following git's own classification, with `format`, `redact` and `repositoryPath`. A URL password is never retained.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1111]: https://github.com/spencerbeggs/effected/pull/1111

## 0.25.1

### Refactoring

- Exports that carry statics now declare real signatures instead of `typeof` the local value, so the published declarations and API docs show them. There is no runtime or call-shape change. [#1101][#1101]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1101]: https://github.com/spencerbeggs/effected/pull/1101

## 0.25.0

### Breaking Changes

#### `Git.status` lists untracked files individually

- `Git.status(cwd)` now always passes `--untracked-files=<mode>`, defaulting to `all`. A wholly untracked directory that used to come back as one `?? dir/` entry now comes back as one `??` entry per file, and the caller's `status.showUntrackedFiles` git config no longer affects untracked files (other config, such as `status.renames`, still applies). `GitCommand.status()` argv gains `--untracked-files=all`.

- **Migration:** pass `{ untrackedFiles: "normal" }` to keep the old directory-level listing.

### Features

- `GitShape.status` takes an optional second parameter, `{ untrackedFiles?: GitUntrackedFilesMode }`. Existing callers and hand-written `GitShape` implementations are unaffected.
- New type export `GitUntrackedFilesMode`: `"normal" | "all" | "no"`. [#1066][#1066]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1066]: https://github.com/spencerbeggs/effected/pull/1066

## 0.24.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.23.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.22.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.21.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

- Effect 4.0.3 advance: the `effect` peer and catalog move from the exact `4.0.2` hold back to `^4.0.3`. No API change. [#1000][#1000]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.20.1

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.20.0

### Breaking Changes

- The kit now builds on and peers stable `effect` `^4.0.0`, in place of an exact release-candidate pin. Move `effect` and every `@effect/*` package to the same `4.x` version in one install: Effect releases them together at one version. A package from this release cannot share an install with an `effect` release candidate. The peer is a caret range, so later `4.x` releases of Effect satisfy the kit without a kit release.
- Kit exports are unchanged. A consumer moving to stable `effect` meets these changes in its own code:
  - `Array`, `Chunk`, `Effect` and `Record` `partition`, their `separate` helpers and `Option.partitionMap` return `[successes, failures]`. Where both sides share a type, the reversed destructuring still compiles, so search for every call.
  - `Schema.brand` takes one identifier and is type-only: the identifier is not stored on the AST and does not survive `SchemaRepresentation`. Compose distinct brands by applying `brand` more than once.
  - `TestSchema`'s round-trip assertion is `verifyRoundTrip`, with Effect forms `succeedEffect`, `failEffect` and `verifyRoundTripEffect`.
  - Effect marks some APIs `@stability unstable`: those may change in a minor Effect release. Untagged APIs follow semver.

### Documentation

- Every exported construct's TSDoc was reviewed against the current API. Summaries open with what the construct does, error channels and requirements are stated, examples use real imports and compile, and links resolve. Comments that described options, errors or defaults the code does not have were corrected. [#910][#910]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#910]: https://github.com/spencerbeggs/effected/pull/910

## 0.19.0

### Features

- `Git.commonDir(cwd)` and `GitCommand.commonDir()` return the absolute, symlink-resolved path of the git directory a repository shares with all of its linked worktrees, so two answers compare with `===`. It fails with `GitCommandError | NotARepositoryError` and needs git 2.31 or newer; an older git, which echoes the unknown flag and exits 0, fails as a `GitCommandError` instead of returning a wrong answer. Only git's trailing newline is removed, so a path ending in whitespace keeps it.

### Documentation

- `Git.repoRoot` now documents that its answer is physical: symlinks are resolved. [#882][#882]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#882]: https://github.com/spencerbeggs/effected/pull/882

## 0.18.1

### Bug Fixes

- JSON Schemas derived from this package's schemas carry their string `pattern` again. Effect's JSON Schema export emits a `Schema.isPattern` check as `pattern` only when its regular expression has the `u` flag, and without it the pattern was dropped silently, leaving a bare `{ "type": "string" }`. Decoding was never affected. Every pattern in the package now has the `u` flag, which does not change what it accepts. [#866][#866]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#866]: https://github.com/spencerbeggs/effected/pull/866

## 0.18.0

### Breaking Changes

- The kit now builds on and peers `effect` `4.0.0-rc.118`, pinned exactly. Consumers must move `effect` and every `@effect/*` package to `4.0.0-rc.118` in the same install. Effect removed the `effect/unstable/*` export paths in this release, so an `@effected` package built on rc.118 cannot share an install with `effect` rc.117.

- Moving the pin also closes a fresh-install failure on rc.117. `@effect/platform-node@4.0.0-rc.117` depends on `@effect/platform-node-shared` with a caret, so an install without a lockfile paired the rc.118 shared package with `effect` rc.117 and failed at startup with `ERR_MODULE_NOT_FOUND`.

- Consumers moving to this release: effect removed the `effect/unstable/*` export paths (imports become `effect/<module>`), moved `Arbitrary` to `effect`, split `effect/Encoding` into `effect/encoding/Base64`, `Base64Url` and `Hex`, and renamed the `Schema` range and string checks (`isLengthBetween` → `isBetweenLength`, `isStartsWith` → `isStartingWith`, and so on). Kit exports are otherwise unchanged; the kit's own imports moved onto the new paths. [#864][#864]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#864]: https://github.com/spencerbeggs/effected/pull/864

## 0.17.0

### Features

- Upgrades core Effect to `rc-117` [#812][#812]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#812]: https://github.com/spencerbeggs/effected/pull/812

## 0.16.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.116`

- Every package's `effect` peer moves from `4.0.0-rc.115` to `4.0.0-rc.116`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. No `@effected` API changes shape on this advance; the kit itself needed one edit (`Stream.scan` now takes a lazy initial state, met once in `@effected/jsonl`'s `Journal.projection`). A consumer that upgrades meets the rc.116 renames on its own code:

- `SchemaTransformation.make` is `makeTransformation`, and `Transformation#compose` is the dual standalone `SchemaTransformation.composeTransformation`.

- `SchemaGetter.Getter` is a tagged union exposing only `pipe`: `new SchemaGetter.Getter`, `onSome` and `onNone` are gone in favour of `SchemaGetter.map` / `compose` / `run` and `transformEffect` / `transformOptionalEffect`.

- `Stream.scan` and `Stream.scanEffect` take `() => initial`; `Stream.partition` returns `[passes, fails]`; `Stream.mapBoth` takes `onElement` / `onError`.

- `Effect.orElseSucceed` passes the error to its fallback and `Effect.isEffect` narrows to `Effect<unknown, unknown, unknown>`.

- `ByteSize.Input` string literals are checked at compile time; parse external strings with `ByteSize.fromString`.

- Arbitrary shrinking changed, so property-test replay tokens recorded at rc.115 no longer reproduce.

### Documentation

#### The Claude Code and Copilot plugins teach the rc.116 surface

- The `effect-v4-schema` transformation reference composes transformations with `SchemaTransformation.composeTransformation` and describes the `Getter` surface rc.116 left behind; the source-lookup and testing skills report rc.116 as the kit's pin and the two-copy lockfile shape the bridge now produces (`rc.115` for the toolchain, `rc.116` for the kit); the session-start briefing reports rc.116.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | peerDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |

### Maintenance

#### The rc.115 `packageExtensions` bridge is retired

- The toolchain (`@savvy-web/tsdown-plugins`, `rolldown-pnpm-config`, `@vitest-agent/*`) has republished declaring `effect` and its `@effected/*` inputs as regular dependencies, so the workspace no longer needs the `packageExtensions` block that pinned them by hand. Its ten keys named versions no longer installed and the lockfile diff on removal was the checksum line alone. Nothing published changes; this is the workspace's own install shape. [#792][#792]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#792]: https://github.com/spencerbeggs/effected/pull/792

## 0.15.2

### Bug Fixes

- Fixes closure issues in all packages.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.15.1

### Documentation

- `Git`'s class-level TSDoc now names the 30 s timeout ceiling (`GIT_TIMEOUT`) and the `GitCommandError` it surfaces as, and states that the ceiling is per run rather than per member call — so the seven network-touching members, which resolve their ssh command first, are bounded at 60 s and `fetchAny` at 120 s.
- `GitCommandError`'s TSDoc now states the `message`/`detail` contract plainly: `message` is the rendering, `detail` is the datum, and a consumer routes on `detail !== undefined` rather than on whether git started. Forwarding `detail ?? message` nests one rendered message inside another. [#685][#685]

### Thanks

Thanks to [@fuleinist](https://github.com/fuleinist) for their contributions!

[#685]: https://github.com/spencerbeggs/effected/pull/685

## 0.15.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.115`

- Every package's `effect` peer moves from `4.0.0-rc.112` to `4.0.0-rc.115`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. This advance is the first whose Effect changes are not source-compatible with the previous pin, so a consumer that upgrades meets the same renames the kit did:

- `SchemaTransformation.transformOrFail` and `SchemaGetter.transformOrFail` are `transformEffect`.

- The `Config` constructors are PascalCase (`Config.String`, `Config.Redacted`, `Config.Int`, `Config.Boolean`, …) and `Config.mapOrFail` is `Config.mapEffect`.

- `FileSystem.Size` and `FileSystem.SizeInput` are gone in favour of the `ByteSize` module: `File.Info.size` is a `ByteSize`, `File.seek` takes a `bigint`, `read`/`write` return a `number`.

- The fast-check bridge (`effect/testing/FastCheck`, `Schema.toArbitrary`, the `fastCheck` property-test option) is removed in favour of `effect/unstable/arbitrary/Arbitrary`; `it.effect.prop` takes `arbitrary: { runs, size, seed, … }`.

#### `@effected/schemastore` documents are open unless told otherwise

- `Schema.ToJsonSchemaOptions.additionalProperties` became `onExcessProperty: "ignore" | "error"` upstream, and its default now mirrors the decoder's: generated object schemas carry `additionalProperties: true` unless `jsonSchema: { onExcessProperty: "error" }` is passed. `StoreDocument.fromSchema` passes the option through unchanged, so a document that was closed by default at rc.112 is open by default now. Pass `onExcessProperty: "error"` to keep a closed document; a generator that silently disagreed with the decoder it is paired with would be the worse default.

#### `@effected/memfs` seeks before the start of a file fail

- `File.seek` gained a `PlatformError` channel upstream, and memfs now matches Node: a seek whose resulting position would be negative fails with `BadArgument` ("Cannot seek before the start of the file") and leaves the cursor unchanged, where it previously stored the negative position and failed on the next read. No memfs-declared type changes; the `File`/`File.Info` shape changes are Effect's own, reaching consumers through the peer.

### Documentation

#### A `Schema.Class` root is annotated on the `Struct` it wraps

- [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084), which the rc.112 notes carried as an open limitation, was closed upstream as by design: annotations passed as `Schema.Class`'s second argument sit on the class node, while the `$defs` entry is generated from the encoded fields `Struct`. Annotate that `Struct` — `Schema.Class<X>("X")(Schema.Struct({ … }).annotate({ title, description, "x-taplo": … }))` — and every key reaches the document. `@effected/schemastore`'s design doc and context files now state the rule instead of the limitation.

#### The Claude Code and Copilot plugins teach the rc.115 surface

- The `effect-v4-schema`, `effect-v4-testing` and `effect-v4-module-index` skills describe the native `Arbitrary` module in place of the fast-check bridge, including the migration traps met on this advance: the `size` clamp (default 10) that silently shrinks a property's string and array domains, the `-0` the generator's near-zero bias emits for an unbounded `Schema.Int` or any `Schema.Number`, which JSON and YAML cannot round-trip, and the absence of `oneof`/`constantFrom`/`array` combinators. `ByteSize` has a module-index row, the `Config` and CLI constructors are shown in their PascalCase spellings, and the session-start briefing reports rc.115 as the kit's pin. [#686][#686]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| @effect/tsgo | devDependency | updated | 0.41.0 | 0.45.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | peerDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#686]: https://github.com/spencerbeggs/effected/pull/686

## 0.14.0

### Breaking Changes

- A caller who takes a raw `GitCommand` value from `GitCommand.*` and runs it directly — the documented escape hatch from #655 — no longer inherits `LC_ALL=C` or the non-interactive prompt pins. Such a command now runs with a plain inherited environment; callers relying on the pins for classifiable stderr must apply their own.

- There is still no way to opt out of the pins through the `Git` service itself — #655's decision stands. [#671][#671]

### Bug Fixes

- Closes #670 (completing the environment-pinning work started in #647/#655): `git` invocations that touch `ssh` remotes — over an unknown host or a passphrase-protected key — no longer hang indefinitely.

- Appends `-o BatchMode=yes` to the ssh command git would otherwise have used, the only lever that stops `ssh` reading a passphrase prompt or a host-key confirmation from `/dev/tty` directly (neither `GIT_TERMINAL_PROMPT` nor any askpass pin reaches that path). Before a network-touching member spawns, the service resolves that command in git's own precedence order — `GIT_SSH_COMMAND` from the environment, else `core.sshCommand` at the call's `cwd`, else `GIT_SSH`, else plain `ssh` — and appends to it, so a custom identity file, jump host or port survives. The pin is skipped entirely, leaving the caller's ssh setup untouched, in four cases: when `GIT_SSH` is the deciding rung (it names a program and takes no arguments, so pinning anything would displace it); when the program is not OpenSSH (`plink` has no `-o KEY=VALUE` form); when `ssh.variant` or `GIT_SSH_VARIANT` tells git the command is not OpenSSH regardless of its name; and when the caller already sets `BatchMode` themselves (OpenSSH honors the first value given for a repeated option, so the caller's choice stands regardless). The other non-interactive pins still apply in all four.

- Adds `GIT_ASKPASS=""`, which `GIT_TERMINAL_PROMPT=0` does not cover — an empty value is a hard stop that also suppresses a configured `core.askPass` and `SSH_ASKPASS`.

- Adds `SSH_ASKPASS_REQUIRE="never"` as defense in depth on the ssh credential path.

### Refactoring

- Every environment pin (`LC_ALL`, `GIT_TERMINAL_PROMPT`, `GIT_ASKPASS`, `SSH_ASKPASS_REQUIRE`, `GIT_SSH_COMMAND`) moved off the pure `GitCommand` constructors and onto the `Git` service, applied once per call at its single spawn choke point the same way `cwd` already was. A `GitCommand` value now carries only argv and its redaction mask — no `cwd`, no `env`. `extendEnv: true` stays on the constructor; it is not one of the pins, it only declares that git inherits the parent environment at all.
- `Git.layer` now reads the ambient `GIT_SSH_COMMAND`, `GIT_SSH` and `GIT_SSH_VARIANT` once each, concurrently, through `ConfigProvider` rather than `process.env` — so a test swaps a provider instead of mutating the environment and the package keeps its zero-`node:`-imports boundary. Their repository-local counterparts, `core.sshCommand` and `ssh.variant`, are resolved per call instead, since one `Git` instance serves every `cwd`: a network-touching member pays up to two extra local `git config` reads (run concurrently, and each skipped when its environment counterpart already decides), and no other member pays anything.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#671]: https://github.com/spencerbeggs/effected/pull/671

## 0.13.0

### Bug Fixes

- Every `GitCommand` invocation now pins `GIT_TERMINAL_PROMPT=0` alongside the existing `LC_ALL=C`.

- A network-touching member — `lsRemote`, `fetch`, `push`, `pull`, `submoduleAdd` — run against a remote that requires credentials could previously block on git's interactive terminal prompt until the 30s `GIT_TIMEOUT` ceiling fired, and on a runner with no tty the behaviour was backend-dependent rather than deterministic. Such a command now fails fast with git's own auth error, classified as `GitCommandError` with the exit code and stderr intact.

- Two consequences worth knowing before upgrading:

- The pin is **unconditional**. `extendEnv: true` merges the parent environment, but a pinned key wins over it, so `GIT_TERMINAL_PROMPT=1` in `process.env` no longer re-enables prompting, and there is no opt-out through the `Git` service. A caller that genuinely wants git to prompt must take the `GitCommand` value and override the key with `ChildProcess.setEnv` before running it.

- The pure `GitCommand` values changed shape: `command.options.env` is now `{ LC_ALL: "C", GIT_TERMINAL_PROMPT: "0" }`. Code asserting on that object needs updating.

- This gags git's own prompt only — `ssh`'s key-passphrase and host-key prompts read the terminal directly and are not covered.

### Documentation

- The pinned-env invariant is restated consistently across `README.md`, `CLAUDE.md` and `CLAUDE.surface.md`, including the `Run.collect` example that consumers copy. [#655][#655]

### Thanks

Thanks to [@fuleinist](https://github.com/fuleinist) for their contributions!

[#655]: https://github.com/spencerbeggs/effected/pull/655

## 0.12.0

### Features

#### `Git.log`

- Adds `Git.log(cwd, { paths?, follow?, limit?, firstParentDiffMerges? })`, the commit walk as typed `CommitLogEntry` values — sha, both dates decoded to `DateTime.Utc`, the author identity, and the paths each commit touched. Scope it with a pathspec, walk a single path across renames with `follow: true` (git requires exactly one path for this, refused pre-spawn otherwise), and give merge commits a path listing with `firstParentDiffMerges`.

```ts
const entries = yield* git.log(cwd, { paths: ["src/"], limit: 20 });
```

- An unborn `HEAD` and a pathspec no commit ever touched both resolve to the empty listing rather than a failure. `Git.log` takes no ref, so `UnknownRefError` — which every other `Git` read carries — is absent from this method's error union by construction (#627).

- `GitCommand.log` exposes the same call as a pure, inspectable `Command` value. [#654][#654]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#654]: https://github.com/spencerbeggs/effected/pull/654

## 0.11.0

### Breaking Changes

#### `@effected/schemastore` no longer ships `AnnotationCarriers`

- `AnnotationCarriers` and `CarrierDepthExceededError` are removed, and the module is deleted.

- Effect `4.0.0-rc.112` ("Make JSON Schema dialect conversions preserve custom keywords") changed the Draft-07 lowering to carry unknown and custom keywords through as opaque values, in place — including across the tuple coordinate moves (`prefixItems[i]` to `items[i]`, and a trailing `items` to `additionalItems`). The post-lowering re-graft those symbols performed is therefore redundant, and **emitted documents are unchanged**.

- If you imported either symbol, delete the call: annotate a schema node and the key now reaches the document on its own.

#### `StoreDocument` and `SchemaPipeline` error channels are wider

- `StoreDocument.fromSchema`, `StoreDocument.fromSchemaResult`, and `SchemaPipeline.run` / `check` / `runOne` / `checkOne` can now fail with `UndeclaredAnnotationKeyError`. Callers matching exhaustively on the error channel need one new branch.

### Features

#### `@effected/schemastore` refuses undeclared annotation keys instead of dropping them

- `StoreDocument.fromSchema` now fails with the new `@public` `UndeclaredAnnotationKeyError` — carrying the document's `$id` and every offending key — when a caller-supplied `includeAnnotationKey` admits a key outside the declared keyword families (the vscode set, `x-taplo`, `x-tombi-*`, `x-intellij-*`, `x-ai-*`).

- Previously such keys were admitted into the Draft 2020-12 document and silently discarded by the Draft-07 lowering, so the package's compatibility guarantee was really a side effect of a dependency's behavior. Since rc.112 no longer discards them, that guarantee is now enforced by the package itself — and enforced loudly, because a caller who asks for a key and silently does not get it has no way to notice.

- Declared families are still admitted unconditionally, regardless of the caller's predicate.

```ts
// Fails: UndeclaredAnnotationKeyError, keys: ["x-custom"]
yield* StoreDocument.fromSchema(schema, {
  $id: "https://example.com/schemas/tool.json",
  jsonSchema: { includeAnnotationKey: (key) => key === "x-custom" },
});
```

#### The whole kit tracks Effect `4.0.0-rc.112`

- Every package's `effect` peer moves to the new pin. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it.

### Bug Fixes

- `@effected/schemastore`: the `#/definitions` to `#/$defs` `$ref` rewrite no longer descends into declared-family annotation values. A `$ref`-shaped string inside an `x-taplo` or `x-ai-*` payload is opaque advice addressed to a language server, and was being rewritten in transit.
- A known limitation, still open upstream as [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084): a `Schema.Class`'s class-level annotations — `title` and `description` as well as the declared families — never reach the emitted document, because core generates the definition from the class's encoded AST. A hoisted `Schema.Struct` keeps its annotations. Annotate a `Schema.Struct` root instead.

### Documentation

#### The Claude Code and Copilot plugins are Effect v4 only

- The v3-to-v4 migration material is retired: the `effect-migrator` agent and the `effect-v4-construct-map` skill are removed, along with the migration framing that ran through the remaining skills. The facts underneath it are kept, restated as statements of what v4 is rather than what changed.

- The SessionStart briefing now states plainly that an agent's recall of Effect is out of date by construction, and routes it to the specialist agents or the skills rather than to a guess. It also reports whether the repo vendors Effect source at `.repos/effect` and whether that pin matches the kit's — a stale vendored tree is worse than none, because it answers confidently and wrongly.

- Several skill claims were re-measured against rc.112 and corrected, including one whose stated mitigation pointed at the wrong signal: for a zero-collection vitest run it is the `Tests: 0/0 passed` line that lies, while the exit code is honest. [#623][#623]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effect/tsgo | devDependency | updated | 0.36.5 | 0.41.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | peerDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#623]: https://github.com/spencerbeggs/effected/pull/623

## 0.10.0

### Features

- `configList` and `configGet` accept a new `scope` option (`{ scope: "local" }`) to read only the checkout's own declared configuration instead of the merged (repository + global + system) view. Passing both `scope` and `file` (on `configList`) fails typed as a `GitCommandError` rather than silently preferring one — git itself accepts only one source selector. `configSet` is unaffected: it always writes repository-local config and offers no scope option, deliberately, to avoid leaking a setting onto a shared machine or CI runner. [#497][#497]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#497]: https://github.com/spencerbeggs/effected/pull/497

## 0.9.0

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | :-- | :-- | :-- | :-- | :-- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.107 | 4.0.0-rc.109 | [#389][#389] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#389]: https://github.com/spencerbeggs/effected/pull/389

## 0.8.0

### Features

- ### Wider `submoduleUpdate`
  `Git.submoduleUpdate` now accepts the full flag family `git submodule update` supports:
  ```ts
  yield* git.submoduleUpdate(cwd, {
  	init: true,
  	checkout: true, // override submodule.<name>.update = none
  	remote: true, // track the remote branch tip, not the recorded sha
  	fetch: false, // --no-fetch
  	recursive: true,
  	force: true,
  });
  ```
  ### Config section removal and rename
  Two new mutating `Git` methods round out `GitConfig` editing: `configRemoveSection` (`git config --remove-section <section>`) and `configRenameSection` (`git config --rename-section <old> <new>`). Both fail loud — matching `configUnset` — when the named section does not exist.
  ### `fetch`: verbatim refspecs and an `unshallow` mode
  `Git.fetch`'s `ref` option now passes through **verbatim**, so it accepts a full refspec (`src:dst`, optionally `+`-prefixed) as well as a bare ref:
  ```ts
  yield* git.fetch(cwd, { ref: "+refs/heads/main:refs/remotes/origin/main" });
  ```
  This matters under a single-branch clone (`actions/checkout`'s default): a bare-ref fetch there only updates `FETCH_HEAD` and never creates the remote-tracking ref, so the `+src:dst` spelling is the only one that materializes `origin/main`.

  `fetch` also gains an `unshallow` option (a distinct mode git rejects outside a shallow repository, and never alongside `depth`), and a new dedicated probe, `Git.isShallow`, to check first.
  ### `Git.mergeBaseOption`
  A new `Git.mergeBaseOption(cwd, a, b)` sits beside `Git.mergeBase`. Two refs with no common ancestor exit non-zero either way; `mergeBase` keeps surfacing that as a loud `GitCommandError`, while `mergeBaseOption` degrades it to `Option.none()` for callers that want a probe answer instead of a failure. `Git.mergeBase` itself is unchanged. [#366][#366]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#366]: https://github.com/spencerbeggs/effected/pull/366

## 0.7.0

### Bug Fixes

- Construction/decode failures now throw a generic `"Schema validation failed"` message with the structured `SchemaIssue.Issue` available on `error.cause` — format it with `SchemaIssue.makeFormatterDefault()` for a human-readable report. [#322][#322]

### Refactoring

- Migrated error classes to Effect's renamed `Schema.TaggedError` (was `Schema.TaggedErrorClass`); the call shape is unchanged and no consumer action is required.
- Updated `Gitmodules`' internal `SchemaIssue.InvalidValue` construction to the new `(annotations, input)` argument order (the `Option`-wrapped first argument is gone).

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | peerDependency | updated | 4.0.0-beta.101 | 4.0.0-beta.107 |

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#322]: https://github.com/spencerbeggs/effected/pull/322

## 0.6.0

### Breaking Changes

- Every `GitCommand` constructor now returns a `GitInvocation` — the spawnable
  command plus `redactedArgs`, the same argv with sensitive positionals
  masked (a `configSet` value is masked wholesale; a URL's embedded
  `userinfo@` is stripped) — instead of a bare command value. `GitCommandError`
  now carries `redactedArgs` in `args`, and renders them in `message`, so raw
  argv never reaches an error value. This only affects direct consumers of
  `GitCommand`'s constructors; the `Git` service surface is unaffected.
  ````ts
  import { GitCommand } from "@effected/git";

  const { command, redactedArgs } = GitCommand.configSet("user.email", "secret@example.com");
  ``` [#295](https://github.com/spencerbeggs/effected/pull/295) Thanks [@spencerbeggs](https://github.com/spencerbeggs)!
  ````

### Features

- Added a pure `GitConfig` document model: a lossless git-config parser and
  serializer that round-trips arbitrary git-config text byte-for-byte and
  supports surgical, comment- and formatting-preserving edits, failing typed
  (`GitConfigParseError`, `GitConfigEditError`) instead of throwing.
  ```ts
  import { GitConfig } from "@effected/git";
  import { Effect } from "effect";

  const program = Effect.gen(function* () {
  	const config = yield* GitConfig.parse(text);
  	const updated = yield* Effect.fromResult(config.set("user", undefined, "name", "Ada"));
  	return updated.stringify();
  });
  ```
  Added `Gitmodules`, a typed read view over `.gitmodules` (`GitmodulesEntry`,
  a `FromString` codec), with mutation helpers (`setUrl`, `setPath`,
  `setBranch`, `setShallow`, `add`, `remove`, `rename`) that compile to
  surgical `GitConfig` edits rather than hand-rolled text editing.

  Added a submodule tier to `Git`: `submoduleStatus`, `submoduleInit`,
  `submoduleDeinit`, `submoduleSync`, `submoduleSetUrl`, `submoduleSetBranch`,
  `submoduleAbsorbgitdirs`, `submoduleForeach`.

  Added worktree-state, branch and shallow-repo members: `reset`, `clean`,
  `restore` (a fail-loud posture — no silent partial application), `branchCreate`
  (now also drives `checkout -B` / `branch -f` via a `force` option),
  `branchDelete`, `isShallow`, `fetchUnshallow`. `StatusEntry` gained
  `toLine`/the static `format` helper for rendering porcelain-shaped status
  output back out, with a `StatusRenderOptions` controlling the new-path
  default.

  Added a second tier of members: `lsRemote` with `LsRemoteEntry`
  (`shortName`/`nearMatches` for suggesting the closest ref on a typo), the
  remote tier (`remoteAdd`, `remoteRemove`, `remoteSetUrl`), the stash tier,
  `branchList`, `tagCreate`, `tagDelete`, `tagList`, `forEachRef`, `revList`,
  `commit`, `push`, `pull`, `configList`, `configGetAll`, `configUnset`,
  `rm`, `mv`, `checkIgnore`, the worktree tier (`worktreeAdd`, `worktreeList`,
  `worktreeRemove`), and `lsFiles`. `Git` grew from 26 to 69 members.

  Three new typed errors, added only alongside the new members that can raise
  them — no existing member's error union changed: `NonFastForwardError` from
  `push`, and `MergeConflictError` / `DirtyWorktreeError` from `pull`,
  `stashPop` and `stashApply`.

## 0.5.2

### Maintenance

- Switching internal dependency versioning from `~` to `^` ranges.

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.5.1

### Refactoring

- `GitCommand` is now a static class with a private constructor rather than an
  `as const` namespace object. Call syntax is unchanged (`GitCommand.show(...)`);
  each member's TSDoc now ships in the built `.d.ts`, where an `as const`
  object's inferred member types previously dropped it. [#180][#180]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#180]: https://github.com/spencerbeggs/effected/pull/180

## 0.5.0

### Features

- ### `Git.makeTest` and `Git.layerTest`
  Testing anything git-backed previously meant constructing all 26 methods of the service by hand, so a test that scripted two of them carried 24 lines of stubs that existed only to satisfy the interface — and every one of them broke whenever the service gained a method.

  The sanctioned double supplies overrides per method:
  ```ts
  const layer = Git.layerTest({
    show: () => Effect.succeed("file contents"),
    lsTree: () => Effect.succeed([]),
  });
  ```
  Anything not overridden dies with a named message identifying the method, so a test still proves that nothing else was touched. The TSDoc records what the double deliberately does not model — stderr classification, the option-injection guard, and the spawn environment all stay with the real layer. [#175][#175]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#175]: https://github.com/spencerbeggs/effected/pull/175

## 0.4.2

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.99 | 4.0.0-beta.101 | [#162][#162] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#162]: https://github.com/spencerbeggs/effected/pull/162

## 0.4.1

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.98 | 4.0.0-beta.99 | [#122][#122] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#122]: https://github.com/spencerbeggs/effected/pull/122

## 0.4.0

### Features

- `GitCommandError` now carries a `kind` discriminant that separates a pre-spawn guard rejection from a genuine git failure. `"refused"` means a pre-spawn guard (an option-like ref) rejected the invocation before any process spawned; `"failed"` means git actually ran and exited non-zero, or the spawn itself failed. Composed retry and fallback logic can route on the discriminant instead of parsing the `detail` prose.
  - `Git.fetchAny` drops its duplicated up-front guard and short-circuits a refused ref by routing on `error.kind === "refused"`, with identical behavior [#106][#106]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#106]: https://github.com/spencerbeggs/effected/pull/106

## 0.3.0

### Features

- ### `Git.fetchAny` — fetch a ref without knowing whether it's a tag
  `Git.fetchAny(cwd, { ref, remote?, depth? })` fetches a ref that might be a tag or a branch without the caller needing to know which. It tries the tag form first (`git fetch [--depth <n>] <remote> tag <ref>`), and falls back to the plain form (`git fetch [--depth <n>] <remote> <ref>`) when the tag attempt fails with `UnknownRefError` or any `GitCommandError`. A `NotARepositoryError` from the tag attempt propagates immediately rather than retrying. When both attempts fail, the plain fetch's error is the one surfaced.
  ```ts
  import { Git } from "@effected/git";
  import { Effect } from "effect";

  const program = Effect.gen(function* () {
  	const git = yield* Git;
  	yield* git.fetchAny("/repo", { ref: "v1.2.3" });
  });
  ```
  ### `GitShape` is now exported
  The `Git` service's interface is exported as `GitShape`, so a consumer can type a variable, field or test fake holding the service without re-declaring the surface: `Layer.succeed(Git, fake)` accepts any `GitShape`.

### Documentation

- `NameStatusEntry.status` decodes git's one-letter diff codes using this package's own spelling — notably `"typeChanged"` and `"broken"`, not porcelain's `"typechange"` — now called out explicitly in the TSDoc for consumers mapping onto an existing enum that follows porcelain's spelling. [#91][#91]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#91]: https://github.com/spencerbeggs/effected/pull/91

## 0.2.0

### Features

- `Git` grew from 8 to 25 service methods, closing [#82][#82].
  ### Expanded read tier
  - `nameStatus(cwd, { base, head?, relative? })` — each changed path typed as added, modified, deleted, renamed, copied, and more, with `oldPath` carried on renames. Omit `head` to diff the working tree against `base`; supply it to diff a `base...head` range.
  - `unstagedChanges`, `stagedChanges`, and `untrackedFiles` are now first-class service methods (previously internal to `workingChanges`). `workingChanges` now composes them, and its `options` parameter is optional.
  - `lsTree(cwd, ref, { pathspec? })` gained an optional pathspec to scope the listing.
  - `defaultBranch`, `currentBranch`, `configGet`, and `remoteUrl` are new `Option`-answering probes. An unset remote `HEAD`, a detached `HEAD`, or a missing config key/remote all degrade to `Option.none()` rather than an error.
  - `repoRoot(cwd)` returns the absolute repository root path.
  - `commitInfo(cwd, ref?)` returns a commit's sha, `%G?` signature verdict, and raw message as a new `CommitInfo` model.
  - `status(cwd)` returns the working tree's porcelain status listing as `StatusEntry` values.

  ### New mutating tier
  `checkout` gained a `detach` option, and six new mutating methods join it: `fetch`, `submoduleUpdate`, `submoduleAdd`, `sparseCheckoutSet`, `configSet`, and `add`. Every mutating method's TSDoc opens with "Mutating:" — nothing in the package serializes concurrent access, so a caller running two mutating calls (or a mutating call alongside a read) against the same `cwd` at once owns the race.
  ```ts
  import { Git } from "@effected/git";
  import { NodeServices } from "@effect/platform-node";
  import { Effect, Layer } from "effect";

  const program = Effect.gen(function* () {
    const git = yield* Git;
    yield* git.fetch("/repo", { ref: "main" });
    yield* git.checkout("/repo", "main");
    const info = yield* git.commitInfo("/repo");
    return info.sha;
  });

  const GitLive = Git.layer.pipe(Layer.provide(NodeServices.layer));
  Effect.runPromise(program.pipe(Effect.provide(GitLive)));
  ```
  `fetch`, `submoduleUpdate`, and `submoduleAdd` classify git's "couldn't find remote ref" stderr as `UnknownRefError` — the typed signal a tag-then-branch fetch fallback (`Effect.orElse`) can branch on. `configSet` refuses a leading-dash value on `key`, `value`, or `options.file` rather than risk git reading it as a flag; a legitimate config value starting with `-` cannot be written through this method.
  ### New exported models
  `NameStatusEntry`, `CommitInfo`, and `StatusEntry` join `LsTreeEntry` as exported parsed-result models.

  All changes are additive and non-breaking. [#85][#85]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#82]: https://github.com/spencerbeggs/effected/issues/82

[#85]: https://github.com/spencerbeggs/effected/pull/85

## 0.1.0

### Features

- Initial release: typed git introspection as an Effect service. Read a repository's state at any ref without checking it out, plus `checkout` — the one deliberately-marked mutation. Subprocesses run through Effect core's `ChildProcessSpawner` contract, required in `R` and provided once at the edge, so the package has zero runtime dependencies and zero `node:` imports.
  ### Reading repository state
  `Git.show` reads a file at any ref, `Git.changedFiles` lists a range, `Git.refExists` probes a ref — none of them touch the working tree.
  ```ts
  import { Git } from "@effected/git";
  import { NodeServices } from "@effect/platform-node";
  import { Effect, Layer, Option } from "effect";

  const program = Effect.gen(function* () {
    const git = yield* Git;
    const manifest = yield* git.show("/repo", "v1.2.0", "package.json");
    const changed = yield* git.changedFiles("/repo", { base: "main", head: "HEAD" });
    const released = yield* git.refExists("/repo", "refs/tags/v1.2.0");
    return { manifest: Option.getOrNull(manifest), changed, released };
  });

  const GitLive = Git.layer.pipe(Layer.provide(NodeServices.layer));

  Effect.runPromise(program.pipe(Effect.provide(GitLive))).then(console.log);
  ```
  ### Classification into typed answers
  git's exit codes and stderr are read in exactly one classification step: a path absent at a valid ref is `Option.none` from `show`, an unresolvable ref is `false` from `refExists` or a typed `UnknownRefError` elsewhere, a directory outside a work tree is `NotARepositoryError`, and everything else is a `GitCommandError` carrying the exit code and stderr intact.
  ```ts
  import { Git } from "@effected/git";
  import { Effect, Option } from "effect";

  const contentAt = (cwd: string, ref: string, path: string) =>
    Effect.gen(function* () {
      const git = yield* Git;
      return yield* git.show(cwd, ref, path);
    }).pipe(
      Effect.catchTag("UnknownRefError", () => Effect.succeed(Option.none<string>())),
      Effect.catchTag("NotARepositoryError", (e) => Effect.die(e)),
    );
  ```
  Also ships `Git.lsTree`, `Git.mergeBase`, `Git.revParse` and `Git.checkout`, plus `GitCommand.*` — the seven invocations as pure, inspectable `Command` values you can test against without spawning anything. [#81][#81]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#81]: https://github.com/spencerbeggs/effected/pull/81
