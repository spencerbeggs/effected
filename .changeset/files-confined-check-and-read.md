---
"@effected/files": minor
---

## Features

Three additions to `AtomicFile` for tools that read and write inside a root. Each follows the confinement rule of `AtomicFile.write`'s `confineTo`.

- `AtomicFile.checkConfined` answers the write's confinement check as data, without writing: `Confined` with the real path the write would replace, or `Refused` with a `reason`, the `description` the write would fail with, and the `path` that refused it.
- `AtomicFile.makeParents` creates a target's missing parent directories one level at a time and refuses a linked one, where `mkdir -p` would follow it out of the root. The root must exist.
- `AtomicFile.readText` reads a file as strict UTF-8 and keeps a leading byte order mark, so writing the text back reproduces the same bytes. Pass `confineTo` to confine the read.

```ts
const { text, bom } = yield* AtomicFile.readText(target, { confineTo: root });

const verdict = yield* AtomicFile.checkConfined(target, { confineTo: root });
if (verdict._tag === "Confined") {
  yield* AtomicFile.write(target, text, { confineTo: root });
}
```
