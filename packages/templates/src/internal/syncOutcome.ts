import * as Data from "effect/Data";
import type { Section } from "./section.js";

/**
 * What a sync did to one declared section.
 *
 * @remarks
 * `Updated` carries **both sides** rather than a diff, so a pure line
 * reordering is never reported as "nothing changed". A caller wanting a
 * rendering diffs `before.content` against `after.content` with the diff
 * library of its choice.
 *
 * @public
 */
export type SyncOutcome = Data.TaggedEnum<{
	/** The section was not in the document and has been added. */
	readonly Created: { readonly section: Section };
	/** The section was present with different content and has been rewritten. */
	readonly Updated: { readonly before: Section; readonly after: Section };
	/** The section was already exactly as declared. */
	readonly Unchanged: { readonly section: Section };
}>;

/**
 * Constructors and matchers for `SyncOutcome` — e.g.
 * `SectionOutcome.SyncOutcome.Created({ section })`, `.$is("Updated")`.
 *
 * @public
 */
export const SyncOutcome = Data.taggedEnum<SyncOutcome>();
