---
id: "0067"
title: "npm: CatalogAssemblyError.message never quotes a hooks cause, names the reason and a new detail field, and renders the withheld text with messageWithOutput; changesets, lockfiles and pnpm now require npm 0.40"
kind: breaking
shows: behavioural
applies:
  "@effected/npm": ">=0.40.0"
detect: ["CatalogAssemblyError", "source: [\"'`]hooks[\"'`]"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["quiet-catalog-errors-withhold-hook-output", "breaking-floor-effected-changesets", "breaking-floor-effected-lockfiles", "breaking-floor-effected-pnpm"]
closes: [1678]
---

A config dependency's load, replay or fetch fails as a `CatalogAssemblyError` with `source: "hooks"` in `@effected/npm`, and under a subprocess catalog resolver its `cause` holds what a child printed: a pnpmfile's serialized error, a command error carrying the child's streams, or a fetch diagnosis quoting the package manager's stderr. That text now stays on `cause`.

- **`message`** names the source, the path, the `reason` in parentheses for a `hooks` failure, and `detail` when there is one. It never includes a `hooks` cause, where it used to end with the cause's message.
- **A `manifest` or `catalog` cause** (a read or parse failure of the file `path` names) still follows the summary, because it holds the position of the fault, unless anything along its cause chain could hold a child's output (a `hooks` assembly error, a command error, or a `DependencyResolutionError` with a cause).
- **`detail`** (new, optional) is the raising layer's own account: what was declared, what was found and searched, what to run. It is never a child's text, so `message` renders it even where it withholds `cause`.
- **`messageWithOutput()`** renders the message followed by the last 2000 characters of the withheld cause's text, using the cause's own `messageWithOutput()` when it has one.

`@effected/changesets`, `@effected/lockfiles` and `@effected/pnpm` peer on `@effected/npm` `^0.40.0` in this release, so each leaves its own version line too: move them and `@effected/npm` in the same install.

Check each match:

- **Code that reads a hook replay's or a fetch's output from `error.message`** reads `error.cause`, or calls `error.messageWithOutput()`, and writes that only to its own log.
- **Code that appends `error.cause.message` to `error.message` because the message used to omit or include it** (a de-duplicating renderer, a tool-failure shaper) now re-adds the very text the message withholds: render `message`, and call `messageWithOutput()` only where the output is wanted.
- **A layer of your own that raises a `hooks` `CatalogAssemblyError`** (`source: "hooks"`) with its remediation as the `cause`'s message puts the remediation in `detail`, or it disappears from `message`.
- **A test that asserted the old message text** asserts on the new one, on `detail` or on `cause`.

Check each shape against the installed `.d.ts`.
