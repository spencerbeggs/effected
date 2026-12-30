---
type: Module
title: "@effected/github-commands"
description: "The GitHub Actions workflow-command grammar as pure functions: render a command, neutralize text so the runner cannot read it as one, and quote a name so every character of it is visible."
status: draft
x-okfit-kind: package
resource: ../../packages/github-commands
tags: [github, security, bundle]
generated:
  by: okfit/claude-code
  at: 2026-12-30T19:24:06Z
x-okfit-integrity:
  generated:
    body: a488b5528844f5a8
---

# @effected/github-commands

`@effected/github-commands` is the GitHub Actions **workflow-command grammar**
as pure functions. Strings in, strings out: no service, no layer, no `R`, no
`node:` import, no `effect` import at all, `"sideEffects": false`. It does two
things that are the same protocol seen from its two ends.

## The two modules

The package has [the module shape](../conventions/module-shape.md): one file per
module, `export * as` lines in the index and a subpath per module.

| Module | Concept |
| --- | --- |
| `WorkflowCommand` | Render a command, `::name key=value::message`, with the runner's escaping: `render`, and `debug`, `notice`, `warning`, `error`, `group`, `endGroup` and `addMask`, plus the `AnnotationProperties` that map readable field names onto GitHub's abbreviated wire names. Moved here unchanged from `@effected/github-actions`, which re-exports it at its entrypoint. `GROUP_DEPTH_KEY` names the fiber-local that counts the groups open around a fiber (see the group-depth key below). |
| `CommandNeutralizer` | The opposite direction: make arbitrary text safe to write to a log. `CommandNeutralizer.lines(text)` splits at the runner's line breaks and returns each line neutralized, and `CommandNeutralizer.text(text)` joins them back. `CommandNeutralizer.quote(text)` is the form for a name read exactly (see below). `@effected/github-actions` re-exports the module at its entrypoint. |

## The two-parser rule

The runner reads a command by two parsers (`actions/runner`,
`src/Runner.Common/ActionCommand.cs`, `TryParseV2` then `TryParse`), and a line
is a command if either accepts it:

- **V2:** `TrimStart()` with .NET whitespace (which includes U+0085), then
  `StartsWith("::")`. The neutralizer puts a braille pattern blank (U+2800,
  which .NET does not count as whitespace) in front of such a line.
- **Legacy:** `IndexOf("##[")`, so `##[` is a command wherever it occurs in the
  line. The neutralizer puts a braille pattern blank before the `[` at every
  occurrence.

Both comparisons are culture-sensitive, and the runner runs on ICU (it installs
libicu; nothing sets invariant globalization), which skips controls, format
characters, most combining marks and other default-ignorables as if absent. So
`"\u200b::x"` and `":\u200b:x"` are commands, and a zero-width marker defends
nothing. The neutralizer matches with those characters skipped, and its marker is
one ICU weighs. It is also not a default-ignorable code point, which Ink 8 drops
from a frame. The skipped set was measured on .NET 8, every code point, and the
test oracle holds it as `ICU_IGNORED`.

A bare `##` with no `[` straight after it is not a command and is left alone, so
a markdown heading survives. Input is split at CR, LF and CRLF, as the runner
splits a stream. The result is **idempotent**: a neutralized line no longer
matches either rule, so applying it twice, as `Render.githubLog` and the facade
in `@effected/cli-kit` both do, adds nothing.

There is deliberately **no exported detector** (`isCommand`). A detector shipped
beside the neutralizer would be the implementation's own opinion of what a
command is, and a test that used it would pin the code's output as its own
oracle. The oracle lives in the test tree only, written independently from the
runner's source.

## Quoting a name

