// eof-newline: a non-empty document must end with a newline. The fix
// inserts one — a zero-length surgical edit at end-of-input.

import * as Schema from "effect/Schema";
import { YamlEdit } from "../edit.js";
import type { Rule } from "../lintRule.js";
import { Diagnostic, Severity } from "../lintRule.js";
import { endsWithLineBreak } from "./util.js";

/** Options for `eof-newline` (severity only — nothing to tune). */
export const eofNewlineOptions = Schema.Struct({
	severity: Schema.optionalKey(Severity),
});

/** A missing final newline, with an inserting fix. */
export const eofNewline: Rule = {
	id: "eof-newline",
	check: (ctx) => {
		if (ctx.text.length === 0 || endsWithLineBreak(ctx.text)) return [];
		const lastLine = ctx.lines[ctx.lines.length - 1];
		if (lastLine === undefined) return [];
		return [
			new Diagnostic({
				rule: "eof-newline",
				severity: "error",
				message: "No newline at end of file",
				offset: ctx.text.length,
				length: 0,
				line: lastLine.number,
				character: lastLine.text.length,
				fix: YamlEdit.make({ offset: ctx.text.length, length: 0, content: "\n" }),
			}),
		];
	},
};
