# @effected/env

Effect-native environment detection: which agent or CI (and which CI run) is
running a program, which terminal session it is in, what the terminal can do
(colour level, hyperlinks, columns), and which audience the output is for. Also
`ShellExports`, a strict reader and writer for shell export files. Read once through `Config`, swapped in tests with `layerTest`.

**Design doc:** `@./okf/modules/env.md` — Load when: changing the public
surface, adding a detector, or deciding whether a capability belongs here
versus in `@effected/cli-kit` or `@effected/kit`.

## Purity rules

`effect` is the only peer, and `@effected/telemetry` (which itself depends
only on `effect`) the one runtime dependency. **Never add another.** `@effected/workspaces` is a devDependency for the `SourceBoundary`
purity test only, and `@effected/memfs` one for the `InnermostAgent` `/proc`
tests.

- `src/` has no `process` reads, no `node:`, `@effect/platform*` or
  `@effected/*` imports beyond `@effected/telemetry`, and no `console.*` or stdout writes.
  `__test__/purity.test.ts` runs a `SourceBoundary` scan that enforces exactly
  this. `node:` imports are allowed in `__test__/`.
- Nothing is read at import time. Every read happens inside a layer's
  construction Effect, through `Config`.
- House style: a module's functions and layers are free-standing exports
  (`Audience.layer`, `Sgr.paint`). A `Context.Service` class has an empty body.
  No `as const` namespace objects.
- One module per concept, each a namespace on the root and a subpath
  (`@effected/env/Sgr`); `src/index.ts` holds `export * as X` lines only.
  `CurrentRuntimeEnv` and its layers are in `RuntimeEnv`. `CiName` and
  `ColorLevel` hold types alone. `__test__/surface.test.ts` pins every module's
  keys.
- `Sgr` imports no module but a type, so `@effected/env/Sgr` stays one file:
  `__test__/integration/built-package.int.test.ts` and a bundle budget hold it.
- `quoteUnsafe` throws `RangeError` messages that start `ShellExports.quote:`.
  A test pins the text; leave it alone.
  Detectors live under `src/internal/` and are not exported.

## The five oracles

Never pin this package's own output as the oracle in a test.

- Colour depth: Node's `tty.WriteStream.prototype.getColorDepth`.
- OSC 8 hyperlink support: std-osc8's own shipped test cases.
- Agent and CI detection: std-env 4.3.0's table, transcribed from source, **minus
  the runtime hosts** (and the rows std-env marks `ci: false`, and four hosts with
  no build-only evidence); the exclusion list and its reasons live in
  `src/internal/ci.ts`. One documented departure: `false`, `0`, `off` or `no`
  (any case) on `CI`, `CONTINUOUS_INTEGRATION` or a provider marker means NOT CI,
  where std-env reads any non-empty value as set. `JENKINS_URL` detection matches
  std-env.
- `InnermostAgent`'s process-table readers: Node's own `process.ppid`. The
  reader the machine uses (`/proc` on Linux, `ps` elsewhere) must start the
  walk there; the nesting fixtures are the measured Claude Code and Copilot CLI
  environments, which carry both hosts' variables either way round.
- `ShellExports`: real bash. Generated maps go through bash's own `printf %q` and
  through `format`, and bash **sources** the result (`quoteUnsafe`'s words are read back by
  bash 5 and bash 3.2 as `set --` arguments; the `posix` and `always` options are also read back by `/bin/sh` and dash); the exported values must equal
  what `parseResult` returns. Only dialect-valid text is ever sourced. Run bash with
  `--norc --noprofile`, and give any `BASH_ENV` probe `</dev/null`: bash treats a
  socket stdin as the sshd heuristic and reads its rc file. Source a file written
  into the sandbox, never `/dev/stdin`: Node hands the child a socket for fd 0 on
  Linux and `open("/dev/stdin")` fails with ENXIO, so the source exports nothing.
  A file bash could not read exits 97 and fails the test; it is never a verdict.
  Source as the script's first command. `PIPESTATUS` is on the denylist: bash keeps
  an exported one only as the very first command a shell runs (bash 3.2 through 5.3
  alike), so the special-name detector exports each name on a file's second line,
  and a separate suite pins both positions. Special-name evidence
  needs bash >= 5 (`COMP_WORDBREAKS` is special); `SRANDOM` is special from 5.1 and
  `BASH_MONOSECONDS` / `BASH_TRAPSIG` from 5.3, and the suite asserts them plain below;
  the bash 3.2 suites (macOS `/bin/bash`) cover `decodeResult`'s mixed raw-byte
  `$'…'` form and skip where bash 3.2 is absent.

A posix `HOME`→`USERPROFILE` fallback was declined; `@effected/xdg`, which owns
home-directory reads, uses `USERPROFILE` only on win32.

## Test and build

Tests live in `__test__/`, use `@effect/vitest`, assert with `assert.*` —
never `expect`.

```bash
pnpm vitest run --project @effected/env   # this package's tests, from the repo root
pnpm build --filter @effected/env   # from the repo root
```
