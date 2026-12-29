// The two errors of the value path and the making of the stringify one from an
// engine throw. They sit here, behind Yaml.ts, because the document class
// fails with the stringify error through `stringifyDefectToError`, which is not
// public, and because the document, token and lint modules fail with the parse
// error too.

import * as Schema from "effect/Schema";
import { StringifyDepthExceeded, StringifyFailure } from "./stringifier.js";
import { YamlDiagnostic } from "./yamlDiagnostic.js";

/**
 * Error-recovery parse failure: aggregates every fatal {@link YamlDiagnostic.YamlDiagnostic}
 * encountered, so a single failure reports the whole batch. Raised by
 * {@link Yaml.parse}, {@link Yaml.parseAll}, `YamlDocument.parse`/`parseAll`
 * and the decode direction of the schema factories. The error itself has no
 * `code` field: read the code from the diagnostics —
 * `error.diagnostics[0].code` is the primary failure.
 *
 * @remarks
 * The `message` renders each diagnostic's position 1-based
 * (`line + 1:character + 1`) for human readers — a CLI printing this string
 * shows the line/column a person counts in their editor. The structured
 * {@link YamlDiagnostic.YamlDiagnostic} `line`/`character` fields stay 0-based (LSP
 * convention); the offset applies to the rendered message only. A
 * `MultiDocumentStream` failure also names the functions that read a stream.
 *
 * @public
 */
export class YamlParseError extends Schema.TaggedError<YamlParseError>()("YamlParseError", {
	diagnostics: Schema.Array(YamlDiagnostic),
	input: Schema.String,
}) {
	override get message(): string {
		const count = this.diagnostics.length;
		const summary = this.diagnostics
			.map((d) => {
				const at = `${d.code} at ${d.line + 1}:${d.character + 1}`;
				// This one message quotes nothing from the source, so it is safe to print.
				return d.code === "MultiDocumentStream" ? `${at} (${d.message})` : at;
			})
			.join("; ");
		return `YAML parse failed with ${count} error${count === 1 ? "" : "s"}: ${summary}`;
	}
}

/**
 * Stringification failure, carrying structured {@link YamlDiagnostic.YamlDiagnostic} entries
 * and the offending value. Raised by {@link Yaml.stringify},
 * `YamlDocument.YamlDocument#stringify` and the encode direction of the schema factories
 * on a circular reference (`CircularReference`), a value nested past the
 * stringifier's recursion budget (`NestingDepthExceeded`), an object that is
 * not a plain object, an array or a valid `Date` (`UnrepresentableObject`) or
 * another value with no YAML representation (`UnrepresentableValue` — a
 * function or a symbol). The
 * error itself has no `code` field: read the code from the diagnostics —
 * `error.diagnostics[0].code` is the primary failure.
 *
 * @public
 */
export class YamlStringifyError extends Schema.TaggedError<YamlStringifyError>()("YamlStringifyError", {
	diagnostics: Schema.Array(YamlDiagnostic),
	value: Schema.Unknown,
}) {
	override get message(): string {
		const summary = this.diagnostics.map((d) => d.message).join("; ");
		return `YAML stringify failed: ${summary}`;
	}
}

/**
 * Map an internal stringifier throw to its typed {@link Yaml.YamlStringifyError},
 * or return `undefined` for any other defect (which the caller re-throws).
 * Shared by every stringify path — `Yaml.stringify`/`stringifyResult`, the
 * schema encoders, `YamlDocument.YamlDocument#stringifyResult` and `YamlFormat.modify`'s
 * backstop — so all of them surface the hardening guards (circular
 * reference, unrepresentable object or value, nesting-depth cap) identically.
 *
 * @internal
 */
export const stringifyDefectToError = (defect: unknown, value: unknown): YamlStringifyError | undefined => {
	if (defect instanceof StringifyFailure) {
		return new YamlStringifyError({
			diagnostics: [
				YamlDiagnostic.make({
					code: defect.code,
					message: defect.reason,
					offset: 0,
					length: 0,
					line: 0,
					character: 0,
				}),
			],
			value,
		});
	}
	// Deeply-nested acyclic value overflowed the stringifier's recursion budget —
	// surface it as a fatal stringify error, not a stack-overflow defect.
	if (defect instanceof StringifyDepthExceeded) {
		return new YamlStringifyError({
			diagnostics: [
				YamlDiagnostic.make({
					code: "NestingDepthExceeded",
					message: defect.message,
					offset: 0,
					length: 0,
					line: 0,
					character: 0,
				}),
			],
			value,
		});
	}
	return undefined;
};
