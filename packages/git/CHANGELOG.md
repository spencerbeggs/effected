# @effected/git

## 0.51.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Refactoring

- Exclude file handling uses `ByteOrderMark` from `@effected/source`, with no change in behaviour [#1862][#1862]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.18.1 | 0.18.2 |
| @effected/source | dependency | updated | 0.6.1 | 0.7.0 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1862]: https://github.com/effected-dev/effected/pull/1862

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.51.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.18.0 | 0.18.1 |
| @effected/source | dependency | updated | 0.6.0 | 0.6.1 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.51.0

### Breaking Changes

#### `CommitMessage` reads trailers as git 2.56 does

- A line whose first separator is the `:` of `://`, with no space or tab before it, is no longer a trailer. This changes what `CommitMessage` parses:

- A last paragraph that is a bare URL is body text, where it was read as an `https` footer

- A URL line directly under `BREAKING CHANGE: x` makes the whole paragraph body text, so `isBreaking` is `false` unless the header has `!`

- `BREAKING-CHANGE://x` is not a footer either

- **Migration:** put a blank line between a URL and the footers that follow it.

#### Footer values are trimmed of git's white space only

- A footer's `value` keeps a vertical tab, a form feed or a no-break space at either end. Only space, tab, LF and CR are trimmed.

- **Migration:** trim the value yourself where you relied on those characters being removed. [#1819][#1819]

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Bug Fixes

- The `body-max-line-length` and `footer-max-line-length` rules of `CommitRules` now skip a line that holds an `http://` or `https://` URL, and a trailer line ending in an email address in angle brackets, as commitlint does
- When git cannot be started, `GitCommandError.detail` and the Debug transcript now quote git's redacted arguments in place of the platform's shell-quoted command line. A config value or URL password that holds a quote or a backslash, or a very short config value, no longer appears there [#1829][#1829]
- Commit reports now escape U+061C, U+200E and U+200F. These bidirectional marks passed through raw, although every bidirectional control was documented as escaped [#1841][#1841]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/source | dependency | updated | 0.5.1 | 0.6.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1819]: https://github.com/spencerbeggs/effected/pull/1819

[#1829]: https://github.com/spencerbeggs/effected/pull/1829

[#1841]: https://github.com/spencerbeggs/effected/pull/1841

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.50.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.16.0 | 0.17.0 |

## 0.50.0

### Features

- `Git.isAncestor(cwd, a, b)` says whether one commit is contained in another, which is whether moving the first to the second is a fast-forward
- `Git.upstreamOf(cwd, branch)` gives any local branch's upstream without checking the branch out: the remote, its tracking ref, whether that ref is gone, and the ahead and behind counts. A branch with no upstream is `Option.none()`
- `BranchUpstream`, `GitCommand.isAncestor` and `GitCommand.upstreamOf` are exported beside them

### Documentation

- The API docs name every member that pins the `ext::` and `fd::` transports, reports `GitCommandError.access` or fails with `UnmergedPathsError` [#1787][#1787]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.15.1 | 0.16.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1787]: https://github.com/spencerbeggs/effected/pull/1787

## 0.49.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.15.0 | 0.15.1 |

## 0.49.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.14.0 | 0.15.0 |

## 0.49.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.13.0 | 0.14.0 |

## 0.49.1

### Documentation

- Corrects member lists in the TSDoc that had fallen behind the service. `DirtyWorktreeError` can also come from `mergeFastForward`, `workTreePatchEntries` is a patch member, `raw` pins the `ext::` and `fd::` transports off, and the redaction policy and the members that use the layer's `FileSystem` are listed in full [#1744][#1744]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1744]: https://github.com/spencerbeggs/effected/pull/1744

## 0.49.0

### Features

#### `@effected/git/commit`, commit-message linting with no IO

- A new subpath for validating a commit message in a hook, a CLI or a Cloudflare Worker. It reaches `effect` and `@effected/source` and no `node:` module, so it loads on workerd.

- `CommitMessage.parse` cleans a raw message the way `git commit` does (comments, the scissors cut, blank lines), then reads a Conventional Commits header, a body and git's trailer block, keeping raw line numbers

- `CommitRules.run` runs a ruleset of plain `CommitRule` values over a message or raw text and returns a `CommitReport`

- `CommitRules.conventional()` ports `@commitlint/config-conventional`'s rules at its severities, with an opt-in `signed-off-by` rule through `{ signedOffBy: true }`. `CommitRules.configure` re-grades or drops a rule by name

- `CommitReport.format()` renders findings as plain text, or with colour through `CommitReport.ansi`. Findings quote an untrusted message, so control and bidirectional characters are written as escapes [#1739][#1739]

```ts
import { CommitRules } from "@effected/git/commit";

const report = CommitRules.run(
	CommitRules.conventional({ signedOffBy: true }),
	"feat: add a thing\n\nSigned-off-by: Ada <ada@example.com>\n",
);
report.valid; // true
console.log(report.format());
```

#### `Git.stamp` takes locate options

- `Git.stamp(cwd, options?)` now accepts the same `GitLocateOptions` that `Git.gitDir` and `Git.treeIdentity` take, so a stamp reads the repository you located.

- Under `{ ignoreRepositoryEnv: true }` both git processes the stamp spawns run with the repository environment removed, `GIT_INDEX_FILE` included. An inherited `GIT_DIR` (a git hook's) no longer chooses the repository and `GIT_INDEX_FILE` no longer chooses the index: the checkout found from `cwd` answers with its own index. Without the option nothing changes. [#1739][#1739]

```ts
import { Git } from "@effected/git";
import { Effect } from "effect";

const program = Effect.gen(function* () {
	const git = yield* Git;
	return yield* git.stamp(process.cwd(), { ignoreRepositoryEnv: true });
});
```

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | added | — | 0.5.1 |

[#1739][#1739]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1739]: https://github.com/spencerbeggs/effected/pull/1739

## 0.48.0

### Features

#### `Git.stamp`

- `Git.stamp(cwd)` answers a `GitStamp`, a cheap stamp of a checkout's `HEAD` and index for a cache key. Two stamps of the same checkout that differ mean `HEAD` or the index moved between the reads; compare two with `Equal.equals`, or key a `Map` by `GitStamp.key`.

- `head` is the full object id `HEAD` resolves to, absent on an unborn branch

- `ref` is the full refname `HEAD` points at, set on an unborn branch too and absent when `HEAD` is detached

- `index` is a `GitIndexStamp` of this checkout's own index file (modification time, size, inode), absent when nothing was ever staged

- It moves on a commit, amend, reset, checkout, merge, rebase step and anything that writes the index. It does not see an unstaged edit, an untracked file, a configuration change or another ref; pair it with `Git.workTreeState` when those matter. A rewrite that lands in the same millisecond with the same size and inode reads as unchanged. It needs git 2.31 or later. [#1727][#1727]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1727]: https://github.com/spencerbeggs/effected/pull/1727

## 0.47.0

### Breaking Changes

#### An error's `message` no longer carries what git printed

- `GitCommandError`, `SigningFailedError` and `GitFixtureError` (from `@effected/git/testing`) keep git's output off their `message`. A message is what every log line, span exporter and report renders, and git's `stderr` can quote file names, remote addresses and file contents.

- `GitCommandError.message` names the redacted arguments, the working directory and the exit code, with the `access` reading when there is one. When git did not run, or its answer could not be used, it is the output-free `display` sentence. It never includes `stderr` or `detail`.

- An untrusted-mode refusal (a `GitCommandError` with `reason` set) now has the `display` sentence as its message. It used to be `detail`.

- `SigningFailedError.message` names the working directory and no longer includes git's `stderr`.

- `GitFixtureError.message` names the step and the directory. A `git-failed` step's `stderr` and a `trace-unreadable` step's decode failure are left out.

- Each of the three has a new `messageWithOutput()`: the `message` followed by the last 2000 characters of git's `stderr` (or of `detail` when `stderr` holds no text), which is the same shape `@effected/commands` errors render.

```ts
import { Effect } from "effect";

// Before: error.message carried git's stderr.
// After: ask for the output where you choose to write it.
const logged = effect.pipe(
  Effect.catchTag("GitCommandError", (error) => Effect.logError(error.messageWithOutput())),
);
```

- **Migration:** a handler that read git's text from `error.message` must read `error.stderr` or `error.detail`, or call `error.messageWithOutput()`. A test that asserted on the old message text must assert on the new one or on `stderr`.

#### The `Debug` transcript logs sizes, never text

- The `Debug` log line `Git` writes for each invocation now states each non-empty stream as `<n bytes, m lines>` and never logs the text, including `git config`'s output, which was already withheld. Core writes a log line emitted inside a span to that span, so the text would have reached the trace the span's exit keeps it out of.

- **Migration:** read git's output from the error or from the result of the call, not from the debug log.

### Features

- Every `Git` span (`effected.git.Git.*`, the `GitFixture` spans and the `LocalRemote` spans) now ends with a stand-in: a failing span sees a `GitCommandError` or `SigningFailedError` with `stderr` emptied and no `detail`, `keys` or `workTree`, and a `GitFixtureError` without its `stderr`, and a successful span ends with an empty token in place of the result. The caller still receives the whole value and the whole error.
- `Git.standIn(error)` is the stand-in itself, for a span of your own that encloses a `Git` call and must not end holding git's output. It returns any value that is not a `Git` error as it is. [#1682][#1682]

### Bug Fixes

#### No control character reaches a consumer's bundle as a raw byte

- A control character that the source spells as an escape can come out of a bundler as the raw byte. rolldown writes most C0 controls and DEL in a string literal raw, and from 1.5.0 its minifier writes every control in a template raw, `\0` included. A NUL byte makes git treat a committed bundle, such as a GitHub Action's `dist`, as binary, and a text lint refuses any of them.

- Every control character these packages need is now built at run time with `String.fromCodePoint`: the NUL separators of internal keys and of `git`'s `-z` input, the ESC of SGR colours and OSC 8 links, the record and unit separators of `git log` and `git stash list` output, and DEL and ETX in key handling. The strings they make are the same as before, so every key, cache key, hash input and colour sequence is unchanged. [#1682][#1682]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1682]: https://github.com/spencerbeggs/effected/pull/1682

## 0.46.0

### Features

#### Forced-kill grace on every git spawn

- Every git process the package spawns now carries a five-second grace between the `SIGTERM` a stopped run sends and the `SIGKILL` that follows. A `git`, credential helper or hook that ignores `SIGTERM` no longer holds a timed-out or interrupted call open without limit. A command that sets its own `forceKillAfter` keeps it.
- `GitRunOptions.forceKillAfter` replaces the five-second default for the calls under a `Git.layerRunOptions` or `Git.withRunOptions` scope. The inner scope's value wins.

#### Test fixtures

- `GitFixture.layerIsolatedWith(options)` is `GitFixture.layerIsolated` with run options of your own installed in the same layer: extra `env`, `config`, `timeout`, `forceKillAfter` or `untrusted`, and the fixture's `allowProtocol` and `globalConfig`. A key the fixture sets itself keeps the fixture's value, so extra variables cannot undo the isolation. Use it in place of `Layer.mergeAll(GitFixture.layerIsolated, Git.layerRunOptions(...))`, which builds both layers from the same ambient run options and silently drops one of them.
- `GitFixture.outsideRepository` is a scoped effect that makes a plain directory outside any repository and answers its `root`, its `cwd` and the `runOptions` to pass to `Git.withRunOptions`. The run options set `GIT_CEILING_DIRECTORIES`, so git started in `cwd` never finds a repository above the temporary directory, wherever it lives. [#1679][#1679]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1679]: https://github.com/spencerbeggs/effected/pull/1679

## 0.45.0

### Breaking Changes

#### Outside a repository, every repository-bound member fails `NotARepositoryError`

- Outside a git repository, `Git`'s diff reads (`changedFiles`, `nameStatus`, `unstagedChanges`, `stagedChanges`, `workingChanges`), its config writes with no `file` (`configSet`, `configAdd`, `configUnset`, `configRemoveSection`, `configRenameSection`) and `configGet` / `configList` at scope `"local"` or `"worktree"` now fail `NotARepositoryError { cwd }`, like every other repository-bound member. Before, they failed `GitCommandError` (`kind: "failed"`, exit 129 for the diffs, 128 for config), because git words its answer differently there.

- A caller that recovered from a non-repository with `catchTag("GitCommandError")` around these members should catch `NotARepositoryError` instead. A caller that already catches `NotARepositoryError` now gets the case it expected.

- When `stagedChanges` fails with exit 129 it runs one more `git rev-parse --absolute-git-dir` to tell "no repository" from a usage error. A successful call spawns nothing more.

### Features

#### `lsRemote` can report symbolic refs

- `Git.lsRemote(cwd, remote, { symref: true })` passes `--symref`, and a listed entry that is a symbolic ref carries the ref it points at in the new optional `symref` field of `LsRemoteEntry`. One listing of `HEAD` then answers both which branch the remote's `HEAD` names and its object id, whose length gives the repository's object format. `GitCommand.lsRemote` takes the same flag as a fifth argument.

#### Test doubles for a directory outside a repository

- `Git.makeNotARepository(overrides?)` and `Git.layerNotARepository(overrides?)` are doubles of the service run in a directory that is not inside a git repository. Each member fails or answers as `Git.layer` does there, with the same error class and field values, so a test of code that must cope outside a repository takes the error path the live layer takes. `Git.layerTest` stays the double whose unstubbed members die; this one fails the way real git does.

- Members that need a repository (`repoRoot`, `commonDir`, `gitDir`, `status`, `revParse`, `log`, the fetch, push and pull members and the whole mutating tier) fail with `NotARepositoryError` naming the `cwd` the call was given

- The change reads (`changedFiles`, `nameStatus`, `unstagedChanges`, `stagedChanges`, `workingChanges`), the config writes with no `file` and a `"local"` or `"worktree"` config read fail with `NotARepositoryError` too

- `treeIdentity` answers `Option.none()`

- A member whose live answer depends on more than the directory (`version`, `raw`, `init`, `clone`, a merged config read and the rest) dies, naming itself and what its answer depends on, so a test never reads a made-up answer; pass an override to stub it

```ts
import { Git, NotARepositoryError } from "@effected/git";
import { Effect } from "effect";

const outside = Git.makeNotARepository();
const error = Effect.flip(outside.repoRoot("/tmp/plain"));
// fails with NotARepositoryError { cwd: "/tmp/plain" }, as Git.layer does
```

- Closes #1623. [#1650][#1650]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1650]: https://github.com/spencerbeggs/effected/pull/1650

## 0.44.0

### Breaking Changes

#### Spans and logs no longer record a filesystem location

- Git spans and log lines no longer carry the working directory or any other path that names the machine. A filesystem location names the user and the project, and an exporter ships every attribute off the machine. These attributes are gone:

- `effected.git.cwd`, on every `Git` span and on the subprocess log line

- `effected.git.clone_directory`, on the clone span

- `effected.git.worktree_path`, on the worktree spans

- `effected.git.config_file`, on the config spans

- Repository-relative values stay: refs, config keys, remote names and in-repository paths such as a pathspec. A caller-supplied path that is absolute (`/`, a drive or UNC root, or `~`) is dropped from `effected.git.path` on `hashFile` and from `effected.git.source_path` and `effected.git.destination_path` on `mv`; a relative one is kept.

- **Migration:** a dashboard, alert or trace query that filters or groups on one of these attributes must use another dimension, such as the span name, a ref or a remote name. Nothing in your code changes.

### Features

#### `GitFixture.layerIsolated`

- `GitFixture.layerIsolated` gives the real `Git` layer a scratch home: `HOME` and `XDG_CONFIG_HOME` point at an empty temporary directory the layer creates and removes when its scope closes. A test of code that runs the real `Git` service no longer depends on the developer's global config, default excludes or attributes files, so an `untracked` or `checkIgnore` result is the same on every machine. It requires `FileSystem` for the directory, and fails with a `PlatformError` when the directory cannot be created. It applies the whole fixture environment, not only the scratch home: the fixed author, committer and date, the `file` transport alone (a test of code that clones or fetches over `https` or `ssh` is refused), and git's repository variables (a hook's `GIT_DIR`, `GIT_INDEX_FILE`) unset for every spawn.

```ts
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Git } from "@effected/git";
import { GitFixture } from "@effected/git/testing";
import { Layer } from "effect";

const RealGit = Layer.mergeAll(Git.layer, GitFixture.layerIsolated).pipe(Layer.provideMerge(NodeServices.layer));
```

#### `GitFixture.recorder().layerTest`

- The recorder's `layerTest(overrides)` is `Git.layerTest(overrides)` with every call recorded: a counting double in one line. Each stub keeps its member's own type, and the recorder holds the trace, so no stub pushes into an array itself. A member left unstubbed still dies naming itself, and its call is recorded first.

```ts
import { Git } from "@effected/git";
import { GitFixture } from "@effected/git/testing";
import { Effect } from "effect";

const recorder = GitFixture.recorder();
const TestGit = recorder.layerTest({
  repoRoot: (cwd) => Effect.succeed(cwd),
  lsFiles: () => Effect.succeed([]),
});
// after running the program under TestGit:
console.log(recorder.callsTo("lsFiles"));
```

#### `GitFixture.recorder({ members })`

- `GitFixture.recorder` takes `GitRecorderOptions`. With `members`, only those members are recorded: every other member runs unwrapped and leaves no trace, so a program's incidental reads need no filtering before an assertion on `calls`. An empty list throws a `RangeError`, and so does `callsTo` or `called` on a member outside the list, which would otherwise answer "not called" for a member the recorder never watched. Absent, every member is recorded.

```ts
import { GitFixture } from "@effected/git/testing";
import { Effect, Option } from "effect";

const recorder = GitFixture.recorder({ members: ["lsFiles", "checkIgnore"] });
const TestGit = recorder.layerTest({
  remoteUrl: () => Effect.succeed(Option.some("https://example.com/repo.git")),
  lsFiles: () => Effect.succeed([]),
  checkIgnore: () => Effect.succeed([]),
});
// after running the program under TestGit:
console.log(recorder.calls.map((call) => call.member));
```

#### `GitFixture.envOver`

- `GitFixture.envOver(base, options?)` builds a whole environment for a git process the test starts itself: `base` with the host variables the fixture's own spawns remove taken out (git's repository variables, and the ones that pick another ssh, transport allow-list, editor, pager, template directory or exec path), then `GitFixture.env` over it. An entry of `base` whose value is `undefined` is dropped, so `process.env` passes as it is. `GitFixture.env` alone removes nothing, so spread over `process.env` inside a git hook it still inherits the hook's `GIT_DIR` and `GIT_INDEX_FILE`.

- `{ strict: true }` (`GitEnvOverOptions`) drops every inherited `GIT_*` variable and every proxy variable (`http_proxy`, `https_proxy`, `all_proxy` and `no_proxy`, in any case) too, so no host setting of either kind survives unless `GitFixture.env` sets it. [#1620][#1620]

```ts
import { GitFixture } from "@effected/git/testing";
import { execFileSync } from "node:child_process";

// A hook's GIT_DIR in process.env no longer redirects the setup git.
execFileSync("git", ["init", "-q", "/tmp/fixture"], { env: GitFixture.envOver(process.env) });
```

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.12.0 | 0.13.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1620]: https://github.com/spencerbeggs/effected/pull/1620

## 0.43.0

### Breaking Changes

#### `revParse` fails a missing ref with `UnknownRefError`

- `Git.revParse` now fails `UnknownRefError` for any name git cannot resolve to exactly one object: a ref that does not exist, a path missing at a ref (`HEAD:no-such-file`) and a peel the object cannot satisfy. It failed a generic `GitCommandError` before.

- **Migration:** code that matched `GitCommandError` to detect a missing ref must match `UnknownRefError` instead.

### Features

#### `@effected/git/conflict-marker`

- A new subpath exports `scanConflictMarkers`, `conflictMarkerKind` and the `ConflictMarkerKind` and `ConflictMarkerLine` types. It scans text for conflict-marker lines by git's own rule and imports nothing, so a script can run it without `effect` installed. `ConflictMarker.scan` now builds on it.

#### `GitFixture.layerWith`

- `GitFixture.layerWith({ beforeSpawn })` runs a step of the test's own before each git process, outside the transcript's clock, so a test can change the repository between two git calls.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.11.0 | 0.12.0 |

### Maintenance

- The subprocess metric's `exit_class` tag gains `spawn_failed`, counted once for a spawn that produced no process (a missing executable, a permission refusal) [#1591][#1591]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1591]: https://github.com/spencerbeggs/effected/pull/1591

## 0.42.0

### Breaking Changes

#### `GitShape` gained required members

- `GitShape` now requires `objectInfo`, `readObject`, `hashObject`, `hashFile`, `workTreePatchEntries`, `conflictMarkers`, `applyReport`, `raw` and `checkoutExpecting`. A hand-written complete `GitShape` no longer type-checks.

- **Migration:** build test doubles with `Git.makeTest` or `Git.layerTest`, which are unaffected. A hand-written `LocalRemote` must also implement the new `advance`.

#### `wouldOverwrite` reports more paths by default

- `Git.wouldOverwrite` now also reports an untracked or ignored directory above a path the target adds (an ignored `dist/` when the target tracks `dist/index.js`), a parent of a removed path that is no longer a directory (`kind-change`), and a modified submodule. `OverwriteEntry.reason` gains three literals: `"submodule-modified"`, `"untracked-parent"` and `"ignored-parent"`, so an exhaustive `switch` over `reason` needs the new cases.

- **Migration:** pass `{ untrackedParents: false }` or `{ submodules: false }` to keep the narrower report.

#### An untrusted-mode refusal no longer names the repository path

- The `message` of a `GitCommandError` raised by untrusted mode no longer carries the repository path, because it is safe to show. Read `workTree` or `cwd` for the path.

### Features

#### Reading and hashing objects

- `Git.objectInfo` answers an object's id, type and size
- `Git.readObject` returns an object's bytes after hashing them again, failing with `ObjectHashMismatchError` when they do not match the id
- `Git.hashObject` and `Git.hashFile` compute an object id without writing it

#### Patches and conflicts

- `Git.workTreePatchEntries` answers a work-tree patch with what it holds per file; the pure `GitPatch.entries` parses any patch
- `Git.conflictMarkers` finds conflict-marker lines per file; the pure `ConflictMarker.scan` scans text
- `Git.applyReport` returns a per-path result (`clean`, `conflicted`, `kept-ours`, `rejected`, `not-applied`) for an apply
- `Git.apply` gains `check`, `reverse` and `builtinMergeDrivers`, and `ApplyConflictError` gains `keptOurs`, the paths where a binary file kept the checkout's side

#### A checkout that refuses when a file changed

- `Git.checkoutExpecting` switches to a ref like a forced checkout, but replaces a path only while it still holds the blob you name for it. git makes the check in the process that rewrites the files, so a write made after your own last read is refused instead of lost:

```ts
const oid = yield* git.hashFile(cwd, "notes.md");
yield* git.checkoutExpecting(cwd, "next", [{ path: "notes.md", oid }]);
```

- A named path that changed fails `CheckoutExpectationError`, which lists the paths, and nothing moves
- A path you did not name is carried or fails `CheckoutWouldOverwriteError`, as in a plain checkout
- The TSDoc states what is detected and the windows that remain

#### An explicit push lease

- `Git.push` accepts `expect: { ref, sha? }`, which sends `--force-with-lease=<ref>:<sha>`:

```ts
git.push(cwd, { expect: { ref: "main", sha: "0123456789abcdef0123456789abcdef01234567" } });
```

#### A raw escape hatch

- `Git.raw` (and `GitCommand.raw`) runs an argv and returns `GitRawResult` (`stdout`, `stderr`, `exitCode`) without classifying a non-zero exit as a failure.

#### Safer untrusted mode and display text

- Untrusted mode now also pins replace objects (`GIT_NO_REPLACE_OBJECTS=1`), grafts and `core.commitGraph=false`

- `GitCommandError` gains `displayDetail`, a `display` getter and `workTree`, and `SigningFailedError` gains `display`: one-line text that names no path or credential

- Testing: `LocalRemote.advance` and `GitFixture.gitBytes`

- Part of #1561. Closes #1558, #1557, #1543 and #1578. [#1579][#1579]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.10.0 | 0.11.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1579]: https://github.com/spencerbeggs/effected/pull/1579

## 0.41.0

### Breaking Changes

#### Span names and attribute keys carry the `effected.git` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.git.Module.operation`: `Git.show` is now `effected.git.Git.show`. Every span attribute moves to an `effected.git.<snake_case>` key, and several generic names became specific ones:

- `name` is `branch_name`, `remote_name` or `tag_name`, by operation; `path` is `submodule_path`, `worktree_path` or `path`

- `a`/`b` (and `left`/`right`) are `left_ref`/`right_ref`; `source` is `source_ref` or `source_path`; `index` is `stash_index` or `update_index`; `directory` is `clone_directory` or `directories`

- Lists are recorded as counts: `path_count`, `pattern_count`, `refspec_count`, `include_count`, `exclude_count`

- A submodule's `branch` is `effected.git.submodule_branch`

- The `remote` attribute on the default-branch and remote-URL spans is dropped, since a remote argument may be a URL with credentials

- The command transcript's log annotations `git.cwd`, `git.exitCode` and `git.durationMs` are now `effected.git.cwd`, `effected.git.exit_code` and `effected.git.duration_ms`.

- **Migration:** dashboards, alerts, sampling rules, tests and log queries that match a span name or read an attribute or annotation by key must use the new names. The plugin's span index lists every key.

### Features

- New metrics `effected.git.spawn.count` (git processes that ended, tagged `exit_class`) and `effected.git.spawn.duration` (seconds from spawn to end) [#1569][#1569]

### Bug Fixes

#### Security: credentials in config keys are masked

- A git config key or section can embed a URL with credentials, as in `url.https://user:token@host/.insteadOf`. Such userinfo is now masked everywhere the package records a config key or section:

- span attributes of the config operations (`configGet`, `configGetAll`, `configSet`, `configUnset`, `configRemoveSection`, `configRenameSection` and the rest)

- `GitCommandError.args`, its message and its captured stderr

- `GitInvocation.redactedArgs`

- Masking covers the whole key, so userinfo containing whitespace is masked too. The key keeps its shape (scheme, host and `.insteadOf` stay readable). Upgrade if your application stores credentials in `url.*` config keys and exports traces, logs or error reports. [#1569][#1569]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.9.0 | 0.10.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.40.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### Features

- `Git.wouldOverwrite(cwd, ref)` lists every path a move to `ref` would clobber, each tagged `modified`, `untracked`, `ignored`, `kind-change`, `fold-collision` or `unreadable`, reading through links with `lstat` and asking the volume itself about case and Unicode folding (#1530).
- `Git.workTreePatch` takes `include` and `exclude` pathspec roots, matched literally (#1530).
- `renames?: boolean` on `changedFiles`, `nameStatus`, the staged, unstaged and working change reads, and `log` passes `--find-renames` or `--no-renames`; left out, `diff.renames` decides. `log` refuses `renames: false` with `follow: true`, which git cannot honour (#1530).
- `GitFixture.makeRemote(dir, files, { network: true })` from `@effected/git/testing` answers a `NetworkRemote` whose `networkUrl` strict untrusted mode accepts, served by a fixture-owned `globalConfig`; `GitFixture.layerWith(options)` provides the run options as a layer (#1515).

### Bug Fixes

- `sparseCheckoutList` reads `core.sparseCheckoutCone` as git reads a boolean, through the new `GitCommand.configGetBool`: a bare key or a spelling such as `yes` or `2` is cone mode, where a bare key used to read as pattern mode.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.8.1 | 0.9.0 |

## 0.39.0

### Features

#### Pin mode follows include directives

- Under `repositoryConfig: "pin"`, untrusted mode now follows `include` and `includeIf` directives instead of refusing them. It reads every included file whatever its condition, and pins the keys they set as if they were listed in the repository's own config.

- A repository is refused only when an include cannot be followed:

- the includes form a cycle, or nest deeper than 10 levels

- the target is unreadable or is not a regular file

- the target sits inside any of the repository's work trees

- Two further rules apply under `"pin"`. `core.sshCommand` is refused in the repository's config and in any included file, and `core.worktree` is refused in an included file. `repositoryConfig: "refuse"` behaves as before.

#### New `GitCommand` constructors

- `GitCommand.configEntriesIn` lists the entries of one config file
- `GitCommand.includePathsIn` lists the include paths of one config file
- `GitCommand.submoduleEntriesInBlob` reads submodule settings from a `.gitmodules` blob
- `GitCommand.gitmodulesObjects` finds the `.gitmodules` objects in the index and HEAD

### Bug Fixes

- Under `reuse: "scope"`, the cache re-checks the `.gitmodules` content before reusing cached untrusted-mode overrides, so a changed `.gitmodules` is picked up

- Submodule discovery reads settings from the index or HEAD when the work-tree `.gitmodules` is absent, as git does, in both `"pin"` and `"refuse"` modes

- Closes #1518.

## 0.38.0

### Breaking Changes

#### `GitShape` gains `workTreePatch`, `apply` and `configListWithScope`

- `GitShape` requires three new members, so a hand-written full `GitShape` (an object typed `GitShape`, or one passed to `Layer.succeed(Git, ...)`) no longer compiles until it supplies them.

- **Migration:** replace the hand-written shape with `Git.layerTest({ ...only the members the test uses })` or `Git.makeTest(...)`, or narrow the dependency to a `Pick<GitShape, ...>`. A `Pick` and a `makeTest` double are unaffected. (#1504, #1507)

#### `Git.commit` can fail with `SigningFailedError`

- `Git.commit`'s error union gains `SigningFailedError`. A commit git could not sign (a missing or failing signer, no signing key, a refusing agent) used to fail as `GitCommandError` and now fails as `SigningFailedError`, carrying `cwd` and the signer's own `stderr`. No commit is written in either case.

- **Migration:** a `catchTag("GitCommandError", ...)` no longer sees a signing failure, so add a `SigningFailedError` arm wherever a commit can be signed. An explicit error-type annotation over a `commit` call must name the new error. (#1505)

#### Untrusted mode holds the repository's own config to an allow-list

- Under `untrusted: true`, every member now fails before it spawns when the repository's own config (local or worktree scope) holds a key outside a short allow-list, or an allowed key with a refused value. The list is what git writes for an ordinary checkout plus a few common settings (`core.autocrlf`, `core.eol`, `core.safecrlf`, `core.hooksPath`, `index.sparse`, `index.version`, `init.defaultBranch`, `pull.rebase`, `pull.ff`, `commit.gpgSign`, `tag.gpgSign`, `remote.<name>.tagOpt`, `prune` and `pruneTags`, `branch.<name>.vscode-merge-base` and `github-pr-owner-number`, git-lfs's own format version and filter commands). A repository remote or submodule address must be a network one: a local path or `file://` URL is refused. The failure is a `GitCommandError` with `kind: "refused"`, `reason: "repository-config"` and the offending keys in the new `keys` field, never a value. Global and system config are unaffected.

- **Migration:** a caller that runs untrusted mode over checkouts with other local settings, or over a clone of a local path, now gets this refusal. Read the refused keys from `error.keys` to report them; for a repository that is yours to read but not to trust, such as the one a tool runs in, pass `untrusted: { repositoryConfig: "pin" }`, which keeps every pin and refuses only include directives and `core.sshCommand`; run the member without untrusted mode where the checkout is yours and trusted; in a test fixture cloned from a local path, set `remote.origin.url` to a network address before a call under the mode. A local remote under the mode also needs `protocol.file.allow=always` in your own config or run-option `config`, or `GIT_ALLOW_PROTOCOL`, because the mode now sets `GIT_PROTOCOL_FROM_USER=0`.

#### `pull` always spells how it integrates

- `Git.pull` now sets `pull.rebase=false` on the command line when `rebase` is false or left out, where it passed nothing before, so the repository's `pull.rebase` no longer decides. A pull over divergent histories merges instead of failing git's "need to specify how to reconcile" refusal, and a repository set to `pull.rebase=true` merges unless the call passes `rebase: true`. A configured `pull.ff=only` still refuses a divergent pull, and the current branch's `branch.<name>.rebase` is pinned to `false` too, since git reads it first.

- **Migration:** pass `rebase: true` where a pull relied on `pull.rebase` to rebase.

#### Untrusted mode refuses a push to a local repository the checkout's config chose

- Under `untrusted: true`, `Git.push` first asks git whether its `remote` names a remote and where it pushes, and fails before it spawns, as a `GitCommandError` with `kind: "refused"` and `reason: "repository-local-remote"`, when a destination is a local path or `file://` URL, or when git knows no remote by a bare name. An address passed as `remote` still pushes unless a repository rewrite redirects it to a local repository, and fetches are unaffected.

- **Migration:** pass the destination as `remote` yourself, or run the push outside the mode, where the checkout is trusted.

### Features

- `Git.workTreePatch(cwd, ref, { exclude })` returns a working tree's changes against `ref` as a binary-safe patch, covering tracked edits, deletions and untracked files outside the `exclude` globs. It works on a temporary copy of the index, so the real index is untouched
- `Git.apply(cwd, patch, { threeWay, index })` applies such a patch in another checkout
- `Git.commit(cwd, message, { sign })` takes a `sign` option: `true` signs, `false` does not, and unset leaves `commit.gpgSign` to decide
- New errors: `PatchDoesNotApplyError` when git applied nothing, `ApplyConflictError` when a three-way apply left conflict markers, and `UnmergedPathsError` when `workTreePatch` meets an index with unresolved conflicts
- `GitFixture.git(cwd, args, { env })` from `@effected/git/testing` adds variables to one fixture run, such as a `GIT_INDEX_FILE` that points a step at another index. The fixture's own variables still win, so the identity, config entries and transport allow-list cannot be lifted this way
- `Git.configListWithScope(cwd)` reads the merged configuration with includes followed, each entry a `ScopedConfigEntry` carrying its `scope` (`ConfigEntryScope`: `system`, `global`, `local`, `worktree` or `command`). An entry from an `[include]` or `[includeIf]` file carries the including file's scope, so keeping the `global` and `system` entries answers what the user set. A scoped `configGet` or `configList` cannot, because git turns includes off under a scope flag, and both now say so (#1507)
- `untrusted: { repositoryConfig: "pin" }` (new `GitUntrustedOptions` type, with or without `reuse: "scope"`, also accepted by `Git.layerRunOptions`) drops the allow-list and keeps the work-tree check, the environment, every pin and the push refusal. It refuses, as `reason: "repository-config"`, only what no pin reaches: an `include.path` or `includeIf.<condition>.path` in local or worktree scope, and `core.sshCommand`. A nested scope never relaxes it: a nested `true` restores the allow-list
- `GitFixture.runOptionsWith({ globalConfig })` and `GitFixture.git(cwd, args, { globalConfig })` point the fixture's user-scope config at a file the test writes, in place of `/dev/null`

### Bug Fixes

- Untrusted mode no longer runs a merge driver the repository's config defines: `merge.<name>.driver` is pinned to the user's own value for that driver, else to git's text merge, which writes the same conflict markers. This covers `apply` with `threeWay`, `pull`, `stashPop` and `stashApply`
- Untrusted mode pins `gpg.ssh.defaultKeyCommand` with the other signing programs
- Untrusted mode's include refusal is now part of the allow-list, so a conditional include that would resolve to config the mode never read is refused while it is still inert
- Untrusted mode sets `GIT_NO_LAZY_FETCH=1` and `GIT_PROTOCOL_FROM_USER=0`, empties every repository alias, puts a repository's protocol policies back to the user's or git's defaults, and resets the credential helper list to the user's own helpers
- Untrusted mode's push check reads destinations from git itself, legacy remote files and a work-tree path that shadows a missing remote included, and resolves a remote whose name looks like an scp address as that remote
- Untrusted mode pins `core.alternateRefsCommand` on every spawn, whether or not the repository sets it
- Untrusted mode disables hooks the repository's config defines (`hook.<name>.command` and `hook.<name>.event`), which `core.hooksPath` does not reach, and keeps the user's hook switches. Hooks in the user's own config still run
- Untrusted mode runs no automatic maintenance (`maintenance.auto=false`, `gc.auto=0`) and pins `core.editor` and `sequence.editor` to a no-op
- Untrusted mode's include refusal is covered for worktree scope as well as local
- Untrusted mode refuses a push to the checkout itself (`.`, its own path or its `.git`, or any worktree of the same repository), treats a drive-letter address (`C:/r.git`) as local, and matches a remote URL's scheme case-sensitively, as git does
- The push check's `remote get-url` probe masks a credential in a URL remote, like the push itself
- A repository-config refusal masks a credential git kept in a key's subsection (`url.https://user:token@host/.insteadOf`) in `keys` and the message, and its message names the directory rather than the discovery read
- `workTreePatch` finds unmerged paths anywhere in the index from a subdirectory, and pins three lines of context so `diff.context=0` cannot make an unappliable patch
- `GitFixture.git`'s `env` option can no longer pass `GIT_CONFIG_PARAMETERS`, which would override the fixture's own config

### Documentation

- `commit`'s `sign` and `GitRunOptions.config` say that pinning signing takes `gpg.program`, `gpg.openpgp.program`, `gpg.x509.program` and `gpg.ssh.program` together: git keeps whichever of the first two it reads last, and untrusted mode pins each key the repository sets
- `SigningFailedError.stderr` may hold no reason from the signing program, only git's own lines
- `WorkTreeState` and `workTreeState` say they report booleans with no paths, and point at `workingChanges`
- Untrusted mode lists every config key git runs as a program with what the mode does with it (pinned, refused, unreachable or left), and the members that can still run a program the repository names: the network members through a credential helper, ssh command or remote helper, and `add` of a gitlink and the recursing writes through a nested repository's programs

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.8.0 | 0.8.1 |

## 0.37.0

### Breaking Changes

- `GitShape` gains two required members (it now has 99), so any hand-written implementation of the service shape must add them. Several behaviours also changed to match what git itself does:

- `WorkTreeState.operation` now reports the sequencer-only state and reftable pseudorefs, so a work tree that previously read as idle can report an operation in progress

- `canonicalCone` and `sparseCheckoutList` normalise `//`, a leading `/`, `.` and `..` the way git does; cone entries that relied on the raw spelling come back normalised

- `GitRemote.sameLocal` is `false` for a `~` path unless `home` is supplied

- `configGetAll` keeps empty values instead of dropping them

- To migrate, add the two new members to any custom `GitShape`, pass `home` to the local remote options when you compare `~` paths, and re-check code that matched on the old `operation` or cone spellings.

### Features

#### Operation in progress

- `Git.operationInProgress` and the `WorkTreeOperation` type report a merge, rebase, cherry-pick, revert or bisect in progress
- `GitIgnoreSubmodules` and an `ignoreSubmodules` option on `workTreeState` and `unstagedChanges`; in untrusted mode `none` and `untracked` are raised to `dirty`, so the option cannot reopen the descent the mode closes

#### Remotes and submodule URLs

- `remoteUrl({ asWritten })` returns the URL as it is written in config
- `Gitmodules.resolveUrl` and `Git.submoduleUrlBase` resolve a relative submodule URL against its base as `git submodule init` does, answering none where git writes a nonsense URL (including `.\` and `..\`)
- `GitRemote.resolveLocalPath`, `GitRemoteResolveOptions` and a `home` option on the local options resolve a local remote path
- `GitCommand.statePaths` and `rootRefs` expose the state paths and root refs a command touches

### Documentation

- Documented how submodule descent works, what `submoduleUpdate` and `submoduleAdd` do over a populated path, and that `GitSpawn.command` leaves the `PATH` lookup to the spawner and cannot report which binary it chose

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.7.0 | 0.8.0 |

## 0.36.0

### Breaking Changes

#### `untrackedFiles` no longer declares `UnknownRefError`

- `untrackedFiles` and `ignoredFiles` name no ref, so their error union is now `GitCommandError | NotARepositoryError`. Before, an unknown-ref phrase that happened to appear in git's stderr could surface as `UnknownRefError`. A `catchTag("UnknownRefError")` on these members is now a type error; delete it.

#### `Git.layer` requires `FileSystem` and `Path`

- `Git.layer` is now `Layer<Git, never, ChildProcessSpawner | FileSystem | Path>`, and every member's `R` is `never`. The layer resolves the platform services once, so `workTreeState`, `submoduleState`, `mergeFastForward`, `infoExcludeList` and `infoExcludeAdd` no longer ask for `FileSystem | Path` per call. A layer graph that provides `Git.layer` with a spawner alone no longer builds; `NodeServices.layer` from `@effect/platform-node` provides all three. Remove any provide you wrapped around one of those calls. An `Effect.provide(context)` of a context captured outside a `Git.withRunOptions` scope also replaces that scope's run options, `untrusted` included, with no error; `withRunOptions` and `layerRunOptions` now say so, and `Effect.provideService` is the way to provide one service.

```ts
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Git } from "@effected/git";
import { Effect } from "effect";

const program = Effect.gen(function* () {
  const git = yield* Git;
  return yield* git.workTreeState("/work/docs");
});

Effect.runPromise(program.pipe(Effect.provide(Git.layer), Effect.provide(NodeServices.layer)));
```

#### `GitCommand.lsFiles` passes `-v`

- `GitCommand.lsFiles` builds `git ls-files --stage -v -z`, so each entry starts with git's one-letter status tag. Code that spawns the invocation itself and parses its output, or pins its argv, must read the tag first. `Git.lsFiles` parses it into the new `LsFilesEntry.skipWorktree` and `assumeUnchanged` fields, which default to `false` in the constructor.

#### `sparseCheckoutSet` returns what it left behind

- `Git.sparseCheckoutSet` succeeds with a `SparseCheckoutSetResult` instead of `void`. git never refuses a reapply: a tracked file with local changes outside the new patterns, and a directory holding untracked files, are kept with a warning and exit 0. The result lists them as `leftBehind` and `untrackedDirectories`. Code that ignored the old `void` keeps working; read the result to tell a clean reapply from one that left paths on disk.

#### `GitShape` gains required members

- `GitShape` now requires `clone`, `aheadBehind`, `followState`, `infoExcludeList`, `infoExcludeAdd`, `sparseCheckoutList`, `workTreeState`, `submoduleState`, `mergeFastForward`, `ignoredFiles` and `gitDir`. A hand-written `GitShape` (a test double built with `Layer.succeed(Git, { ... })`) no longer type-checks until it supplies them.

#### `ext::` and `fd::` are refused by default where an address comes from the caller

- `clone`, `submoduleAdd`, `submoduleUpdate`, `remoteAdd`, `lsRemote`, `remoteHead` and the fetch members set `protocol.ext.allow=never` and `protocol.fd.allow=never`, whether or not untrusted mode is on. git's own default is already `never`, so this changes nothing unless your config allows either transport; then an `ext::` URL, whose text git runs as a command, now fails with `transport 'ext' not allowed`. To opt back in, pass the key in run-option `config`. It lands after the kit's entries, so it wins:

```ts
import { Git } from "@effected/git";
import { Effect } from "effect";

const program = Effect.gen(function* () {
  const git = yield* Git;
  yield* git
    .lsRemote("/work", "ext::my-helper %S repo")
    .pipe(Git.withRunOptions({ config: { "protocol.ext.allow": "always" } }));
});
```

#### `GitRemote.identity` is not point-free

- `GitRemote.identity` takes an optional second argument, so passing it point-free to a callback that supplies an index, such as `remotes.map(GitRemote.identity)`, no longer type-checks. Wrap it: `remotes.map((remote) => GitRemote.identity(remote))`. `Option.flatMap(GitRemote.parse(text), GitRemote.identity)` still works.

### Features

#### Which members write

- `Git.mutatingMembers` is the set of `GitShape` member names that change a checkout, the same list the service uses to clear untrusted-mode reuse after a write.

```ts
import { Git } from "@effected/git";

Git.mutatingMembers.has("checkout"); // true
Git.mutatingMembers.has("status"); // false
```

#### Repository keys from shorthand and scheme-less text

- `GitRemote.parseIdentity` turns the text a repository is written as in a config file into its identity key. It accepts any git remote, scheme-less `host/path`, and the shorthand `owner/name` (on a `defaultHost` you supply). A shorthand is exactly `owner/name`: `a`, `a/b/c` and `localhost/o/n` give `none`, and every shorthand gives `none` without a `defaultHost`.

```ts
import { GitRemote } from "@effected/git";

GitRemote.parseIdentity("Owner/Name", { defaultHost: "github.com" });
// Option.some("github.com/owner/name")
GitRemote.parseIdentity("https://Example.com/Foo/Bar.git");
// Option.some("example.com/Foo/Bar")
GitRemote.parseIdentity("a/b/c", { defaultHost: "github.com" });
// Option.none()
```

- A first segment with no `.`, `:` or bracket reads as a shorthand owner, so write a dotless host such as `localhost` as a URL.

#### Refuse decorated text and short paths

- `GitRemote.identity` and `parseIdentity` take two more options. `strict: true` refuses text it would otherwise normalise: an empty path segment (`//` anywhere, or more than one trailing `/`), a trailing `/` on shorthand text, a name that is only `.git`, or one ending in more than one `.git`. One trailing `/` on a URL or scp form, such as `https://github.com/a/b/`, or on scheme-less `host/path` text, is accepted, as git accepts it. `minSegments` gives `none` for a path with fewer segments, and throws a `RangeError` for a value that is not a non-negative integer. Without either option the result is unchanged.

```ts
import { GitRemote } from "@effected/git";

GitRemote.parseIdentity("owner/name/", { defaultHost: "github.com", strict: true });
// Option.none()
GitRemote.parseIdentity("https://github.com/owner/name/", { strict: true });
// Option.some("github.com/owner/name")
```

#### Fold path case on every host

- `GitRemote.identity` and `parseIdentity` take `foldCase: "always"` to lowercase the path on every host. The default, `"known-hosts"`, folds only on `github.com`, `gitlab.com` and `bitbucket.org`.

#### Mount a checkout

- `Git` gains the members for mounting one repository inside another:

- `clone(cwd, { url, directory, depth?, branch?, noCheckout?, sparse?, filter? })`.

- `aheadBehind(cwd, left, right)`, answering an `AheadBehind` with `ahead` and `behind` counts.

- `infoExcludeList(cwd)` and `infoExcludeAdd(cwd, pattern)` read and extend the checkout's `info/exclude`, resolving the file correctly in a linked worktree or a submodule. The add is idempotent, answers whether it wrote the line, and replaces the file atomically through `@effected/files`.

- `sparseCheckoutList(cwd)`, answering a `SparseCheckoutState`. Sparse checkout off is `{ enabled: false, cone: false, patterns: [] }`, not a failure. In cone mode `patterns` is canonical: trailing `/` stripped, duplicates and directories inside another listed one dropped, and sorted, as git itself reduces the list. `SparseCheckoutState.canonicalCone(dirs)` gives the same form for a list you are about to set, so comparing the two element by element tells whether a reapply would change anything. Right after a sparse `clone` it is `{ enabled: true, cone: true, patterns: [] }`, which means the files at the root only.

- `submoduleAdd` takes `branch` and `name` options.

- The network members (`clone`, `fetch`, `lsRemote`, `submoduleAdd` and the rest) classify an authentication, not-found or unreachable failure as `GitCommandError.access` (`"authentication"`, `"not-found"` or `"unreachable"`), and none of them prompt for credentials. An HTTP 403 counts as `"authentication"`, like a 401. A TLS failure (a broken certificate or an intercepting proxy) carries no `access`, so it stays a visible error rather than reading as an offline remote. Every line of stderr is read on its own, so a cause counts wherever git printed it; when lines disagree, `"authentication"` wins over `"unreachable"`, which wins over `"not-found"`.

```ts
import { Git } from "@effected/git";
import { Effect } from "effect";

const program = Effect.gen(function* () {
  const git = yield* Git;
  yield* git
    .clone("/work", { url: "https://github.com/o/docs.git", directory: "docs", depth: 1, sparse: true })
    .pipe(
      Effect.catchTag("GitCommandError", (error) =>
        error.access !== undefined ? Effect.logWarning(`docs unavailable: ${error.access}`) : Effect.fail(error),
      ),
    );
});
```

#### Decide whether a checkout is safe to move

- `workTreeState(cwd)` answers a `WorkTreeState`: the branch, the `HEAD` commit, the upstream with its ahead and behind counts (or `gone: true`), and whether anything is staged, unstaged, unmerged or untracked. It also reports `operation` (`"merge"`, `"rebase"`, `"cherry-pick"`, `"revert"` or `"bisect"`) when the checkout is stopped in the middle of one. A rebase stopped at an `edit` step is detached and clean, so `operation` is the only field that tells it from a submodule at its pin. `submoduleState(cwd, path)` answers an `Option` of `SubmoduleState` for one registered submodule. `mergeFastForward(cwd, ref)` runs `git merge --ff-only` with no fetch. It fails as `FastForwardRefusedError` (`histories: "diverged"` or `"unrelated"`) when it cannot fast-forward, and as `OperationInProgressError` before anything moves when the checkout is mid-operation. Both members read git's state files through the `FileSystem` and `Path` that `Git.layer` was built with.

- `followState(cwd, { branch?, offline? })` answers what the checkout follows on `origin` and how far `HEAD` is from it, as `Option` of `FollowState`. That is a union on a `fetched` tag: `FollowStateFetched` (`following`, `ahead`, `behind`) when the remote-tracking ref exists, and `FollowStateUnfetched` (`following`, no counts) when the branch was never fetched. The branch it follows is `branch`, else `origin/HEAD`, else the checked-out branch, else the remote's own `HEAD`. The last one is a network read, which `offline: true` skips. It works on a detached `HEAD`, and it answers `none` when no branch can be named.

```ts
import { Git } from "@effected/git";
import { Effect } from "effect";

const program = Effect.gen(function* () {
  const git = yield* Git;
  const state = yield* git.workTreeState("/work/docs");
  const clean = !state.staged && !state.unstaged && !state.conflicted;
  if (clean && state.upstream !== undefined && state.upstream.ahead === 0) {
    yield* git.mergeFastForward("/work/docs", "origin/main").pipe(
      Effect.catchTag("FastForwardRefusedError", (error) => Effect.logWarning(`left alone: ${error.histories}`)),
    );
  }
});
```

#### Read or write in an untrusted repository

- `GitRunOptions.untrusted: true` neutralises what a repository's own configuration can make git run, on every member. It is not a sandbox, and a nested scope cannot switch it off.

- Every member, read or write, runs with:

- the fsmonitor hook off and every hook off, `reference-transaction` and `post-merge` included;

- the `ext::` and `fd::` transports refused;

- `log.showSignature` off and repository-set gpg programs put back to yours or git's default;

- the clean, smudge and process commands of filter drivers the repository's own config defines put back to yours, or emptied;

- git's default `uploadpack` or `receivepack` in place of a repository-set one;

- a repository-set `core.gitProxy` neutralised.

- Read-only members also keep `git status` and the diffs from running git inside a submodule's checkout.

- Two more pins cover fetches. A repository-set `core.alternateRefsCommand` is put back to yours, or to `true`. A `fetch` or `pull` with no recursion choice of its own gets `--no-recurse-submodules`, because a recursing fetch runs git inside each submodule under that submodule's own configuration. Pass `recurseSubmodules` to `fetch`, `fetchAny` or `pull` and your choice stands. The mode does not vet the address `submoduleUpdate` with `init` clones a submodule from beyond the `ext::` and `fd::` pins; compare `submodule.<name>.url` with `.gitmodules` before an update you do not trust.

- Two more cover submodules and the work tree:

- Every member pins `submodule.recurse=false`, so a repository that sets it `true` cannot make `checkout`, `reset` or `restore` recurse into a submodule and run that submodule's own smudge filter. Every submodule the config or `.gitmodules` names gets `submodule.<name>.update` pinned to a mode: the value git would use when it is `checkout`, `rebase`, `merge` or `none`, else yours, else `checkout`. git refuses an `update = !command` only from `.gitmodules`, so one in the repository's own config ran on `submoduleUpdate`; a `!command` is never kept now.

- A repository whose own `core.worktree` moves its work tree away from the directory holding its `.git` is refused: every member fails with a `GitCommandError` of `kind: "refused"` and the new `reason: "work-tree-moved"` field (route on it, not on `detail`), running nothing, because git reads `core.worktree` before any pin applies and a checkout would write outside the checkout. That includes a work tree moved to an ancestor of the directory you named (`core.worktree = ../..`), which still contains it. The work tree is accepted only when its `.git` is the repository directory git found, or a gitfile pointing at it, so a subdirectory, a submodule's checkout and a linked worktree still run. A `GIT_WORK_TREE` and `GIT_DIR` of yours, in run-option `env` or inherited from the process (a bare dotfiles repository, a hook), keep naming the work tree and repository. The discovery read that decides it is the new `GitCommand.workTreeRoot()`, `git rev-parse --show-toplevel --absolute-git-dir --is-inside-work-tree`.

- A driver your global config defines, such as git-lfs, keeps your commands, so `add`, `commit` and a fast-forward still filter. A driver that only the repository's config defines is emptied on writes too: run those members outside the mode where you need that filter. The mode leaves credential helpers, `url.*.insteadOf`, `core.sshCommand` (which the kit reads to build its own ssh pin) and a recursed submodule's own configuration alone.

- Each spawn under the mode is preceded by up to three local discovery reads, re-read every time so a changed config is never trusted. `untrusted: { reuse: "scope" }` reads them once per `Git.withRunOptions` scope and repository instead, which brings okfit's `sync --staged` from 40 spawns back to about 13. It is opt-in because the scope trusts the config it read first until the scope ends. Any mutating member run in the scope, such as `submoduleAdd`, `checkout`, `clone` or `configSet`, clears the cache, and `Git.layerRunOptions` refuses reuse, since a program-wide cache would trust a startup config for the life of a long-lived process. A filter driver or submodule whose name holds `=` (`[filter "a=b"]`) is covered too: `-c` cannot spell such a key, so the mode writes it as a `GIT_CONFIG_COUNT` entry after any you set. `GitRunOptions.unset` removes named variables (a hook's `GIT_DIR`, say) from each spawn's inherited environment.

```ts
import { Git } from "@effected/git";
import { Effect } from "effect";

const sync = (repo: string) =>
  Effect.gen(function* () {
    const git = yield* Git;
    const staged = yield* git.stagedChanges(repo);
    const status = yield* git.status(repo);
    return { staged, status };
  }).pipe(Git.withRunOptions({ untrusted: { reuse: "scope" } }));
```

#### Validate ref names

- `GitRef` is a pure validator for branch names, tag names and full refnames by git's own rules, with no spawn: `GitRef.isBranchName`, `isTagName`, `isRefName`, the matching `branchNameProblem`, `tagNameProblem` and `refNameProblem` that name the first rule broken as a `GitRefProblem`, `GitRef.describe`, the `GitRef.BranchName` and `GitRef.TagName` string schemas, and the same rules as reusable filters, `GitRef.branchNameCheck` and `GitRef.tagNameCheck`. Annotations a caller adds survive into generated JSON Schema both ways: on the exported schema with `.annotate`, or on a string of their own checked with the filter.

```ts
import { GitRef } from "@effected/git";
import { Option, Schema } from "effect";

GitRef.isBranchName("release/1.x");
// true
Option.getOrUndefined(GitRef.branchNameProblem("feature..x"));
// "double-dot"

const Branch = Schema.String.annotate({ title: "Branch", examples: ["main"] }).check(GitRef.branchNameCheck);
```

#### A local-remote test fixture

- The new `@effected/git/testing` entrypoint exports `GitFixture`, an isolated git environment (no global or system config, no prompts, pinned identity and dates, and only the `file` transport allowed, so a test never reaches the network) with a layer that hands it to `Git`, and `GitFixture.makeRemote`, a seeded bare repository reached over `file://`. A push that would commit nothing fails `GitFixtureError` with code `"empty-commit"`, naming the branch in its message and its `branch` field. It keeps test code out of a runtime import graph.

- A remote the code under test derives by mistake, such as a bare `owner/name` expanded to `https://github.com/owner/name`, fails with `transport 'https' not allowed` instead of cloning from a real host. A suite that talks to a loopback server widens the list with `GitFixture.runOptionsWith({ allowProtocol })` (`GitFixtureOptions`): a list of transports, or `"any"` to leave git's own rules in force.

```ts
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Git } from "@effected/git";
import { GitFixture } from "@effected/git/testing";
import { Layer } from "effect";

const HttpLayer = Layer.mergeAll(
  Git.layer,
  Git.layerRunOptions(GitFixture.runOptionsWith({ allowProtocol: ["file", "http"] })),
).pipe(Layer.provideMerge(NodeServices.layer));
```

- `GitFixture.recorder()` records `Git` member calls, for "member X was not called" assertions. `wrap(git)` wraps a service, and `layer` wraps the `Git` it is given. Provide the layer at the outermost composition: a nested `Effect.provide` of a layer that depends on `Git` reuses the already-built instance, and records nothing.

```ts
import { Git } from "@effected/git";
import { GitFixture } from "@effected/git/testing";
import { Layer } from "effect";

const recorder = GitFixture.recorder();
const TestGit = recorder.layer.pipe(Layer.provide(Git.layer));
// after the program runs under TestGit:
recorder.called("sparseCheckoutSet"); // false when the selection was unchanged
```

- `GitFixture.recordSpawns(effect, { config? })` runs an effect and returns its result beside every git process its `Git` members spawned, read from git's trace2 stream: each spawn's `argv`, the directory it ran in (`cwd`, exact for a `Git` member's own spawn and derived from the trace for git's children), the program that ran (`command`), whether git started it itself (`child`), and the effective entries of the config keys you name. A test can show untrusted mode is on for a member that never reaches a vector, such as `lsFiles`, by finding `-c core.fsmonitor=false` in each spawn's argv, with an unwrapped call as the control.

```ts
import { Git } from "@effected/git";
import { GitFixture } from "@effected/git/testing";
import { Effect } from "effect";

const program = Effect.gen(function* () {
  const git = yield* Git;
  const [, spawns] = yield* GitFixture.recordSpawns(Git.withRunOptions(git.lsFiles("/repo"), { untrusted: true }));
  const own = spawns.filter((spawn) => !spawn.child);
  console.log(own.every((spawn) => spawn.argv.includes("core.fsmonitor=false")));
  // => true
});
```

```ts
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Git } from "@effected/git";
import { GitFixture } from "@effected/git/testing";
import { Effect, FileSystem, Layer } from "effect";

const TestLayer = Layer.mergeAll(Git.layer, GitFixture.layer).pipe(Layer.provideMerge(NodeServices.layer));

const program = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const dir = yield* fs.makeTempDirectoryScoped();
  const remote = yield* GitFixture.makeRemote(dir, { "README.md": "hello\n" });
  const git = yield* Git;
  yield* git.clone(dir, { url: remote.url, directory: "checkout" });
});

Effect.runPromise(program.pipe(Effect.scoped, Effect.provide(TestLayer)));
```

#### Read more of a checkout

- `ignoredFiles(cwd, { relative?, directory? })` lists the untracked paths git ignores. `directory: true` lists a wholly ignored directory once, as `<dir>/`.
- `gitDir(cwd)` answers the absolute repository directory this checkout uses: `.git`, `.git/worktrees/<name>` or `.git/modules/<name>`.
- `GitCommandError.refusal` is the line of `stderr` that says why git refused. When `access` is set it is the line that reading came from, whatever its prefix. Otherwise it is the last `fatal:`, `error:` or `ssh:` line, passing over the transport trailers and a submodule clone's closing `fatal: clone of ... failed` line when an earlier line says why.
- `fetch`, `fetchAny` and `pull` take `recurseSubmodules` (`true`, `"on-demand"` or `false`), typed as `GitRecurseSubmodules`.

```ts
import { Git } from "@effected/git";
import { Effect } from "effect";

const program = Effect.gen(function* () {
  const git = yield* Git;
  const ignored = yield* git.ignoredFiles("/work", { directory: true });
  yield* git.fetch("/work", { ref: "main", recurseSubmodules: false }).pipe(
    Effect.catchTag("GitCommandError", (error) => Effect.logWarning(error.refusal ?? error.message)),
  );
  return ignored;
});
```

#### Redact free text and compare local remotes

- `GitRemote.redactText(text)` masks every credential in text that holds remote addresses, such as a log line or git's stderr, token by token. `GitRemote.localPath(remote)` answers the path a local remote names, percent-decoding a `file://` URL. `GitRemote.sameLocal(self, that, { base? })` answers whether two local remotes name one directory, resolving both with `FileSystem.realPath`, so it needs `FileSystem | Path`. `GitRemote.equals` still answers `false` for every local remote.

```ts
import * as NodeServices from "@effect/platform-node/NodeServices";
import { GitRemote } from "@effected/git";
import { Effect, Option } from "effect";

GitRemote.redactText("fetch https://u:s3cret@github.com/o/r.git failed");
// "fetch https://<redacted>@github.com/o/r.git failed"

const same = GitRemote.sameLocal(
  Option.getOrThrow(GitRemote.parse("file:///srv/r.git")),
  Option.getOrThrow(GitRemote.parse("../r.git")),
  { base: "/srv/work" },
).pipe(Effect.provide(NodeServices.layer));
```

#### Find credentials in a remote and compare remotes as text

- `GitRemote.credentials(text)` reports every place a remote address can carry a credential, read before `parse` drops the password: the `user` and whether it may be a secret for the scheme (`userIsSecret`, false only for ssh and the scp form), `hasPassword`, a URL's `query` and `fragment`, and `strayUserinfo` for userinfo-shaped text git does not read as userinfo. `hasCredential` sums them up: check it before committing a remote to a file.

- `GitRemote.sameRepository(self, that, options?)` answers whether two addresses held as text name one repository, by their `parseIdentity` keys under the same options, so shorthand `o/n` with `defaultHost: "github.com"` matches `git@github.com:o/n.git`. Local paths match nothing; use `sameLocal` for those.

```ts
import { GitRemote } from "@effected/git";

GitRemote.credentials("https://x-access-token:ghs_1@github.com/o/n").hasCredential; // true
GitRemote.credentials("git@github.com:o/n.git").hasCredential; // false
GitRemote.sameRepository("o/n", "https://github.com/o/n.git", { defaultHost: "github.com" }); // true
```

#### Inject faults in tests

- `GitFixture.faults(handlers)` replaces chosen `Git` members with handlers that receive the original member and the call's arguments, so a test can make one member slow, racy or failing while the rest run for real. It answers `{ wrap, layer }`, and the layer goes at the outermost composition, like the recorder's.

```ts
import { Git } from "@effected/git";
import { GitFixture } from "@effected/git/testing";
import { Effect, Layer } from "effect";

const faults = GitFixture.faults({ refExists: () => Effect.succeed(false) });
const FaultedGit = faults.layer.pipe(Layer.provide(Git.layer));
```

### Bug Fixes

- `configList(cwd, { scope: "worktree" })` answers `[]` when `extensions.worktreeConfig` is on and no `config.worktree` exists yet, instead of failing.

- `GitRemote.identity` gives `none` for a host with an empty dot label, such as `https://./x` or `https://a..b/o/n`, instead of a key that `parseIdentity` would refuse.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.6.0 | 0.7.0 |

### Maintenance

- `@effected/git` now depends on `@effected/files`, for the atomic `info/exclude` write.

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
