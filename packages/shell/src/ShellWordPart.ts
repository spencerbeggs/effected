/**
 * The parts a word is made of, each carrying its quoting provenance on a `kind` discriminant.
 *
 * Nothing is expanded: an expansion is a marked part with its source span, and its body is opaque text.
 *
 * @packageDocumentation
 */

export {
	ShellAnsiCPart,
	ShellArithmeticPart,
	ShellBarePart,
	ShellBracePart,
	ShellCommandSubstitutionPart,
	ShellDoubleQuotedPart,
	ShellExpansionPart,
	ShellGlobPart,
	ShellOpaquePart,
	ShellProcessSubstitutionPart,
	ShellSingleQuotedPart,
	ShellSubstitutionPart,
	ShellTildePart,
	ShellVariablePart,
	ShellWordPart,
} from "./internal/shellWordPart.js";
