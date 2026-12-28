// A redirection: an operator, an optional file descriptor, and a target that
// is never mistaken for an argument.

import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { SHELL_REDIRECTION_MODES, SHELL_REDIRECTION_OPERATORS } from "./internal/raw.js";
import { ShellHeredoc } from "./ShellHeredoc.js";
import { ShellWord } from "./ShellWord.js";

/**
 * The redirection operators.
 *
 * @remarks
 * `>`, `>>`, `>|` (clobber), `>&` (duplicate output), `<`, `<>`
 * (read-write), `<&` (duplicate input), `<<` and `<<-` (heredocs), `<<<`
 * (here-string), `&>` and `&>>` (stdout and stderr together). A
 * file-descriptor prefix is not part of the operator: `2>&1` is `fd` 2,
 * operator `>&`, target `1`.
 *
 * @public
 */
export const ShellRedirectionOperator = Schema.Literals(SHELL_REDIRECTION_OPERATORS);

/**
 * The union of {@link (ShellRedirectionOperator:variable)} string literals.
 *
 * @public
 */
export type ShellRedirectionOperator = typeof ShellRedirectionOperator.Type;

/**
 * How a redirection uses its target, from {@link ShellRedirection.mode}.
 *
 * @remarks
 * `"output"` creates or truncates a file (`>`, `>|`, `&>`, and `>&` with a
 * file target), `"append"` creates or appends to one (`>>`, `&>>`),
 * `"input"` reads one (`<`), `"readWrite"` opens one for both and creates it
 * when it is missing (`<>`), `"duplicate"` copies, moves or closes a file
 * descriptor (`2>&1`, `>&2`, `>&-`, `<&0`), `"heredoc"` is `<<` or `<<-`
 * and `"hereString"` is `<<<`.
 *
 * @public
 */
export const ShellRedirectionMode = Schema.Literals(SHELL_REDIRECTION_MODES);

/**
 * The union of {@link (ShellRedirectionMode:variable)} string literals.
 *
 * @public
 */
export type ShellRedirectionMode = typeof ShellRedirectionMode.Type;

/** A `>&` or `<&` target bash reads as a descriptor: digits, then an optional `-` that moves it, or a lone `-`. */
const DESCRIPTOR = /^(?:[0-9]+-?|-)$/;

/**
 * One redirection of a simple command.
 *
 * @remarks
 * `fd` is the file-descriptor prefix when one is written (`2>`), `None`
 * otherwise. `variable` is the name between the braces of `{fd}<file`, where
 * the shell opens a descriptor of its own choice and stores its number in that
 * variable: `fd`, or `a[0]` for an array element. bash 3.2, which macOS ships,
 * reads `{fd}` as a word instead. A subscript that expands (`{a[$i]}<file`) is
 * kept as a word too, and `variable` is `None`. `target` is a {@link ShellHeredoc} for `<<` and `<<-` and a
 * {@link ShellWord} for every other operator, discriminated on `kind`. The
 * one exception is a `<<` inside a `((` the lexer had to treat as two
 * subshells, where it may be an arithmetic shift: there it takes a word
 * target and opens no heredoc, so no line after it is hidden. A
 * redirection with nothing after it records a diagnostic, and its target is
 * an empty word holding one zero-width `opaque` part, so it has no literal.
 * `start` and `end` span the fd or the braces, the operator and the target word (a
 * heredoc's body lies elsewhere in the source).
 *
 * @public
 */
export class ShellRedirection extends Schema.Class<ShellRedirection>("ShellRedirection")({
	fd: Schema.Option(Schema.Number),
	variable: Schema.Option(Schema.String),
	operator: ShellRedirectionOperator,
	target: Schema.Union([ShellWord, ShellHeredoc]),
	start: Schema.Number,
	end: Schema.Number,
}) {
	/**
	 * How the redirection uses its target.
	 *
	 * @remarks
	 * Read from the operator, and for `>&` and `<&` from the target, as bash
	 * 5.3 reads them: a target whose literal is a descriptor number, with an
	 * optional `-` after it, or a lone `-` makes a `"duplicate"`
	 * (`>&2`, `2>&1`, `>&2-`, `>&-`, `>&"2"`). Any other `>&` target is the
	 * file bash writes, `&>` spelled the other way, so `>&out` and `1>&out`
	 * are `"output"`; a target with no literal (`>&$fd`) may be either, so it
	 * is `"output"` too. bash refuses a file target for `<&` and for `>&`
	 * with a descriptor other than 1 ("ambiguous redirect"), so those are
	 * `"duplicate"` and write nothing. See
	 * {@link (ShellRedirectionMode:variable)}.
	 */
	get mode(): ShellRedirectionMode {
		switch (this.operator) {
			case ">":
			case ">|":
			case "&>":
				return "output";
			case ">>":
			case "&>>":
				return "append";
			case "<":
				return "input";
			case "<>":
				return "readWrite";
			case "<<":
			case "<<-":
				return "heredoc";
			case "<<<":
				return "hereString";
			case "<&":
				return "duplicate";
		}
		// `>&`, the one operator whose mode its fd and target decide.
		if (Option.isSome(this.fd) && this.fd.value !== 1) return "duplicate";
		const target = this.target.kind === "word" ? Option.getOrUndefined(this.target.literal) : undefined;
		return target !== undefined && DESCRIPTOR.test(target) ? "duplicate" : "output";
	}

	/**
	 * Whether the redirection may create, truncate or append to a file: its
	 * `mode` is `"output"`, `"append"` or `"readWrite"`.
	 *
	 * @remarks
	 * The file is the target word, which a guard reads with
	 * `ShellWord.literal` or `ShellWord.literalWith`. `/dev/null` counts: the
	 * mode says what the redirection does, not what the file is.
	 */
	get writes(): boolean {
		const mode = this.mode;
		return mode === "output" || mode === "append" || mode === "readWrite";
	}
}
