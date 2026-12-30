// The raw composed-document record produced by the internal composer and
// consumed by the internal stringifier. The public `YamlDocument` class (a
// `Schema.Class` carrying materialized `YamlDiagnostic` arrays) is built from
// this record by `yamlDocument.ts`; the engine never constructs public classes.

import type { RawDiagnostic } from "./diagnostics.js";
import type { YamlNode } from "./node.js";

/** A YAML directive as raw name/parameter strings (e.g. `%YAML 1.2`). */
export interface RawDirective {
	readonly name: string;
	readonly parameters: ReadonlyArray<string>;
}

/** A composed YAML document with raw, offset-based diagnostics. */
export interface RawYamlDocument {
	readonly contents: YamlNode | null;
	readonly errors: ReadonlyArray<RawDiagnostic>;
	readonly warnings: ReadonlyArray<RawDiagnostic>;
	readonly directives: ReadonlyArray<RawDirective>;
	/**
	 * Leading document comment: own-line comments AHEAD of a `---` marker. A
	 * header with no marker, or one after the marker, belongs to the content
	 * instead — see `attachHeaderToFirstEntry` in composer/document.ts.
	 */
	readonly commentBefore?: string;
	/**
	 * The part of the comment on the first entry that stands above the content,
	 * or `null` when no part does: a comment inside the bracket of a flow
	 * collection is on the same node. `undefined` when the text is not at hand.
	 */
	readonly headerOnEntry?: string | null;
	/** Trailing document comment: own-line comments after the content (or after `...`). */
	readonly comment?: string;
	readonly hasDocumentStart: boolean;
	readonly hasDocumentEnd: boolean;
	/**
	 * `true` when the `---` marker was followed by a tab in the source; the
	 * canonical stringifier emits a `...` terminator for this shape.
	 */
	readonly hasDocumentStartTab: boolean;
}
