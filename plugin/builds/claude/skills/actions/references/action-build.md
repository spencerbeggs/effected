# Building and scaffolding an action

`effected action init` starts an action and `effected action build` bundles it. Both come from the `effected` CLI in
`@effected/plugin`. An agent can run them as the `action_init` and `action_build` MCP tools. The other pages teach the
code an action is made of.

## `effected action init`

`effected action init` (or `action_init`) writes the files a new action needs into a directory that holds a
`package.json`:

- the `[action]` tables of `effected.toml`
- an `action.yml` with branding
- the guarded `main` entry and its program
- a `tsconfig.json` that extends `@effected/plugin/tsconfig/action.json`

What it refuses and what it leaves to you:

- **It refuses to overwrite an existing file** unless given `--force` (`force: true`).
- **It never follows or replaces a symbolic link** at a path it writes, even with `--force`. So it never writes outside
  the directory it runs in.
- **It edits no `package.json`.** It names the packages to add and says whether `"type": "module"` is set. The
  dependencies are `@effected/github-actions`, `effect` and `@effect/platform-node`. The devDependencies are
  `@effected/plugin`, without which the build cannot read the tsconfig, and its peers `typescript` and `@types/node`.
- **`--local` (`local: true`) writes a local-only action**, as the persist section below describes.

The rest of the repository, such as tests, workflows, `schema/` and `state.ts`, grows from
[structuring an action](structuring.md).

## `effected action build`

The `[action]` tables of `effected.toml` configure the build: `entries`, `build`, `validation` and `persistLocal`.

- **`[action] manifest` names an `action.yml` outside the package,** for a repository root that is the published
  action while its package is `action/`: `manifest = "../action.yml"`. It must stay inside the workspace root, its
  `runs` paths are relative to its own directory (`action/dist/main.js`), and the persisted copy has them rewritten to
  the `dist/` beside it, which is what `--check` compares. Absent, the manifest is `action.yml` in the package.

- **It writes one self-contained ESM file per entry** to `dist/<entry>.js`.
- **It then imports each bundle** in an isolated directory with no `PATH`, to prove it loads.
  `[action.build] importCheck = false` turns that off. `importCheck = false` in a worker's own
  `[action.entries.workers.<name>]` table exempts that worker alone.
- **A validation error, a failed entry or `--check` drift exits 1.**
- **`--quiet` prints the errors and the verdict line; `--verbose` adds the files, the resolved config and every
  warning.** Passing both exits 64. `action init` takes the same two flags. Gate on the exit code or the
  `--format json` document, never on the report's text.
- **An import statement is not evidence of what a bundle keeps.** The bundler drops every export an entry does not
  use, so `import { A } from "pkg"` in a dependency says nothing about whether the rest of `pkg` shipped. To find
  what brought a module in, grep the built `dist/<entry>.js` for a string only that module contains (a route, an
  error message), then bundle an entry that imports one construct at a time until the string appears.

## Persisting the build

The CLI copies the build to the `persistLocal` directory when `persistLocal` is enabled. `--no-persist` skips the copy.

- **The default directory is `.github/actions/local`.** Under `base = "workspace"` it is
  `.github/actions/<package directory>` at the workspace root.
- **Two packages that share a directory basename default to the same `.github/actions/<name>`.** Give each an
  explicit `path`.
- **The MCP tool writes only `dist`** unless it is called with `persist: true`.
- **Under `dist = false` a call without `persist: true` fails `NoOutput`.** So a local-only build must pass
  `persist: true`.
- **The act boilerplate is written only when `[action.persistLocal] actTemplate` is on.** That is `.actrc` and
  `.github/workflows/act-test.yml`. It is on by default under `base = "package"` and off under `base = "workspace"`.

An action committed only as a local action has one workspace package per `actions/<name>` and no package `dist/`. It
sets `base = "workspace"` and `dist = false`, which `effected action init --local` writes.

## `--check`

`effected action build --check` (MCP `check: true`) persists nothing. It fails when the committed build differs from a
fresh one. It still builds into the package's `.action-staging/`, so it needs write access to the package.

## A raw control byte in a committed bundle

**The build writes a control character in a literal as an escape, however the source spells it.** That covers every C0
control other than tab, newline and CR, and DEL, in a string, an untagged template or a regular expression, a
dependency's included. The bundle holds `\x00` and never the raw byte, and every string keeps its value. A raw NUL
would make git treat the committed `dist/<entry>.js` as binary, so its diff would disappear from review.

**`BUNDLE_CONTROL_BYTES` reports the raw bytes the build could not escape.** They are in a comment the bundle keeps, such
as a license banner, or in the text of a tagged template such as `String.raw`, whose raw value an escape would change.
The warning names the bundle, the byte offsets, and the text around the first few. A strict build, which CI runs, fails
on it. Fix the source the bytes came from, never the bundle: take the character out of the comment, or pass it to the
tagged template as a `${...}` substitution.

**Allow one warning by its code when the action must ship with it. Never turn strict mode off for it.**
`validation.strict = false` drops every warning check in CI, the oversized-bundle check included. An allowance keeps
the rest fatal:

```toml
[action.validation.allow]
BUNDLE_CONTROL_BYTES = "a dependency's license comment, fixed upstream in its next release"
```

- **The value is the reason, and it is required.** An empty one fails the config (exit 2).
- **A key is a warning's code.** They are `ACTION_YML_MISSING`, `ACTION_YML_NO_BRANDING`,
  `ACTION_YML_NO_BRANDING_ICON`, `ACTION_YML_NO_BRANDING_COLOR`, `ACTION_YML_INPUT_NO_DESCRIPTION`,
  `ACTION_YML_OUTPUT_NO_DESCRIPTION`, `EXTERNALS_NOT_COMMITTED`, `MAX_BUNDLE_SIZE_EXCEEDED` and
  `BUNDLE_CONTROL_BYTES`. An error's code or a misspelt code fails the config (exit 2), so a typo never passes for an
  allowance.
- **An allowed warning is still reported.** Where the report prints it, its text ends `(allowed: <reason>)`, and
  the `--format json` document carries the reason as that warning's `allowed`. Remove the entry when its cause is
  fixed.
