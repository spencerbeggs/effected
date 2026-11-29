---
"@effected/git": minor
---

## Breaking Changes

### `sparseCheckoutSet` returns what it left behind

`Git.sparseCheckoutSet` succeeds with a `SparseCheckoutSetResult` instead of `void`. git never refuses a reapply: a tracked file with local changes outside the new patterns, and a directory holding untracked files, are kept with a warning and exit 0. The result lists them as `leftBehind` and `untrackedDirectories`. Code that ignored the old `void` keeps working; read the result to tell a clean reapply from one that left paths on disk.

### `GitShape` gains required members

`GitShape` now requires `clone`, `aheadBehind`, `infoExcludeList`, `infoExcludeAdd`, `sparseCheckoutList`, `workTreeState`, `submoduleState` and `mergeFastForward`. A hand-written `GitShape` (a test double built with `Layer.succeed(Git, { ... })`) no longer type-checks until it supplies them.

### `GitRemote.identity` is not point-free

`GitRemote.identity` takes an optional second argument, so passing it point-free to a callback that supplies an index, such as `remotes.map(GitRemote.identity)`, no longer type-checks. Wrap it: `remotes.map((remote) => GitRemote.identity(remote))`. `Option.flatMap(GitRemote.parse(text), GitRemote.identity)` still works.

## Features

### Repository keys from shorthand and scheme-less text

`GitRemote.parseIdentity` turns the text a repository is written as in a config file into its identity key. It accepts any git remote, scheme-less `host/path`, and the shorthand `owner/name` (on a `defaultHost` you supply). A shorthand is exactly `owner/name`: `a`, `a/b/c` and `localhost/o/n` give `none`, and every shorthand gives `none` without a `defaultHost`.

```ts
import { GitRemote } from "@effected/git";

GitRemote.parseIdentity("Owner/Name", { defaultHost: "github.com" });
// Option.some("github.com/owner/name")
GitRemote.parseIdentity("https://Example.com/Foo/Bar.git");
// Option.some("example.com/Foo/Bar")
GitRemote.parseIdentity("a/b/c", { defaultHost: "github.com" });
// Option.none()
```

A first segment with no `.`, `:` or bracket reads as a shorthand owner, so write a dotless host such as `localhost` as a URL.

### Refuse decorated text and short paths

`GitRemote.identity` and `parseIdentity` take two more options. `strict: true` refuses text it would otherwise normalise: an empty path segment (`//` anywhere, or more than one trailing `/`), a trailing `/` on shorthand or scheme-less text, a name that is only `.git`, or one ending in more than one `.git`. One trailing `/` on a URL or scp form, such as `https://github.com/a/b/`, is accepted, as git accepts it. `minSegments` gives `none` for a path with fewer segments, and throws a `RangeError` for a value that is not a non-negative integer. Without either option the result is unchanged.

```ts
import { GitRemote } from "@effected/git";

GitRemote.parseIdentity("owner/name/", { defaultHost: "github.com", strict: true });
// Option.none()
GitRemote.parseIdentity("https://github.com/owner/name/", { strict: true });
// Option.some("github.com/owner/name")
```

### Fold path case on every host

`GitRemote.identity` and `parseIdentity` take `foldCase: "always"` to lowercase the path on every host. The default, `"known-hosts"`, folds only on `github.com`, `gitlab.com` and `bitbucket.org`.

### Mount a checkout

`Git` gains the members for mounting one repository inside another:

- `clone(cwd, { url, directory, depth?, branch?, noCheckout?, sparse?, filter? })`.
- `aheadBehind(cwd, left, right)`, answering an `AheadBehind` with `ahead` and `behind` counts.
- `infoExcludeList(cwd)` and `infoExcludeAdd(cwd, pattern)` read and extend the checkout's `info/exclude`, resolving the file correctly in a linked worktree or a submodule. The add is idempotent, answers whether it wrote the line, and replaces the file atomically through `@effected/files`. These two need `FileSystem` and `Path` in `R`.
- `sparseCheckoutList(cwd)`, answering a `SparseCheckoutState`; sparse checkout off is `{ enabled: false, cone: false, patterns: [] }`, not a failure.
- `submoduleAdd` takes `branch` and `name` options.

The network members (`clone`, `fetch`, `lsRemote`, `submoduleAdd` and the rest) classify an authentication, not-found or unreachable failure as `GitCommandError.access` (`"authentication"`, `"not-found"` or `"unreachable"`), and none of them prompt for credentials. A TLS failure (a broken certificate or an intercepting proxy) carries no `access`, so it stays a visible error rather than reading as an offline remote.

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

