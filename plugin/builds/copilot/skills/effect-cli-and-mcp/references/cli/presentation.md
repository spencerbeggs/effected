# The presentation layer: audience, environment, theme, documents, diagnostics

Loaded from [CLIs](../cli.md). Covers who a run's output is for and how it is drawn: the audience flags, `CliEnv`, colour, the theme vocabulary, `CliMessage`, the `Doc` IR and its renderers, the failure report, and `CliLog` diagnostics. Every signature here is `@effected/cli-kit`'s root entrypoint unless it names `@effected/env`.

## The one wiring

```ts
import { CliAudience, CliRuntime } from "@effected/cli-kit"
import * as NodeRuntime from "@effect/platform-node/NodeRuntime"
import * as NodeServices from "@effect/platform-node/NodeServices"
import { Command } from "effect/cli"

declare const init: Command.Command<"init", {}, {}, never, never>
declare const verify: Command.Command<"verify", {}, {}, never, never>

const root = Command.make("tool").pipe(
  Command.withSharedFlags(CliAudience.flags()),
  Command.withSubcommands([init, verify]),
)

NodeRuntime.runMain(
  CliRuntime.main(CliAudience.run(root, { version: "1.0.0" }), {
    platform: NodeServices.layer,
    env: { audienceEnvVar: "TOOL_AUDIENCE", log: { envVar: "TOOL_LOG_LEVEL" } },
  }),
)
```

Three pieces, each load-bearing:

