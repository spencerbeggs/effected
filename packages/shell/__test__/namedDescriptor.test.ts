// `{fd}< file` stores the descriptor bash opens in a variable. Each row was
// checked against bash 5.3; bash 3.2 has no such redirection and reads `{fd}`
// as a word.

import { assert, describe, it } from "@effect/vitest";
import { Option } from "effect";
import type { ShellCommand } from "../src/index.js";
import { ShellSyntax } from "../src/index.js";

const first = (input: string): ShellCommand => ShellSyntax.parse(input).commands()[0] as ShellCommand;

const read = (input: string) => {
	const command = first(input);
	return {
		name: Option.getOrNull(command.name),
		args: command.args.map((word) => word.raw),
		variables: command.segment.redirections.map(({ variable }) => Option.getOrNull(variable)),
	};
};

describe("a redirection that names its descriptor", () => {
	it.each<readonly [string, string]>([
		["{fd}</dev/null git push", "fd"],
		["{fd}<<<x git push", "fd"],
		["{fd}>out git push", "fd"],
		["{fd}>>out git push", "fd"],
		["{fd}<>out git push", "fd"],
		["{fd}>&2 git push", "fd"],
		["{_f1}</dev/null git push", "_f1"],
		["{a[0]}</dev/null git push", "a[0]"],
		["{a[1+1]}</dev/null git push", "a[1+1]"],
		['{a["0"]}</dev/null git push', 'a["0"]'],
		["{a[b]}</dev/null git push", "a[b]"],
		["{a[b[0]]}</dev/null git push", "a[b[0]]"],
		["{a['x y']}</dev/null git push", "a['x y']"],
		['{a["]"]}</dev/null git push', 'a["]"]'],
		["{a[\\]]}</dev/null git push", "a[\\]]"],
		["{a[{x}]}</dev/null git push", "a[{x}]"],
		["{f\\\nd\\\n}\\\n</dev/null git push", "fd"],
		["X=1 {fd}</dev/null git push", "fd"],
		["{fd}</dev/null X=1 git push", "fd"],
		["if {fd}</dev/null git push; then :; fi", "fd"],
		["git {fd}</dev/null push", "fd"],
		["git push {fd}</dev/null", "fd"],
	])("%j runs git", (input, variable) => {
		assert.deepStrictEqual(read(input), { name: "git", args: ["push"], variables: [variable] });
	});

	it.each<readonly [string, string | null]>([
		["{fd} </dev/null git push", "{fd}"],
		["'{fd}'</dev/null git push", "{fd}"],
		["\\{fd}</dev/null git push", "{fd}"],
		['{"fd"}</dev/null git push', "{fd}"],
		["{1a}</dev/null git push", "{1a}"],
		["{}</dev/null git push", "{}"],
		["{a[]}</dev/null git push", "{a[]}"],
		["{a}{b}</dev/null git push", "{a}{b}"],
		["x{fd}</dev/null git push", "x{fd}"],
		["{fd}&>out git push", "{fd}"],
		// Known only when it runs, so the command has no name to trust.
		["{a[$z]}</dev/null git push", null],
		['{a["$z"]}</dev/null git push', null],
		["{fd}<(git push) x", null],
	])("%j names no descriptor", (input, name) => {
		const command = first(input);
		assert.strictEqual(Option.getOrNull(command.name), name);
		assert.isTrue(command.segment.redirections.every(({ variable }) => Option.isNone(variable)));
	});

	it("spans the braces, and leaves fd to a written number", () => {
		const input = "ls 2>&1 {fd}>out";
		const [numbered, named] = first(input).segment.redirections;
		assert.deepStrictEqual([numbered?.fd, numbered?.variable], [Option.some(2), Option.none()]);
		assert.deepStrictEqual([named?.fd, named?.variable], [Option.none(), Option.some("fd")]);
		assert.strictEqual(input.slice(named?.start, named?.end), "{fd}>out");
		assert.strictEqual(named?.writes, true);
	});

	it("keeps the commands a subscript runs", () => {
		const commands = ShellSyntax.parse("{a[$(git push)]}</dev/null ls").allCommands().commands();
		assert.include(
			commands.map(({ name }) => Option.getOrNull(name)),
			"git",
		);
	});

	it("still finds the command a `[[` test or a group holds", () => {
		assert.deepStrictEqual(read("[[ {fd}< x ]] && git push"), {
			name: "[[",
			args: ["{fd}", "<", "x", "]]"],
			variables: [],
		});
		const names = ShellSyntax.parse("{ git push; } {fd}</dev/null; ls")
			.commands()
			.map(({ name }) => Option.getOrNull(name));
		assert.include(names, "git");
		assert.notInclude(names, "{fd}");
	});
});
