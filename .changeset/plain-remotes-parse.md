---
"@effected/git": minor
---

## Breaking Changes

### `untrackedFiles` no longer declares `UnknownRefError`

`untrackedFiles` and `ignoredFiles` name no ref, so their error union is now `GitCommandError | NotARepositoryError`. Before, an unknown-ref phrase that happened to appear in git's stderr could surface as `UnknownRefError`. A `catchTag("UnknownRefError")` on these members is now a type error; delete it.

### `Git.layer` requires `FileSystem` and `Path`

`Git.layer` is now `Layer<Git, never, ChildProcessSpawner | FileSystem | Path>`, and every member's `R` is `never`. The layer resolves the platform services once, so `workTreeState`, `submoduleState`, `mergeFastForward`, `infoExcludeList` and `infoExcludeAdd` no longer ask for `FileSystem | Path` per call. A layer graph that provides `Git.layer` with a spawner alone no longer builds; `NodeServices.layer` from `@effect/platform-node` provides all three. Remove any provide you wrapped around one of those calls. An `Effect.provide(context)` of a context captured outside a `Git.withRunOptions` scope also replaces that scope's run options, `untrusted` included, with no error; `withRunOptions` and `layerRunOptions` now say so, and `Effect.provideService` is the way to provide one service.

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

### `GitCommand.lsFiles` passes `-v`

`GitCommand.lsFiles` builds `git ls-files --stage -v -z`, so each entry starts with git's one-letter status tag. Code that spawns the invocation itself and parses its output, or pins its argv, must read the tag first. `Git.lsFiles` parses it into the new `LsFilesEntry.skipWorktree` and `assumeUnchanged` fields, which default to `false` in the constructor.

### `sparseCheckoutSet` returns what it left behind

`Git.sparseCheckoutSet` succeeds with a `SparseCheckoutSetResult` instead of `void`. git never refuses a reapply: a tracked file with local changes outside the new patterns, and a directory holding untracked files, are kept with a warning and exit 0. The result lists them as `leftBehind` and `untrackedDirectories`. Code that ignored the old `void` keeps working; read the result to tell a clean reapply from one that left paths on disk.

### `GitShape` gains required members

`GitShape` now requires `clone`, `aheadBehind`, `followState`, `infoExcludeList`, `infoExcludeAdd`, `sparseCheckoutList`, `workTreeState`, `submoduleState`, `mergeFastForward`, `ignoredFiles` and `gitDir`. A hand-written `GitShape` (a test double built with `Layer.succeed(Git, { ... })`) no longer type-checks until it supplies them.

### `ext::` and `fd::` are refused by default where an address comes from the caller

`clone`, `submoduleAdd`, `submoduleUpdate`, `remoteAdd`, `lsRemote`, `remoteHead` and the fetch members set `protocol.ext.allow=never` and `protocol.fd.allow=never`, whether or not untrusted mode is on. git's own default is already `never`, so this changes nothing unless your config allows either transport; then an `ext::` URL, whose text git runs as a command, now fails with `transport 'ext' not allowed`. To opt back in, pass the key in run-option `config`. It lands after the kit's entries, so it wins:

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

### `GitRemote.identity` is not point-free

`GitRemote.identity` takes an optional second argument, so passing it point-free to a callback that supplies an index, such as `remotes.map(GitRemote.identity)`, no longer type-checks. Wrap it: `remotes.map((remote) => GitRemote.identity(remote))`. `Option.flatMap(GitRemote.parse(text), GitRemote.identity)` still works.

## Features

### Which members write

`Git.mutatingMembers` is the set of `GitShape` member names that change a checkout, the same list the service uses to clear untrusted-mode reuse after a write.

```ts
import { Git } from "@effected/git";

Git.mutatingMembers.has("checkout"); // true
Git.mutatingMembers.has("status"); // false
```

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