- **`Command.withSharedFlags(CliAudience.flags())`** adds `--audience <human|agent|ci>`, `--human`, `--agent` and `--ci` to the root. `CliAudience.flags({ hidden: true })` keeps them out of every help screen. The declaring command lists them under its own `FLAGS`; every subcommand below it lists them in a separate `INHERITED FLAGS` section, between `FLAGS` and `GLOBAL FLAGS`, so a subcommand's help snapshot carries that section. Core's formatter renders it and the kit adds nothing. `CliOutput.defaultFormatter({ inheritedFlags, globalFlags })` takes `"full"` (the default), `"summary"` (a pointer to the parent's help) or `"none"`; a custom formatter reads ancestor flags from `HelpDoc.inheritedFlags`, not `HelpDoc.flags`.
- **`CliAudience.run(root, { version })`** (or `runWith(root, config)(argv)`) scans argv for the four flags **before core parses**, so a fallback prompt that fires during parsing already sees the flag. It applies `CliAudience.provide` itself. A root that forgot the shared flags **does not compile** (`RequiresAudienceFlags`).
- **`CliRuntime.main(program, { platform, env })`** builds the environment services from `env` inside failure reporting, next to the platform, and installs a coloured `CliOutput.Formatter` so help text follows the same colour decision. **Without `env`, nothing is built and `CliInteractive` keeps its default of `false`**: the program compiles, runs, and never prompts.

`CliRuntime.main` also takes `telemetry`, the application's tracer and exporter layer, built over `platform` and released before `main` completes. [Telemetry in a CLI](../../../telemetry/references/cli.md) has the wiring.

More than one audience flag is a usage error (exit `64`) even when they agree, and `--no-agent`/`--agent=false` count as not given. A conflicting audience alongside `--help` still prints help and exits `0`, because core handles its action flags before the resolver runs.

`CliAudience.provide` on its own is the path for a bare `Command.run` only, and there it covers the subcommand handler but **not** a fallback prompt or the failure report: core parses root flags into a local context first. Use `run`/`runWith`.

## Audience and interactivity

`@effected/env`'s `Audience.Audience` service is `{ kind: "human" | "agent" | "ci", source: "override" | "detected" | "flag" }`. Precedence: an audience flag, then a valid value in the override variable you name (`env.audienceEnvVar`), then agent detection, then CI detection, then human. **An agent running inside a CI job is an agent.** `Audience.detect(runtimeEnv)` is the pure detection rule over a `RuntimeEnv.RuntimeEnv` snapshot.

`CliInteractive` is a `Context.Reference<boolean>`, read with `yield* CliInteractive` and never in `R`. It is `true` only for a **human** audience with a terminal on **both** stdin and stdout and a `TERM` that is not `dumb`: a dumb terminal cannot move the cursor, so it gets what a pipe gets. `CliInteractive.unless(condition)` switches prompting off for one subtree and can only narrow. `--human` recomputes it from the terminal facts, so a person running the tool inside an agent can ask for the human experience; a non-human flag turns it off and drops core's `--wizard`.

Not interactive, `CliEnv` replaces `Terminal` with a gated one: `readLine` fails as a quit, input is already ended, `display` writes nothing. **A program that reads piped data reads `Stdio.stdin`, never `Terminal`.**

## `CliEnv`

`CliEnv.layer(options?)` → `Layer<RuntimeEnv.CurrentRuntimeEnv | TerminalEnv.TerminalEnv | Audience.Audience | CliTheme | CliLinks | Terminal, never, Stdio | Terminal>` builds the environment once, in order: the runtime snapshot, the terminal snapshot from the real terminal, the audience, the theme, editor links, then the `CliInteractive` decision and the two gates (`CliPrompt.gateTerminal`, `CliPrompt.gateWizard`) plus `CliTheme.promptTheme`, so core's own prompts follow the theme. Every environment read goes through `Config` and degrades to "unset" when it fails; only `Stdio` or `Terminal` failing fails the layer. Under `CliRuntime.main` pass the same options as `env` rather than providing the layer yourself. A test fixes the same services with `CliEnv.layerTest({ tty?, term?, audience?, columns?, color?, theme? })`, which reads nothing of the host's (see `testing-a-cli.md`).

| `CliEnvOptions` | What it does |
| --- | --- |
| `audienceEnvVar` | the variable that overrides the audience; an invalid value warns once and is ignored |
| `stderrIsTerminal` | `Effect<boolean>`; an override of core's `Stdio.stderrIsTerminal`, which `CliEnv.layer` reads by default and the platform `Stdio` answers from the host, so a redirected stderr is unpainted with nothing passed. Pass it only for a host whose `Stdio` cannot say (`Stdio.make` without the field answers `false`); a bin never reads `process.stderr.isTTY` for it |
| `theme` | `{ tokens?, glyphs? }` for `CliTheme.layer` |
| `log` | `CliLogOptions` (optionally with `file`); `main` installs `CliLog.layer(log)` as the logger set and builds the platform under it. Only `main` reads it |
| `formatter` | methods of core's `CliOutput.Formatter` to replace in the coloured one `main` installs, e.g. `formatVersion`. Only `main` reads it |
| `displayPath` | how every path the kit shows for this run is displayed: a function, or `{ relativeTo: root }` (an absolute `root`; a path under it shows relative, `root` itself and a path outside it stay absolute). It is `Render.context`'s default, so `Doc.print`, a `Doc.path` or file link, a live view's `final` document and the failure report's stack frames follow it; an explicit `displayPath` to `Doc.print` or `Render.context` wins |
| `stackFrames` | which frames of a defect's stack the default failure report shows: `"app"` (default: drop runtime and `node_modules` frames, count them) or `"all"` |
| `spans`, `spansEnvVar`, `appModule` | the `in: outer › inner` trail after a failure (an `Effect.fn` call and its definition are one entry): `"app"` (default: drop the spans the kit's `@effected/*` packages and Effect define, judged by each span's definition file under `node_modules`; fails open, so a linked or bundled kit shows more), `"all"`, or `"off"`. `FailureDetails.lines({ spans })` picks it per call. A bin installed under `node_modules/@effected/` passes `appModule: import.meta.url` to keep its own spans. `spansEnvVar: "TOOL_SPANS"` lets a user set it at run time, read exactly as `log.envVar` is (`spans` beats it; an invalid value warns once and is ignored) |
| `trace` | `{ level?, envVar? }`: the program's `Tracer.MinimumTraceLevel`, fixed or read from a variable in the log level's spellings (`level` beats `envVar`). Unset, the ambient level stays. Only `main` reads it. [Telemetry in a CLI](../../../telemetry/references/cli.md) has the detail |
| `editorLinks`, `editorLinksEnvVar` | `"auto" \| "vscode" \| "file" \| "off"` for file links, and a variable that overrides it |

**`main` installs its formatter closer to the program than the platform**, so a formatter the platform sets is shadowed. Under `env`, customise it through `env.formatter`; never also wire `CliColor.formatterLayer` into the platform.

## Colour

Every colour decision is `@effected/env`'s `TerminalEnv`, read through `Config`, never `process`. It follows Node's `getColorDepth`, per stream:

1. **`FORCE_COLOR`, when set, decides alone** — and so **beats `NO_COLOR`**: `""`, `1` or `true` is basic colour, `2` is 256, `3` truecolor, anything else (`0` included) none. It forces colour on even without a terminal.
2. Otherwise a stream that is not a terminal has none.
3. Otherwise Node's terminal table: a non-empty `NO_COLOR` or `NODE_DISABLE_COLORS`, or `TERM=dumb`, is none (an empty `NO_COLOR=""` is not); then CI, `TERM_PROGRAM`, `COLORTERM` and `TERM` decide the depth. **A terminal with none of those set gets no colour.**

Core's built-in help, version and error output uses an installed `CliOutput.Formatter` when there is one, and otherwise core's own `TerminalCapabilities` reference, whose rule differs: there a non-empty `NO_COLOR` beats `FORCE_COLOR`. `main` and `CliColor.formatterLayer` install the formatter, so help follows the rule above; a program that installs neither gets core's rule for its help and this one for everything else, and with both variables set the two disagree.

`ColorLevel.ColorLevel` is `"none" | "basic" | "256" | "truecolor"`, per stream: `stdout.color` and `stderr.color` of the `TerminalEnv.TerminalEnv` service. `CliColor.enabled` (`Effect<boolean, never, Stdio>`) is the same decision for stdout as a plain boolean, and `CliColor.formatterLayer(overrides?)` builds core's formatter from it, for a program that does not use `env`. **An agent audience never receives an escape of any kind** — no colour, no hyperlink — whatever the colour level says, and even from an explicit `Render.ansi`.

A test fixes the environment with `Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ FORCE_COLOR: "0" }))` or fixes the answer outright with `TerminalEnv.layerTest({ stdout: { color: "none" } })`; never mutate `process.env`.

## Theme vocabulary: `Token`, `Status`, `Glyphs`, `CliTheme`

- **`Token`** — a `TokenName` (`success`, `failure`, `warning`, `info`, `error`, `muted`, `accent`, `emphasis`) or a custom `Style` built with `Token.hex`, `Token.named` or `Token.style`. Applying a token at colour `none` is the identity. `NamedColor` spells bright variants as chalk and Ink do (`redBright`, `blackBright`, `gray` as an alias).
- **`Status`** — an open vocabulary: `Status.core` (`success`, `failure`, `warning`, `info`, `skip`, `pending`) and `Status.extend({ name: { glyph, ascii, token, rank } })`. Names are typed, so a misspelt status is a compile error. `worst(names)` takes a non-empty list; `worstOption(names)` takes any list and returns an `Option`.
- **`Glyphs`** — `Glyphs.unicode` and `Glyphs.ascii` (status glyphs, bullet, arrow, the `checked` and `unchecked` marks, ellipsis, spinner frames, tree segments, path separators). ASCII is chosen under `TERM=dumb` or by `theme: { glyphs: "ascii" }`.
- **`CliTheme`** — the service: `paint(token, text)`, `style`, `sgr`, `glyphs`, `color`, `status(vocab, name, text?)` for stdout, and `forStream("stderr")` for a `StreamTheme` painted with **stderr's** colour. Anything written to stderr is painted through `forStream("stderr")`. `CliTheme.layer(options?)` needs `TerminalEnv`; `CliTheme.layerTest({ color?, stderrColor?, glyphs? })` needs nothing.

## Messages: `CliMessage`

`CliMessage.success`, `info`, `warning`, `failure` and `status(vocab, name, text, { stream? })` each write **one themed line through `Console`, never the logger**, so no log level silences them. `success` and `info` go to stdout; `warning` and `failure` to stderr; `status` defaults to stderr for a rank at or above `warning`'s. Only the glyph is painted; an agent gets the glyph and plain text. They require `CliTheme | Audience.Audience`.

A status line that belongs on the **log channel** (filtered by the level, routed to stderr) is `CliLog.status(vocab, name, text, { level?, indent? })`: the logger sanitises every line a program logs, which would strip a glyph painted by hand, so the kit paints the glyph itself and keeps it, still sanitising `text`. The level follows the status's rank (`Error` from `failure`'s, `Warn` from `warning`'s, else `Info`); `indent` (spaces, or a sanitised string) goes before the glyph, for a line inside an indented report block. To paint lines of your own for an audience, apply the kit's rule with `CliTheme.forAudience(theme.forStream(stream), audience.kind)` (an agent gets the colourless theme) rather than re-implementing it.

Pick the channel by what the line is:

| Line | Write it with |
| --- | --- |
| the program's product (data, a `--format json` document, a rendered result) | `Console.log`, or `Doc.print` |
| a one-line outcome a person reads ("created 3 files") | `CliMessage` |
| a diagnostic an operator opts into (`--log-level`, `TOOL_LOG_LEVEL`) | `Effect.log*` through `CliLog` |
| a failure | fail; the report is `main`'s |

## Documents: `Doc`, `Render`, `Doc.print`

`Doc` is a document IR of plain frozen nodes, discriminated by `_tag`, built by constructors and rendered by pure functions. Build a report once; every audience gets the right bytes.

- **Inlines:** `Doc.text(value, token?)`, `code`, `link(target, label?, { suffix? })`, `status(vocab, name)`, `strong`, `em`, `file(path)`, `path(...segments)`.
- **Blocks:** `heading(level, content)`, `paragraph(...content)`, `line`, `lines`, `list(items, options?)`, `table(columns, rows, options?)`, `tree(root)`, `collapsible(title, body, { open? })`, `callout(kind, body)`, `codeBlock(text, lang?)`, `verbatim`, `diff(expected, received)`, `diffText(unified, { truncate? })`, `section(title, children)`, `counts({ counters, layout, ... })`, `countsTable(rows, options?)` (with `Doc.counter(vocab, name, { key, label, n })` for each cell; `label` may be `{ one, other }`: `one` for a count of exactly 1, `other` otherwise; a standalone count reads by its own `n`, and the share headline by the total, so `1/3 repos`), and `annotation(properties, message)`, which only the GitHub log renderer writes.

```ts
import { CliTheme, Doc, Render, Status } from "@effected/cli-kit"
import { Audience, TerminalEnv } from "@effected/env"
import type { CliLinks } from "@effected/cli-kit"
import type { Effect } from "effect"

const report = [
  Doc.heading(2, "Summary"),
  Doc.table(
    [{ header: "file" }, { header: "status", align: "right" }],
    [[Doc.file("/repo/package.json"), Doc.status(Status.core, "success")]],
  ),
]

// The effectful edge: picks the renderer from the audience and writes with Console.
export const print: Effect.Effect<void, never, CliTheme | TerminalEnv.TerminalEnv | Audience.Audience | CliLinks> = Doc.print(report)

// Pure, outside Effect: an agent's context is escape-free.
export const text: string = Render.plain(report, Render.contextOf({ audience: "agent" }))
```

**Top-level blocks are joined with no blank line between them**; only the children of a `section` are spaced (its title sits directly above the first child). To space a report's blocks, wrap them: `Doc.print([Doc.section(undefined, [a, b, c])])` (an `undefined` title is allowed). **`Doc.print` writes the document as one `Console.log`** (or `Console.error`), embedded newlines and all, so a captured stream holds one entry per document.

`Doc.print(doc, { stream?, format?, displayPath?, width?, invisible? })` builds the context with `Render.context(stream)` and picks the renderer: `format: "auto"` is `plain` for an agent, `githubLog` for a CI that `CurrentRuntimeEnv` says is GitHub Actions (`plain` for any other CI), and `ansi` for a human; an explicit format wins. `Doc.print` and each renderer take a document or one block, so `Render.plain(Doc.diffText(patch), ctx)` needs no array. The renderers are `Render.plain` (agents: no escapes, `>` as the path separator, a link as its label plus the target in parentheses), `Render.ansi` (people: the same layout painted and linked), `Render.markdown` (GFM for step summaries and files; text is escaped so it cannot become markdown) and `Render.githubLog` (a top-level collapsible as a `::group::` when no group is open around the output; `Render.context` reads the open-group depth `ActionLogger.group` and `ActionLogger.step` provide (a step's detail renders its collapsibles as plain lines), by the key `WorkflowCommand.GROUP_DEPTH_KEY`, into `RenderContext.groupDepth`, and above `0` the collapsible renders as plain text — title, then indented body — because the runner does not nest groups). There is **no JSON renderer**: a machine format is the program's own schema, encoded and written with `Console.log`.

`Render.context(stream, { width?, displayPath?, invisible? })` reads `CliTheme`, `TerminalEnv`, `Audience` and `CliLinks`; without a `displayPath` it takes the run's own (`env.displayPath`), so under `main` a `Doc.print` shows paths as the failure report does. A human writing to a terminal gets `TerminalEnv.width()`; a human whose stream is not a terminal (`tool | grep`, `tool > out.txt`), an agent or a CI gets an **unbounded** width, so nothing a reader needs is cut or wrapped for a terminal that is not there. To keep one line whole even at a narrow terminal (a `path:line:col` finding that a reader greps), build it with `Doc.line(content, { wrap: false })`: unlike `Doc.verbatim`, it still carries a `Doc.status` glyph and theme tokens. `Render.contextOf(options)` is the same context as a pure value, for a renderer outside Effect.

**Every string that enters a document is sanitised**, and so is every message, log line, failure report and shown path (`Fmt.sanitize` is that function). Escape sequences and control characters are removed, a tab becomes a space, and line breaks are kept as breaks. Everything a reader cannot see or that reorders what a reader sees is removed too: bidi embeddings, overrides and isolates, zero-width characters, soft hyphens, TAG characters and stray variation selectors. A lone surrogate becomes U+FFFD. What does work is kept: the joiners of an emoji sequence and of Persian or Indic spelling, an emoji selector, a bidi mark on a line with right-to-left letters, private-use glyphs such as a patched font's icons, and every space and indent. So text from a source you do not control needs no cleaning before it enters a document, a diff included.

**That treatment is a choice, and a diff makes a different one.** `Doc.diff` and `Doc.diffText` *reveal*: each such character is written as an ASCII marker, `<U+202E>`, so two lines that differ by a hidden character are not drawn alike. `ansi` paints a marker bold in the `warning` colour; plain, markdown and the GitHub log write it alone, and no cut or wrap falls inside one. Choose per node with `Doc.invisible("keep" | "reveal" | "remove", ...content)`, which goes wherever inline content goes, or with the `invisible` option of `Doc.diff`, `Doc.diffText`, `Doc.verbatim` and `Doc.codeBlock`; choose for a whole render with `invisible` on `Render.context`, `Render.contextOf` or `Doc.print`. The node wins. Use `"keep"` only for text your program wrote (a right-to-left string that relies on bidi isolates, which the default removes even as a balanced pair): it still removes escape sequences and control characters, and an unclosed override in kept text acts on the rest of its line. `Fmt.sanitize(text, { invisible })` takes the same three. A link target, a status glyph and an annotation always remove.

**Two more choices for a view that shows tampering.** `escapes: "reveal"` stops removing escape sequences whole and writes them as `<U+001B>[31m`, the ESC marked and the rest as text; the default removes them even in a diff, because a test runner's diff carries colour. `spaces: "reveal"` marks a no-break space, U+3000 and the other spaces that only look like a space; a diff that reveals does this by default, and prose keeps them. Both are options of `Fmt.sanitize`, the raw-text blocks, `Render.context`, `Render.contextOf` and `Doc.print`. **Never clean text before handing it to `Doc.diff` or `Doc.diffText`**: cleaning removes what the diff would have shown.

**A carriage return is a line end only before a line feed.** Any other one becomes a space, or `<U+000D>` where revealed, so `safe text\rEVIL` cannot draw `EVIL` over the start of a line, and a raw-text block draws exactly the lines its text has: count them by splitting on `/\r?\n/`, and `cap` holds. A diff makes one exception: `Doc.diff` and `Doc.diffText` drop one carriage return at the very end of their text, as what is left of a CR LF line end when the caller took the last line feed off, and mark every other. To take a patch's final line break off, remove the `\n` alone; to show part of a patch, `split("\n")` and join with `"\n"`. Splitting at `/\r?\n/` and joining with `"\n"` turns a line's own trailing carriage return (`x\r\r\n`) into a CR LF line end, and its `<U+000D>` marker is gone. Each odd line separator (vertical tab, form feed, U+0085, U+2028, U+2029) becomes one space, so collapse runs before the text enters a document, not after. For the path of something another party names, `CliPath.shown(base, path, { strict: true })` also removes private-use glyphs and turns space look-alikes into ordinary spaces. `UntrustedText.line` from `@effected/kit` is the stronger form for one line handed to an agent or a JSON consumer outside a document: it also removes private-use code points, folds line breaks and caps the length. Sanitise before you neutralize, never after: removing an escape sequence can join two colons. Under GitHub Actions every format also **neutralizes workflow commands**, putting a braille pattern blank (U+2800, one blank cell) before a line the runner would read as `::command` and inside a `##[command`, whoever the audience is. `Fmt` carries the other pure helpers: `width`, grapheme-safe `truncate`, `pad` (to a column width, escapes counting none), `stripAnsi`, `isEscapeOnly`, `ranges` (`[1, 2, 3, 5]` is `"1-3,5"`), `duration` (compact, `1m 3s`), `durationWords` (prose for a sentence, `2 hours 30 minutes`; never hand-build one from `Duration.toMinutes` and a plural branch), `percent`, `plural`, and two that never throw: `describe` (any value as text, an error as its message) and `causeMessage` (every distinct message along a `cause` chain joined by a colon and a space, or `undefined`). Neither sanitises: pass interpolated data through `Fmt.sanitize`.

`CliLinks` decides where a `Doc.file` link opens: `vscode://file/...` under the VS Code terminal or a project with `.vscode/`, `file://...`, or nothing. An OSC 8 hyperlink is written only when the terminal supports it **and** the audience is not an agent.

A report usually names a file relative to a directory. Give the link target that directory as `base` and never join the two yourself: `Doc.link({ file: "okf/index.md", base: root, line: 3 }, "okf/index.md:3")` links `<root>/okf/index.md`, with one separator even when `root` is `/`. The pair is confined. A `file` that is absolute elsewhere or climbs out of `base` with `..` gets no link, and its label is written alone, so a path from data you do not control cannot link outside the directory.

That check is made by the `target` of a `CliLinks` layer and nowhere else. A `CliLinksShape` you write yourself, passed as `links` to `Render.contextOf`, is handed `{ file, base }` exactly as the document holds it: not joined, not confined. Take the file from `CliLinks.fileOf(target)`, an `Option` that is `None` when the file leaves its base, and return no URL then. A mapper that writes `target.file` into a URL as it stands links outside the directory.

`CliPath` is the same arithmetic as plain synchronous functions, for a mapper with no `Path` service. None reads the working directory and none throws:

| Call | Answer |
| --- | --- |
| `CliPath.shown(cwd, path)` | the path as a person reads it: relative with `/` when under `cwd`, `.` for `cwd` itself, as given outside it. Escape sequences, control characters and line breaks are removed, so it is display text only |
| `CliPath.relative(base, path, { climb? })` | `Option<string>`: the `/`-joined relative path as data, for a JSON field or an annotation's `file`. `climb: 0` is `Some` only at or under `base`. **With no `climb` it climbs without limit** (`../etc/hosts`), where `shown` defaults to `climb: 0` and prints the path as given: pass both the same `climb` when the two must agree. `None` across drives or between an absolute and a relative path |
| `CliPath.resolve(base, path)` | `path` when absolute, else `path` under `base`, normalized. It does not confine |

Each takes `{ separator: path.sep }` when you hold a `Path`. Without it the paths decide: a drive path or a `\\server` path makes the reading Windows, where both separators separate and a drive letter's case is ignored. Otherwise a backslash is a character of a POSIX name.

## The failure report

Under `CliRuntime.main`, an unhandled failure is drawn by `CliFailure.toDoc(cause, options)` and rendered for the run's audience on stderr, still through the logger. An error class can draw itself by implementing the `CliDoc` protocol (`[CliDoc]: () => Document`); otherwise a schema error becomes a tree of rejected values, `Cancelled` and `NotInteractive` print their fixed line, and a defect prints its message plus a collapsible stack of the program's own frames. A defect's message keeps its line breaks, with each line after the first indented by two spaces, so a value it quotes cannot pass for a line of the report. A typed failure's lines print as written: clean a value its message quotes to one line where you build it, with `UntrustedText.line` from `@effected/kit`.

To customise it, pass `render(error, details)` to `main`. `details` is `{ cause, isDefect, isCancelled, isNotInteractive, defaultLines, lines, exitCode }` (`exitCode` is the code the run will exit with; there is no tag field, so read `_tag` off `error`; see `exit-codes.md`): return `defaultLines` for the default report, `lines({ status: false })` for the default without its leading status glyph (to add a program-name prefix), or your own lines. `isDefect` is `!Cause.hasFails(cause)`; never infer "typed" from an `Error` with a string `_tag`, which a defect can carry too. A cancelled prompt (`Cancelled`) and a prompt in a run that cannot show one (`NotInteractive`) are not bugs, yet a fallback prompt raises them as defects, so a `render` that gives defects a "please report this" footer tests `details.isCancelled` and `details.isNotInteractive` first and returns `details.defaultLines` for either; both flags hold whichever channel the error arrived through, and `isDefect` and the exit code are unchanged. `CliRuntime.defaultRender(error, details)` hands a failure you do not own back to the kit. A `render`'s own lines are text the kit did not build: it sanitises the data it interpolates.

## Diagnostics: `CliLog`

`CliLog.layer(options?)` **owns the whole logger set**: it installs the plain `CliLogger` for ordinary lines plus a diagnostics sink on stderr, and replaces whatever was installed without reading it. Use it instead of `CliLogger.layer`, never on top of it, and never install your own `Logger.layer([...])` beside it: that silently replaces the set, and the diagnostics go quiet with no error. Under `CliRuntime.main`, pass the options as `env.log`.

- **Level:** `CliLog.Level` is a reference defaulting to `None`, filtered on its own threshold. `level` beats `envVar` (e.g. `"TOOL_LOG_LEVEL"`, read through `Config`); core's `--log-level` beats both while set. An invalid value warns once and never fails the run.
- **Format:** `"auto"` (the default) decides **by audience alone**: NDJSON for an agent or a CI, a pretty line for a human. Stderr's terminal state never decides the format. `"json"` and `"pretty"` fix it. The requirements follow the format: `json` needs nothing, `pretty` needs `TerminalEnv.TerminalEnv`, `auto` needs `Audience.Audience | TerminalEnv.TerminalEnv`.
- **NDJSON:** each line is core's `Logger.formatJson`. Stderr is not pure NDJSON while diagnostics are on, so a parser reads the lines that start with `{`.
- **`component(name)`** annotates a line: `Effect.logInfo("wrote").pipe(CliLog.component("init"))`.
- **`file: { envVar } | { path }`** adds an async NDJSON file sink; the layer then requires `FileSystem | Path`. It reports its first write error once and then drops lines, and waits at most two seconds for its drain on exit.
- **`plainLogger: false`** is the diagnostics-only mode for a library host (an MCP server, a test reporter).
- **`extraLoggers`** keeps loggers you own, such as telemetry, inside the set.
