---
name: constructs
description: Use when maintaining the generated construct index at plugin/skills/effected-packages/references/constructs/ — regenerating it after a package's exports change, authoring intent annotations for new value-kind exports, or repairing a construct-index.bats failure (drift, stale annotation, missing intent, missing purpose). The index is generated; never hand-edit it.
---

# Maintaining the construct index

The construct index (effected#188) is one generated markdown table per kit
package under `plugin/skills/effected-packages/references/constructs/`,
rendered by `plugin/scripts/generate-constructs.mts` from each package's
build-emitted doc model (`packages/<dir>/dist/prod/npm/meta/<dir>.api.json`)
joined with `plugin/scripts/construct-annotations.json`. The generated files
are never hand-edited — every change flows through the annotations file or the
source itself, then regeneration.

`plugin/__test__/construct-index-repo.bats` enforces three things: the committed
files match a fresh regeneration, no annotation names a construct that no
longer exists, and every value-kind export (Class / Variable / Function /
Enum, or a namespace that holds one) carries an intent annotation. Interfaces and type aliases ride on their
TSDoc summary; annotating them is optional.

`check` also fails with `duplicate export name` for a name two or more
packages export, types included, with each package's kinds. Import it from
its owner or rename one side; add the name to `ALLOWED_DUPLICATES` in the
generator, with its packages and a reason, only when the sharing is
deliberate, such as `@effected/plugin` re-exporting a new schemastore type.
An `--only` run compares only the packages it reads.

**Rows are an entry point's top-level exports, and the members of its
namespaces.** A class's static members (`MemoryFileSystem.layerSpied`, say)
get no row of their own, so `check --require-intent` never asks for them and a
grep of the index never finds one by name. To make a new static searchable,
widen the owning class's intent annotation with the static's verbs and
objects, then regenerate.

**A module exported as a namespace always lists its members.**
`export * as File from "./File.js"` gives a row `File` and one row per member,
`File.read`. A namespace written with the `namespace` keyword does so only when
it holds a value; one of types alone keeps a single row. What each row needs:

| Row | Intent | Purpose |
| --- | --- | --- |
| a namespace that holds a value | required | required |
| a module namespace of types alone | optional | required |
| a member of either | optional | required: its own TSDoc summary |
| a declared namespace of types alone | optional | not checked |

A namespace's purpose is its module's `@packageDocumentation` summary, else the
comment on the `export * as` line, else the annotation's `purpose` field. Write
the module comment first; the field is for a namespace whose source you cannot
document.

## The loop

1. `pnpm build --filter @effected/<pkg>` for each package you changed — the
   doc models must postdate the source. A missing model fails the generator
   with exit 2 and a `build first:` message; a model older than any file in
   its package's `src/` fails with exit 3 and a `stale doc model:` message
   naming the package, both timestamps and the rebuild command.
2. `pnpm constructs:check --only <pkg,...>` (the root script for
   `node plugin/scripts/generate-constructs.mts check --require-intent`) —
   lists stale annotations and unannotated value constructs for those
   packages. **Always pass `--only` with the packages you changed**
   (`git diff --name-only main... -- packages/ | cut -d/ -f2 | sort -u`).
   An unscoped run needs every package's model fresh, so mid-branch it exits
   3 on packages you never touched, whose models are older than their
   sources.
3. Author what it lists in `plugin/scripts/construct-annotations.json`
   (shape below). Read the construct's source first — never write intent
   keywords from the name alone.
   The file is one JSON document every package shares, so two agents in one
   working tree edit it together, and lint-staged stages a file whose unstaged
   diff changes during the hook: one agent's annotation can land in the
   other's commit. When agents share a tree, give the annotations to one of
   them, or commit the file on its own after both finish.
4. `pnpm constructs:generate --only <pkg,...>` (the root script for
   `node plugin/scripts/generate-constructs.mts generate`) —
   rewrites only those packages' committed tables, leaving every other table
   byte-identical. Name every package whose table the change touches,
   including the other side of an `implements` link. A bare `generate` reads
   every package's model, so a stale local build of an unrelated package
   would otherwise rewrite its rows (effected#839).

   **A row's Purpose is the construct's TSDoc summary, so a TSDoc edit alone
   changes a table**, and some tables change through a package you did not
   name:

   - `@effected/plugin` re-exports the `schemastore.config.ts` authoring
     surface from the copy of `@effected/schemastore` built into it, so a
     schemastore export or summary change rewrites `plugin.md` as well as
     `schemastore.md`. Build and name both: `--only schemastore,plugin`.
   - A changed error class, or any reworded summary, in a tool package
     (`cli`, `mcp`, `engine`) changes that package's table even when the
     change was made for another package's sake. Name every package whose
     `src/` the branch touched, not only the one the work was about:
     `git diff --name-only main... -- packages/ | cut -d/ -f2 | sort -u`.

   `--only` checks and rewrites only the packages it names, so a missed one
   passes it and drifts silently.
5. `pnpm build --filter @effected/ai-plugins` — copies the regenerated tables
   into both committed builds under `plugin/builds/`. The pre-push gate
   blocks a push whose builds lag the source.
6. `bats plugin/__test__/construct-index-repo.bats` — must be green before commit.
   It regenerates and checks **every** package, never an `--only` subset, so
   it is the check that catches a table you did not name in step 4: a green
   `check --only <pkg,...>` is not a green repo. Run it, and
   `pnpm constructs:check --only` over every package the branch changed,
   before every commit that touches exports or TSDoc. Run
   `pnpm constructs:check` with no `--only` only after a full `pnpm build`,
   when every model is fresh; before that an exit of 3 still reports the
   annotation problems of the packages whose models are current, and has
   judged nothing in the stale ones it names.
   `construct-index.bats` beside it pins the generator against fixtures.

## Annotations file shape

```json
{
 "<packageDir>": {
  "<ConstructName>": "intent keywords as a plain string",
  "<OtherName>": {
   "intent": "intent keywords",
   "implements": "<packageDir>.<ContractName>"
  },
  "<Namespace>": {
   "intent": "intent keywords",
   "purpose": "one sentence, only when its module has no comment"
  },
  "<Namespace>.<member>": "intent keywords for one member"
 }
}
```

A namespace's member is keyed by its dotted name, and `implements` can name one:
`"<packageDir>.<Namespace>.<member>"`. `purpose` is accepted on a namespace
alone.

`implements` is single-sided: annotate only the implementing construct; the
generator inverts the link so the contract's row says "implemented by …" and
the implementation's row says "implements …" — both packages' files update
from one entry.

## Writing intent keywords

The intent column is what an agent greps when it knows the *goal* but not the
*name* — that failure mode is the whole reason the index exists (four real
misses documented in #188). Rules:

- Write the words a consumer would search: verbs plus objects. "validate NTIA
  minimum elements, check SBOM compliance" — not "NTIA report class".
- Never restate the construct's name; the name is already in the row.
- Aim for 3–12 words, at most 14, lowercase, comma-separated phrases. Terse
  beats complete. The cap is guidance: neither `check` nor the bats suite
  counts words, so a class whose intent you widen for its statics may run
  past it.
- Emphasis-active tokens — anything containing `*` or `_` (env-var patterns
  like `GITHUB_*`, `snake_case` names) — must be wrapped in code spans. The
  pre-commit markdown fixer rewrites bare emphasis-like sequences, and an
  un-spanned token breaks the committed-equals-regenerated fixed point.
- A schema-plus-class merged row gets ONE annotation covering both faces.
- If two constructs are a contract/implementation pair across packages, the
  implementing side carries `implements` — check for the kit's known splits
  (`commands`/`workspaces`, `npm`/`workspaces`, `sbom`/`github-actions`).
- A construct whose TSDoc summary already contains the searchable verbs still
  needs an annotation if it is value-kind — the check does not parse prose.

## Repairing a red construct-index-repo.bats

- "has drifted" — someone changed exports or annotations without
  regenerating: run step 4 for the drifted packages and commit the result. Never hand-edit the tables.
  If it goes red AGAIN after that regeneration+commit, the markdown fixer
  mutated a cell at commit time — code-span the offending emphasis-active
  token in the annotation (rule above) and regenerate once more. Never loop on
  plain regeneration; that never converges against a fixer that keeps
  rewriting the same token.
- "stale annotation" — the export was renamed or removed: move or delete the
  annotation entry, regenerate.
- "dangling implements" — an `implements` target names a package or construct
  that does not exist: fix or drop the `implements` field. `check` validates
  every `implements` target, not just staleness of the annotated name itself.
- "missing intent annotation" — a new value-kind export landed: author it
  (rules above), regenerate.
- "missing purpose" — a namespace or one of its members has no TSDoc summary:
  write the module's `@packageDocumentation` block or the member's comment,
  rebuild the package, regenerate.
- "misplaced purpose" — a `purpose` field sits on a construct that is no
  namespace: delete it and write the construct's TSDoc summary.
- "build first" (exit 2) — the doc models are missing: `pnpm build`, then
  rerun.
- "stale doc model" (exit 3) — a package's `src/` is newer than its model:
  run the `pnpm build --filter …` command the message prints, then rerun. If
  the same package is still stale after that build, turbo replayed a cache
  hit onto an unchanged model (the source was touched without changing — a
  branch switch or rebase): rebuild it with `--force`.
