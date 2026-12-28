// trailing-spaces: no trailing whitespace at line ends — except
// inside scalar content, where trailing whitespace is part of the parsed
// value (a recorded divergence from yamllint, which flags content too; a
// layout rule must not corrupt values, and its fix certainly must not).

import * as Schema from "effect/Schema";
import { YamlEdit } from "../../YamlEdit.js";
import type { YamlRule } from "../../YamlLintRule.js";
import { YamlLintDiagnostic, YamlLintSeverity } from "../../YamlLintRule.js";
import { insideComposedScalar, insideScalarSpan } from "./util.js";

/** Options for `trailing-spaces` (severity only — nothing to tune). */
export const trailingSpacesOptions = Schema.Struct({
	severity: Schema.optionalKey(YamlLintSeverity),
});

/** Trailing spaces or tabs at the end of a line, with a deleting fix. */
export const trailingSpaces: YamlRule = {
	id: "trailing-spaces",
	check: (ctx) => {
		const out: Array<YamlLintDiagnostic> = [];
		for (const line of ctx.lines) {
			// Line text excludes the terminator (CRLF's `\r` included), so a
			// plain end-of-text match sees exactly the trailing run; the fix span
			// stays in source coordinates and never touches the terminator.
			const match = /[ \t]+$/.exec(line.text);
			if (match === null) continue;
			const runOffset = line.offset + match.index;
			// Trailing whitespace inside scalar content is the value's business.
			// The token check covers block scalars; the composer check covers
			// a multi-line plain or quoted scalar the lexer splits into several
			// tokens, whose blank lines are content (`b\r \n  c` is `"b\nc"`, and
			// deleting the space fuses CR and LF into one break: `"b c"`).
			if (insideScalarSpan(ctx.tokens, runOffset) || insideComposedScalar(ctx, runOffset)) continue;
			out.push(
				new YamlLintDiagnostic({
					rule: "trailing-spaces",
					severity: "error",
					message: "Trailing whitespace",
					offset: runOffset,
					length: match[0].length,
					line: line.number,
					character: match.index,
					fix: YamlEdit.make({ offset: runOffset, length: match[0].length, content: "" }),
				}),
			);
		}
		return out;
	},
};
