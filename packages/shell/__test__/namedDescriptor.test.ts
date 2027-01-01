// `{fd}< file` stores the descriptor bash opens in a variable. Each row was
// checked against bash 5.3; bash 3.2 has no such redirection and reads `{fd}`
// as a word.

import { assert, describe, it } from "@effect/vitest";
import { Option } from "effect";
import type * as ShellCommand from "../src/ShellCommand.js";
import * as ShellSyntax from "../src/ShellSyntax.js";

const first = (input: string): ShellCommand.ShellCommand =>
	ShellSyntax.parse(input).commands()[0] as ShellCommand.ShellCommand;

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
		// A `$` that expands nothing still leaves a word, which bash 5.3 reads as a descriptor.
		['{a[$"0"]}</dev/null git push', null],
		['{a[$"x"]}>out git push', null],
		["{a[$'x']}</dev/null git push", null],
		["{a[$]}</dev/null git push", null],
		['{a["$"]}</dev/null git push', null],
		['{a[\\\n$"0"]}\\\n</dev/null git push', null],
		['nohup {a[$"0"]}</dev/null git push', null],
		['env -u {a[$"0"]}</dev/null git push', null],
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

	// bash 3.2 gives the wrapper's option `{fd}` as its value and runs git, where bash 5.3 runs push.
	it.each([
		"env -u {fd}</dev/null git push",
		"exec -a {fd}</dev/null git push",
		"sudo -p {fd}</dev/null git push",
		"nohup env -u {fd}</dev/null git push",
	])("%j has no name, since the shells run different commands", (input) => {
		assert.strictEqual(read(input).name, null);
	});

	// No name and no arguments would say that nothing runs, and bash 3.2 runs these.
	it.each<readonly [string, ReadonlyArray<string>]>([
		["env -u {fd}</dev/null ./deploy.sh", ["./deploy.sh"]],
		["exec -a {fd}</dev/null ./deploy.sh", ["./deploy.sh"]],
		["sudo -p {fd}</dev/null reboot", ["reboot"]],
		["env -u {fd}</dev/null bash <<< 'git push'", ["bash"]],
		["env -u {fd}</dev/null --split-s='git push'", ["git", "push"]],
		["env -u {fd}</dev/null git push", ["push"]],
	])("%j keeps the words another shell may run", (input, args) => {
		const { name, args: found } = read(input);
		assert.deepStrictEqual([name, found], [null, args]);
	});

	// bash 5.3 passes only `push`, so the words cannot say which argument is the subcommand.
	it.each<readonly [string, ReadonlyArray<string>]>([
		['git {a[$"0"]}</dev/null push', ["git", '{a[$"0"]}', "push"]],
		["git {a[$i]}</dev/null push", ["git", "{a[$i]}", "push"]],
		["git push {a[$i]}</dev/null", ["git", "push", "{a[$i]}"]],
		["env git {a[$i]}</dev/null push", ["git", "{a[$i]}", "push"]],
	])("%j has no name, since an argument may be a descriptor", (input, args) => {
		const { name, args: found } = read(input);
		assert.deepStrictEqual([name, found], [null, args]);
	});

	it("keeps the name when the word before a redirection is an ordinary argument", () => {
		assert.strictEqual(read("git {a[$i]} </dev/null push").name, "git");
	});

	it.each(["exec {fd}</dev/null", "exec {fd}<&-", "env {fd}</dev/null", "{fd}</dev/null", "env -u {fd}</dev/null"])(
		"%j runs nothing",
		(input) => {
			const { name, args } = read(input);
			assert.deepStrictEqual([name, args], [null, []]);
		},
	);

	it.each([
		"nohup {fd}</dev/null git push",
		"env {fd}</dev/null git push",
		"env -u X {fd}</dev/null git push",
		"env -u X git {fd}</dev/null push",
		"env -u {fd} git push </dev/null",
		"env -S 'git push' {fd}</dev/null",
	])("%j still runs git", (input) => {
		assert.strictEqual(read(input).name, "git");
	});

	// bash keeps the quotes of an indexed array's subscript and expands what is between them.
	it.each([
		"{a['$(git push)']}</dev/null ls",
		"echo x {a['$(git push)']}</dev/null",
		"{a['`git push`']}</dev/null ls",
		'{a["\\$(git push)"]}</dev/null ls',
		"{a[\\$x]}</dev/null ls",
	])("%j reports the quoted substitution", (input) => {
		const codes = ShellSyntax.parse(input).diagnostics.map(({ code }) => code);
		assert.include(codes, "QuotedSubstitutionInExpansion");
	});

	// The command lost its name to the descriptor, so the walk must still say that it did not read the string.
	it.each([
		"bash -c 'git push' {a[$i]}</dev/null",
		"bash {a[$i]}</dev/null -c 'git push'",
		"sudo /bin/bash -c 'git push' {a[$i]}</dev/null",
		"eval 'git push' {a[$i]}<f",
		"eval 'git push' {fd}<f",
		"{a[$i]}<f eval 'git push'",
		"{a[$i]}<f bash -c 'git push'",
		"sudo -u {fd}<f root bash -c 'git push'",
	])("%j leaves its command string unread", (input) => {
		const walk = ShellSyntax.parse(input).allCommands({ commandStrings: true });
		assert.isTrue(walk.truncated);
		assert.strictEqual(walk.unread.length, 1);
	});

	it("leaves a shell's input unread when an argument may be a descriptor", () => {
		const input = "bash {a[$i]}<<E\ngit push\nE";
		assert.isTrue(ShellSyntax.parse(input).allCommands({ shellInput: true }).truncated);
	});

	it.each(["git {a[$i]}<f push", "echo bash {a[$i]}<f", "{a[$i]}<f git commit -m eval"])(
		"control: %j runs no command string",
		(input) => {
			assert.isFalse(ShellSyntax.parse(input).allCommands({ shellInput: true }).truncated);
		},
	);

	it("reports nothing for a word that is no descriptor, or a subscript that is static", () => {
		for (const input of ["echo {a['$x']} </dev/null", "{a['x y']}</dev/null ls", "{a[$x]}</dev/null ls"]) {
			assert.deepStrictEqual(ShellSyntax.parse(input).diagnostics, [], input);
		}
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
