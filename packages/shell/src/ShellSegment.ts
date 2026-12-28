// A segment: one simple command, split from its neighbours on the control
// operators, with its words, assignments, redirections and source span.

import * as Schema from "effect/Schema";
import { SHELL_OPERATORS, SHELL_SEGMENT_ROLES } from "./internal/raw.js";
import { ShellAssignment } from "./ShellAssignment.js";
import type { ShellHeredoc } from "./ShellHeredoc.js";
import { ShellRedirection } from "./ShellRedirection.js";
import { ShellWord } from "./ShellWord.js";

/**
 * The control operators that join one segment to the next.
 *
 * @remarks
 * `&&`, `||`, `;`, `|`, `|&` (pipe stdout and stderr), `&` (background), the
 * `case` terminators `;;`, `;&` and `;;&`, and `"newline"` for an unquoted
 * line break.
 *
 * @public
 */
export const ShellOperator = Schema.Literals(SHELL_OPERATORS);

/**
 * The union of {@link (ShellOperator:variable)} string literals.
 *
 * @public
 */
export type ShellOperator = typeof ShellOperator.Type;

/**
 * What a segment is.
 *
 * @remarks
 * `"command"` for a simple command. `"conditional"` for the operands of a
 * `[[ … ]]` after a `&&` or `||` inside it split the test into segments:
 * `[[ -f a && a > b ]]` is a `"command"` segment `[[ -f a` and a
 * `"conditional"` one `a > b ]]`. `"casePattern"` for the patterns of a
 * `case` clause, the `a b` of `a|b)`, which bash matches and never runs.
 * `ShellCommand.fromSegment` names no command for the last two, up to a
 * test's `]]`.
 *
 * @public
 */
export const ShellSegmentRole = Schema.Literals(SHELL_SEGMENT_ROLES);

/**
 * The union of {@link (ShellSegmentRole:variable)} string literals.
 *
 * @public
 */
export type ShellSegmentRole = typeof ShellSegmentRole.Type;

/**
 * One simple command of a script.
 *
 * @remarks
 * `assignments` are the leading `NAME=value` words, `words` the command name
 * and its arguments, and `redirections` every redirection wherever it sits on
 * the line. `operator` is the control operator joining this segment to the
 * next, `None` for a last segment with nothing after it.
 *
 * Parentheses end a segment without being operators: the operator a segment
 * reports is the next control operator after it, so in
 * `(cd dir; make) && git commit` the `make` segment reports `&&`.
 * `groupDepth` is the number of `(` open where the segment starts, and
 * `group` the index in `ShellScript.groups` of the innermost one, `None`
 * outside every group, so `(cd a); (rm x)` and `(cd a; rm x)` tell apart.
 * A `case` pattern's `)` and the parentheses inside `[[ … ]]` open and close
 * no group. A segment with no word, assignment or redirection is never
 * produced.
 *
 * `role` says whether the segment is a command, a `[[ … ]]`'s later
 * operands or a `case` clause's patterns (see
 * {@link (ShellSegmentRole:variable)}).
 *
 * `inPipeline` is `true` when the segment runs as part of a pipeline, its
 * own `|` or `|&` or the one before it, or inside a compound command that
 * does (`{ cd a; } | b`, `a | while …; done`, a piped `( … )`, `if`,
 * `case` or `[[ … ]]`). `background` is `true` when it ends in `&` or sits
 * inside a compound command that does. Either way bash runs it in a
 * subshell, so a `cd` in it changes nothing for the segments after it.
 * `background` is also `true` for a `coproc` and the compound command it
 * runs (`coproc NAME { … }`, `coproc ( … )`), which bash runs
 * asynchronously in a subshell. A function body is not marked by how the
 * function is later called.
 *
 * `function` is the index in `ShellScript.functions` of the innermost
 * function definition the segment sits in, its head (`f` of `f()`,
 * `function f`) included, `None` outside every one. bash runs nothing in a
 * definition where it stands: the body runs when the function is called,
 * by a command that names the function, not the body's commands. The
 * segments are still reported, so a guard can refuse a body's commands or
 * skip them by this field (see {@link ShellFunction}).
 *
 * `start` and `end` span the segment's tokens in the source, excluding its
 * operator and any heredoc body.
 *
 * @public
 */
export class ShellSegment extends Schema.Class<ShellSegment>("ShellSegment")({
	words: Schema.Array(ShellWord),
	assignments: Schema.Array(ShellAssignment),
	redirections: Schema.Array(ShellRedirection),
	operator: Schema.Option(ShellOperator),
	groupDepth: Schema.Number,
	group: Schema.Option(Schema.Number),
	function: Schema.Option(Schema.Number),
	role: ShellSegmentRole,
	inPipeline: Schema.Boolean,
	background: Schema.Boolean,
	start: Schema.Number,
	end: Schema.Number,
}) {
	/**
	 * The heredocs this segment's `<<` and `<<-` redirections introduced, in
	 * source order.
	 */
	get heredocs(): ReadonlyArray<ShellHeredoc> {
		const heredocs: Array<ShellHeredoc> = [];
		for (const redirection of this.redirections) {
			if (redirection.target.kind === "heredoc") heredocs.push(redirection.target);
		}
		return heredocs;
	}
}
