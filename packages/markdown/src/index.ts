/**
 * CommonMark and GFM markdown parse, edit and transform schemas for Effect.
 *
 * Parse CommonMark 0.31.2 and the GFM dialect (tables, strikethrough, autolink literals, task-list items and footnotes)
 * into mdast-shaped nodes that keep their source positions, navigate a document by heading, section and link, compute
 * edits that leave the rest of the source untouched, stringify to a canonical form, and exchange trees with the remark
 * ecosystem. All of it is pure (no IO), and every failure is typed.
 *
 * Every position the package reports is `LineIndex.make(source).positionAt(offset)`, with `LineIndex` from
 * `@effected/source`.
 *
 * @remarks
 * The three frontmatter codecs are not listed here, because each needs an optional peer: import
 * `@effected/markdown/YamlFrontmatter`, `@effected/markdown/TomlFrontmatter` or `@effected/markdown/JsonFrontmatter`.
 *
 * @example
 * ```ts
 * import { MarkdownDocument } from "@effected/markdown";
 * import { Effect } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const document = yield* MarkdownDocument.parse("# Title\n\nSee [docs](./docs.md).\n\n## Usage\n");
 *   return document.headings.map((heading) => heading.text); // ["Title", "Usage"]
 * });
 * ```
 *
 * @packageDocumentation
 */

/** Raw source split into its frontmatter block and its body and joined back, byte for byte, with nothing parsed. */
export * as FrontmatterSource from "./FrontmatterSource.js";
/** Markdown source to a tree and a tree to markdown source: parsing, stringifying and the string codecs. */
export * as Markdown from "./Markdown.js";
/** The diagnostic every failure carries, its error codes, and what places an engine record in a source text. */
export * as MarkdownDiagnostic from "./MarkdownDiagnostic.js";
/** The parsed document: its source, tree and link definitions, and the readings that navigate it. */
export * as MarkdownDocument from "./MarkdownDocument.js";
/** The text edit, the range and the path an edit entry point takes, and what applies edits. */
export * as MarkdownEdit from "./MarkdownEdit.js";
/** Edits that normalize how markdown is spelled or replace one node, leaving the rest of the source untouched. */
export * as MarkdownFormat from "./MarkdownFormat.js";
/** Frontmatter decoded into a schema's type and written back as a block, over a codec for its format. */
export * as MarkdownFrontmatter from "./MarkdownFrontmatter.js";
/** The syntax tree: the node classes, their unions and the vocabularies of the styles they are written in. */
export * as MarkdownNode from "./MarkdownNode.js";
/** A document's heading tree, what each section holds, and the edit that inserts a missing section. */
export * as MarkdownOutline from "./MarkdownOutline.js";
/** A document read as paragraphs, sentences and words that map back to the source. */
export * as MarkdownProse from "./MarkdownProse.js";
/** A tree to canonical markdown source, without the parser. */
export * as MarkdownStringify from "./MarkdownStringify.js";
/** Pure tree-to-tree transforms: mapping nodes, shifting headings, clearing spellings and finding sections. */
export * as MarkdownTransform from "./MarkdownTransform.js";
/** A walk over a tree as an iterable, as a `Stream`, or through callbacks that can skip or stop it. */
export * as MarkdownVisitor from "./MarkdownVisitor.js";
/** Trees to plain mdast and back, for the remark ecosystem, and the plain text of a node. */
export * as Mdast from "./Mdast.js";
/** The `$schema` declaration of a frontmatter block: classifying it, and resolving it against a registry of schemas. */
export * as SchemaResolver from "./SchemaResolver.js";
