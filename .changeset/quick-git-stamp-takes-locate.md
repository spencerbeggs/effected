---
"@effected/git": minor
---

## Features

### `Git.stamp` takes locate options

`Git.stamp(cwd, options?)` now accepts the same `GitLocateOptions` that `Git.gitDir` and `Git.treeIdentity` take, so a stamp reads the repository you located.

Under `{ ignoreRepositoryEnv: true }` both git processes the stamp spawns run with the repository environment removed, `GIT_INDEX_FILE` included. An inherited `GIT_DIR` (a git hook's) no longer chooses the repository and `GIT_INDEX_FILE` no longer chooses the index: the checkout found from `cwd` answers with its own index. Without the option nothing changes.

```ts
import { Git } from "@effected/git";
import { Effect } from "effect";

const program = Effect.gen(function* () {
	const git = yield* Git;
	return yield* git.stamp(process.cwd(), { ignoreRepositoryEnv: true });
});
```