`GitRemote.identity` and `parseIdentity` take two more options. `strict: true` refuses text it would otherwise normalise: an empty path segment (`//` anywhere, or more than one trailing `/`), a trailing `/` on shorthand text, a name that is only `.git`, or one ending in more than one `.git`. One trailing `/` on a URL or scp form, such as `https://github.com/a/b/`, or on scheme-less `host/path` text, is accepted, as git accepts it. `minSegments` gives `none` for a path with fewer segments, and throws a `RangeError` for a value that is not a non-negative integer. Without either option the result is unchanged.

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
- `infoExcludeList(cwd)` and `infoExcludeAdd(cwd, pattern)` read and extend the checkout's `info/exclude`, resolving the file correctly in a linked worktree or a submodule. The add is idempotent, answers whether it wrote the line, and replaces the file atomically through `@effected/files`.
- `sparseCheckoutList(cwd)`, answering a `SparseCheckoutState`. Sparse checkout off is `{ enabled: false, cone: false, patterns: [] }`, not a failure. In cone mode `patterns` is canonical: trailing `/` stripped, duplicates and directories inside another listed one dropped, and sorted, as git itself reduces the list. `SparseCheckoutState.canonicalCone(dirs)` gives the same form for a list you are about to set, so comparing the two element by element tells whether a reapply would change anything. Right after a sparse `clone` it is `{ enabled: true, cone: true, patterns: [] }`, which means the files at the root only.
- `submoduleAdd` takes `branch` and `name` options.

The network members (`clone`, `fetch`, `lsRemote`, `submoduleAdd` and the rest) classify an authentication, not-found or unreachable failure as `GitCommandError.access` (`"authentication"`, `"not-found"` or `"unreachable"`), and none of them prompt for credentials. An HTTP 403 counts as `"authentication"`, like a 401. A TLS failure (a broken certificate or an intercepting proxy) carries no `access`, so it stays a visible error rather than reading as an offline remote. Every line of stderr is read on its own, so a cause counts wherever git printed it; when lines disagree, `"authentication"` wins over `"unreachable"`, which wins over `"not-found"`.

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

`workTreeState(cwd)` answers a `WorkTreeState`: the branch, the `HEAD` commit, the upstream with its ahead and behind counts (or `gone: true`), and whether anything is staged, unstaged, unmerged or untracked. It also reports `operation` (`"merge"`, `"rebase"`, `"cherry-pick"`, `"revert"` or `"bisect"`) when the checkout is stopped in the middle of one. A rebase stopped at an `edit` step is detached and clean, so `operation` is the only field that tells it from a submodule at its pin. `submoduleState(cwd, path)` answers an `Option` of `SubmoduleState` for one registered submodule. `mergeFastForward(cwd, ref)` runs `git merge --ff-only` with no fetch. It fails as `FastForwardRefusedError` (`histories: "diverged"` or `"unrelated"`) when it cannot fast-forward, and as `OperationInProgressError` before anything moves when the checkout is mid-operation. Both members read git's state files through the `FileSystem` and `Path` that `Git.layer` was built with.

`followState(cwd, { branch?, offline? })` answers what the checkout follows on `origin` and how far `HEAD` is from it, as `Option` of `FollowState`. That is a union on a `fetched` tag: `FollowStateFetched` (`following`, `ahead`, `behind`) when the remote-tracking ref exists, and `FollowStateUnfetched` (`following`, no counts) when the branch was never fetched. The branch it follows is `branch`, else `origin/HEAD`, else the checked-out branch, else the remote's own `HEAD`. The last one is a network read, which `offline: true` skips. It works on a detached `HEAD`, and it answers `none` when no branch can be named.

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

### Read or write in an untrusted repository

`GitRunOptions.untrusted: true` neutralises what a repository's own configuration can make git run, on every member. It is not a sandbox, and a nested scope cannot switch it off.

Every member, read or write, runs with:

- the fsmonitor hook off and every hook off, `reference-transaction` and `post-merge` included;
- the `ext::` and `fd::` transports refused;
- `log.showSignature` off and repository-set gpg programs put back to yours or git's default;
- the clean, smudge and process commands of filter drivers the repository's own config defines put back to yours, or emptied;
- git's default `uploadpack` or `receivepack` in place of a repository-set one;
- a repository-set `core.gitProxy` neutralised.

