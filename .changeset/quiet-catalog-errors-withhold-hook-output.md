---
"@effected/npm": minor
---

## Breaking Changes

### `CatalogAssemblyError.message` never quotes a hooks cause

A config dependency's load, replay or fetch fails as a `CatalogAssemblyError` with `source: "hooks"`, and under a subprocess catalog resolver its `cause` holds what a child printed: a pnpmfile's serialized error, a command error carrying the child's streams, or a fetch diagnosis quoting the package manager's stderr. A message is what every span, log line and report renders, so that text now stays on `cause`.

* The message names the source, the path, the `reason` for a `hooks` failure, and `detail` when there is one. It never includes a `hooks` cause.
* A `manifest` or `catalog` cause, a read or parse failure of the file `path` names, still follows the summary because it holds the position of the fault, unless anything along its cause chain could hold a child's output (a `hooks` assembly error, a command error, or a resolution error with a cause).
* A nested `CatalogAssemblyError` cause still renders its own summary rather than being prefixed a second time.
* New optional `detail` field: the raising layer's own account of the failure, such as what was declared, what was found and searched, and what to do about it (for example the `pnpm add --config` run that populates a store). It is never a child's text, so the message renders it even where it withholds `cause`.
* `messageWithOutput()` renders the message followed by the last 2000 characters of the cause's text that the message withholds, using the cause's own `messageWithOutput()` when it has one. The message alone comes back when it withholds nothing.

**Migration:** code that read a hook replay's or a fetch's output from `error.message` must read `error.cause` or call `error.messageWithOutput()`. A raising layer that built a hooks error with the remediation as its `cause`'s message must put the remediation in `detail`.

## Features

### Spans over a catalog resolver end with stand-ins

* `CatalogAssemblyError.standIn(error)` returns the failure with a `cause` its message withholds replaced by a fixed explanatory error, keeping its source, path, reason and detail. The original is untouched, so the caller still receives the real error. It returns `error` itself when there is nothing to withhold.
* `CatalogResolver.standIn(error)` covers every failure a span over a `CatalogResolver` or `WorkspaceResolver` call can see: an assembly error, a resolution error with a cause, a command error, or a wrapper over one. Pass it to `OutputVeil.veil` from `@effected/commands` for a span of your own.
* The `effected.npm.Manifest.resolve` span ends with an empty token for the resolved manifest and `CatalogResolver.standIn` for each failure and defect, so a resolver over a subprocess cannot put a child's output in the trace.