`CommandNeutralizer.text` keeps every character a reader cannot see where it
was, which is right for prose and wrong for a name: `id` and `i` + U+200B +
`d` are different keys that read alike, a right-to-left override can make one
key read as another, and an empty name or a trailing space shows as nothing.
`CommandNeutralizer.quote(text)` escapes instead of removing. Its result is
`JSON.stringify(text)`, quotes included, with every character JSON leaves raw
that a reader cannot see spelled `\uXXXX`: DEL and the C1 controls, U+2028
and U+2029, every format and other default-ignorable code point, private-use,
unassigned and noncharacter code points, the braille blank U+2800, and every
space other than U+0020. The `[` of every `##[` (with the ICU-skipped
characters between allowed, as in `text`) is spelled `\u005b`, and the result
starts with `"`, so no line holding it is a command. It is one line of visible
characters, and `JSON.parse` of it gives `text` back exactly, pinned over every
code point. A combining mark that is the first code point is escaped too, so
it cannot draw over the opening quote; a later mark stays raw and combines
with the character before it, so a decomposed `a` + U+0301 still reads like
`á`. The widest rendering is 12 characters per input code point (an escaped
code point above U+FFFF), `12n + 2` with the quotes. It is not idempotent:
quoting a quoted name quotes it again.

The ignored class, the class `quote` escapes and the classes of
`UntrustedText` in `@effected/kit` are three tables that answer different
questions and stay apart. The controls they share come from
[`TerminalText`](source.md#terminal-text) in `@effected/source`; the root `__test__/invisible-character-tables.test.ts`
scans every code point through the public functions and pins each difference
between them as a named class, so a character added to one table alone fails
with its number and the table it is missing from (#1658).

Outside a Markdown code span a renderer still reads `*`, `_` or `<` in the
result and GitHub still links a `@mention` or `#123`, so the recommended form
for an untrusted name in a summary is
`GitHubMarkdown.code(CommandNeutralizer.quote(name))` in
`@effected/github-actions`. Breaking that linking outside a code span was asked
for (#1644) and not shipped: an empty HTML comment breaks it in a paragraph, a heading
or a list item, but not in a table cell.

## The group-depth key

The runner has one log stream and one open group at a time: a second
`::group::` ends the first. Two kit surfaces write groups, `ActionLogger.group`
in `@effected/github-actions` and `Render.githubLog` in `@effected/cli-kit` (a
top-level collapsible), and neither package depends on the other, so the count
of open groups has to live somewhere both reach. That is this package, the one
they both already depend on, but this package imports no `effect` and so cannot
hold the `Context.Reference` itself. It holds the **key**:
`WorkflowCommand.GROUP_DEPTH_KEY`, `"@effected/github-commands/GroupDepth"`.
Effect looks a reference up by its string key, so each writer builds its own
`Context.Reference<number>(WorkflowCommand.GROUP_DEPTH_KEY, { defaultValue: () => 0 })`
and they share one slot. `ActionLogger.group` reads it, writes the command only
at `0`, and provides `depth + 1` around the body; `Render.context` reads it into
`RenderContext.groupDepth`, so a document printed inside a group renders its
collapsible as plain text. A consumer's own group wrapper joins the same way.
The key is pinned by test: changing it would silently split the count.

## Dependencies and IO

It does no IO and sits in a low layer of `lib/configs/layers.json`. No peer: nothing in it needs `effect`. Its one regular dependency is
[`@effected/source`](source.md), for the control class and the JSON escape
the kit's neutralizers share; `source` depends on nothing, so any package at
any package can still depend on this one. It takes no other `@effected/*` edge,
ever.

Consumers: `@effected/github-actions` (a regular dependency: `ActionLogger`
neutralizes the log text it writes, and the whole actions runtime emits commands
through `WorkflowCommand`) and `@effected/cli-kit` (a regular dependency: the renderers,
`CliMessage`, the failure report and the loggers neutralize under GitHub
Actions). See [why the grammar left `github-actions`](../decisions/github-commands-extracted-from-actions.md).

## What the consumers do with it

A kit path that writes text a consumer supplied sanitises it and, where
`CurrentRuntimeEnv` says the runner is GitHub Actions, neutralizes it. The
failure to do so is a command-injection vector: an error message carrying a
newline and `::add-mask::` or `##[stop-commands]` is read by the runner as a
command.
