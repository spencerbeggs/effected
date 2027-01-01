// ShellRedirection.mode and writes (#1498): which redirections create,
// truncate or append to a file. Each row was checked against GNU bash 5.3:
// `>&word` writes the file `word` unless it is a descriptor number or `-`,
// and only for fd 1 (`2>&file` and `<&file` are "ambiguous redirect").

import { assert, describe, it } from "@effect/vitest";
import type * as ShellRedirection from "../src/ShellRedirection.js";
import * as ShellSyntax from "../src/ShellSyntax.js";

const redirectionOf = (input: string): ShellRedirection.ShellRedirection => {
	const redirection = ShellSyntax.parse(input).segments[0]?.redirections[0];
	if (redirection === undefined) throw new Error(`no redirection in ${JSON.stringify(input)}`);
	return redirection;
};

describe("ShellRedirection.mode and writes", () => {
	it.each([
		["echo > f", "output", true],
		["echo >| f", "output", true],
		["echo &> f", "output", true],
		["echo 2> f", "output", true],
		["echo >> f", "append", true],
		["echo &>> f", "append", true],
		["echo 2>> f", "append", true],
		["cat < f", "input", false],
		["cat <> f", "readWrite", true],
		["cat <<E\nx\nE", "heredoc", false],
		["cat <<-E\nx\nE", "heredoc", false],
		["cat <<< x", "hereString", false],
		["echo >&2", "duplicate", false],
		["echo 2>&1", "duplicate", false],
		["echo 1>&2", "duplicate", false],
		["echo >&-", "duplicate", false],
		["echo >&2-", "duplicate", false],
		["echo >&01", "duplicate", false],
		['echo >&"2"', "duplicate", false],
		["cat <&0", "duplicate", false],
		["cat <&f", "duplicate", false],
		["echo 2>&f", "duplicate", false],
		["echo >&f", "output", true],
		["echo 1>&f", "output", true],
		["echo >&2x", "output", true],
		['echo >&"f 1"', "output", true],
		["echo >&$fd", "output", true],
	])("%s is %s", (input, mode, writes) => {
		const redirection = redirectionOf(input);
		assert.strictEqual(redirection.mode, mode);
		assert.strictEqual(redirection.writes, writes);
	});
});
