/**
 * What a sync did to a declared section, and what a check found.
 *
 * @packageDocumentation
 */

import * as Data from "effect/Data";
import type { Id, Section } from "./Section.js";

export { SyncOutcome } from "./internal/syncOutcome.js";

/**
 * What a check found, without touching the document.
 *
 * @remarks
 * Three flat variants (`Absent`, `UpToDate`, `Drifted`), so every caller
 * branches once on one tag instead of through a nested check.
 *
 * @public
 */
export type CheckOutcome = Data.TaggedEnum<{
	/** No section with this identity is in the document. */
	readonly Absent: { readonly id: Id };
	/** The document already says exactly what was declared. */
	readonly UpToDate: { readonly section: Section };
	/** The document has this section, with different content. */
	readonly Drifted: { readonly onDisk: Section; readonly expected: Section };
}>;

/**
 * Constructors and matchers for `CheckOutcome` — e.g.
 * `SectionOutcome.CheckOutcome.Absent({ id })`, `.$is("Drifted")`.
 *
 * @public
 */
export const CheckOutcome = Data.taggedEnum<CheckOutcome>();
