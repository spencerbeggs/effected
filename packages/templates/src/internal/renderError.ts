import * as Schema from "effect/Schema";

/**
 * Raised when a section cannot be turned into marker-delimited text.
 *
 * @remarks
 * Both reasons describe a document this package would be unable to read back
 * correctly, so rendering refuses rather than writing something it cannot
 * re-parse.
 *
 * @public
 */
export class SectionRenderError extends Schema.TaggedError<SectionRenderError>()("SectionRenderError", {
	/**
	 * `markerInContent` — the content carries a line the scanner would read as
	 * a marker, which would move the block boundary and let the next sync
	 * consume user text. `unknownCommentStyle` — the section's comment style
	 * is not in the dialect's set, so the block would be written into a
	 * document where the scanner could never find it again, growing a
	 * duplicate on every run. `duplicateDeclaration` — the same identity was
	 * declared twice in one call, so the caller stated two intentions for one
	 * block and any choice between them would be a guess; this is the
	 * caller-side twin of the document-side `duplicateSection`.
	 * `invalidAttribute` — an attribute's name is outside the
	 * `[A-Za-z][A-Za-z0-9_-]*` grammar, or its value contains `"` or a line
	 * break; either would render a marker the scanner could not read back
	 * verbatim, and there is no escaping mechanism by design.
	 */
	reason: Schema.Literals(["markerInContent", "unknownCommentStyle", "duplicateDeclaration", "invalidAttribute"]),
	/** The key of the section that could not be rendered. */
	key: Schema.String,
	/** The offending attribute's name, when the refusal names one. */
	attribute: Schema.optionalKey(Schema.String),
}) {
	override get message(): string {
		switch (this.reason) {
			case "markerInContent":
				return `Section "${this.key}" has content containing a managed-section marker`;
			case "unknownCommentStyle":
				return `Section "${this.key}" uses a comment style this dialect does not recognize`;
			case "invalidAttribute":
				return this.attribute === undefined
					? `Section "${this.key}" declares an attribute with an invalid name or value`
					: `Section "${this.key}" declares attribute "${this.attribute}" with an invalid name or value`;
			default:
				return `Section "${this.key}" was declared twice in one call`;
		}
	}
}
