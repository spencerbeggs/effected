# Entry points: a second subpath, a self-import, a bin-only package

API Extractor models one surface per entry point. This reference covers the
three package shapes where that bites: a second published subpath, a subpath
that names the root's own types, and a package with no entry point at all.

## With per-module declarations

**When two entries' types meet, set `declarations = "modules"` first.** The
build then publishes one `.d.ts` per source module, so an entry that names a
type another entry exports refers to the one declaration of it:

```toml
[package.build]
declarations = "modules"
```

- **A type that any entry exports is not forgotten.** API Extractor still says
  so for the entry that does not export it, and the build records that message
  in `issues.json`'s `suppressed` bucket itself. Write no `dtsExternals`, no
  entry-scoped suppression and no structural copy for it.
- **A type that no entry exports still fails under CI.** Export it from one
  entry, or write it structurally.
- **Re-export a type from the second entry when its callers should import it
  from there.** That is a choice about the API, not a gate.
- **A subpath can import the root's types relatively or by the package's own
  name.** Both publish the same declarations.

A package that sets `bundle`, `bundledPackages` or `bundleNodeModules` cannot
use it, and [the key's page](../building-a-package/effected-toml.md#choosing-a-declaration-layout)
has the other refusals. The next two sections are for a package on
`declarations = "rollup"`, the default.

## A second published entrypoint models its own surface

A `package.json` `exports` map can publish more than one subpath — `.` and
`./testing`, say — and api-extractor builds and gates **each entrypoint
independently**, as its own closed surface. A type that one entrypoint's
public signature reaches is not automatically visible through another
entrypoint just because both ship from the same package: every kit type an
entrypoint's own exported signatures name must be re-exported from **that**
entrypoint too, or, under a rollup, that entrypoint alone reports `ae-forgotten-export` —
"already exported from `.`" is never the fix for a second entrypoint's own
gate.

Worked example: `@effected/workspaces/testing`.
`WorkspaceLayering.checkWorkspace`'s requirement and error channel reach the
`WorkspaceDiscovery` service — its shape, options and failures.
`WorkspaceDiscovery` is not part of the package's main `.` surface at all;
`./testing` re-exports it anyway, because `./testing`'s own signatures are the
ones naming it. State the rule in the module's header comment: "This module is
an ENTRY POINT: every kit type its signatures name is re-exported here."

```ts
import type { WorkspaceDiscovery, WorkspaceLayering } from "@effected/workspaces/testing"

// Both resolve from the SAME subpath: WorkspaceLayering's own signatures
// reach WorkspaceDiscovery (edgesOf's parameter, checkWorkspace's
// requirement and error channel), so this entrypoint re-exports
// WorkspaceDiscovery too rather than relying on the package's main entry
// to already have done so.
declare const service: WorkspaceDiscovery
declare const layering: typeof WorkspaceLayering
```

Under a rollup, a second entrypoint that re-exports types whose TSDoc `{@link}`s
a class only the main entry exports fails `ae-unresolved-link` on the second entry's own
report: the link has nothing to resolve against there. Three fixes, each
keeping the second entry's surface closed:

- Spell those references in backticks instead of `{@link}`, as
  `@effected/commands` and `@effected/memfs` do.
- Don't re-export the type from the second entry at all, when none of its own
  signatures name it.
- Type the member structurally, so the second entry never names the root
  type. `@effected/git/testing`'s `GitFixture.runOptions` is declared as
  `{ readonly env; readonly unset }` rather than as `GitRunOptions`, which
  that entry does not re-export; the value is still assignable to it.

## A subpath that names the root's types: a structural parameter or a self-import

Under a rollup, a subpath whose signature names a type that the root, or another
subpath of the same package, exports reports `ae-forgotten-export` on its own
entry. When the package can use `declarations = "modules"`, that is the fix.
Otherwise there are two. Choose by how much of the type the subpath needs:

- **Type the parameter structurally when the function reads a few members.**
  Write out the members it reads in place of the other entry's type. A value
  of that type is still assignable, so callers change nothing. This needs no
  suppression and no self-import, and the subpath stays free of the root.
- **Use the self-import pattern below when the whole nominal type must
  cross.** Examples are a return type, a class the caller matches with
  `instanceof`, a branded or schema type, and a type too large to copy
  structurally.

Worked example of the structural fix: `@effected/runtimes/checksum`.
`RuntimeChecksum.sha256` takes a `RuntimeDistribution`, which
`@effected/runtimes/distribution` exports. It reads only the checksum file's
URL and the archive's name, so it is declared against `ChecksumSubject`, an
interface the `checksum` entry exports itself:

```ts
export interface ChecksumLocation {
  readonly url: string
  readonly name: string
}

export interface ChecksumSubject {
  readonly checksum?: ChecksumLocation | undefined
}

// A RuntimeDistribution is a ChecksumSubject, so callers pass it unchanged.
declare const sha256: (subject: ChecksumSubject) => unknown
```

### The self-import pattern

Only for a package that must keep `declarations = "rollup"`. A second entrypoint
whose signatures name types the root already exports, such as a
`@scope/pkg/node` that names the root's `Config`, imports them from the
package's own name rather than carry a copy. Three parts, all required:

1. **Keep the self-import external in the declarations**, in the package's
   `effected.toml`: `[package.build] dtsExternals = ["@scope/pkg"]`. The
   subpath's `.d.ts` then refers to the root's type instead of inlining it.
2. **Scope a suppression to that entry point only.** The second API Extractor
   pass resolves the self-import to the built root declarations but still
   reports the root types it reaches as forgotten, so add
   `{ messageId = "ae-forgotten-export", pattern = 'entry point node\.d\.ts$' }`
   (the subpath's own file name) to `[package.build.meta.tsdoc]
   suppressWarnings`. A bare pattern would hide a real leak in the root.
3. **Pin what the suppression could hide with a built-declaration test.** The
   suppression is never unpinned: a declaration local to the subpath and left
   unexported would be silenced, so a test reads the built `<entry>.d.ts` and
   asserts that every top-level declaration is exported and the import
   specifiers are the expected ones. Build before the test reads it.

## A bin-only package has no API model — `emitDts: false`, not a fake entry point

A package whose published surface is a `bin` and nothing else (`exports`
limited to `"./package.json"`, no `index.ts`) fails the build under the
default config with `Cannot merge zero API models`. Nothing is wrong
with the package: the declaration pass ran over zero entry points and the
prod meta pass then had nothing to extract. The fix is **not** an `index.ts`
that exports nothing, and not a `meta: false` (which still runs the dts
pass). It is `emitDts = false` in the package's `effected.toml`:

```toml
# Bin-only: no declarations to write, no API model to extract.
[package.build]
emitDts = false
```

`BuildConfigInput.emitDts` is documented as the switch for *"JS-only artifacts
that never consume declarations (e2e fixtures, bins, internal tools)"* — it
skips the dts pass (dev and prod) and therefore the meta pass, while still
emitting JS, the byte-variant targets and the transformed `package.json`.
Such a package therefore carries **no `_base` suppression, no `tsdoc.json`, no
api-extractor model and no docs page** — all of that machinery reads a
`.d.ts` that does not exist. It is also the one package shape a
doc-model-driven enumerator (a construct index, a docs site) must exclude by
its `exports` map (every key `"./package.json"`), or it reports the bin as a
perpetually missing build. The [CLIs](../../../effect-cli-and-mcp/references/cli.md) page covers the package shape
itself.
