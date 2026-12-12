---
id: "0075"
title: "git, npm: veil a span of your own over a Git or catalog resolver call with Git.standIn, CatalogAssemblyError.standIn or CatalogResolver.standIn"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.47.0"
  "@effected/npm": ">=0.40.0"
detect: ["OutputVeil\\.veil\\(", "OutputVeil\\.commandStandIn\\(", "withTracerEnabled\\(false\\)"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["quiet-messages-drop-child-output", "quiet-catalog-errors-withhold-hook-output"]
closes: [1678]
---

A veil protects only the span that applies it, so an `Effect.fn` span of your own that encloses a `Git` call or a `CatalogResolver` or `WorkspaceResolver` call still ends holding git's or a hook replay's output. Three stand-ins cover them, each for `OutputVeil.veil` from `@effected/commands`, wrapped in `OutputVeil.unveiled` so the caller gets the real value back. Nothing breaks if you adopt none of them.

- **`Git.standIn(error)`** (`@effected/git`) answers a `GitCommandError` or `SigningFailedError` with `stderr` emptied and no `detail`, `keys` or `workTree`, and a `GitFixtureError` without `stderr`. It returns any other value as it is.
- **`CatalogAssemblyError.standIn(error)`** (`@effected/npm`) answers the failure with a `cause` its message withholds replaced by a fixed explanatory error, keeping source, path, reason and detail, or `error` itself when there is nothing to withhold.
- **`CatalogResolver.standIn(error)`** (`@effected/npm`) covers everything such a span can see: an assembly error, a `DependencyResolutionError` with a cause, a command error recognised by its tag, or a wrapper over one.

Where code turns tracing off around such a call (`Effect.withTracerEnabled(false)`) to keep output out of its own span, or passes a hand-written stand-in to `OutputVeil.veil`, pass the matching stand-in instead. A stand-in for a span that sees both git and command errors can chain them: `Git.standIn` first, `OutputVeil.commandStandIn` for what it returns unchanged. Build any stand-in of your own by listing the fields to keep, never by spreading the error.

Check each shape against the installed `.d.ts`.
