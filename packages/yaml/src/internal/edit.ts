// The non-mutating text-edit vocabulary shared by the formatter and modifier:
// YamlEdit, Range, Path and Segment.
//
// Edits describe replacements as `offset`/`length`/`content`; applying them in
// reverse-offset order is byte-minimal and preserves comments and whitespace —
// the core value proposition over `yaml` round-trips.
//
// `YamlEdit`, `YamlEdit.Range`, `YamlEdit.Path`, `YamlEdit.Segment` and
// `YamlFormat.FormatOptions` are bound by the cross-package parity convention:
// they are structurally identical to their `Jsonc*`, `Toml*` and `Markdown*`
// counterparts (same field names, types, optionality and semantics) so
// consumer code can be written once over "a document codec's Edit/Range/Path".

import * as Schema from "effect/Schema";

/**
 * A single path segment: a `string` for mapping keys or a `number` for
 * sequence indices.
 *
 * @public
 */
export type Segment = string | number;

/**
 * An ordered sequence of {@link YamlEdit.Segment} values describing a
 * location within a YAML document tree.
 *
 * @public
 */
export type Path = ReadonlyArray<Segment>;

/**
 * A range within a YAML document, expressed as a zero-based character
 * `offset` and a `length` in UTF-16 code units. Pass to `YamlFormat.format`
 * to restrict formatting to a region.
 *
 * @public
 */
export class Range extends Schema.Class<Range>("YamlRange")({
	offset: Schema.Number,
	length: Schema.Number,
}) {}

/**
 * A non-mutating text edit: replace the span `[offset, offset + length)` with
 * `content`. Set `length` to `0` to insert, `content` to `""` to delete.
 *
 * @remarks
 * Structurally identical to the edit shape of `@effected/jsonc`,
 * `@effected/toml` and `@effected/markdown` (same field names, types and
 * semantics), so consumer code can be written once over "a document codec's
 * Edit/Range/Path".
 *
 * @public
 */
export class YamlEdit extends Schema.Class<YamlEdit>("YamlEdit")({
	offset: Schema.Number,
	length: Schema.Number,
	content: Schema.String,
}) {}
