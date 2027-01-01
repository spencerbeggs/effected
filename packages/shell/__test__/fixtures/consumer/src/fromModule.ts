import { parse } from "@effected/shell/ShellSyntax";

// No namespace is in scope here, so the emitted declarations have to reach the script and its walk by themselves.
export const read = (input: string) => parse(input);
export const walk = (input: string) => parse(input).allCommands({ commandStrings: true });
