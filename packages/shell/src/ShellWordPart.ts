/**
 * The parts a word is made of, each carrying its quoting provenance on a `kind` discriminant.
 *
 * Nothing is expanded: an expansion is a marked part with its source span, and its body is opaque text.
 *
 * @packageDocumentation
 */

export {
	ExpansionPart,
	ShellAnsiCPart,
	ShellArithmeticPart,
	ShellBarePart,
	ShellBracePart,
	ShellCommandSubstitutionPart,
	ShellDoubleQuotedPart,
	ShellGlobPart,
	ShellOpaquePart,
	ShellProcessSubstitutionPart,
	ShellSingleQuotedPart,
	ShellTildePart,
	ShellVariablePart,
	ShellWordPart,
	SubstitutionPart,
} from "./internal/shellWordPart.js";
