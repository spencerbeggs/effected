// The public names of the diagnostic, declared in `internal/yamlDiagnostic.ts`
// because the errors and the document carry it.

export {
	YamlComposerErrorCode,
	YamlDiagnostic,
	YamlErrorCode,
	YamlLexErrorCode,
	YamlModifyErrorCode,
	YamlParseErrorCode,
	YamlStringifyErrorCode,
} from "./internal/yamlDiagnostic.js";
