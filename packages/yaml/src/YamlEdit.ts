/**
 * The text edit, the range and the path every edit entry point of the package speaks in, and
 * {@link YamlEdit.applyAll}.
 *
 * An edit replaces `length` characters at `offset` with `content`. Applying edits instead of writing a value back out
 * is what keeps comments and layout.
 *
 * @packageDocumentation
 */

import * as SourceEdit from "@effected/source/SourceEdit";
import type { YamlEdit } from "./internal/edit.js";

export type { Path, Segment } from "./internal/edit.js";
export { Range, YamlEdit } from "./internal/edit.js";

/**
 * Apply `edits` to `text`, producing a new string. The offset of each
 * edit is one of `text`, whatever the other edits do; the input `edits` array
 * is not mutated. Every edit lies inside `text`: an `offset` and a `length`
 * that are integers of zero or more, ending at `text.length` at most. An edit
 * outside it, and edits that overlap, are programmer errors and throw as a
 * defect — `YamlFormat` never produces either.
 *
 * @param text - The source text to edit.
 * @param edits - The edits to apply, in any order.
 * @returns The edited text.
 *
 * @public
 */
export function applyAll(text: string, edits: ReadonlyArray<YamlEdit>): string {
	return SourceEdit.applyAll(text, edits, "YamlEdit.applyAll");
}
