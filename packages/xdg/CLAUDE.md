# @effected/xdg

XDG Base Directory resolution. Eleventh migration, and the XDG half of the
`xdg-effect` split — the SQLite half is `@effected/store`.

**Design doc:** `@./okf/modules/xdg.md`

## Dependencies and IO

`effect`, `@effected/walker` and `@effected/config-file` are the peers, plus
`@effected/glob`, `@effected/jsonc`, `@effected/toml` and `@effected/yaml`, which
those two bring into the closure; the **one runtime dependency** is `@effected/telemetry` (which itself depends only on `effect`). IO goes through `effect`-core `FileSystem` and
`Path`, arriving via the `R` channel. The two direct workspace edges (`walker`,
`config-file`) bring no external dependency (R2); the
other four are peers that complete the closure, so xdg's consumers pay
nothing for them.

**xdg does NOT depend on `@effected/store`, and must not.** A layer over a database
file needs `@effected/store/node` and its driver peer, `@effect/sql-sqlite-node`,
which would propagate (R2) to every consumer. That split is the whole reason this package is small. The
glue that wires an `AppDirs` path into a `Store` belongs in `@effected/app`.

Needs **no platform package, even in tests** — core's `Path.layer`, plus a real in-memory volume from `@effected/memfs` (a devDependency) wherever a suite needs filesystem behavior.

## Resolve once, at layer construction

The load-bearing shape decision. `Xdg`'s service shape **is** `XdgPaths`, and
`AppDirs.dirs` is a plain `ResolvedAppDirs` **value**, not an `Effect`. The
environment is fixed when the layer is built, so that is where it is read.

Three consequences, and they are why the design holds together:

- Reading a path cannot fail. The only fallible members are the `ensure*` ones,
  which touch the filesystem.
- `AppDirs.layer`'s error channel is `never`. The one resolution failure — the
  home directory unset (`HOME`, or on win32 `USERPROFILE` then `HOME`) —
  surfaces on `Xdg.layer` as `XdgEnvError`, before an `AppDirs` exists.
- `XdgConfig.savePath` gets a `never` channel, which is the **only** way it fits
  config-file's `defaultPath?: Effect<string, never, RR>` slot without an
  `orDie`. v3 recomputed all eight env reads on every property access, so this
  did not typecheck without laundering.

## Invariants

- **The six-level precedence** per directory kind: explicit override → XDG env
  var namespaced → native dir (`native: true` only) → the XDG spec's per-kind
  default namespaced (`specDefaults: true` only: `~/.config`, `~/.local/share`,
  `~/.cache`, `~/.local/state`) → `<home>/<fallbackDir>` → `<home>/.<namespace>`.
  `specDefaults` answers for all four kinds, so `fallbackDir` is dead beside it.
  It stays opt-in: flipping it on moves an existing application's directories.
- **A relative XDG value is ignored**, per the spec: `Xdg.layer` drops a relative
  `XDG_*_HOME`, `XDG_RUNTIME_DIR` or `*_DIRS` entry as though unset (an emptied
  `*_DIRS` takes the spec default). `XDG_*` uses the platform's absolute rule;
  `APPDATA`/`LOCALAPPDATA` always the win32 rule, so the answer never depends on
  the host. On win32 `*_DIRS` split on `;`. Home is deliberately not validated,
  and a missing home still fails the layer eagerly.
- **The win32 home is `USERPROFILE`, then `HOME`.** `XdgEnvError.variable` is
  `"USERPROFILE"` there, meaning neither was set.
- **xdg stays independent of core `UserDirectories`** (`effect/persistence`,
  unstable) — see `okf/decisions/xdg-stays-independent-of-core-userdirectories.md`.
  `__test__/CoreParity.test.ts` pins the agreed subset as an oracle.
- **The runtime directory has no fallback ladder.** An override, or
  `$XDG_RUNTIME_DIR` namespaced, or nothing. It must be user-owned and mode 0700,
  so inventing a fallback would be a lie — the key is simply absent.
- **`NativeDirs.resolve` returns `Option.none()` on Linux.** XDG *is* the native
  convention there, so the rung is skipped rather than filled with a duplicate of
  the XDG answer. Filling it would shadow the rung below.
- **The platform is a `Context.Reference`, never a global read.** `CurrentPlatform`
  defaults to `process.platform`. This is what makes the darwin/win32 matrix
  testable with no platform IO — do not reintroduce `globalThis.process.platform`
  inside the resolution code, which is what v3 did in two places. Three sites
  read it — `Xdg.layer`, `AppDirs.layer` and `XdgConfig.nativeResolver` — so an
  override is provided once, at the edge, beneath all three.
