---
id: "0117"
title: "commands: ScriptedSpawner scripts output as chunks and delayed chunks on the Clock"
kind: adopt
shows: none
applies:
  "@effected/commands": ">=0.28.0"
detect: ["ScriptedSpawner"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["brisk-streams-fail-loudly"]
---

`ScriptedSpawner` in `@effected/commands` can now script output that arrives in pieces or over time. A script's `stdout` and `stderr` still take one string or `Uint8Array`, and now also take a list of chunks: each string or `Uint8Array` is emitted as its own chunk, and `{ data, delay }` is emitted once `delay` has passed on the Effect `Clock`, counted from the chunk before it, so `TestClock.adjust` drives it. The chunk type is the exported `ScriptChunk`.

- **Where a test hand-builds a `ChildProcessSpawner` handle** only to split output across chunks, or to have output arrive after a timeout fires or while a consumer is still reading, script it with a chunk list on `ScriptedSpawner` instead. Pair delays with `hang: true` for a child still running while it writes: a delay never holds the exit of a child that does not hang.

Check the shapes against the installed `.d.ts`.
