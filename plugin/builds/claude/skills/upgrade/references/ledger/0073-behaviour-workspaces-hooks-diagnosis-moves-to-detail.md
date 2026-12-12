---
id: "0073"
title: "workspaces: a config dependency's CatalogAssemblyError keeps its diagnosis on detail, not on its cause's message, and a failed fetch's diagnosis no longer quotes what pnpm printed"
kind: behaviour
shows: behavioural
applies:
  "@effected/workspaces": ">=0.52.4"
detect: ["\\.cause as Error\\)\\.message", "\\.cause instanceof Error \\?"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["still-git-spans-withhold-output"]
closes: [1678]
---

`@effected/workspaces`' config dependency resolution ladder (`ConfigDependencyHooks` and the fetch behind it) raises a `CatalogAssemblyError` with `source: "hooks"`. Its diagnosis (what was declared, what is installed, which stores were searched, what to run) used to be the message of an `Error` on `cause`. It is now on the new `detail` field, so it shows in the error's `message` again now that `@effected/npm` withholds a `hooks` cause from it.

- **`cause`** is now what the diagnosis was drawn from, such as a failed fetch's command or IO failure, or absent when there is none.
- **A failed fetch's diagnosis** names the failing command with the command error's message and no longer quotes what pnpm printed. That output stays on the `cause`, and `messageWithOutput()` renders it.
- **A lockfile that cannot be read** is reported without quoting the read failure.

Check each match:

- **Code or a test that read the diagnosis as `(error.cause as Error).message`** reads `error.message` or `error.detail`.
- **A renderer that appends `error.cause.message` when the message omits it** (`cause.cause instanceof Error ? cause.cause.message : ...`) now appends the cause the message withholds, which can be a pnpmfile's serialized error or a command error: render `message` alone, and call `messageWithOutput()` only where the output is wanted.
- **A hit on some other error's `cause`** is not this.

Check each shape against the installed `.d.ts`.