- **A namespace is one path component.** Empty, or containing `/` or `\`, or
  `..` — all are **defects** at layer construction, not typed errors. It can only
  come from code, and `namespace: "../.."` would resolve the app's directories
  outside the home directory.
- **`Xdg.layerFromEnv(env)` and `Xdg.layer` share one resolution** (`readPaths`
  in `Xdg.ts`); `layerFromEnv` takes a **record only** and provides it to that
  resolution as `ConfigProvider.fromEnvRecord(env)` (so `""` reads as unset); it
  is `Layer.fresh`, mirroring
  `RuntimeEnv.layerFromEnv` of `@effected/env`: one layer value re-reads its source on every build, even
  nested inside a provide of itself (pinned; removing `Layer.fresh` fails that test). Separate
  calls are independent anyway, since each returns a new layer. Never answer "read an env record" by providing a
  `ConfigProvider` beneath the static `Xdg.layer` — it is memoized by reference,
  so the first provider wins graph-wide (the `XdgLayerFromEnv` suite pins that as
  its control). `Xdg.layerFrom(paths)` is the different, older thing: fixed paths.
  There is **no** posix `USERPROFILE` fallback — declined 2026-10-26 — so the
  home rule is identical across both layers.
- **Departures from the spec are opt-in, through `XdgEnvOptions`**
  (`Xdg.layerWith(options)`, `Xdg.layerFromEnv(env, options)`), and every
  default is the spec: `layerWith({})` is `Xdg.layer`. `homeFallback` replaces
  only a *missing* home (`Config.option` → `none`), never a set one and never a
  provider failure; an empty result fails as before, a throw is a defect.
  `relativeHomes: "keep"` keeps a relative `XDG_*_HOME` as given and touches
  nothing else (`XDG_RUNTIME_DIR` and `*_DIRS` stay spec). Never flip a default:
  the spec rule and the declined `USERPROFILE` ruling both stand
  (`__test__/XdgEnvOptions.test.ts`, each clause mutation-checked).
- **`AppDirs.segment(name)` is a persisted contract.** It is vitest-agent's
  `normalizeWorkspaceKey` byte for byte (`/`→`__`, outside `[A-Za-z0-9._@-]`→`_`,
  `_{3,}`→`__`, **no `u` flag** so an astral character is `__`), returning a
  `Result` that fails `AppDirsSegmentError` (`empty` / `dot` / `dot-dot`) on the
  three results that name no child. Never "fix" the regex flags or the collapse
  rule: stored data directories are keyed on today's output, and the suite runs
  a copy of the original as an oracle. It does not refuse Windows device names
  or trailing dots — the mapping must be platform-independent →
  `okf/limitations/xdg-segment-win32-aliasing.md`.
- **Every join goes through `Path.Path`**, never string interpolation. v3 built
  every path with `${home}/Library/...`, which emits forward slashes on Windows.

`XdgConfig` is a static class with a private constructor, not an `as const`
namespace object — an `as const` object's member types are inferred in the
built `.d.ts` and lose their TSDoc entirely, while a class's `static readonly`
declarations keep it. Call syntax is unaffected (`XdgConfig.resolver(...)`).

## Absorption is per candidate — the one real bug fixed

`XdgConfig.resolver` searches the whole config search path (`~/.config/<ns>`,
then each `$XDG_CONFIG_DIRS` entry) through **`Walker.firstMatch`**. v3 wrapped
its whole resolver in one `Effect.catchAll(() => Option.none())`, which absorbs
at the wrong granularity: an `EACCES` on the first candidate aborted the probe
and hid a perfectly readable config behind it.

Both the absorption and the ordering are pinned by tests that have been **watched
failing** against the v3 shape. Do not replace `Walker.firstMatch` with a local
loop plus a trailing `catch`.

`$XDG_CONFIG_DIRS` / `$XDG_DATA_DIRS` are modeled here for the first time — v3
ignored the search-path half of the spec entirely. Without them `firstMatch`
would be a one-element loop and the walker edge would be ceremony.

## Testing and building

Tests in `__test__/`, `@effect/vitest`, `assert.*` — never `expect`.

```bash
pnpm vitest run packages/xdg
pnpm build --filter @effected/xdg   # from the repo root
```

- The environment is driven with
  `ConfigProvider.layer(ConfigProvider.fromUnknown({...}))`. Never mutate
  `process.env`.
- The platform is pinned with `Layer.succeed(CurrentPlatform, "win32")`.
- **The `AppDirs` suite runs on `@effected/memfs` with a delegate-by-default `makeDirectory` spy.** The handler records the path and returns `undefined`, so the directory is really created rather than merely observed, and the suite still asserts *which* directories were made, in which order.
- **Never record eagerly.** `AppDirs` builds its `ensure*` effects once, at layer construction, so a recorder that pushes in the stub body counts four directories that were never created and every assertion measures construction instead of execution. A fault handler is consulted when the method is *called*, so the property now comes free where the old `layerNoop` stub needed an explicit `Effect.suspend` — the trap still waits for any recorder written by hand.
- **The `XdgConfig` suite runs on `@effected/memfs` too**, with an `exists` fault handler that records each probe and raises `PermissionDenied` on the `denied` paths. Denied paths are SEEDED, so the fault is load-bearing — disarmed, the probe would find them — and file bodies are seeded explicitly (`files`); an unseeded read fails `NotFound` rather than answering a canned body.
- The bundler's default config carries the **narrow** `_base` suppression. Never widen it.
