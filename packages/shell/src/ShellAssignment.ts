// A leading variable assignment of a simple command: the `FOO=1` in
// `FOO=1 git commit`.

import type * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { NO_VARS, removeContinuations } from "./internal/raw.js";
import { ShellWord } from "./ShellWord.js";
import { ShellSubstitutionPart } from "./ShellWordPart.js";

/**
 * A `NAME=value` or `NAME+=value` prefix of a simple command.
 *
 * @remarks
 * Only the words before the command name are assignments; a `FOO=1` after
 * it is an ordinary argument. `name` includes any array subscript
 * (`arr[0]`), which is read as bash reads it: a matched `[ … ]` holding
 * spaces, newlines, `#` or `<<` as plain text. `subscript` lists the command
 * and process substitutions inside it (`arr[$(cmd)]=1`), which
 * `ShellScript.substitutions` reaches. `value` is the word after `=`, lexed as
 * bash lexes an assignment value: no pathname or brace expansion, and a tilde after `=` or
 * `:` is marked. An empty value is an empty word whose `literal` is
 * `Some("")`. An array value, `arr=(a b)`, is one `opaque` part.
 * `raw` is the source text, backslash-newlines included; `joined` removes
 * them, as bash does before it reads a token.
 *
 * @public
 */
export class ShellAssignment extends Schema.Class<ShellAssignment>("ShellAssignment")({
	name: Schema.String,
	append: Schema.Boolean,
	value: ShellWord,
	subscript: Schema.Array(ShellSubstitutionPart),
	start: Schema.Number,
	end: Schema.Number,
	raw: Schema.String,
}) {
	/**
	 * `raw` with its backslash-newlines removed, as bash removes them before
	 * it reads a token: `a\⏎[x]=1` is `a[x]=1`.
	 *
	 * @remarks
	 * The name, subscript and operator are joined throughout, and the value
	 * as {@link ShellWord.joined} joins it. Match a pattern against this,
	 * never against `raw`.
	 */
	get joined(): string {
		return removeContinuations(this.raw.slice(0, this.value.start - this.start)) + this.value.joined;
	}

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
	 */
	static valueWith(assignment: ShellAssignment, vars: ReadonlyMap<string, string> = NO_VARS): Option.Option<string> {
		return ShellWord.literalWith(assignment.value, vars, { context: "assignment" });
	}
}
