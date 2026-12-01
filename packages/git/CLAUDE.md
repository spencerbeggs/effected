# @effected/git

Typed git introspection over core's `ChildProcessSpawner`, `FileSystem` and `Path`, which `Git.layer` resolves once at construction (its `R` is all three; the 101 `GitShape` members' `R` is `never`): a **read tier** that reads a repository's state at any ref without checking it out, a clearly-marked **mutating tier** that changes it, a **pure git-config core** (`GitConfig` with `Gitmodules` on top, no subprocess anywhere near them), and **`GitRemote`** (`src/GitRemote.ts`), a remote-address parser inside the boundary package: no spawn, no service, no regex, pure except `GitRemote.sameLocal`, which resolves real paths through `FileSystem | Path` in its own `R`. Boundary tier: `effect` is the only peer, one runtime dependency (`@effected/files`, for the atomic `info/exclude` write, a boundary package on `effect` alone), zero `node:` imports in `src/`.

Durable knowledge lives in the OKF bundle at the repo root. Start at `okf/modules/git.md`, then load what the task needs:

- Package design, tiers, the module map, the parsed models and the argv rules → `okf/modules/git.md` — Load when: changing the service surface, adding a member or constructor, or touching a parser or parsed model.
- Error classification (the `ClassifyKind` table, what each kind buys, absorption of `PlatformError` and the timeout, the per-line access rows and their precedence, and the `refusal` line chosen from the same reading) → `okf/decisions/git-classification-happens-once.md`, `okf/limitations/git-stderr-classification-unanchored.md` — Load when: adding a `ClassifyKind` row, a typed error, or asking why a git failure surfaces as the error it does.
- Redaction (the `redactedArgs` mask via `GitRemote.redact` and the backstop, the `scrub` closure over stored stderr, span annotations) → `okf/conventions/git-redaction-policy.md` — Load when: adding a constructor that takes a URL, remote or config value, touching `internal/redact.ts` / `internal/redactRemote.ts`, or annotating a span.
- Remote addresses (`GitRemote.parse`/`format`/`redact`/`redactText`/`repositoryPath`/`identity`/`equals`/`sameRepository`/`credentials`/`localPath`/`resolveLocalPath`/`sameLocal`, the four forms in git's classification order, the credential contract, the last-`@` rule) → `okf/modules/git.md` — Load when: touching `GitRemote.ts` or deriving a key from a remote URL.
- Environment pins and the ssh `BatchMode` resolution → `okf/invariants/git-command-constructors-carry-no-cwd-or-env.md`, `okf/decisions/git-ssh-pin-appends-and-declines.md`, `okf/limitations/git-network-member-latency-multiple-of-timeout.md` — Load when: touching `BASE_ENV`, `resolveSshEnv`, `withBatchMode`, or adding a network-touching member.
- The in-progress operation and submodule descent (`operationInProgress`, the sequencer-only state, `ignoreSubmodules` on `workTreeState`/`unstagedChanges` and its raise to `dirty` under untrusted mode) and `Gitmodules.resolveUrl` (git's `relative_url`, held to `git submodule init` by a parity table) → `okf/modules/git.md` — Load when: touching `operationOf`, `OPERATION_PATHS`, `ignoreSubmodulesFor` or `Gitmodules.resolveUrl`.
- Gitfiles (`GitFile.parse`/`parseResult`, the pure `gitdir: <path>` pointer parser, git's own rules) → `okf/modules/git.md` — Load when: touching `GitFile.ts`.
- Locating a repository from inside a git hook (`GitLocateOptions.ignoreRepositoryEnv` on `repoRoot`/`commonDir`/`treeIdentity`, `internal/repositoryEnv.ts`) → `okf/modules/git.md` — Load when: touching the locating reads or the environment they spawn with.
- Locating a repository (`repoRoot` is physical, `commonDir` is identity across worktrees, `treeIdentity` + `TreeIdentity.relation` compare trees with no realpath, `upstream` reports a gone upstream) → `okf/modules/git.md`, `okf/decisions/physical-ceiling-is-a-separate-static.md` — Load when: touching `repoRoot`, `commonDir`, `treeIdentity` or `upstream`, or bounding an upward walk by the repository root.
- Config reads versus writes → `okf/gotchas/git-config-read-without-scope-is-merged.md`, `okf/limitations/git-config-set-refuses-dash-leading-values.md` — Load when: touching `configGet`, `configList` or `configSet`.
- Integration-suite traps → `okf/gotchas/git-protocol-file-allow-does-not-reach-submodule-clone.md`, `okf/gotchas/git-log-follow-drops-merge-commits.md` — Load when: writing or debugging a fixture under `__test__/integration/`.
- Testing standards (the shared-fixture `beforeAll`/`afterAll` lifecycle, `assert.*`, the mock spawner) → `okf/conventions/testing-standards.md` — Load when: writing tests or mocking the spawner.

## Operating rules

- Every mutating method's TSDoc opens with the literal word `"Mutating:"`; that is the only tier signal a caller gets, and nothing here serializes concurrent access. A method that mutates only under an option opens with the option-gated form, e.g. `Mutating: only with deepen — fetches from the remote and deepens the clone; read-only otherwise.`
- Every `Git` method funnels through the private `classify` step in `Git.ts`; no other path behind the `Git` service's members may inspect `stderr`, `stdout` or `exitCode`. Test tooling is exempt: `src/testing/` runs its own fixture spawns through `internal/run.ts`'s `runCollected` and reads their results directly, because a fixture step either succeeds or fails the test. The stderr matching is unanchored by design — do not "fix" it without discussion.
- A `GitCommand` constructor carries argv and a redaction mask only — no `cwd`, no `env`, no validation. Do not put a pin or a guard back onto one; `assertGitCommand` fails at once.
- A new network-touching member routes through `runForNetwork`; a non-network member never does.
- `parseNameStatus` and `parseStatus` order their rename tokens opposite each other and must never be merged into one implementation.
- Do not delete the dual-stream backpressure integration test; it is the sole regression guard for `runCollected`'s `{ concurrency: "unbounded" }`.
- Never give a member a per-call platform `R` again: a member that reads a file goes through `make`'s `withPlatform` wrapper over the services `Git.layer` resolved. A per-call `R` invites `Effect.provide(context)`, which replaces a `withRunOptions` scope's run options (`untrusted` included) without an error.
- `@effect/platform-node` is a devDependency for the integration suites only; never in `dependencies` or `peerDependencies`.
- A consumer needing a git read this package lacks gets `@effected/commands`' `Run.collect` (the README recipe), never `src/internal/run.ts`.
- `GitCommandError.access` is read line by line (`accessOfLine`, precedence `ACCESS_PRECEDENCE`), and `refusal` reuses that matcher, so the two can never disagree. Never match an access row against the whole stream again: a phrase split across two lines combined into a wrong reading.
- `GitFixture`'s environment sets `GIT_ALLOW_PROTOCOL=file` so no test reaches a real host; widen it only through `GitFixture.runOptionsWith({ allowProtocol })` in the one suite that needs a loopback transport, never by editing `FIXTURE_ENV`.
- `GitSpawn.cwd` comes from `EFFECTED_GIT_SPAWN_CWD` (`internal/spawnTrace.ts`), set on a spawn's env only while `CurrentSpawnTrace` is on, which only `GitFixture.recordSpawns` turns on. Keep it off by default: an ordinary `Git` spawn must carry no fixture variable.
- `SparseCheckoutState.canonicalCone` is the one canonical-cone rule, normalizing each entry as git's `strbuf_to_cone_pattern` does; `sparseCheckoutList` calls it. Never give either a private copy.
- `workTreeState` and `operationInProgress` read the operation through the one private `operationOf`; never give either its own marker list.
- Never widen the narrow `_base` suppression in the bundler's default config.

## Commands

```bash
pnpm vitest run packages/git/__test__   # @effect/vitest, assert.* — never expect; bare packages/git also matches the github-* packages
pnpm build --filter @effected/git   # from the repo root, through turbo
```
