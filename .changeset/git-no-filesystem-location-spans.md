---
"@effected/git": minor
---

## Breaking Changes

### Spans and logs no longer record a filesystem location

Git spans and log lines no longer carry the working directory or any other path that names the machine. A filesystem location names the user and the project, and an exporter ships every attribute off the machine. These attributes are gone:

* `effected.git.cwd`, on every `Git` span and on the subprocess log line
* `effected.git.clone_directory`, on the clone span
* `effected.git.worktree_path`, on the worktree spans
* `effected.git.config_file`, on the config spans

Repository-relative values stay: refs, config keys, remote names and in-repository paths such as a pathspec. A caller-supplied path that is absolute (`/`, a drive or UNC root, or `~`) is dropped from `effected.git.path` on `hashFile` and from `effected.git.source_path` and `effected.git.destination_path` on `mv`; a relative one is kept.

**Migration:** a dashboard, alert or trace query that filters or groups on one of these attributes must use another dimension, such as the span name, a ref or a remote name. Nothing in your code changes.

## Features

### `GitFixture.layerIsolated`

`GitFixture.layerIsolated` gives the real `Git` layer a scratch home: `HOME` and `XDG_CONFIG_HOME` point at an empty temporary directory the layer creates and removes when its scope closes. A test of code that runs the real `Git` service no longer depends on the developer's global config, default excludes or attributes files, so an `untracked` or `checkIgnore` result is the same on every machine. It requires `FileSystem` for the directory, and fails with a `PlatformError` when the directory cannot be created. It applies the whole fixture environment, not only the scratch home: the fixed author, committer and date, the `file` transport alone (a test of code that clones or fetches over `https` or `ssh` is refused), and git's repository variables (a hook's `GIT_DIR`, `GIT_INDEX_FILE`) unset for every spawn.

```ts
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Git } from "@effected/git";
import { GitFixture } from "@effected/git/testing";
import { Layer } from "effect";

const RealGit = Layer.mergeAll(Git.layer, GitFixture.layerIsolated).pipe(Layer.provideMerge(NodeServices.layer));
```

### `GitFixture.recorder().layerTest`

The recorder's `layerTest(overrides)` is `Git.layerTest(overrides)` with every call recorded: a counting double in one line. Each stub keeps its member's own type, and the recorder holds the trace, so no stub pushes into an array itself. A member left unstubbed still dies naming itself, and its call is recorded first.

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

### `GitFixture.recorder({ members })`

`GitFixture.recorder` takes `GitRecorderOptions`. With `members`, only those members are recorded: every other member runs unwrapped and leaves no trace, so a program's incidental reads need no filtering before an assertion on `calls`. An empty list throws a `RangeError`, and so does `callsTo` or `called` on a member outside the list, which would otherwise answer "not called" for a member the recorder never watched. Absent, every member is recorded.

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

### `GitFixture.envOver`

`GitFixture.envOver(base, options?)` builds a whole environment for a git process the test starts itself: `base` with the host variables the fixture's own spawns remove taken out (git's repository variables, and the ones that pick another ssh, transport allow-list, editor, pager, template directory or exec path), then `GitFixture.env` over it. An entry of `base` whose value is `undefined` is dropped, so `process.env` passes as it is. `GitFixture.env` alone removes nothing, so spread over `process.env` inside a git hook it still inherits the hook's `GIT_DIR` and `GIT_INDEX_FILE`.

`{ strict: true }` (`GitEnvOverOptions`) drops every inherited `GIT_*` variable and every proxy variable (`http_proxy`, `https_proxy`, `all_proxy` and `no_proxy`, in any case) too, so no host setting of either kind survives unless `GitFixture.env` sets it.

```ts
import { GitFixture } from "@effected/git/testing";
import { execFileSync } from "node:child_process";

// A hook's GIT_DIR in process.env no longer redirects the setup git.
execFileSync("git", ["init", "-q", "/tmp/fixture"], { env: GitFixture.envOver(process.env) });
```
