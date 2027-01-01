// `env -S`: its string is split by env's own rules, not the shell's. Every
// row was run through GNU env (coreutils 9.7 in Debian, 9.12) and macOS's BSD
// env; `null` is a string at least one of them rejects.

import { assert, describe, it } from "@effect/vitest";
import { Option } from "effect";
import * as ShellCommand from "../src/ShellCommand.js";
import * as ShellSyntax from "../src/ShellSyntax.js";
import * as ShellWord from "../src/ShellWord.js";

const resolve = (input: string): ShellCommand.ShellCommand => {
	const [segment] = ShellSyntax.parse(input).segments;
	assert.isDefined(segment);
	return ShellCommand.fromSegment(segment as NonNullable<typeof segment>);
};

/** The command and its arguments' literals; a name of `null` is unresolved. */
const argv = (input: string): ReadonlyArray<string | null> => {
	const command = resolve(input);
	return [Option.getOrNull(command.name), ...command.args.map((arg) => Option.getOrNull(arg.literal))];
};

/** `text` as the string of `env -S`, quoted so the shell passes it unchanged. */
const split = (text: string): ReadonlyArray<string | null> | null => {
	const command = resolve(`env -S 'X ${text.replaceAll("'", "'\\''")}'`);
	return Option.isNone(command.name) ? null : command.args.map((arg) => Option.getOrNull(arg.literal));
};

describe("env -S reaches the command in every spelling", () => {
	it.each([
		["env -S 'git push' x"],
		["env -S'git push' x"],
		["env -iS 'git push' x"],
		["env -iS'git push' x"],
		["env -u HOME -vS 'git push' x"],
		["env --split-string='git push' x"],
		["env --split-string 'git push' x"],
		["env --s='git push' x"],
		["/usr/bin/env -S 'git push' x"],
		['env -S "git push" x'],
		["env -S git\\ push x"],
		["env -S $'git\\tpush' x"],
		["env -S '' git push x"],
		["env -S '# note' git push x"],
		["env -S A=1 git push x"],
		["env -S -u HOME git push x"],
		["env -S -- git push x"],
		["env -S -- A=1 git push x"],
		["env -S 'A=1 git' push x"],
		["env -S '-iu HOME git push' x"],
		["env -S'-S \"git push\"' x"],
		["env -S-S-Sgit push x"],
		["env -S 'env -S \"git push\"' x"],
		["env -S 'sudo -u root git push' x"],
		["sudo env -S 'nohup git push' x"],
	])("%s", (input) => {
		assert.deepStrictEqual(argv(input), ["git", "push", "x"]);
	});

	it("lists env once however many strings it splits", () => {
		assert.deepStrictEqual(resolve("env -S-S-Sgit push").wrappers, ["env"]);
		assert.deepStrictEqual(resolve("env -S 'sudo git push'").wrappers, ["env", "sudo"]);
	});

	it("reads no -S after the options, where it is the command or an argument", () => {
		assert.deepStrictEqual(argv("env A=1 -S 'git push'"), ["-S", "git push"]);
		assert.deepStrictEqual(argv("env -- -S 'git push'"), ["-S", "git push"]);
		assert.deepStrictEqual(argv("env grep -S 'git push'"), ["grep", "-S", "git push"]);
		// sudo's -S reads a password: it takes no string.
		assert.deepStrictEqual(argv("sudo -S 'git push'"), ["git push"]);
	});

	it("does not read a split word as shell text", () => {
		// `time` in the string is a program, so `A=1` is its command, and nothing is an assignment.
		assert.deepStrictEqual(argv("env -SA=1\\ time\\ A=1\\ git"), ["A=1", "git"]);
		assert.deepStrictEqual(argv("env -S 'X && git push $(cmd)'").slice(0, 1), [null]);
		assert.deepStrictEqual(argv("env -S 'X && {a,b} *'"), ["X", "&&", "{a,b}", "*"]);
	});
});

