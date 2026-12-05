# The Effect language service

`@effect/tsgo` is the Effect language service for TypeScript 7: a build of the TypeScript compiler and language server with Effect rules, quick fixes and hovers added. It finds what the type checker cannot say plainly: a floating Effect, a missing `yield*`, a service that leaks a requirement, a `catch` on an Effect that cannot fail.

Use it in two places: as the typecheck, in place of plain `tsc`, and as the language server behind your editor or agent.

The installed package settles every option and command on this page. Read `node_modules/@effect/tsgo/README.md` for the rule table and the option list, and run `effect-tsgo --help`.

## Install it

On the kit you already have it. `@effected/plugin` peers `@effect/tsgo`, and `@effected/pnpm-plugin-effected` serves it in `catalog:effected` and hoists its `effect-tsgo` bin to the workspace root beside `tsc`. A repository that does not let pnpm install peers adds `"@effect/tsgo": "catalog:effected"` to its root devDependencies.

- **Run the tools through `effect-tsgo`; do not patch.** `effect-tsgo tsc`, `effect-tsgo tsrs` and `effect-tsgo oxlint` start the Effect builds the package ships and pass every later argument through. `effect-tsgo patch` rewrites files inside `node_modules` instead, which upstream says not to do with a shared or read-only package store such as pnpm's.
- **`effect-tsgo setup` writes a `prepare` script that runs `patch`.** Under pnpm, do the steps on this page by hand instead.
- **Each platform package is several hundred megabytes.** It carries a compiler for every TypeScript version the release supports.

## Turn the rules on

The rules are a `compilerOptions.plugins` entry named `@effect/language-service`. With no entry the tools report nothing. `@effected/plugin` ships the kit's profile as its own preset, added after the base preset:

```jsonc
// tsconfig.json
{
  "extends": ["@effected/plugin/tsconfig/ecma.json", "@effected/plugin/tsconfig/effect.json"]
}
```

The profile does three things:

- It turns `unstableApiUsage` and `experimentalApiUsage` off. Most of core's platform, CLI, HTTP and process modules and all of `@effect/vitest` are marked unstable, so on kit code those two rules outnumber every other finding many times over.
- It hides suggestion-level findings from `tsc` output. The editor still shows them.
- It keeps a warning from failing the typecheck. An error fails it.
- In test files (`__test__/**` and `*.test.ts`) it turns off the rules that restate a type error (`missingEffectContext`, `missingEffectError`, `missingLayerContext`) and three that tests break on purpose (`floatingEffect`, `multipleEffectProvide`, `globalErrorInEffectFailure`).

Three facts decide how you change it:

- **`plugins` replaces on `extends`; it does not merge.** A `tsconfig.json` that lists a plugin of its own drops the profile. Copy the profile's entry into your list and edit it there.
- **An `overrides` pattern resolves from the directory of the file that declares it.** Written in your own `tsconfig.json`, `src/**/*.ts` means your `src`. Written in a shared preset, it means the preset's directory and matches nothing, silently. A shared preset must root its patterns: `/**/src/**/*.ts`.
- **`overrides` and `diagnosticSeverity` you set replace the defaults.** Upstream's default override raises `floatingEffect` to an error in `src`; restate it when you write your own list.

Plain `tsc` ignores the entry, so a config that carries it still typechecks where `@effect/tsgo` is not installed.

**Prove the rules are on with a control outside the tests.** Write a statement such as `Effect.log("x");` on a line of its own in a `src` file and run the typecheck: it must report `effect(floatingEffect)`. The same line under `__test__/`, or in a `*.test.ts` file, reports nothing under the kit's profile, because the profile turns that rule off there. A silent control in a test file says nothing about whether the rules run.

## Typecheck with it

```jsonc
// package.json of each package
"scripts": {
  "types:check": "effect-tsgo tsc --noEmit"
}
```

`effect-tsgo tsc` is the compiler with the Effect rules added, so one run is the typecheck and the Effect check. It takes every `tsc` argument and reads and writes the same build info. Each finding is a compiler diagnostic that ends in `effect(<rule>)`. Under the kit's profile an Effect error fails the run and a warning does not; the `ignoreEffect{Suggestions,Warnings,Errors}InTscExitCode` options change that.

