/**
 * The one diagnostic every stage reports through, the error-code vocabulary of each stage, and the option that leaves
 * the quoted source out of a rendered line.
 *
 * `Toml.parse`, `Toml.stringify`, `TomlFormat.modify` and `TomlVisitor.visit` all fail with errors built from
 * {@link TomlDiagnostic.TomlDiagnostic}, and `TomlDocument.parse` records a semantic violation as one.
 *
 * @packageDocumentation
 */

export type { DescribeOptions } from "./internal/tomlDiagnostic.js";
export {
	ErrorCode,
	LexErrorCode,
	ParseErrorCode,
	SemanticErrorCode,
	StringifyErrorCode,
	TomlDiagnostic,
	fromRaw,
} from "./internal/tomlDiagnostic.js";