describe("env -S splits by env's rules", () => {
	it.each<readonly [string, ReadonlyArray<string | null> | null]>([
		["a b", ["a", "b"]],
		[" a \t\n\v\f\r b ", ["a", "b"]],
		["'a b' \"c d\"", ["a b", "c d"]],
		["a'b'\"c\"", ["abc"]],
		["'' \"\"", ["", ""]],
		["a\\_b", ["a", "b"]],
		['"a\\_b"', ["a b"]],
		["'a\\_b'", ["a\\_b"]],
		["a\\tb\\nc\\rd\\fe\\vf", ["a\tb\nc\rd\fe\vf"]],
		["'a\\tb'", ["a\\tb"]],
		["'a\\'b\\\\c'", ["a'b\\c"]],
		['"a\\"b\\\'c"', ["a\"b'c"]],
		["\\# \\$X \\\\ \\\" \\'", ["#", "$X", "\\", '"', "'"]],
		["a # b", ["a"]],
		["a#b", ["a#b"]],
		["a\\_# b", ["a"]],
		["'' # b", [""]],
		["''# b", ["#", "b"]],
		["a\\c b", ["a"]],
		["a \\cb", ["a"]],
		["'$X ${X}'", ["$X ${X}"]],
		["$X", null],
		["$", null],
		["$(cmd)", null],
		["${X:-y}", null],
		["${1}", null],
		["'a", null],
		['"a', null],
		['"a\\cb"', null],
		["a\\", null],
		["a\\q", null],
		["a\\0", null],
		// A comment when U is unset, text when it is not.
		["${U}# b", null],
		["${U}${V}# b", null],
		['"${U}"# b', [null, "b"]],
		["a${U}# b", [null, "b"]],
		// BSD env takes these two; GNU rejects them.
		["a\\ b", null],
		["a\\\nb", null],
	])("%j", (text, expected) => {
		assert.deepStrictEqual(split(text), expected);
	});

	it("keeps a ${NAME} argument with no literal, whatever variables the caller knows", () => {
		const command = resolve("env -S 'git push ${REMOTE} a${B}' main");
		assert.deepStrictEqual(Option.getOrNull(command.name), "git");
		const vars = new Map([
			["REMOTE", "origin"],
			["B", "b"],
		]);
		// env reads its own environment, which holds only what the shell exported.
		assert.deepStrictEqual(
			command.args.map((arg) => Option.getOrNull(ShellWord.literalWith(arg, vars))),
			["push", null, null, "main"],
		);
	});

	it.each([
		["the string is not known", 'env -S "$x" git'],
		["the string is not known", "env -S git$x push"],
		["the string is missing", "env -S"],
		["the string is missing", "env -iS"],
		["env rejects the string", "env -S 'git $X'"],
		["a ${NAME} names the command", "env -S '${X} push'"],
		["a ${NAME} comes before the command", "env -S 'A=${X} git push'"],
		["a ${NAME} is an option's value", "env -S '-u ${X} git push'"],
	])("has no name when %s: %s", (_, input) => {
		const command = resolve(input);
		assert.isTrue(Option.isNone(command.name));
		assert.isAbove(command.args.length, 0);
	});

	it("gives a split word the span of its string and its own text", () => {
		const input = "env -S 'git \"a b\"' x";
		const command = resolve(input);
		assert.deepStrictEqual(
			command.args.map(({ start, end, raw, joined }) => [input.slice(start, end), raw, joined]),
			[
				["'git \"a b\"'", '"a b"', '"a b"'],
				["x", "x", "x"],
			],
		);
	});

	it("splits sixteen strings and no more", () => {
		assert.strictEqual(argv(`env ${"-S-i ".repeat(16)}git`)[0], "git");
		assert.strictEqual(argv(`env ${"-S-i ".repeat(17)}git`)[0], null);
		assert.strictEqual(argv(`env ${"-S".repeat(16)}git`)[0], "git");
		assert.strictEqual(argv(`env ${"-S".repeat(17)}git`)[0], null);
	});
});
