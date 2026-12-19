---
"@effected/memfs": minor
---

## Features

### Change a path between two calls with `MemoryFileSystem.interleave`

`MemoryFileSystem.interleave(run, options)` is a fault value that changes the file system right before or right after one real call, as another process could. It stages "this path became a link after it was checked" without a second fiber:

```ts
const swap = MemoryFileSystem.interleave(
  (fs) => fs.remove("/root/a.md").pipe(Effect.andThen(fs.symlink("/outside/a.md", "/root/a.md"))),
  { path: "/root/a.md" },
);
const Volume = MemoryFileSystem.layerWith(seed, { faults: { readFile: swap } });
```

`at` picks the side of the call, `when` arms it, `nth` starts at a later matching call, and `times` raises the one run it makes by default. Assert `swap.ran`, so a race that was never staged cannot pass. With `layerFaulty` it works over a real directory too.

### `wrapFile` keeps the descriptor

`MemoryFileSystem.wrapFile` forwards the `fd` a file carries, so code that looks for a descriptor finds it on a wrapped file.