**The compiler it runs must be the installed `typescript`.** One `@effect/tsgo` release ships a build for a short list of TypeScript versions. When the installed one is not on the list, `effect-tsgo tsc` runs an older compiler, prints nothing about it and exits as usual.

- On `catalog:effected` the two are served as an exact pair, so they match. Move them only together, through the catalog.
- Off the catalog, or with either one pinned by hand, check the pair before you trust a green typecheck, and make CI check it:

```bash
effect-tsgo tsc -v     # "Version <typescript>+effect-tsgo.<release>": <typescript> must equal the installed one
```

`effect-tsgo diagnostics --project tsconfig.json` reports the Effect rules alone. It takes `--format json`, `text`, `pretty` or `github-actions`, `--severity error,warning,message` to filter, and `--strict` to make a warning fail. `--lspconfig '<json>'` supplies the plugin entry inline, so it reports on a `tsconfig.json` you have not edited. Use it for a warning backlog or a pull-request annotation; it runs a whole typecheck of its own.

## Silence one finding

```ts
// @effect-diagnostics-next-line floatingEffect:off
Effect.log("deliberately dropped");
```

`// @effect-diagnostics <rule>:off` covers the rest of the file. `@ts-expect-error` does not silence an Effect rule, even one that restates the type error the directive expects. That is why the profile turns those rules off in tests instead.

Fix the code before you reach for a directive. A rule that is wrong for the whole project is turned off once, in `diagnosticSeverity`.

## The language server

`effect-tsgo tsc --lsp --stdio` starts the language server over stdio. It is the TypeScript 7 server with the Effect rules, quick fixes, refactors and hovers, so it replaces the TypeScript server. Running both gives every diagnostic twice.

The server reads the same `plugins` entry as the report. A file's findings follow the `tsconfig.json` that includes it, so each package in a monorepo extends the profile.

### Claude Code

Claude Code takes a language server from a plugin: a `.lsp.json` at the plugin's root, or the `lspServers` key of its manifest. Each entry names the command and the file extensions it serves.

```json
{
  "effect-tsgo": {
    "command": "${CLAUDE_PROJECT_DIR}/node_modules/.bin/effect-tsgo",
    "args": ["tsc", "--lsp", "--stdio"],
    "extensionToLanguage": {
      ".ts": "typescript",
      ".mts": "typescript",
      ".cts": "typescript",
      ".tsx": "typescriptreact"
    }
  }
}
```

- A bare `command` is looked up on `PATH`. `${CLAUDE_PROJECT_DIR}` reaches the project's own install, so the server is the release the project pinned.
- When two enabled servers claim an extension, one of them serves it and the other is not used. A linter's server counts: a Biome server that claims `.ts` can take the extension, and then this one never starts for those files. `/plugin`'s Errors tab says `is not used for .ts files` about the loser. Until this server is the one in use, `types:check` is where the findings arrive.
- The server starts the first time Claude edits a matching file. `/plugin`'s Errors tab and `claude --debug` show a server that failed to start; a line such as `Found 2 new diagnostic issues` after an edit shows one that is running.

Check the entry's fields against Claude Code's plugin reference before you ship one: the schema is strict and an unknown key fails validation.

### Editors

Any editor that lets you name the TypeScript 7 server's command takes `effect-tsgo tsc --lsp --stdio` in its place. `effect-tsgo setup --nvim` and `--emacs` print upstream's instructions for those editors.

Upstream's VS Code setup (`effect-tsgo setup --vscode`) points the TypeScript 7 extension at `node_modules/typescript` and relies on `patch` to have put the Effect build there. Without `patch`, VS Code runs the stock server and shows no Effect findings. Under pnpm, take the findings from `types:check` and from Claude Code's server until the extension can be pointed at a server command.

## Other carriers

- `effect-tsgo oxlint --type-aware` runs the same rules as Oxlint rules, in one process for a whole repository. It needs `oxlint` and `oxlint-tsgolint` installed at versions the release supports, and the presets in `@effect/tsgo/oxlint-presets` instead of the tsconfig entry. Reach for it when one compiler run per package is too slow.
- `effect-tsgo tsrs --noEmit` runs the rules on the Rust port of the compiler. Treat it as an experiment until that compiler has a stable release.
- The packaged tsrs and Oxlint builds do not run on a musl Linux such as Alpine. The `tsc` build does.
