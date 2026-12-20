---
"@effected/files": minor
---

## Features

### `linkLeads` says where a refusing link goes

A confinement refusal caused by a link now says whether that link leads inside or outside the confinement root, so a caller can word the refusal ("a link inside the repo, point at the real file" against "a link that leaves it") without a second look at the disk. The answer is an `Option<AtomicFileLinkLeads>`, where `AtomicFileLinkLeads` is `"inside" | "outside"`, judged on the target's whole real path against the root's real path:

* every `AtomicFile` step error has a `linkLeads` getter beside `refusalReason`, and `AtomicFile.linkLeads(cause)` answers it for a bare `PlatformError`
* the `Refused` answer of `checkConfined` and `checkReadable` gains an optional `linkLeads` field, derived from what the check already resolved
* a dangling link counts as `"outside"`, wherever its text points
* for a `changed` refusal it says what stands at the path now, and is `None` when nothing there is a link
* it is `None` for a refusal no link caused, such as a target that is outside the root as passed

```ts
const read = (target: string) =>
  AtomicFile.readText(target, { confineTo: "/work/repo" }).pipe(
    Effect.catchTag("AtomicFileReadError", (error) =>
      Option.contains(error.linkLeads, "inside")
        ? Effect.succeed(undefined) // a link inside the repo: skip it
        : Effect.fail(error),
    ),
  );
```

A success path makes no filesystem call for it. A running operation that is refused for a linked target or a linked directory now makes one `realPath` of the target to learn the answer, where before a refused write did not resolve the target.

The `AtomicFileLinkLeads` type is exported from the root.

### `AtomicFile.readPrefix(target, options)`

A confined read of at most `maxBytes` that also reports the file's whole size, for a caller that indexes or shows a capped prefix and must still say how large the file is. It answers `AtomicFilePrefix { bytes, size }`: `size` comes from the open file's `stat`, and the read never asks for more than `Math.min(size, maxBytes)` bytes, in pieces of at most 64 KiB. `bytes.length < size` compares against the size reported at open, not the file's current content: it is also true at the end of a file that shrank during the read. The options, errors and refusal reasons are `readBytes`' own, and its span is `effected.files.AtomicFile.readPrefix`.

```ts
const index = Effect.map(
  AtomicFile.readPrefix("docs/big.md", { maxBytes: 2_000_000, confineTo: "/work/repo" }),
  ({ bytes, size }) => ({ text: new TextDecoder().decode(bytes), size }),
);
```

A file that grows during the read is answered at the size it had when it was opened. A regular file that reports size `0` while holding content, such as a Linux `/proc` file, reads as empty: read those with `readBytes`.

The `AtomicFilePrefix` type is exported from the root.

Closes okfit asks A28 and A29. Refs #1753.
