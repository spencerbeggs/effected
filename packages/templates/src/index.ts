/**
 * Managed sections in files: marker-delimited blocks a tool owns inside a file
 * whose surrounding content belongs to the user. `SectionDocument` is the pure
 * string-to-string core, `ManagedSection` the `FileSystem`-backed service, and
 * `CommentStyle` and `SectionDialect` describe how markers are written and
 * scanned.
 *
 * @packageDocumentation
 */

/** How markers are commented out: the class and the preset styles. */
export * as CommentStyle from "./CommentStyle.js";
/** The service over files: its layers, its test double and its file error. */
export * as ManagedSection from "./ManagedSection.js";
/** A section, its identity and the span it occupies. */
export * as Section from "./Section.js";
/** The marker vocabulary, the default dialect and the refusal to render. */
export * as SectionDialect from "./SectionDialect.js";
/** The pure core: parse, check, reconcile and remove over a string. */
export * as SectionDocument from "./SectionDocument.js";
/** What a sync did and what a check found. */
export * as SectionOutcome from "./SectionOutcome.js";
