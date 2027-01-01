// `allCommands({ commandStrings: true })`: what a line runs, through wrappers,
// `bash -c` and `eval`, in one walk.

import { assert, describe, it } from "@effect/vitest";
import { Option } from "effect";
import type * as ShellScript from "../src/ShellScript.js";
import * as ShellSyntax from "../src/ShellSyntax.js";

const walk = (input: string, maxDepth?: number): ShellScript.CommandWalk =>
	ShellSyntax.parse(input).allCommands({ commandStrings: true, ...(maxDepth === undefined ? {} : { maxDepth }) });

const names = (result: ShellScript.CommandWalk): ReadonlyArray<string | null> =>
	result.commands().map((command) => Option.getOrNull(command.name));

describe("ShellScript.allCommands with commandStrings", () => {
	it("reads no command string unless asked", () => {
		const plain = ShellSyntax.parse("bash -c 'git push'; eval \"$x\"").allCommands();
		assert.deepStrictEqual(names(plain), ["bash", "eval"]);
		assert.isFalse(plain.truncated);
		assert.deepStrictEqual(plain.unread, []);
	});

	it.each<readonly [string, ReadonlyArray<string>]>([
		["bash -c 'git push'", ["bash", "git"]],
		["sudo sh -ec 'cd a && git push'", ["sh", "cd", "git"]],
		["eval git push", ["eval", "git"]],
		["env -S 'bash -c \"git push\"'", ["bash", "git"]],
		["bash -c 'env -S \"sh -c git\"'", ["bash", "sh", "git"]],
		["echo $(bash -c 'echo $(git push)')", ["echo", "bash", "echo", "git"]],
		["bash -c \"eval 'zsh -c git'\"", ["bash", "eval", "zsh", "git"]],
	])("%s", (input, expected) => {
		const result = walk(input);
		assert.deepStrictEqual(names(result), expected);
		assert.isFalse(result.truncated);
	});

	it("points a command string's script at the segment that runs it", () => {
		const nested = walk("X; bash -c 'git push'").scripts[1];
		assert.deepStrictEqual(
			[nested?.depth, nested?.parent, nested?.segment, nested?.substitution, nested?.script.source],
			[1, Option.some(0), Option.some(1), Option.none(), "git push"],
		);
	});

	it.each([
		'bash -c "$cmd"',
		"bash $opts -c 'git push'",
		"bash -c",
		'eval "$cmd"',
		"eval -x git",
		"bash -c 'eval \"$1\"' _ 'git push'",
	])("leaves %s unread", (input) => {
		const result = walk(input);
		assert.lengthOf(result.unread, 1);
		assert.isTrue(result.truncated);
	});

	// Each runs `git push` in at least one of bash 5.2, dash, zsh 5.9, ksh93u+m
	// and mksh, which read these options in different ways.
	it.each([
		"zsh -oerrexit -c 'git push'",
		"ksh +oerrexit -c 'git push'",
		"sh -oerrexit -c 'git push'",
		"zsh -O -c 'git push'",
		"zsh -cO 'git push'",
		"ksh -o -c 'git push'",
		"bash +c 'git push'",
		"zsh -c +c 'git push'",
		"bash + -c 'git push'",
		"ksh -c + 'git push'",
		"bash -login -c 'git push'",
		"bash -norc -c 'git push'",
		"bash -rcfile x -c 'git push'",
		"bash --rcfile {/dev/null,-c,'git push'} -c 'echo ok'",
		"bash --init-file $v -c 'echo ok'",
		"zsh --emulate $v -c 'echo ok'",
		"ksh 'git push'",
		"ksh -- 'git push'",
		"sh 'x;git push'",
	])("leaves %s unread, since shells differ on it", (input) => {
		const result = walk(input);
		assert.lengthOf(result.unread, 1);
		assert.isTrue(result.truncated);
	});

	it.each([
		"zsh --emulate sh -c 'git push'",
		"bash -oc errexit 'git push'",
		"ksh -o errexit -c 'git push'",
		"zsh -co errexit 'git push'",
		"bash --rcfile \"$HOME/rc\" -c 'git push'",
	])("reads the script of %s", (input) => {
		const result = walk(input);
		assert.strictEqual(names(result)[1], "git");
		assert.isFalse(result.truncated);
	});

	it.each([
		"ksh build.sh",
		"sh ./a/build-1.sh x",
		"bash 'my build.sh'",
		"bash build.sh",
		"bash",
		"bash --version",
		"git push",
	])("%s takes no command string", (input) => {
		assert.isFalse(walk(input).truncated);
	});

	it("a script that runs its own arguments names no command", () => {
		const command = walk("bash -c '\"$@\"' _ git push").commands()[1];
		assert.isTrue(command !== undefined && Option.isNone(command.name) && command.args.length > 0);
	});

	it("shares the depth cap and records the command it stopped at", () => {
		const input = "bash -c 'eval git'";
		assert.isFalse(walk(input, 2).truncated);
		const capped = walk(input, 1);
		assert.deepStrictEqual(names(capped), ["bash", "eval"]);
		assert.deepStrictEqual(
			capped.unread.map((c) => Option.getOrNull(c.name)),
			["eval"],
		);
		assert.isTrue(walk(input, 0).truncated);
	});

	it("shares the budget: nested evals stop, and so do more than the record limit", { timeout: 60_000 }, () => {
		assert.isTrue(walk(`${"eval ".repeat(5000)}git`, Number.POSITIVE_INFINITY).truncated);
		const many = walk("eval a;".repeat(20_000));
		assert.isTrue(many.truncated);
		assert.isAtMost(many.scripts.length + many.unread.length, 10_001);
		assert.isFalse(walk("eval a;".repeat(9000)).truncated);
	});
});
