/**
 * A leading variable assignment of a simple command: the `FOO=1` in `FOO=1 git commit`.
 *
 * @packageDocumentation
 */

import type * as Option from "effect/Option";
import { NO_VARS } from "./internal/raw.js";
import type { ShellAssignment } from "./internal/shellAssignment.js";
import { literalWith } from "./ShellWord.js";

export { ShellAssignment } from "./internal/shellAssignment.js";

/**
 * The value bash assigns, with every plain `$NAME` or `${NAME}` in it
 * replaced by that name's value in `vars`.
 *
 * @remarks
 * {@link ShellWord.literalWith} over `value` in the `"assignment"`
 * context: bash does not split or glob an assignment's value, so
 * `X=$y` assigns `$y`'s value whole and `X=*` assigns `*`. Still `None`
 * for a name `vars` lacks, any other expansion, a brace span and a tilde
 * bash expands (`X=~/a`, `X=a:~/b`). For `+=` this is the text appended,
 * not the variable's new value; `subscript` is not read.
 *
 * @param assignment - The assignment to read.
 * @param vars - The known variables, by name; none by default.
 * @returns The assigned value, or `None` when it cannot be known.
 *
 * @public
 */
export function valueWith(
	assignment: ShellAssignment,
	vars: ReadonlyMap<string, string> = NO_VARS,
): Option.Option<string> {
	return literalWith(assignment.value, vars, { context: "assignment" });
}