### Decide whether a checkout is safe to move

`workTreeState(cwd)` answers a `WorkTreeState` in one process: the branch, the `HEAD` commit, the upstream with its ahead and behind counts (or `gone: true`), and whether anything is staged, unstaged, unmerged or untracked. `submoduleState(cwd, path)` answers an `Option` of `SubmoduleState` for one registered submodule. `mergeFastForward(cwd, ref)` runs `git merge --ff-only` with no fetch and fails as `FastForwardRefusedError` (`histories: "diverged"` or `"unrelated"`) when it cannot fast-forward.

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

### Read an untrusted repository

`GitRunOptions.untrusted: true` neutralises what a repository's own configuration can make git run during the read-only members: the fsmonitor hook, hooks, the `ext::` transport, signature verification, filter drivers the repository defines, repository-set gpg programs, and submodule status that would run git inside a submodule. It is not a sandbox and does not make a mutating or network member safe, and a nested scope cannot switch it off. Do not run `add`, `commit` or `checkout` in the mode in a repository whose clean or smudge filters you need, such as git-lfs: the mode empties the filters the repository defines, so content would be staged or checked out unfiltered. Each spawn under the mode is preceded by up to three local discovery reads, re-read every time so a changed config is never trusted. `untrusted: { reuse: "scope" }` reads them once per `Git.withRunOptions` scope and repository instead, which brings okfit's `sync --staged` from 40 spawns back to about 13. It is opt-in because the scope trusts the config it read first until the scope ends. Any mutating member run in the scope, such as `submoduleAdd`, `checkout`, `clone` or `configSet`, clears the cache, and `Git.layerRunOptions` refuses reuse, since a program-wide cache would trust a startup config for the life of a long-lived process. A filter driver or submodule whose name holds `=` (`[filter "a=b"]`) is covered too: `-c` cannot spell such a key, so the mode writes it as a `GIT_CONFIG_COUNT` entry after any you set. `GitRunOptions.unset` removes named variables (a hook's `GIT_DIR`, say) from each spawn's inherited environment.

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

### Validate ref names

`GitRef` is a pure validator for branch names, tag names and full refnames by git's own rules, with no spawn: `GitRef.isBranchName`, `isTagName`, `isRefName`, the matching `branchNameProblem`, `tagNameProblem` and `refNameProblem` that name the first rule broken as a `GitRefProblem`, `GitRef.describe`, the `GitRef.BranchName` and `GitRef.TagName` string schemas, and the same rules as reusable filters, `GitRef.branchNameCheck` and `GitRef.tagNameCheck`. Annotations a caller adds survive into generated JSON Schema both ways: on the exported schema with `.annotate`, or on a string of their own checked with the filter.

```ts
import { GitRef } from "@effected/git";
import { Option, Schema } from "effect";

GitRef.isBranchName("release/1.x");
// true
Option.getOrUndefined(GitRef.branchNameProblem("feature..x"));
// "double-dot"

const Branch = Schema.String.annotate({ title: "Branch", examples: ["main"] }).check(GitRef.branchNameCheck);
```

### A local-remote test fixture

The new `@effected/git/testing` entrypoint exports `GitFixture`, an isolated git environment (no global or system config, no prompts, pinned identity and dates) with a layer that hands it to `Git`, and `GitFixture.makeRemote`, a seeded bare repository reached over `file://`. A push that would commit nothing fails `GitFixtureError` with code `"empty-commit"`, naming the branch in its message and its `branch` field. It keeps test code out of a runtime import graph.

`GitFixture.recordSpawns(effect, { config? })` runs an effect and returns its result beside every git process its `Git` members spawned, read from git's trace2 stream: each spawn's `argv`, whether git started it itself (`child`), and the effective entries of the config keys you name. A test can show untrusted mode is on for a member that never reaches a vector, such as `lsFiles`, by finding `-c core.fsmonitor=false` in each spawn's argv, with an unwrapped call as the control.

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

## Bug Fixes

- `GitRemote.identity` gives `none` for a host with an empty dot label, such as `https://./x` or `https://a..b/o/n`, instead of a key that `parseIdentity` would refuse.

## Maintenance

- `@effected/git` now depends on `@effected/files`, for the atomic `info/exclude` write.
