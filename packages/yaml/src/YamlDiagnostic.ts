/**
 * The one diagnostic every stage reports through, the error-code vocabulary of each stage, and the predicate that
 * tells a code that aborts a parse from one that is recorded as a warning.
 *
 * Every error of the package is built from {@link YamlDiagnostic.YamlDiagnostic}, and a parsed document carries its
 * recovered errors and warnings as the same class.
 *
 * @packageDocumentation
 */

import { isFatalCode } from "./internal/diagnostics.js";
import type { ErrorCode } from "./internal/yamlDiagnostic.js";

export {
	ComposerErrorCode,
	ErrorCode,
	LexErrorCode,
	ModifyErrorCode,
	ParseErrorCode,
	StringifyErrorCode,
	YamlDiagnostic,
	fromRaw,
} from "./internal/yamlDiagnostic.js";

/**
 * The single fatal-code predicate: whether diagnostics with this code
 * abort a parse (vs. being recoverable warnings-as-data). Declared once,
 * as a property of the code.
 *
 * It speaks for `YamlDocument.parse`, which keeps the text and lists the
 * diagnostic. `Yaml.parse` builds a plain value and so also fails on two
 * codes that are not fatal here, `DuplicateKey` and `InvalidTagValue`.
 *
 * @param code - The diagnostic code to classify.
 * @returns `true` when diagnostics with `code` abort a parse.
 *
 * @public
 */
export function isFatal(code: ErrorCode): boolean {
	return isFatalCode(code);
}
