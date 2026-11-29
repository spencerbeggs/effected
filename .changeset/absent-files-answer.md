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

## Features

### See where a missing target would land

The `Confined` and `Refused` answers of `checkConfined` and `checkReadable` carry an optional `wouldResolve`. On `Confined` it is present when nothing exists at the target yet (a `checkReadable` under `links: "resolve"` answers `Absent` instead). On `Refused` it says where a target that does not resolve would land.
