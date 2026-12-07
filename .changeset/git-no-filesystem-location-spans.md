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

Repository-relative values stay: refs, config keys, remote names and in-repository paths such as a pathspec.

**Migration:** a dashboard, alert or trace query that filters or groups on one of these attributes must use another dimension, such as the span name, a ref or a remote name. Nothing in your code changes.

## Features

### `GitFixture.layerIsolated`

`GitFixture.layerIsolated` gives the real `Git` layer a scratch home: `HOME` and `XDG_CONFIG_HOME` point at an empty temporary directory the layer creates and removes when its scope closes. A test of code that runs the real `Git` service no longer depends on the developer's global config, default excludes or attributes files, so an `untracked` or `checkIgnore` result is the same on every machine. It requires `FileSystem` for the directory.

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
