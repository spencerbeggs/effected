---
"@effected/files": minor
---

## Breaking Changes

### `checkReadable` answers `Absent` for a missing target

Under `links: "resolve"`, `AtomicFile.checkReadable` no longer fails `NotFound` when the target does not exist but would resolve inside the root. It succeeds with a third answer, `{ _tag: "Absent", wouldResolve, root }` (type `AtomicFileAbsent`). A missing target that would land outside the root is now a `"resolves-outside"` refusal.

Migration: handle the `Absent` tag wherever you match the answer, and move any `NotFound` recovery for a missing target there.

```ts
import { AtomicFile } from "@effected/files";
import { Effect } from "effect";

const program = Effect.gen(function* () {
  const answer = yield* AtomicFile.checkReadable("/repo/docs/a.md", {
    confineTo: "/repo",
    links: "resolve",
  });
  switch (answer._tag) {
    case "Confined":
      return `read ${answer.path}`;
    case "Absent":
      return `missing, would be ${answer.wouldResolve}`;
    case "Refused":
      return answer.description;
  }
});
```

### `readText` refuses a missing target that leads out of the root

Under `links: "resolve"`, `AtomicFile.readText` now fails `PermissionDenied`, not `NotFound`, for a dangling link that points out of the root and for a missing file under a directory that links out. A missing target that would land inside the root still fails `NotFound`.

### `Confined` carries its root

The `Confined` answer of `checkConfined` and `checkReadable` has a required `root`: the root's real path (`confineTo` after `realPath`), as `Refused` and `Absent` already carry. Code that builds a `Confined` answer by hand, in a test double for example, must supply it.

## Features

### See where a missing target would land

The `Confined` and `Refused` answers of `checkConfined` and `checkReadable` carry an optional `wouldResolve`. On `Confined` it is present when nothing exists at the target yet (a `checkReadable` under `links: "resolve"` answers `Absent` instead). On `Refused` it says where a target that does not resolve would land.

### Spot a dangling link in the way

When a target does not exist, the `Absent` answer and the `Refused` answers of `checkConfined` and `checkReadable` carry an optional `danglingLink`: the first link the walk followed that `realPath` could not resolve, named by its entry under the real directories above it. It is present exactly when `wouldResolve` is, and the walk followed such a link. A caller that treats any dangling link as an escape, since nothing proves where a later write through it would land, reads this field instead of asking again. A chain of dangling links names its first link only.

### Update a file without losing another writer's edit

`AtomicFile.update(target, transform, options?)` reads a file, hands its text to `transform` and writes the result back, holding a lock so two cooperating writers never lose each other's edits. A plain read, transform and `AtomicFile.write` loses one when two runs overlap. The lock is an exclusive-create sibling, `<target>.lock` by default; `lock: { path?, timeout?, retry? }` changes it, and the wait retries every 25 milliseconds for up to five seconds by default. The lock is removed on success, on failure and on interruption.

- `AtomicFileLockedError` (`path`, `lock`): the lock was held for the whole wait. A lock left by a process that died is never broken, so this names the file to remove.
- `AtomicFileChangedError` (`path`): a writer that does not take the lock changed or created the file while the transform ran. Nothing was written. The bytes are compared again just before the rename, which narrows this race but cannot close it, since `FileSystem` has no compare-and-swap.
- `AtomicFileGoneError` (`path`): the file is absent, or was removed before the rename. A deleted file is never recreated.

These three join `PlatformError` as `AtomicFileUpdateError`. The other `AtomicFile` members keep their plain `PlatformError` channel. An absent target fails `AtomicFileGoneError` unless you pass `mayCreate: true`, which hands the transform an `Option<string>`. `confineTo` confines the read, the write and the lock. The result is always written, and the lock is not reentrant.

```ts
import { AtomicFile } from "@effected/files";
import { Effect } from "effect";

const addBundle = AtomicFile.update("/home/me/.config/okfit/config.json", (text) =>
  Effect.sync(() => {
    const config = JSON.parse(text);
    config.bundles = [...(config.bundles ?? []), "docs"];
    return `${JSON.stringify(config, null, 2)}\n`;
  }),
).pipe(Effect.catchTag("AtomicFileLockedError", (error) => Effect.logWarning(`locked: ${error.lock}`)));
```