Read-only members also keep `git status` and the diffs from running git inside a submodule's checkout.

Two more pins cover fetches. A repository-set `core.alternateRefsCommand` is put back to yours, or to `true`. A `fetch` or `pull` with no recursion choice of its own gets `--no-recurse-submodules`, because a recursing fetch runs git inside each submodule under that submodule's own configuration. Pass `recurseSubmodules` to `fetch`, `fetchAny` or `pull` and your choice stands. The mode does not vet the address `submoduleUpdate` with `init` clones a submodule from beyond the `ext::` and `fd::` pins; compare `submodule.<name>.url` with `.gitmodules` before an update you do not trust.

Two more cover submodules and the work tree:

- Every member pins `submodule.recurse=false`, so a repository that sets it `true` cannot make `checkout`, `reset` or `restore` recurse into a submodule and run that submodule's own smudge filter. Every submodule the config or `.gitmodules` names gets `submodule.<name>.update` pinned to a mode: the value git would use when it is `checkout`, `rebase`, `merge` or `none`, else yours, else `checkout`. git refuses an `update = !command` only from `.gitmodules`, so one in the repository's own config ran on `submoduleUpdate`; a `!command` is never kept now.
- A repository whose own `core.worktree` moves its work tree away from the directory holding its `.git` is refused: every member fails with a `GitCommandError` of `kind: "refused"` and the new `reason: "work-tree-moved"` field (route on it, not on `detail`), running nothing, because git reads `core.worktree` before any pin applies and a checkout would write outside the checkout. That includes a work tree moved to an ancestor of the directory you named (`core.worktree = ../..`), which still contains it. The work tree is accepted only when its `.git` is the repository directory git found, or a gitfile pointing at it, so a subdirectory, a submodule's checkout and a linked worktree still run. A `GIT_WORK_TREE` and `GIT_DIR` of yours, in run-option `env` or inherited from the process (a bare dotfiles repository, a hook), keep naming the work tree and repository. The discovery read that decides it is the new `GitCommand.workTreeRoot()`, `git rev-parse --show-toplevel --absolute-git-dir --is-inside-work-tree`.

A driver your global config defines, such as git-lfs, keeps your commands, so `add`, `commit` and a fast-forward still filter. A driver that only the repository's config defines is emptied on writes too: run those members outside the mode where you need that filter. The mode leaves credential helpers, `url.*.insteadOf`, `core.sshCommand` (which the kit reads to build its own ssh pin) and a recursed submodule's own configuration alone.

Each spawn under the mode is preceded by up to three local discovery reads, re-read every time so a changed config is never trusted. `untrusted: { reuse: "scope" }` reads them once per `Git.withRunOptions` scope and repository instead, which brings okfit's `sync --staged` from 40 spawns back to about 13. It is opt-in because the scope trusts the config it read first until the scope ends. Any mutating member run in the scope, such as `submoduleAdd`, `checkout`, `clone` or `configSet`, clears the cache, and `Git.layerRunOptions` refuses reuse, since a program-wide cache would trust a startup config for the life of a long-lived process. A filter driver or submodule whose name holds `=` (`[filter "a=b"]`) is covered too: `-c` cannot spell such a key, so the mode writes it as a `GIT_CONFIG_COUNT` entry after any you set. `GitRunOptions.unset` removes named variables (a hook's `GIT_DIR`, say) from each spawn's inherited environment.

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

The new `@effected/git/testing` entrypoint exports `GitFixture`, an isolated git environment (no global or system config, no prompts, pinned identity and dates, and only the `file` transport allowed, so a test never reaches the network) with a layer that hands it to `Git`, and `GitFixture.makeRemote`, a seeded bare repository reached over `file://`. A push that would commit nothing fails `GitFixtureError` with code `"empty-commit"`, naming the branch in its message and its `branch` field. It keeps test code out of a runtime import graph.

