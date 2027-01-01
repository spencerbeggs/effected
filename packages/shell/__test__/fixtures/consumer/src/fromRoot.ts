import { ShellAssignment, ShellCommand, ShellScript, ShellSyntax, ShellWord } from "@effected/shell";

// No return annotations: the emitted declarations have to name the classes and the unions themselves.
export const traced = (input: string) => ShellSyntax.parseEffect(input);
export const command = (input: string) => ShellSyntax.parse(input).commands()[0];
export const redirection = (input: string) => ShellSyntax.parse(input).segments[0]?.redirections[0];
export const assignment = (input: string) => ShellSyntax.parse(input).segments[0]?.assignments[0];
export const diagnostics = (input: string) => ShellSyntax.parse(input).diagnostics;
export const substitutions = (input: string) => ShellSyntax.parse(input).substitutions();
export const words = (text: string) => ShellCommand.splitString(text);
export const value = (word: ShellWord.ShellWord) => ShellWord.literalWith(word, new Map());
export const assigned = (from: ShellAssignment.ShellAssignment) => ShellAssignment.valueWith(from);
export const limit = () => ShellScript.DEFAULT_MAX_DEPTH;
