# @effected/markdown

## 0.46.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Refactoring

- The lint handles a byte order mark and line endings with `ByteOrderMark` and `LineEnding` from `@effected/source`, with no change in behaviour [#1862][#1862]
- `FrontmatterSource` and the parser handle a byte order mark with `ByteOrderMark` from `@effected/source`, with no change in behaviour [#1862][#1862]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.28.1 | 0.28.2 |
| @effected/source | dependency | updated | 0.6.1 | 0.7.0 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |
| @effected/toml | dependency | updated | 0.26.1 | 0.26.2 |
| @effected/yaml | dependency | updated | 0.36.1 | 0.36.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1862]: https://github.com/effected-dev/effected/pull/1862

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.46.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.28.0 | 0.28.1 |
| @effected/source | dependency | updated | 0.6.0 | 0.6.1 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |
| @effected/toml | dependency | updated | 0.26.0 | 0.26.1 |
| @effected/yaml | dependency | updated | 0.36.0 | 0.36.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.46.0

### Breaking Changes

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.27.0 | 0.28.0 |
| @effected/source | dependency | updated | 0.5.1 | 0.6.0 |
| @effected/toml | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/yaml | dependency | updated | 0.35.0 | 0.36.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.45.0

### Breaking Changes

- Requires `@effected/yaml` 0.35.0 (`peerDependencies`: `^0.35.0`), a breaking release from 0.34.2. A consumer still on 0.34.2 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/yaml` to 0.35.0 in the same install as this release. [#1810][#1810]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/yaml | dependency | updated | 0.34.2 | 0.35.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1810]: https://github.com/spencerbeggs/effected/pull/1810

## 0.44.0

### Breaking Changes

- Requires `@effected/toml` 0.25.0 (`peerDependencies`: `^0.25.0`), a breaking release from 0.24.0. A consumer still on 0.24.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/toml` to 0.25.0 in the same install as this release. [#1787][#1787]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/toml | dependency | updated | 0.24.0 | 0.25.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1787]: https://github.com/spencerbeggs/effected/pull/1787

## 0.43.0

### Features

#### `MarkdownOutline`

- `MarkdownOutline.of(document)` describes a document's structure: the tree of sections, what each one's own content holds (a numbered list, a table, a code fence, a link, or nothing), and the source range of each.

```ts
const outline = MarkdownOutline.of(document);
outline.sections[0]?.children[0]?.content.orderedList;
outline.insertSection({ heading: "Trigger", depth: 2, at: { before: "steps" } }); // Result<MarkdownEdit, OutlineInsertionError>
```

- `outline.shape` is the outline without ranges and counts. Two shapes are equal under `Equal.equals` unless the structure changed, so a caller can skip work after a prose edit.
- `outline.insertSection` gives the edit for a missing section, at a place where no existing section changes its parent, or an `OutlineInsertionError` whose `reason` says why there is none.

#### `MarkdownDocument.plainText`

- The plain text of inline content, by the same rule as `DocumentHeading.text`.

#### `MarkdownProse`

- `MarkdownProse.of(document, { skip, names })` reads a document as plain-text paragraphs and English sentences, for style and readability checks. Each has its source range, and code, HTML and frontmatter are left out.

```ts
const prose = MarkdownProse.of(document, { skip: ["inlineCode"] });
for (const paragraph of prose.paragraphs) {
  const offset = paragraph.text.indexOf("utilize");
  if (offset !== -1) paragraph.sourceRange({ offset, length: 7 }); // where it sits in the source
}
```

- The range stays exact across links, emphasis, escapes, character references and block quote prefixes.
- `names` says which lower-case words may open a sentence: a list such as `["npm"]`, or a function.
- `paragraph.codeSpans` gives the places in the text that are code, so one view serves a rule that counts code and a rule that ignores it.
- `paragraph.words()` gives each word's place in the text, with a code span as one word.
- `paragraph.isVerbatim(span)` says whether a fix may replace a match: `false` when markup, an escape or a line ending lies inside it, or when a link depends on its text.

#### `MarkdownDocument.headingSlugs`

- The slugs are computed once for a document instead of on every read.

### Bug Fixes

- An unclosed code fence in a text that ends with a bare `\r` no longer gets an extra blank line in its value.
- A paragraph that follows a link definition and opens with a line of `=` now starts at that line. Its position used to start one character early, at the line ending before it. [#1750][#1750]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/yaml | dependency | updated | 0.34.1 | 0.34.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1750]: https://github.com/spencerbeggs/effected/pull/1750

## 0.42.0

### Features

- `FrontmatterDecodeError.diagnostics` lists where a frontmatter block failed to parse, as `SourceDiagnostic` values in one shape for yaml, toml and json. Reading a position no longer needs an import of the format package or an `instanceof` check on `cause`. Offsets are relative to the capture's `value`, so add the node's `valueStart` for the offset in the file [#1744][#1744]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1744]: https://github.com/spencerbeggs/effected/pull/1744

## 0.41.0

### Breaking Changes

#### `FrontmatterCodec` gains required `decodeResult` and `encodeResult`

- The frontmatter codecs now come in two forms. `decodeResult` and `encodeResult` are the synchronous primitives, returning a `Result`, for a caller with no Effect runtime. `decode` and `encode` are derived from them and add only a tracing span, so the two forms cannot disagree. The `FrontmatterCodec` interface gains both primitives as required members, so a codec written outside the kit stops compiling until it implements all four.

- **Migration:** a custom codec writes its logic once as `Result` functions and derives the `Effect` forms from them. `JsonFrontmatter`, `YamlFrontmatter` and `TomlFrontmatter` already do; a caller of those only gains the new members.

```ts
const decodeResult: FrontmatterCodec["decodeResult"] = (node) => /* a Result */;
const encodeResult: FrontmatterCodec["encodeResult"] = (data) => /* a Result */;

const codec: FrontmatterCodec = {
  decodeResult,
  encodeResult,
  decode: (node) => Effect.fromResult(decodeResult(node)),
  encode: (data) => Effect.fromResult(encodeResult(data)),
};
```

### Features

- `JsonFrontmatter`, `YamlFrontmatter` and `TomlFrontmatter` decode and encode through the engines' own `Result` forms, with no Effect runtime needed for `decodeResult` and `encodeResult`
- New spans `effected.markdown.<Codec>.decode` and `effected.markdown.<Codec>.encode` on each shipped codec's `Effect` forms; the `Result` forms carry none [#1727][#1727]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1727]: https://github.com/spencerbeggs/effected/pull/1727

## 0.40.0

### Breaking Changes

#### The frontmatter codecs moved off the root entry

- `import "@effected/markdown"` no longer loads `@effected/yaml`, `@effected/toml` or `@effected/jsonc`. Those are optional peers, but the root entry re-exported the codecs built on them, so importing the root failed with `ERR_MODULE_NOT_FOUND` wherever one of them was not installed. Each codec now ships from its own entry point, and the root entry reaches none of them:

| Codec | Entry point | Needs |
| :-- | :-- | :-- |
| `YamlFrontmatter` | `@effected/markdown/yaml` | `@effected/yaml` |
| `TomlFrontmatter` | `@effected/markdown/toml` | `@effected/toml` |
| `JsonFrontmatter` | `@effected/markdown/json` | `@effected/jsonc` |

- Everything else stays on the root, including `MarkdownFrontmatter`, the `FrontmatterCodec` interface and the frontmatter errors.

- **Migration:** import each codec from its entry point. The codec values are unchanged.

```ts
// Before
import { MarkdownFrontmatter, YamlFrontmatter } from "@effected/markdown";

// After
import { MarkdownFrontmatter } from "@effected/markdown";
import { YamlFrontmatter } from "@effected/markdown/yaml";
```

- A consumer that never decodes frontmatter can now leave all three format packages uninstalled. [#1716][#1716]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1716]: https://github.com/spencerbeggs/effected/pull/1716

## 0.39.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/yaml | dependency | updated | 0.34.0 | 0.34.1 |

## 0.39.0

### Bug Fixes

- The serializer writes character references where plain text did not survive a parse: a carriage return becomes `&#13;`, a newline that follows a space or ends a run of text becomes `&#10;`, and the leading or trailing space or tab that the parser strips (at the end of a block, in ATX heading content and in a table cell) becomes a reference. Text with these characters now stringifies to Markdown that parses back to the same tree.
- Only trees that did not round-trip before change bytes. Text without these characters serializes exactly as it did.
- Other whitespace the parser trims at the edges of a text node, such as a no-break space, `U+3000`, `U+FEFF`, a vertical tab or a form feed, still does not round-trip. [#1679][#1679]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1679]: https://github.com/spencerbeggs/effected/pull/1679

## 0.38.0

### Breaking Changes

- Requires `@effected/yaml` 0.34.0 (`peerDependencies`: `^0.34.0`), a breaking release from 0.33.0. A consumer still on 0.33.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/yaml` to 0.34.0 in the same install as this release. [#1591][#1591]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/yaml | dependency | updated | 0.33.0 | 0.34.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1591]: https://github.com/spencerbeggs/effected/pull/1591

## 0.37.0

### Breaking Changes

#### Span names carry the `effected.markdown` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.markdown.Module.operation`: `Markdown.parse` is now `effected.markdown.Markdown.parse`. The new names are unique across the kit, so a trace shows which package a span came from.

- **Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.markdown.`; nothing else in the name changed. [#1569][#1569]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/toml | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/yaml | dependency | updated | 0.32.0 | 0.33.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.36.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/toml | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/yaml | dependency | updated | 0.31.0 | 0.32.0 |

## 0.35.0

### Breaking Changes

- Requires `@effected/toml` 0.22.0 (`peerDependencies`: `^0.22.0`), a breaking release from 0.21.0. A consumer still on 0.21.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/toml` to 0.22.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/toml | dependency | updated | 0.21.0 | 0.22.0 |

## 0.34.0

### Breaking Changes

- Requires `@effected/toml` 0.21.0 (`peerDependencies`: `^0.21.0`), a breaking release from 0.20.0. A consumer still on 0.20.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/toml` to 0.21.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/toml | dependency | updated | 0.20.0 | 0.21.0 |

## 0.33.0

### Features

- `MarkdownParseOptions` and `MarkdownFormattingOptions` accept `bom: "keep" | "skip"`. The default, `"keep"`, treats a leading byte order mark as an ordinary character, as before. `"skip"` steps over one leading mark, so a file read from disk parses and formats like its markless twin, including frontmatter capture and headings on the first line.

- Offsets and positions stay relative to the source as passed, mark included, and no formatting edit covers the mark. A parsed `MarkdownDocument` records the result in its new `bom` field.

```ts
const result = MarkdownDocument.parseResult("﻿# Title\n", { bom: "skip" });
```

## 0.32.0

### Features

- `FrontmatterSource.split` takes an opt-in `{ bom: "skip" }` option for a source that may begin with a UTF-8 byte order mark. It steps over exactly one leading U+FEFF before reading the fence, records `bom: true` on the result when it did (`false` when the source had none), and keeps every offset (`valueStart`, `valueEnd`, `bodyOffset`) relative to the source as passed, so callers no longer strip the mark and shift offsets back by hand. `FrontmatterSource.join` re-emits the mark when `bom` is `true`, so the round trip stays byte-exact. The default (`bom: "keep"`) is unchanged: a leading mark is text and the fence reads as absent.

```ts
import { FrontmatterSource } from "@effected/markdown";

const split = FrontmatterSource.split("\uFEFF---\ntitle: hi\n---\n", { bom: "skip" });
split.bom; // true
split.frontmatter?.valueStart; // 5
```

- `MarkdownDocument.imageDescription(image)` returns an image's description: the inline content between its brackets, as phrasing nodes positioned in the document's source, or `Option.none()` for a node no parse produced (the lookup reads the node alone, so an image from another document's parse returns its own description). Images keep mdast's shape (no children, a string `alt`); the description is kept beside the tree and materialized on the first lookup, so parsing costs the same and accepts the same inputs. A nested image is a leaf of its holder's description, and the same lookup returns its own, so a chain of nested images reads one level at a time.

## 0.31.0

### Breaking Changes

- Requires `@effected/yaml` 0.31.0 (`peerDependencies`: `^0.31.0`), a breaking release from 0.30.0. A consumer still on 0.30.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/yaml` to 0.31.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/yaml | dependency | updated | 0.30.0 | 0.31.0 |

## 0.30.0

### Bug Fixes

- Tabs are accepted as whitespace around a link reference definition's destination and title and around an inline link's, as CommonMark allows. Documents that used them now parse to the link or definition rather than paragraph text.
- Link reference definitions directly above a table's header row are read as definitions rather than paragraph text.
- A literal-autolink email that follows a backslash escape or an entity has its position corrected to its source end.
- A GFM footnote definition's position now ends at its last child, or just past the `[^label]:` marker when it has none, instead of running on through the blank line that closed it.

### Performance

- Mapping email literals back to the source, splitting a paragraph's link reference definitions, and parsing a long paragraph of many inline nodes all run in linear time. Output is unchanged.

## 0.29.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/source | dependency | updated | 0.4.0 | 0.5.0 |
| @effected/toml | dependency | updated | 0.19.1 | 0.20.0 |
| @effected/yaml | dependency | updated | 0.29.0 | 0.30.0 |

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.28.0

### Breaking Changes

#### Frontmatter reports an unclosed fence

- `FrontmatterMissingReason` gains `"unclosed"`. A source that opens a frontmatter fence and never closes it now fails the frontmatter decoders with that reason instead of `"absent"`. The document still parses with the fence as ordinary content.

- To migrate:

- Add an `unclosed` arm to an exhaustive `switch` or `Match.exhaustive` over the reason. The compiler finds these

- Review comparisons such as `reason === "absent"`, which compile and change meaning. To keep the old result, handle both reasons

#### Parsed `Frontmatter` nodes carry `valueStart`

- A parsed `Frontmatter` node gains `valueStart`, so a deep-equality check against a hand-built `Frontmatter.make({...})` now differs. Compare the fields you care about instead.

### Features

#### `@effected/markdown/stringify`

- A new subpath for code that builds trees and emits Markdown but never parses, such as a Worker. It exports the node classes, `stringify`, `stringifyResult`, `MarkdownStringifyError` and `MarkdownDiagnostic`, and reaches neither the parser nor the HTML entity table. A stringify-only bundle measured about 22 KB minified against about 105 KB through `Markdown.stringifyResult`, with `effect` and `@effected/source` left external. The output bytes are the same, and both functions are on the root entry too.

```ts
import { Heading, Root, Text, stringifyResult } from "@effected/markdown/stringify";
import { Result } from "effect";

const tree = Root.make({ children: [Heading.make({ depth: 2, children: [Text.make({ value: "Usage" })] })] });
console.log(Result.getOrThrow(stringifyResult(tree)));
// ## Usage
```

#### Frontmatter fence state and offsets

- `FrontmatterSource.split` now reports `fence` (`absent`, `unclosed` or `closed`) and `fenceFormat`, and its block carries `valueStart` and `valueEnd`. `MarkdownDocument.frontmatterFence` answers the same state on a parsed document, so a linter no longer needs its own fence arithmetic.

#### Unresolved footnote references

- `MarkdownDocument.unresolvedFootnoteReferences` lists each `[^label]` marker that has no definition, with its `label`, `identifier` and `position`. A marker inside a code span never appears, and the node tree does not change.

#### `MarkdownVisitor.traverse`

- A synchronous walk driven by `enter` and `exit` callbacks. Return `MarkdownVisitor.SKIP` from `enter` to stay out of a node's children, or `MarkdownVisitor.EXIT` to stop. Each callback also gets the node's `path`, `depth` and `ancestors`. [#1250][#1250]

```ts
import { Markdown, MarkdownVisitor } from "@effected/markdown";
import { Result } from "effect";

const root = Result.getOrThrow(Markdown.parseResult("# A\n\n> # B\n\n## C\n"));
const depths: Array<number> = [];
MarkdownVisitor.traverse(root, ["heading", "blockquote"], {
  enter: (node) => {
    if (node.type === "blockquote") return MarkdownVisitor.SKIP; // headings quoted inside are not visited
    depths.push(node.depth);
    return undefined;
  },
});
console.log(depths);
// [ 1, 2 ]
```

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1250]: https://github.com/spencerbeggs/effected/pull/1250

## 0.27.0

### Features

- `MarkdownDocument.headingSlugs` (#1188) returns the GitHub-style anchor slug of every heading, parallel to the document's headings. Repeats are deduplicated the way `github-slugger` does it (`-1`, `-2`, …).
- `MarkdownDocument.slug` slugs a single heading text, undeduplicated. Parity is with `github-slugger`, not with GitHub itself. [#1239][#1239]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/source | dependency | updated | 0.3.0 | 0.4.0 |
| @effected/toml | dependency | updated | 0.19.0 | 0.19.1 |
| @effected/yaml | dependency | updated | 0.28.0 | 0.29.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1239]: https://github.com/spencerbeggs/effected/pull/1239

## 0.26.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/source | dependency | updated | 0.2.0 | 0.3.0 |
| @effected/toml | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/yaml | dependency | updated | 0.27.0 | 0.28.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.25.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported. [#1168][#1168]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/source | dependency | updated | 0.1.1 | 0.2.0 |
| @effected/toml | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/yaml | dependency | updated | 0.26.0 | 0.27.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.24.0

### Breaking Changes

- `MarkdownDocument.lineIndex` is typed as the structural `SourceIndex` interface from `@effected/source`. Annotate with `SourceIndex`, not `LineIndex`.

### Bug Fixes

- Positions come from `@effected/source`, fixing a character of `-1` at the `\n` of a `\r\n`. [#1151][#1151]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.20.1 | 0.21.0 |
| @effected/source | dependency | updated | 0.0.0 | 0.1.0 |
| @effected/toml | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/yaml | dependency | updated | 0.25.1 | 0.26.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

[#1151]: https://github.com/spencerbeggs/effected/pull/1151

## 0.23.0

### Features

#### Canonical stringify

- `Markdown.stringify` and `stringifyResult` take a new `MarkdownStringifyOptions` argument. By default a node's fidelity fields (`bulletChar`, `headingStyle`, `markerChar`, `fenceChar`, `delimiter`) still win, so a parsed `* a` list or setext heading is written back as it was. Pass `{ canonical: true }` to ignore them and emit the canonical form. Closes #1095.

- `MarkdownTransform.canonicalize(tree)` returns a copy of the tree with those fields cleared and never mutates the input. Either route gives the same output as the `Mdast.toMdast` / `Mdast.fromMdastResult` round trip it replaces. A tree nested too deeply on the canonical path fails with the serializer's usual nesting-depth guard rather than overflowing the stack. [#1098][#1098]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/yaml | dependency | updated | 0.25.0 | 0.25.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1098]: https://github.com/spencerbeggs/effected/pull/1098

## 0.22.0

### Breaking Changes

- `SchemaResolver.declarationOf(data)` now follows the lookups-return-`Option` rule.

- Default overload: `Result<Option<SchemaDeclaration>, SchemaDeclarationInvalidError>`, previously `Result<SchemaDeclaration | undefined, Invalid | Missing>`. A missing declaration is `Option.none()` and no longer an error.

- With `requireDeclaration: true`: `Result<SchemaDeclaration, Invalid | Missing>`, for callers that want absence to fail.

- Callers that tested for `undefined` must match on the `Option`; callers that handled the missing-declaration error on the default path should use `requireDeclaration: true`. [#1091][#1091]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/yaml | dependency | updated | 0.24.0 | 0.25.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1091]: https://github.com/spencerbeggs/effected/pull/1091

## 0.21.0

### Breaking Changes

#### Lookups return `Option`

- `MarkdownDocument.frontmatter` returns `Option<Frontmatter>`, `firstSection` and `sectionByHeading` return `Option<DocumentSection>`, and every `find` overload returns `Option`. They used to return the value or `undefined`.

- **Migration:** replace `undefined` checks with `Option.isSome`, `Option.match` or `Option.getOrUndefined`.

### Features

- `MarkdownVisitor.walk(root)` returns a synchronous `Iterable<MarkdownVisitorEvent>`. `visit` is now built from it and behaves as before. [#1066][#1066]

### Bug Fixes

- `Mdast.fromMdastResult` and `Mdast.fromMdast` now fail typed with `MdastDecodeError` on deeply nested foreign mdast instead of throwing. Any node nested more than 256 levels below the root is refused with a `SchemaIssue.InvalidValue` issue naming the depth, the same cap the parser and `Markdown.stringify` enforce. Because leaves count toward the cap, a parsed tree whose innermost text sits past it (for example 255 nested blockquotes) is refused here, as `Markdown.stringify` already refuses it. [#1038][#1038]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/toml | dependency | updated | 0.15.0 | 0.16.0 |
| @effected/yaml | dependency | updated | 0.23.0 | 0.24.0 |

### Thanks

Thanks to [@fuleinist](https://github.com/fuleinist) and [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1038]: https://github.com/spencerbeggs/effected/pull/1038

[#1066]: https://github.com/spencerbeggs/effected/pull/1066

## 0.20.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/toml | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/yaml | dependency | updated | 0.22.0 | 0.23.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.19.0

### Features

#### `MarkdownTransform`

- A new `MarkdownTransform` class holds pure, total tree-to-tree transforms over the node classes. None has an error channel, so each is a plain return value. Offset-splice editing stays with `MarkdownFormat` and `MarkdownEdit`.

- `MarkdownTransform.map(node, handlers)` rewrites a tree with at most one handler per node `type`. It visits post-order, children left to right, and that order is a contract a handler may rely on. Unchanged subtrees are shared by reference. A handler for a phrasing-only type (`link`, `emphasis`, `text` and the like) may return any `PhrasingContent`, for example turning a `link` into a `linkReference`. An `html` handler must return an `Html`, because `html` is also valid where only flow content is allowed. Every other handler returns a node of its own type.

- `MarkdownTransform.shiftHeadings(node, by, { min?, max? })` moves every heading by `by` levels. Depths clamp to 1–6 by default, or to the `min`/`max` you pass. A shifted heading deeper than 2 drops its setext style, since setext only expresses depths 1 and 2.

- `MarkdownTransform.sections(root, { depth, start?, end? })` finds sections over an in-memory `Root` and returns child-index spans: the heading, its index and the exclusive index where its section ends. It shares its boundary rule with `MarkdownDocument.sections`, so both agree on where a section stops.

- New exported types: `MarkdownPhrasingOnlyType`, `MarkdownTransformHandlers`, `MarkdownTransformResult`, `SectionSpan`, `SectionSpanOptions` and `ShiftHeadingsOptions`.

#### `Markdown.stringify` accepts a single block node

- `Markdown.stringify` and `Markdown.stringifyResult` now take `Root | FlowContent` instead of only `Root`. A lone block node stringifies exactly as a root holding that one child would, so a transformed section or paragraph can be rendered without wrapping it first.

#### `Mdast.toText`

- `Mdast.toText(node, options?)` returns the plain text of a node, matching `mdast-util-to-string`. Its options type is the new exported `MdastToTextOptions`. [#1031][#1031]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1031]: https://github.com/spencerbeggs/effected/pull/1031

## 0.18.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/toml | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/yaml | dependency | updated | 0.21.0 | 0.22.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.17.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/toml | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/yaml | dependency | updated | 0.20.0 | 0.21.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.16.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.15.2 | 0.16.0 |
| @effected/toml | dependency | updated | 0.11.2 | 0.12.0 |
| @effected/yaml | dependency | updated | 0.19.2 | 0.20.0 |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

- Effect 4.0.3 advance: the `effect` peer and catalog move from the exact `4.0.2` hold back to `^4.0.3`. No API change. [#1000][#1000]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.15.2

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.15.1 | 0.15.2 |
| @effected/toml | dependency | updated | 0.11.1 | 0.11.2 |
| @effected/yaml | dependency | updated | 0.19.1 | 0.19.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.15.1

### Bug Fixes

- `MarkdownParseError.message` now renders the diagnostic's position 1-based (`line + 1:character + 1`), so a CLI printing the message shows the line and column a person counts in their editor. The structured `MarkdownDiagnostic` `line`/`character` fields are unchanged and remain 0-based per LSP convention. [#944][#944]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.15.0 | 0.15.1 |
| @effected/yaml | dependency | updated | 0.19.0 | 0.19.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#944]: https://github.com/spencerbeggs/effected/pull/944

## 0.15.0

### Breaking Changes

- The kit now builds on and peers stable `effect` `^4.0.0`, in place of an exact release-candidate pin. Move `effect` and every `@effect/*` package to the same `4.x` version in one install: Effect releases them together at one version. A package from this release cannot share an install with an `effect` release candidate. The peer is a caret range, so later `4.x` releases of Effect satisfy the kit without a kit release.
- Kit exports are unchanged. A consumer moving to stable `effect` meets these changes in its own code:
  - `Array`, `Chunk`, `Effect` and `Record` `partition`, their `separate` helpers and `Option.partitionMap` return `[successes, failures]`. Where both sides share a type, the reversed destructuring still compiles, so search for every call.
  - `Schema.brand` takes one identifier and is type-only: the identifier is not stored on the AST and does not survive `SchemaRepresentation`. Compose distinct brands by applying `brand` more than once.
  - `TestSchema`'s round-trip assertion is `verifyRoundTrip`, with Effect forms `succeedEffect`, `failEffect` and `verifyRoundTripEffect`.
  - Effect marks some APIs `@stability unstable`: those may change in a minor Effect release. Untagged APIs follow semver.

### Documentation

- Every exported construct's TSDoc was reviewed against the current API. Summaries open with what the construct does, error channels and requirements are stated, examples use real imports and compile, and links resolve. Comments that described options, errors or defaults the code does not have were corrected. [#910][#910]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/toml | dependency | updated | 0.10.0 | 0.11.0 |
| @effected/yaml | dependency | updated | 0.18.0 | 0.19.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#910]: https://github.com/spencerbeggs/effected/pull/910

## 0.14.0

### Breaking Changes

- The kit now builds on and peers `effect` `4.0.0-rc.118`, pinned exactly. Consumers must move `effect` and every `@effect/*` package to `4.0.0-rc.118` in the same install. Effect removed the `effect/unstable/*` export paths in this release, so an `@effected` package built on rc.118 cannot share an install with `effect` rc.117.

- Moving the pin also closes a fresh-install failure on rc.117. `@effect/platform-node@4.0.0-rc.117` depends on `@effect/platform-node-shared` with a caret, so an install without a lockfile paired the rc.118 shared package with `effect` rc.117 and failed at startup with `ERR_MODULE_NOT_FOUND`.

- Consumers moving to this release: effect removed the `effect/unstable/*` export paths (imports become `effect/<module>`), moved `Arbitrary` to `effect`, split `effect/Encoding` into `effect/encoding/Base64`, `Base64Url` and `Hex`, and renamed the `Schema` range and string checks (`isLengthBetween` → `isBetweenLength`, `isStartsWith` → `isStartingWith`, and so on). Kit exports are otherwise unchanged; the kit's own imports moved onto the new paths. [#864][#864]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/toml | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/yaml | dependency | updated | 0.17.0 | 0.18.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#864]: https://github.com/spencerbeggs/effected/pull/864

## 0.13.0

### Features

#### Literal text escaping

- `Text` gains an optional `escapeStyle: "canonical" | "literal"` field. `Markdown.stringify` still escapes canonically by default — `~0.2.1` in a table cell emits as `\~0.2.1` — but a `Text` node carrying `escapeStyle: "literal"` opts out: the emitter writes `value` verbatim, dropping every escape aimed at inline syntax (`*`, `_`, `[`, `]`, `~`, `&`, `\`, the backtick, autolink-shaped text). That suits generated content such as a dependency table, where `~0.2.1`, `^1.0.0` and `@scope/pkg` should read as written instead of arriving backslash-escaped.

```ts
import { Markdown, Mdast } from "@effected/markdown";
import { Result } from "effect";

const cell = (value: string) => ({ type: "tableCell", children: [{ type: "text", value, escapeStyle: "literal" }] });
const tree = Mdast.fromMdastResult({
  type: "root",
  children: [{ type: "table", children: [{ type: "tableRow", children: [cell("Range"), cell("~0.2.1 | ^1.0.0")] }] }],
});
if (Result.isSuccess(tree)) {
  console.log(Result.getOrThrow(Markdown.stringifyResult(tree.success)));
  // | Range | ~0.2.1 \| ^1.0.0 |
  // | --- | --- |
}
```

- Escapes that protect the surrounding block still apply even in literal mode — a table cell's `|`, a newline in a cell or heading, a heading's closing `#` run, line-start block openers, and `{`/`<` in a tree carrying MDX nodes — since dropping those would corrupt the document rather than add formatting. A literal value that itself parses as markdown does not round-trip (`*a*` emits verbatim and re-parses as emphasis); keeping the value free of inline syntax is the caller's promise, not something the emitter checks.

- `Mdast.fromMdast` admits `escapeStyle` on a `text` node — the one fidelity field a plain mdast tree can carry in, since it is an instruction to the emitter rather than a record of source spelling — and `Mdast.toMdast` projects it back out when set. The opt-out is additive: a tree that never sets the field serializes byte-identically to the existing canonical form. [#811][#811]

### Bug Fixes

- `Markdown.stringify` no longer breaks a GFM table when a cell's inline code or HTML holds an escaped backslash before a pipe (`a\\|b`). The pipe is now escaped, so the cell stays whole and its value round-trips. Previously the extra column meant the whole table re-parsed as a paragraph. Output for every other table is unchanged. [#811][#811]

### Thanks

Thanks to [@fuleinist](https://github.com/fuleinist) for their contributions!

[#811]: https://github.com/spencerbeggs/effected/pull/811

## 0.12.1

### Documentation

- Corrected the `RowContent` API docs. `make` passes an already-constructed class instance through a nested class-typed field by reference, whether or not the field is wrapped in a `Schema.Union`. The category unions behind the `children` fields of `TableRow`, `Table` and `List` exist to mirror mdast's content-model vocabulary, not for construction speed as the docs previously claimed. [#821][#821]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#821]: https://github.com/spencerbeggs/effected/pull/821

## 0.12.0

### Features

- Upgrades core Effect to `rc-117` [#812][#812]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/toml | dependency | updated | 0.8.0 | 0.9.0 |
| @effected/yaml | dependency | updated | 0.16.0 | 0.17.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#812]: https://github.com/spencerbeggs/effected/pull/812

## 0.11.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.116`

- Every package's `effect` peer moves from `4.0.0-rc.115` to `4.0.0-rc.116`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. No `@effected` API changes shape on this advance; the kit itself needed one edit (`Stream.scan` now takes a lazy initial state, met once in `@effected/jsonl`'s `Journal.projection`). A consumer that upgrades meets the rc.116 renames on its own code:

- `SchemaTransformation.make` is `makeTransformation`, and `Transformation#compose` is the dual standalone `SchemaTransformation.composeTransformation`.

- `SchemaGetter.Getter` is a tagged union exposing only `pipe`: `new SchemaGetter.Getter`, `onSome` and `onNone` are gone in favour of `SchemaGetter.map` / `compose` / `run` and `transformEffect` / `transformOptionalEffect`.

- `Stream.scan` and `Stream.scanEffect` take `() => initial`; `Stream.partition` returns `[passes, fails]`; `Stream.mapBoth` takes `onElement` / `onError`.

- `Effect.orElseSucceed` passes the error to its fallback and `Effect.isEffect` narrows to `Effect<unknown, unknown, unknown>`.

- `ByteSize.Input` string literals are checked at compile time; parse external strings with `ByteSize.fromString`.

- Arbitrary shrinking changed, so property-test replay tokens recorded at rc.115 no longer reproduce.

### Documentation

#### The Claude Code and Copilot plugins teach the rc.116 surface

- The `effect-v4-schema` transformation reference composes transformations with `SchemaTransformation.composeTransformation` and describes the `Getter` surface rc.116 left behind; the source-lookup and testing skills report rc.116 as the kit's pin and the two-copy lockfile shape the bridge now produces (`rc.115` for the toolchain, `rc.116` for the kit); the session-start briefing reports rc.116.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.11.1 | 0.12.0 |
| @effected/toml | dependency | updated | 0.7.1 | 0.8.0 |
| @effected/yaml | dependency | updated | 0.15.2 | 0.16.0 |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | peerDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |

### Maintenance

#### The rc.115 `packageExtensions` bridge is retired

- The toolchain (`@savvy-web/tsdown-plugins`, `rolldown-pnpm-config`, `@vitest-agent/*`) has republished declaring `effect` and its `@effected/*` inputs as regular dependencies, so the workspace no longer needs the `packageExtensions` block that pinned them by hand. Its ten keys named versions no longer installed and the lockfile diff on removal was the checksum line alone. Nothing published changes; this is the workspace's own install shape. [#792][#792]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#792]: https://github.com/spencerbeggs/effected/pull/792

## 0.10.1

### Bug Fixes

- Fixes closure issues in all packages.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.11.0 | 0.11.1 |
| @effected/toml | dependency | updated | 0.7.0 | 0.7.1 |
| @effected/yaml | dependency | updated | 0.15.1 | 0.15.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.10.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.115`

- Every package's `effect` peer moves from `4.0.0-rc.112` to `4.0.0-rc.115`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. This advance is the first whose Effect changes are not source-compatible with the previous pin, so a consumer that upgrades meets the same renames the kit did:

- `SchemaTransformation.transformOrFail` and `SchemaGetter.transformOrFail` are `transformEffect`.

- The `Config` constructors are PascalCase (`Config.String`, `Config.Redacted`, `Config.Int`, `Config.Boolean`, …) and `Config.mapOrFail` is `Config.mapEffect`.

- `FileSystem.Size` and `FileSystem.SizeInput` are gone in favour of the `ByteSize` module: `File.Info.size` is a `ByteSize`, `File.seek` takes a `bigint`, `read`/`write` return a `number`.

- The fast-check bridge (`effect/testing/FastCheck`, `Schema.toArbitrary`, the `fastCheck` property-test option) is removed in favour of `effect/unstable/arbitrary/Arbitrary`; `it.effect.prop` takes `arbitrary: { runs, size, seed, … }`.

#### `@effected/schemastore` documents are open unless told otherwise

- `Schema.ToJsonSchemaOptions.additionalProperties` became `onExcessProperty: "ignore" | "error"` upstream, and its default now mirrors the decoder's: generated object schemas carry `additionalProperties: true` unless `jsonSchema: { onExcessProperty: "error" }` is passed. `StoreDocument.fromSchema` passes the option through unchanged, so a document that was closed by default at rc.112 is open by default now. Pass `onExcessProperty: "error"` to keep a closed document; a generator that silently disagreed with the decoder it is paired with would be the worse default.

#### `@effected/memfs` seeks before the start of a file fail

- `File.seek` gained a `PlatformError` channel upstream, and memfs now matches Node: a seek whose resulting position would be negative fails with `BadArgument` ("Cannot seek before the start of the file") and leaves the cursor unchanged, where it previously stored the negative position and failed on the next read. No memfs-declared type changes; the `File`/`File.Info` shape changes are Effect's own, reaching consumers through the peer.

### Documentation

#### A `Schema.Class` root is annotated on the `Struct` it wraps

- [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084), which the rc.112 notes carried as an open limitation, was closed upstream as by design: annotations passed as `Schema.Class`'s second argument sit on the class node, while the `$defs` entry is generated from the encoded fields `Struct`. Annotate that `Struct` — `Schema.Class<X>("X")(Schema.Struct({ … }).annotate({ title, description, "x-taplo": … }))` — and every key reaches the document. `@effected/schemastore`'s design doc and context files now state the rule instead of the limitation.

#### The Claude Code and Copilot plugins teach the rc.115 surface

- The `effect-v4-schema`, `effect-v4-testing` and `effect-v4-module-index` skills describe the native `Arbitrary` module in place of the fast-check bridge, including the migration traps met on this advance: the `size` clamp (default 10) that silently shrinks a property's string and array domains, the `-0` the generator's near-zero bias emits for an unbounded `Schema.Int` or any `Schema.Number`, which JSON and YAML cannot round-trip, and the absence of `oneof`/`constantFrom`/`array` combinators. `ByteSize` has a module-index row, the `Config` and CLI constructors are shown in their PascalCase spellings, and the session-start briefing reports rc.115 as the kit's pin. [#686][#686]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.10.0 | 0.11.0 |
| @effected/toml | dependency | updated | 0.6.0 | 0.7.0 |
| @effected/yaml | dependency | updated | 0.14.0 | 0.15.0 |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| @effect/tsgo | devDependency | updated | 0.41.0 | 0.45.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | peerDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#686]: https://github.com/spencerbeggs/effected/pull/686

## 0.9.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.9.0 | 0.10.0 |

## 0.9.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/yaml | dependency | updated | 0.13.0 | 0.14.0 |

## 0.9.0

### Breaking Changes

#### `@effected/schemastore` no longer ships `AnnotationCarriers`

- `AnnotationCarriers` and `CarrierDepthExceededError` are removed, and the module is deleted.

- Effect `4.0.0-rc.112` ("Make JSON Schema dialect conversions preserve custom keywords") changed the Draft-07 lowering to carry unknown and custom keywords through as opaque values, in place — including across the tuple coordinate moves (`prefixItems[i]` to `items[i]`, and a trailing `items` to `additionalItems`). The post-lowering re-graft those symbols performed is therefore redundant, and **emitted documents are unchanged**.

- If you imported either symbol, delete the call: annotate a schema node and the key now reaches the document on its own.

#### `StoreDocument` and `SchemaPipeline` error channels are wider

- `StoreDocument.fromSchema`, `StoreDocument.fromSchemaResult`, and `SchemaPipeline.run` / `check` / `runOne` / `checkOne` can now fail with `UndeclaredAnnotationKeyError`. Callers matching exhaustively on the error channel need one new branch.

### Features

#### `@effected/schemastore` refuses undeclared annotation keys instead of dropping them

- `StoreDocument.fromSchema` now fails with the new `@public` `UndeclaredAnnotationKeyError` — carrying the document's `$id` and every offending key — when a caller-supplied `includeAnnotationKey` admits a key outside the declared keyword families (the vscode set, `x-taplo`, `x-tombi-*`, `x-intellij-*`, `x-ai-*`).

- Previously such keys were admitted into the Draft 2020-12 document and silently discarded by the Draft-07 lowering, so the package's compatibility guarantee was really a side effect of a dependency's behavior. Since rc.112 no longer discards them, that guarantee is now enforced by the package itself — and enforced loudly, because a caller who asks for a key and silently does not get it has no way to notice.

- Declared families are still admitted unconditionally, regardless of the caller's predicate.

```ts
// Fails: UndeclaredAnnotationKeyError, keys: ["x-custom"]
yield* StoreDocument.fromSchema(schema, {
  $id: "https://example.com/schemas/tool.json",
  jsonSchema: { includeAnnotationKey: (key) => key === "x-custom" },
});
```

#### The whole kit tracks Effect `4.0.0-rc.112`

- Every package's `effect` peer moves to the new pin. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it.

### Bug Fixes

- `@effected/schemastore`: the `#/definitions` to `#/$defs` `$ref` rewrite no longer descends into declared-family annotation values. A `$ref`-shaped string inside an `x-taplo` or `x-ai-*` payload is opaque advice addressed to a language server, and was being rewritten in transit.
- A known limitation, still open upstream as [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084): a `Schema.Class`'s class-level annotations — `title` and `description` as well as the declared families — never reach the emitted document, because core generates the definition from the class's encoded AST. A hoisted `Schema.Struct` keeps its annotations. Annotate a `Schema.Struct` root instead.

### Documentation

#### The Claude Code and Copilot plugins are Effect v4 only

- The v3-to-v4 migration material is retired: the `effect-migrator` agent and the `effect-v4-construct-map` skill are removed, along with the migration framing that ran through the remaining skills. The facts underneath it are kept, restated as statements of what v4 is rather than what changed.

- The SessionStart briefing now states plainly that an agent's recall of Effect is out of date by construction, and routes it to the specialist agents or the skills rather than to a guess. It also reports whether the repo vendors Effect source at `.repos/effect` and whether that pin matches the kit's — a stale vendored tree is worse than none, because it answers confidently and wrongly.

- Several skill claims were re-measured against rc.112 and corrected, including one whose stated mitigation pointed at the wrong signal: for a zero-collection vitest run it is the `Tests: 0/0 passed` line that lies, while the exit code is honest. [#623][#623]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.8.1 | 0.9.0 |
| @effected/toml | dependency | updated | 0.5.0 | 0.6.0 |
| @effected/yaml | dependency | updated | 0.12.0 | 0.13.0 |
| @effect/tsgo | devDependency | updated | 0.36.5 | 0.41.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | peerDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#623]: https://github.com/spencerbeggs/effected/pull/623

## 0.8.1

### Bug Fixes

- `Markdown.stringify` emits a plain newline for a soft line break that sits at the boundary of a text node, next to inline code, emphasis, strong or a link, instead of `&#10;`. The entity is kept only where a bare newline would end the paragraph: beside another newline, or at a fresh line start. `parse ∘ stringify` now round-trips wrapped prose beside code spans byte-for-byte. [#614][#614]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#614]: https://github.com/spencerbeggs/effected/pull/614

## 0.8.0

### Features

#### Minimal inline escaping in `Markdown.stringify`

- Inline text now escapes `_`, `&`, `>` and a heading's `#` only where CommonMark would actually treat them as markup, so `parse ∘ stringify` is the identity on ordinary prose. Consumers asserting on stringified bytes that contained these escapes need to update their expectations.

- `_` stays raw between two Unicode alphanumerics (`DEFAULT_PIPELINE_OPTIONS`, `snake_case`); at a word edge or beside punctuation it still escapes

- `&` stays raw unless the text that follows is entity-shaped (`Getters & Setters`, `Q&A`, `AT&T;` are raw; a literal `&amp;` or `&#123;` still escapes)

- `>` escapes only at a line start, where it would open a blockquote (`a > b` and `<T>` no longer pay a `\>`)

- `#` inside a heading escapes only when it heads a closing-sequence run (`Issue #12` and the VitePress anchor form `Setters {#setters}` are raw; `Trailing #` still escapes)

- A setext heading whose text starts with a line-start construct (`-`, `+`, `#`, `=`, `1.`) now receives the line-start escape it always needed

### Tests

- New `parse ∘ stringify` identity suite pinning every rule above, including the string identities `# A_B\n` and `Getters & Setters\n` [#583][#583]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#583]: https://github.com/spencerbeggs/effected/pull/583

## 0.7.0

### Features

#### MDX node vocabulary

- Adds a construct-and-serialize-only MDX node set — eight new node classes shaped exactly to the `mdast-util-mdx-jsx`, `mdast-util-mdx-expression` and `mdast-util-mdxjs-esm` contracts: `MdxJsxFlowElement`, `MdxJsxTextElement`, `MdxJsxAttribute`, `MdxJsxExpressionAttribute`, `MdxJsxAttributeValueExpression`, `MdxFlowExpression`, `MdxTextExpression` and `MdxjsEsm`. The parser still reads no MDX syntax — these exist so a hand-built or programmatically constructed tree can carry MDX content and round-trip through `Markdown.stringify`:

```ts
import { Markdown, MdxJsxFlowElement, MdxJsxAttribute } from "@effected/markdown";

const tree = MdxJsxFlowElement.make({
	name: "Alert",
	attributes: [MdxJsxAttribute.make({ name: "level", value: "warning" })],
	children: [],
});
```

- Serialization matches the mdast-util-mdx oracles byte for byte, and escaping is keyed on MDX-node presence rather than an option: a tree with no MDX nodes still serializes byte-identical to the documented canonical form.

#### Phrasing-only parsing

- `Markdown.parsePhrasingResult` (sync `Result`) and `Markdown.parsePhrasing` (`Effect`) parse a text fragment as a single paragraph's inline content — useful when a caller only has a prose fragment, not a whole document:

```ts
import { Markdown } from "@effected/markdown";
import { Result } from "effect";

const ok = Markdown.parsePhrasingResult("see [the docs](./docs.md)");
if (Result.isSuccess(ok)) {
	console.log(ok.success.map((node) => node.type)); // => ["text", "link"]
}
```

#### String-level frontmatter split and join

- `FrontmatterSource.split` and `FrontmatterSource.join` handle a document's frontmatter fence at the raw-string level, without parsing the body at all — for callers who need byte-exact boundaries (e.g. a content hash over the body) or whose body isn't CommonMark: [#517][#517]

```ts
import { FrontmatterSource } from "@effected/markdown";

const split = FrontmatterSource.split("---\ntitle: hi\n---\n\n# Body\n");
console.log(split.frontmatter?.format); // => "yaml"
console.log(split.body); // => "\n# Body\n"
```

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.7.0 | 0.8.0 |
| @effected/yaml | dependency | updated | 0.11.0 | 0.12.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#517]: https://github.com/spencerbeggs/effected/pull/517

## 0.6.3

### Documentation

- `Markdown.stringify` and `Markdown.stringifyResult` now state that the canonical form is a **stability commitment**: there are no options to configure, the output is pinned by byte-level tests, the engine is cross-checked against commonmark.js over the full CommonMark 0.31.2 corpus, and changing any canonical choice is a breaking change rather than a patch.

  A test may therefore assert on these bytes, and a pipeline needing stable rendered markdown should serialize through here rather than through a third-party stringifier whose defaults are free to move between releases.

  Two cases the table calls out explicitly, because both surprise a consumer asserting bytes. **Representability wins over the table**: an indented code block directly after a list would be absorbed as list content, so a `Code` node with neither `lang` nor `fenceChar` emits fenced in that position and indented everywhere else. And **fidelity fields must be set on the decoded tree** — `Mdast.fromMdast` admits spec mdast and strips everything else, so a `fenceChar` placed on a plain mdast tree before admission is silently dropped.

  The canonical choices a byte-level assertion depends on — heading style, thematic break, bullet and ordered-list markers, emphasis, code-block style and fence growth, block separation, trailing newline — are published as a table on `Markdown.stringifyResult` and in the README, so a consumer need not read the test suite to know what they are asserting against. A node carrying a fidelity field still overrides the matching row.

### Tests

- Added a "documented canonical form" suite asserting every row of the published table, so the promise and the implementation cannot drift
- Pinned the representability escape in both directions: indented alone and after a paragraph, fenced after a list, and the emitted text reparsing as a list plus a separate code node [#487][#487]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#487]: https://github.com/spencerbeggs/effected/pull/487

## 0.6.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/yaml | dependency | updated | 0.10.0 | 0.11.0 |

## 0.6.1

### Performance

- Reduced the work `MarkdownDocument.sections` performs when computing section boundaries by indexing root-level headings first and deriving boundaries from that index instead of rescanning non-heading root blocks for each section.
  - Output stays identical: section ranges, ordering, heading matching behavior, and body spans are unchanged. [#469][#469]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#469]: https://github.com/spencerbeggs/effected/pull/469

## 0.6.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.6.0 | 0.7.0 |
| @effected/toml | dependency | updated | 0.4.0 | 0.5.0 |
| @effected/yaml | dependency | updated | 0.9.0 | 0.10.0 |

- | Dependency | Type | Action | From | To |  |
  | :-- | :-- | :-- | :-- | :-- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.107 | 4.0.0-rc.109 | [#389][#389] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#389]: https://github.com/spencerbeggs/effected/pull/389

## 0.5.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/yaml | dependency | updated | 0.8.0 | 0.9.0 |

## 0.5.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/yaml | dependency | updated | 0.7.0 | 0.8.0 |

## 0.5.0

### Bug Fixes

- Construction/decode failures now throw a generic `"Schema validation failed"` message with the structured `SchemaIssue.Issue` available on `error.cause` — format it with `SchemaIssue.makeFormatterDefault()` for a human-readable report. [#322][#322]

### Refactoring

- Migrated error classes to Effect's renamed `Schema.TaggedError` (was `Schema.TaggedErrorClass`); the call shape is unchanged and no consumer action is required.
- Updated internal `SchemaIssue.InvalidValue` construction to the new `(annotations, input)` argument order (the `Option`-wrapped first argument is gone).

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.5.2 | 0.6.0 |
| @effected/toml | dependency | updated | 0.3.2 | 0.4.0 |
| @effected/yaml | dependency | updated | 0.6.1 | 0.7.0 |
| effect | peerDependency | updated | 4.0.0-beta.101 | 4.0.0-beta.107 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#322]: https://github.com/spencerbeggs/effected/pull/322

## 0.4.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.5.1 | 0.5.2 |
| @effected/toml | dependency | updated | 0.3.1 | 0.3.2 |
| @effected/yaml | dependency | updated | 0.6.0 | 0.6.1 |

### Maintenance

- Switching internal dependency versioning from `~` to `^` ranges.

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.4.1

### Bug Fixes

- Cap link-destination parenthesis nesting at 32, matching the reference implementation's spec-sanctioned limit. The uncapped bare-destination scan was quadratic on pathological unclosed-link input — thirty thousand repetitions of an unclosed link took over five seconds to parse and now take thirty milliseconds — and the same input class could stall any consumer parsing untrusted markdown.

### Performance

- The `RowContent`, `TableContent` and `ListContent` categories are now real one-member unions, so table and list children pass through construction by identity instead of being deep re-constructed per element. Parsing the pathological tables corpus drops from 7.4 to 2.8 seconds, and consumers building large tables from pre-built rows no longer pay a per-element re-construction cost. [#215][#215]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#215]: https://github.com/spencerbeggs/effected/pull/215

## 0.4.0

### Breaking Changes

- `FrontmatterMissingError` gains a required `reason: "absent" | "captureDisabled"`
  field, exported as `FrontmatterMissingReason`. Any code constructing or
  pattern-matching on `new FrontmatterMissingError()` with no arguments now
  breaks at compile time.
  ```ts
  // Before
  new FrontmatterMissingError();

  // After
  new FrontmatterMissingError({ reason: "absent" });
  ```
  `reason` distinguishes why a frontmatter decoder found no capture:
  `"absent"` when the source genuinely has no frontmatter block, and
  `"captureDisabled"` when the source opens with a well-formed block but the
  document was parsed without `frontmatter: true` — the fix there is
  re-parsing with the toggle on, not editing the document.

### Features

- `MarkdownDocument.hasFrontmatterBlock` is a new derived getter: whether the
  source opens with a well-formed frontmatter block, regardless of how the
  document was parsed. It's what `FrontmatterMissingError`'s `reason` is
  computed from, so the error and the accessor can never disagree.
  ### `codeBlockStyle` formatting option
  `MarkdownFormattingOptions` gains `codeBlockStyle`, exported as
  `CodeBlockStyle` (`"fenced" | "indented"`), converting **language-less**
  code blocks between CommonMark's two spellings. It exists because the
  default surprises: a language-less `Code` node with no explicit `fenceChar`
  serializes as an indented block, not a fence.
  ```ts
  import { MarkdownFormat } from "@effected/markdown";

  const formatted = MarkdownFormat.formatToString(source, { codeBlockStyle: "fenced" });
  ```
  Absent, formatting behaves exactly as before. A block with a `lang` is never
  touched — it has no indented spelling. Both directions skip conversions that
  would change meaning on re-parse: container prefixes, lazy paragraph
  continuation, list or footnote absorption, merging with an adjacent code
  block, and unrepresentable content (empty, or blank first/last lines). [#191][#191]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#191]: https://github.com/spencerbeggs/effected/pull/191

## 0.3.0

### Features

- Added `DocumentSection`, a navigation projection over a parsed document's
  root-level headings, with `MarkdownDocument.firstSection` and
  `.sectionByHeading` finder methods. A section's `bodyRange` spans from the end
  of its heading to the end of its (sub)section content, so the range can be
  handed straight to the edit layer to splice a whole section. Heading-text
  matching against `sectionByHeading` is exact against trimmed text, never a
  substring match, so `"1.2.3"` cannot accidentally match a `## 1.2.30` heading. [#180][#180]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#180]: https://github.com/spencerbeggs/effected/pull/180

## 0.2.5

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/yaml | dependency | updated | 0.5.1 | 0.6.0 |

## 0.2.4

### Bug Fixes

- The upstream defect this package filed as [Effect-TS/effect#6491](https://github.com/Effect-TS/effect/issues/6491) is fixed in `effect@4.0.0-beta.101`, so a plain-object `position` literal is accepted by `make` again and promoted to real `Position` / `Point` instances:
  ```ts
  Frontmatter.make({
    type: "frontmatter",
    format: "yaml",
    value: "a: 1",
    position: { start: { line: 1, column: 1, offset: 0 }, end: { line: 3, column: 4, offset: 12 } },
  });
  ```
  Through `beta.99` that threw, because `SchemaParser.recurDefaults` *replaced* the field's class-construction link with the default link rather than appending to it — while the type level still admitted the literal. No change was needed in this package; the tripwire test pinning the old behavior fired on the advance and is retired.

### Documentation

- The known-limitation notes in the package context file and design doc are replaced with the resolution, plus the re-construction consequence and the rule that positions are never asserted by identity [#162][#162]

### Tests

- The same fix means a nested class field's construction link now always runs, so `make` **re-constructs** a nested class value instead of passing it through by reference — `Text.make({ position: p }).position !== p`, structurally equal but a distinct instance. This holds for an explicit position and for the `Position.synthetic` default alike, and for fields with no constructor default at all, so it is `make`'s nested-field semantics rather than anything about the default.

  `Position` is an immutable value class with structural equality, so identity was never the contract worth pinning:
  - Synthesized-position tests now assert by value (`deepStrictEqual`) instead of by reference
  - The explicit-position test additionally asserts the default did **not** win, which is the behavior it was really guarding

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.5.0 | 0.5.1 |
| @effected/toml | dependency | updated | 0.3.0 | 0.3.1 |
| @effected/yaml | dependency | updated | 0.5.0 | 0.5.1 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.99 | 4.0.0-beta.101 | [#162][#162] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#162]: https://github.com/spencerbeggs/effected/pull/162

## 0.2.3

### Bug Fixes

- ### Internal @effected edges float patches instead of pinning exact versions
  The kit's internal `@effected/*` dependency edges were declared as `workspace:*`, which the publish transform projects to an exact version pin. That coupled every kit release — a single sibling patch forced a coordinated re-release of every dependent, just to move the pin — and two paths pinning adjacent exact versions could not dedupe in a consumer's tree.

  Every internal `@effected/*` edge, both peer and regular dependency, is now declared `workspace:~`, which projects to a patch-floating `~0.x.y` range. A sibling patch flows into existing releases without a re-release, while a minor bump — the kit's breaking channel on the `0.x` line — still requires the intended coordinated release because `~` holds the minor. Floating the regular-dependency edges as well lets a consumer's paths dedupe onto one sibling copy, which matters where an integrated package surfaces a sibling's types across its API. The `effect` peer, the catalog specifiers, and the `devDependencies` mirrors are unchanged. [#134][#134]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#134]: https://github.com/spencerbeggs/effected/pull/134

## 0.2.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.4.0 | 0.5.0 |

## 0.2.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/toml | dependency | updated | 0.2.0 | 0.3.0 |
| @effected/yaml | dependency | updated | 0.4.0 | 0.5.0 |

## 0.2.0

### Features

- ### New package: CommonMark and GFM markdown as Effect schemas
  `@effected/markdown` parses, edits and transforms markdown as pure Effect schemas over a vendored, hardened port of commonmark.js — the reference parser maintained by the spec author — restructured as one module per construct behind dialect-keyed registries. There is no runtime parser dependency and no plugin surface: `commonmark` and `gfm` are the two dialects, `gfm` is the default, and both are pinned by the upstream conformance corpora. Parse is near-total, because CommonMark has no syntax errors — the typed error channel carries hardening-guard trips only, never "malformed markdown".

  Nodes are shaped to mdast's exact type names and field shapes, and every node carries byte offsets alongside unist line/column positions, so an edit is a splice against the original source rather than a re-serialization of a tree.
  ```ts
  import { MarkdownDocument } from "@effected/markdown";
  import { Effect } from "effect";

  const source = `# Release notes

  ## Fixed

  - Tables no longer ~~drop~~ trailing cells.
  `;

  const program = Effect.gen(function* () {
  	const doc = yield* MarkdownDocument.parse(source);
  	return doc.headings.map((heading) => `${"#".repeat(heading.depth)} ${heading.text}`);
  });

  Effect.runPromise(program).then(console.log);
  // [ "# Release notes", "## Fixed" ]
  ```
  The strikethrough parses as a `delete` node with no configuration, since the dialect defaults to `gfm`. Every parse has a synchronous twin — `MarkdownDocument.parseResult` and `Markdown.parseResult` return a `Result` — so a build script, a Vite plugin or a language-server tick can call in without an Effect runtime.
  ### Editing by node identity, without reformatting the document
  `MarkdownFormat.modify` computes a `MarkdownEdit` array against the parsed document and `modifyToString` applies it in one step. The target is a node from the document's own tree, matched by identity, and everything the edit does not cover survives byte-for-byte — blank lines, HTML comments and hand-tuned spacing all come through unchanged.
  ```ts
  import { MarkdownDocument, MarkdownFormat } from "@effected/markdown";
  import { Effect } from "effect";

  const source = `# Release notes

  See the [changelog](./CHANGELOG.md).
  `;

  const program = Effect.gen(function* () {
  	const doc = yield* MarkdownDocument.parse(source);
  	const label = doc.find("text")!;
  	return yield* MarkdownFormat.modifyToString(doc, label, "Release notes (2026)");
  });

  Effect.runPromise(program).then(console.log);
  // # Release notes (2026)
  //
  // See the [changelog](./CHANGELOG.md).
  ```
  `find` and `findAll` walk the tree in document pre-order and narrow on a string selector — `doc.findAll("heading")` is `ReadonlyArray<Heading>` and `doc.find("table")` is `Table | undefined` — or on a type-guard predicate. Nodes come back by identity, so a query result feeds `modify` directly without raw child indexing. Replacements are literal strings or node fragments and both render through the canonical stringifier, so a modified document re-parses cleanly by construction.

  `MarkdownFormat.format` handles conservative marker normalization — heading style, bullet character, emphasis marker, fence character, thematic-break character — and skips any conversion that would not be safe rather than attempting it cleverly. It is pure and total, and its edits are non-mutating data you can hand to `MarkdownEdit.applyAll` or send to an editor as a text-edit payload. `MarkdownEdit` and `MarkdownRange` are field-identical to `@effected/jsonc`'s, `@effected/yaml`'s and `@effected/toml`'s, so the same editing vocabulary spans every format in the kit.

  Node classes default `position` to a zero-width synthetic sentinel (`Position.synthetic`), so a replacement fragment constructs in one line — `Text.make({ value: "shipped" })`.
  ### Typed frontmatter, decoded and written back
  Frontmatter capture is opt-in, because enabling it changes how a document opening with `---` parses. Turn it on and compose your schema with a codec for typed gray-matter parity; `MarkdownFrontmatter.set` and `setToString` do the same trip in reverse, encoding typed data back into the block as a single offset-splice edit.
  ```ts
  import { MarkdownDocument, MarkdownFrontmatter, MarkdownParseOptions, YamlFrontmatter } from "@effected/markdown";
  import { Effect, Schema } from "effect";

  const source = `---
  title: Release notes
  draft: true
  ---

  # Release notes
  `;

  const Post = Schema.Struct({ title: Schema.String, draft: Schema.Boolean });

  const program = Effect.gen(function* () {
  	const options = MarkdownParseOptions.make({ frontmatter: true });
  	const doc = yield* MarkdownDocument.parse(source, options);
  	const data = yield* MarkdownFrontmatter.schema(Post, YamlFrontmatter)(doc);
  	return yield* MarkdownFrontmatter.setToString(Post, YamlFrontmatter)(doc, { ...data, draft: false });
  });

  Effect.runPromise(program).then(console.log);
  // ---
  // title: Release notes
  // draft: false
  // ---
  //
  // # Release notes
  ```
  Each stage fails typed and separately: no capture is a `FrontmatterMissingError` (catch the tag for optional semantics), a codec handed the wrong fence is a `FrontmatterFormatMismatchError`, unparseable content is a `FrontmatterDecodeError` carrying the format package's own positioned failure structurally, and schema-invalid data is a `FrontmatterValidationError` carrying the structured issue tree rather than a stringified rendering. A write never switches fences — handing a yaml codec a toml block fails rather than converting it.

  The three codecs — `YamlFrontmatter` (`---`), `TomlFrontmatter` (`+++`) and `JsonFrontmatter` (`---json`) — are free-standing named exports, one module each, deliberately never collected into a namespace object. Naming one codec is what pulls in its format engine, so a JSON-frontmatter consumer never pays for the yaml parser. Each peers optionally on its format package.

  Frontmatter blocks can also declare their own schema. `SchemaResolver.classify` sorts a `$schema` value into a tagged union — `ByUrl`, `ByPath`, `Inline` and `ByName` — and `SchemaResolver.fromRegistry` resolves `ByName` declarations like `skill@2.1.0` against schemas you register. URLs, paths and inline documents are carried as data and never fetched: this is a pure package and it performs no IO.
  ### Navigation, streaming walks and mdast interop
  `MarkdownDocument` derives `headings`, `sections` and `links` from the tree, so they can never disagree with it. `headings` lists every heading wherever it sits, including inside blockquotes and list items; `sections` are delimited by root-level headings only, and each section's range spans its subsections, so the edit layer can splice a whole section out in one edit; `links` collects every URL-bearing node and passes `url` through exactly as written, never normalizing a bundle-relative href.

  `MarkdownVisitor.visit` streams the same walk as a lazy `Stream` of `Enter`/`Exit` events carrying the node, its child-index path and its depth. `Mdast.toMdast` strips the fidelity fields this package adds and emits plain spec-valid mdast JSON the remark ecosystem consumes directly; `Mdast.fromMdast` goes the other way as a checked admission boundary, validating a foreign tree and synthesizing zero-width sentinel positions where one is absent or incomplete.
  ### Conformance
  All 652 CommonMark 0.31.2 spec examples run with an empty skip map, and the whole corpus runs again under both dialects with an explicitly asserted divergence list. The GFM extension corpora from cmark-gfm run complete, as does the 27-fixture `mdast-util-from-markdown` corpus, which asserts AST **and** position equality through the `Mdast` projection rather than just matching rendered output. A differential property suite cross-checks the parser against the `commonmark` npm package, and cmark's pathological suite pins the linear-time guarantee with calibrated budgets. Recursive surfaces carry a 256-deep nesting cap, so a nesting bomb fails through the typed error channel instead of overflowing the stack. Every oracle and corpus is devDependency-only; none reaches your runtime. [#122][#122]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.3.0 | 0.4.0 |
| @effected/toml | dependency | updated | 0.1.0 | 0.2.0 |
| @effected/yaml | dependency | updated | 0.3.1 | 0.4.0 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | @effected/jsonc | peerDependency | added | — | 0.3.0 |  |
  | @effected/toml | peerDependency | added | — | 0.1.0 |  |
  | @effected/yaml | peerDependency | added | — | 0.3.1 |  |
  | effect | peerDependency | added | — | 4.0.0-beta.99 | [#122][#122] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#122]: https://github.com/spencerbeggs/effected/pull/122