A remote the code under test derives by mistake, such as a bare `owner/name` expanded to `https://github.com/owner/name`, fails with `transport 'https' not allowed` instead of cloning from a real host. A suite that talks to a loopback server widens the list with `GitFixture.runOptionsWith({ allowProtocol })` (`GitFixtureOptions`): a list of transports, or `"any"` to leave git's own rules in force.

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

`GitFixture.recorder()` records `Git` member calls, for "member X was not called" assertions. `wrap(git)` wraps a service, and `layer` wraps the `Git` it is given. Provide the layer at the outermost composition: a nested `Effect.provide` of a layer that depends on `Git` reuses the already-built instance, and records nothing.

```ts
import { Git } from "@effected/git";
import { GitFixture } from "@effected/git/testing";
import { Layer } from "effect";

const recorder = GitFixture.recorder();
const TestGit = recorder.layer.pipe(Layer.provide(Git.layer));
// after the program runs under TestGit:
recorder.called("sparseCheckoutSet"); // false when the selection was unchanged
```

`GitFixture.recordSpawns(effect, { config? })` runs an effect and returns its result beside every git process its `Git` members spawned, read from git's trace2 stream: each spawn's `argv`, the directory it ran in (`cwd`, exact for a `Git` member's own spawn and derived from the trace for git's children), the program that ran (`command`), whether git started it itself (`child`), and the effective entries of the config keys you name. A test can show untrusted mode is on for a member that never reaches a vector, such as `lsFiles`, by finding `-c core.fsmonitor=false` in each spawn's argv, with an unwrapped call as the control.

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

### Read more of a checkout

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

### Redact free text and compare local remotes

`GitRemote.redactText(text)` masks every credential in text that holds remote addresses, such as a log line or git's stderr, token by token. `GitRemote.localPath(remote)` answers the path a local remote names, percent-decoding a `file://` URL. `GitRemote.sameLocal(self, that, { base? })` answers whether two local remotes name one directory, resolving both with `FileSystem.realPath`, so it needs `FileSystem | Path`. `GitRemote.equals` still answers `false` for every local remote.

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

### Find credentials in a remote and compare remotes as text

`GitRemote.credentials(text)` reports every place a remote address can carry a credential, read before `parse` drops the password: the `user` and whether it may be a secret for the scheme (`userIsSecret`, false only for ssh and the scp form), `hasPassword`, a URL's `query` and `fragment`, and `strayUserinfo` for userinfo-shaped text git does not read as userinfo. `hasCredential` sums them up: check it before committing a remote to a file.

`GitRemote.sameRepository(self, that, options?)` answers whether two addresses held as text name one repository, by their `parseIdentity` keys under the same options, so shorthand `o/n` with `defaultHost: "github.com"` matches `git@github.com:o/n.git`. Local paths match nothing; use `sameLocal` for those.

```ts
import { GitRemote } from "@effected/git";

GitRemote.credentials("https://x-access-token:ghs_1@github.com/o/n").hasCredential; // true
GitRemote.credentials("git@github.com:o/n.git").hasCredential; // false
GitRemote.sameRepository("o/n", "https://github.com/o/n.git", { defaultHost: "github.com" }); // true
```

### Inject faults in tests

`GitFixture.faults(handlers)` replaces chosen `Git` members with handlers that receive the original member and the call's arguments, so a test can make one member slow, racy or failing while the rest run for real. It answers `{ wrap, layer }`, and the layer goes at the outermost composition, like the recorder's.

```ts
import { Git } from "@effected/git";
import { GitFixture } from "@effected/git/testing";
import { Effect, Layer } from "effect";

const faults = GitFixture.faults({ refExists: () => Effect.succeed(false) });
const FaultedGit = faults.layer.pipe(Layer.provide(Git.layer));
```

## Bug Fixes

- `configList(cwd, { scope: "worktree" })` answers `[]` when `extensions.worktreeConfig` is on and no `config.worktree` exists yet, instead of failing.

- `GitRemote.identity` gives `none` for a host with an empty dot label, such as `https://./x` or `https://a..b/o/n`, instead of a key that `parseIdentity` would refuse.

## Maintenance

- `@effected/git` now depends on `@effected/files`, for the atomic `info/exclude` write.
