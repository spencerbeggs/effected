# @effected/github-commands

## 0.11.3

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | updated | 0.6.1 | 0.7.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

## 0.11.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | updated | 0.6.0 | 0.6.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.11.1

### Refactoring

- `CommandNeutralizer` takes its control-character table and JSON escape from `TerminalText` in `@effected/source`, with no change in behaviour [#1841][#1841]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | added | — | 0.6.0 |

[#1841][#1841]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1841]: https://github.com/spencerbeggs/effected/pull/1841

## 0.11.0

### Features

#### `CommandNeutralizer.quote`

- `CommandNeutralizer.quote(text)` shows an untrusted name exactly, on one line. The result is `JSON.stringify(text)`, with every character a reader cannot see spelled as `\uXXXX`: DEL and the C1 controls, the line and paragraph separators, format and other default-ignorable characters (bidi controls, zero-width characters), private-use and unassigned code points, the braille blank and every space other than U+0020. Every `##[` is respelled, so the line cannot become a workflow command, and `JSON.parse` returns the original text. A combining mark at the start of the text is escaped as well, so it cannot draw over the opening quote; later marks are kept. Budget at most 12 characters per input code point, plus the two quotes.

- Use `text` for prose and `quote` for a name a person must read exactly, such as a key from an untrusted document. GitHub still renders Markdown and links outside a code span, so in a summary or comment wrap it: `GitHubMarkdown.code(CommandNeutralizer.quote(name))`.

```ts
import { CommandNeutralizer } from "@effected/github-commands";

CommandNeutralizer.quote("i\u200bd"); // => "\"i\\u200bd\""
CommandNeutralizer.quote("x##[error]"); // => "\"x##\\u005berror]\""
```

- Closes #1644. [#1661][#1661]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1661]: https://github.com/spencerbeggs/effected/pull/1661

## 0.10.0

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.9.0

### Breaking Changes

- The three carrier libraries are renamed so the `@effected/cli`, `@effected/mcp` and `@effected/engine` names are free for the `effected` tool's own packages. Rename every import and dependency; there is no compatibility shim, and every subpath (`./ui`, `./testing`, `./guard`, `./node`) carries over unchanged.

| Old name | New name |
| :-- | :-- |
| `@effected/engine` | `@effected/kit` |
| `@effected/cli` | `@effected/cli-kit` |
| `@effected/mcp` | `@effected/mcp-kit` |

### Refactoring

- Dependents rename their imports and dependency declarations to the new package names. The `effected` catalog lists the renamed packages under their new names. [#1229][#1229]

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.8.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported. [#1168][#1168]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.7.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

## 0.6.2

### Features

- `WorkflowCommand.groupDepthKey` (`"@effected/github-commands/GroupDepth"`) is the shared key for the group-depth fiber-local, so the logger and renderers agree on nesting. Existing behaviour is unchanged. [#1091][#1091]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1091]: https://github.com/spencerbeggs/effected/pull/1091

## 0.6.1

### Documentation

- `WorkflowCommand.group` and `endGroup` state that the runner does not nest groups, and point to `ActionLogger.group` in `@effected/github-actions` for nesting-aware grouping. [#1066][#1066]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1066]: https://github.com/spencerbeggs/effected/pull/1066

## 0.6.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.5.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.4.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.3.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

- Effect 4.0.3 advance: the `effect` peer and catalog move from the exact `4.0.2` hold back to `^4.0.3`. No API change. [#1000][#1000]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.2.2

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.2.1

### Maintenance

- Republished to re-verify the package's npm trusted publishing setup. No code changes. [#986][#986]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#986]: https://github.com/spencerbeggs/effected/pull/986

## 0.2.0

### Breaking Changes

- Neutralized text now carries U+2800, which draws as one blank column, where it used to carry an invisible zero-width space. Output is one column wider per marker (one for a line that starts with `::`, plus one for each `##[` in it), and anything that compared against the old U+200B marker must expect U+2800. [#959][#959]

### Bug Fixes

#### Security: neutralized workflow commands were still executed by the runner

- `CommandNeutralizer` marked a neutralized line with a zero-width space (U+200B). The GitHub Actions runner matches `::` and `##[` with ICU culture-sensitive comparisons, which skip zero-width and other ignorable characters, so a line neutralized that way was still parsed as a workflow command. Text that was meant to be inert, such as an error message or a document body, could inject `::add-mask::`, `::error::` or `##[error]` in every earlier release. Treat any release that neutralizes with U+200B as affected, and upgrade.

- The marker is now U+2800 BRAILLE PATTERN BLANK. The runner does not trim it, ICU gives it a weight of its own so `::` and `##[` no longer match across it, and renderers that drop ignorable characters keep it.

- Detection now sees through the full set of code points ICU ignores: controls, format characters, combining marks, variation selectors and tag characters. A line such as `":​:add-mask::x"` is neutralized.

- Text that already carries a U+200B in front of a command is neutralized again, so output stored by an earlier release is made safe on its next pass.

- Neutralization stays idempotent, and a bare `##` heading is still left alone.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#959]: https://github.com/spencerbeggs/effected/pull/959

## 0.1.0

### Breaking Changes

- The kit now builds on and peers stable `effect` `^4.0.0`, in place of an exact release-candidate pin. Move `effect` and every `@effect/*` package to the same `4.x` version in one install: Effect releases them together at one version. A package from this release cannot share an install with an `effect` release candidate. The peer is a caret range, so later `4.x` releases of Effect satisfy the kit without a kit release.
- Kit exports are unchanged. A consumer moving to stable `effect` meets these changes in its own code:
  - `Array`, `Chunk`, `Effect` and `Record` `partition`, their `separate` helpers and `Option.partitionMap` return `[successes, failures]`. Where both sides share a type, the reversed destructuring still compiles, so search for every call.
  - `Schema.brand` takes one identifier and is type-only: the identifier is not stored on the AST and does not survive `SchemaRepresentation`. Compose distinct brands by applying `brand` more than once.
  - `TestSchema`'s round-trip assertion is `verifyRoundTrip`, with Effect forms `succeedEffect`, `failEffect` and `verifyRoundTripEffect`.
  - Effect marks some APIs `@stability unstable`: those may change in a minor Effect release. Untagged APIs follow semver.

### Features

- First release. `@effected/github-commands` is the GitHub Actions workflow-command grammar as pure functions: render a command with the runner's escaping, and neutralize text so the runner cannot read it as one. Strings in, strings out, with no service, no layer, no `effect` and no dependency at all.

- `WorkflowCommand` — `render(name, properties, message)` and the `debug`, `notice`, `warning`, `error`, `group`, `endGroup` and `addMask` helpers. Annotation properties use readable names (`startLine`, `startColumn`) and go out as the wire's (`line`, `col`). Message and property escaping follow the runner's protocol, with `%` escaped first so nothing is escaped twice. This is the module `@effected/github-actions` shipped; it moved here, and `@effected/github-actions` re-exports it.

- `CommandNeutralizer` — `lines(text)` and `text(text)` defang text you did not mean as a command, such as an error message or a file name. It models both runner parsers: `::` after leading whitespace, and the legacy parser's `##[` anywhere in a line. A bare `##` is left alone, so a markdown heading is unharmed. It splits lines at CR, LF and CRLF as the runner does, and it is idempotent. [#905][#905]

```ts
import { CommandNeutralizer, WorkflowCommand } from "@effected/github-commands";

WorkflowCommand.error("build failed", { file: "src/main.ts", startLine: 12 });
// "::error file=src/main.ts,line=12::build failed"

CommandNeutralizer.text("prefix ##[add-mask]secret\n::error::x");
// a zero-width space inside the ##[ and before the ::, so neither parser reads a command
```

### Documentation

- Every exported construct's TSDoc was reviewed against the current API. Summaries open with what the construct does, error channels and requirements are stated, examples use real imports and compile, and links resolve. Comments that described options, errors or defaults the code does not have were corrected. [#910][#910]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#905]: https://github.com/spencerbeggs/effected/pull/905

[#910]: https://github.com/spencerbeggs/effected/pull/910
