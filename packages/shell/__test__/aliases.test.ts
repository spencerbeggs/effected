// Alias expansion in `commands` and `allCommands`. Every expanding row was run
// under bash 5.3, 5.2 and 5.0 with `shopt -s expand_aliases`; an unread row is
// one bash versions read differently, or one the rewrite does not model.

import { assert, describe, it } from "@effect/vitest";
import { Option } from "effect";
import type * as ShellCommand from "../src/ShellCommand.js";
import * as ShellSyntax from "../src/ShellSyntax.js";

type Aliases = Readonly<Record<string, string>>;

const show = (command: ShellCommand.ShellCommand): string =>
	[
		Option.getOrElse(command.name, () => "?"),
		...command.args.map((arg) => Option.getOrElse(arg.literal, () => arg.raw)),
	]
		.join(" ")
		.trim();

const run = (aliases: Aliases, input: string): ReadonlyArray<string> =>
	ShellSyntax.parse(input)
		.commands({ aliases: new Map(Object.entries(aliases)) })
		.map(show);

describe("ShellScript.commands with aliases", () => {
	it("expands nothing unless asked", () => {
		assert.deepStrictEqual(ShellSyntax.parse("c x").commands().map(show), ["c x"]);
		assert.deepStrictEqual(run({}, "c x"), ["c x"]);
	});

	it.each<readonly [Aliases, string, ReadonlyArray<string>]>([
		// Command position, after reserved words, `time` and assignments.
		[{ c: "git commit" }, "c -m x", ["git commit -m x"]],
		[{ c: "Y" }, "X c; c && A=1 c | c", ["X c", "Y", "Y", "Y"]],
		[{ c: "Y" }, "if c; then c; fi", ["Y", "Y", "?"]],
		[{ c: "Y" }, "! c; { c; }; (c)", ["Y", "Y", "?", "Y"]],
		[{ c: "Y" }, "time -p c", ["Y"]],
		[{ c: "Y" }, "coproc c", ["Y"]],
		[{ c: "Y" }, "if [[ c ]] then c; fi", ["Y", "?"]],
		[{ c: "Y" }, "for c in c; do c; done", ["for c in c", "Y", "?"]],
		[{ c: "Y" }, "case c in c) c;; esac", ["case c in", "?", "Y", "?"]],
		// Quoted, escaped or a program's argument: no alias.
		[{ c: "Y" }, "\\c; 'c'; c''; \"c\"", ["c", "c", "c", "c"]],
		[{ c: "Y" }, "sudo c; command c; ./c", ["c", "c", "./c"]],
		[{ c: "Y" }, "c\\\n x", ["Y x"]],
		// A body of several commands takes the arguments on its last one.
		[{ c: "cd a && git push; X" }, "c y", ["cd a", "git push", "X y"]],
		[{ c: "A=1" }, "c x y", ["x y"]],
		[{ c: "A=1", x: "Y" }, "c B=2 x y", ["Y y"]],
		// bash ends the body with a blank: `2` is no descriptor of `>`.
		[{ c: "X 2" }, "c>f", ["X 2"]],
		// Never inside its own expansion.
		[{ ls: "ls --color" }, "ls a", ["ls --color a"]],
		[{ a: "b", b: "a 1" }, "a 2; b 2", ["a 1 2", "b 1 2"]],
		// A trailing blank makes the next word an alias too.
		[{ s: "X ", c: "Y" }, "s c c", ["X Y c"]],
		[{ s: "X", c: "Y" }, "s c", ["X c"]],
		[{ s: "X\t", c: "Y" }, "s c", ["X Y"]],
		[{ s: "X ", c: "Y " }, "s c s", ["X Y X"]],
		[{ s: "X ", c: "Y" }, "s a c", ["X a c"]],
		[{ s: "X ", c: "Y" }, "s 'a' \\b c", ["X a b Y"]],
		[{ s: "X ", c: "Y" }, "s $HOME c", ["X $HOME c"]],
		[{ s: "X ", c: "Y" }, "s >f c", ["X c"]],
		[{ sudo: "sudo ", c: "rm -rf x; Y" }, "sudo c z", ["rm -rf x", "Y z"]],
		[{ s: "X ", c: "b x", b: "Z" }, "s c", ["X Z x"]],
		[{ s: "X ", c: "A=1 b", b: "Z" }, "s d", ["X d"]],
	])("%j: %s", (aliases, input, expected) => {
		assert.deepStrictEqual(run(aliases, input), expected);
	});

	it.each<readonly [string, Aliases, string]>([
		["an open quote", { c: "X 'a" }, "c b'"],
		["a comment", { c: "X #" }, "c b"],
		["a trailing backslash", { c: "X \\" }, "c b"],
		["a trailing operator", { c: "X &&" }, "c b"],
		["a background operator", { c: "X &" }, "c"],
		["a line break", { c: "X\nY" }, "c b"],
		["a heredoc", { c: "X <<E" }, "c\nE"],
		["a group", { c: "(X)" }, "c"],
		["a stray parenthesis", { c: "X )" }, "(c"],
		["a definition", { c: "f() { X; }" }, "c"],
		["a compound command", { c: "if X; then Y; fi" }, "c"],
		["a loop head", { c: "for" }, "c x in y; do z; done"],
		["a test", { c: "[[ x" }, "c ]]"],
		["a case terminator", { c: "X;; b) Y" }, "case a in a) c;; esac"],
		["time alone", { c: "time" }, "c X"],
		["a redirection alone", { c: ">f" }, "c X"],
		["no text", { c: "" }, "c X"],
		["only blanks", { c: "  " }, "c X"],
		["the name of a definition", { c: "Y" }, "c() { X; }"],
		["the name of a coprocess", { c: "Y" }, "coproc c { X; }"],
		["a place after a redirection", { c: "Y" }, ">f c"],
		["a place after an assignment and a redirection", { c: "Y" }, "A=1 >f c"],
		["a blank carried out of an inner alias", { a: "b", b: "X ", c: "Y" }, "a c"],
		["a blank carried past an operator", { s: "X ", c: "Y" }, "s; 'q' c"],
		["a second time", { c: "Y" }, "time time c"],
	])("leaves %s unread: %j %s", (_, aliases, input) => {
		const script = ShellSyntax.parse(input);
		const map = new Map(Object.entries(aliases));
		const command = script.commands({ aliases: map }).find((c) => Option.isNone(c.name) && c.args.length > 0);
		assert.isDefined(command);
		const walk = script.allCommands({ aliases: map });
		assert.include(
			walk.scripts[0]?.script.diagnostics.map((d) => d.code),
			"UnreadAlias",
		);
	});

	it.each([
		["if", "if a; then b; fi"],
		["case", "case a in b) c;; esac"],
		["[[", "[[ a ]]"],
		["time", "time a"],
		["do", "for x in a; do b; done"],
	])("leaves an alias of the reserved word %s unread", (name, input) => {
		const commands = ShellSyntax.parse(input).commands({ aliases: new Map([[name, "X"]]) });
		assert.isTrue(commands.some((c) => Option.isNone(c.name) && c.args[0]?.raw === name));
	});

	it("refuses growth past its bound and nesting past 32, with no name", () => {
		// Each alias doubles the one before it: 2^40 commands.
		const doubling = new Map(Array.from({ length: 40 }, (_, i) => [`a${i}`, `a${i + 1}; a${i + 1}`] as const));
		const commands = ShellSyntax.parse("a0").commands({ aliases: doubling });
		assert.isBelow(commands.length, 20_000);
		assert.isTrue(commands.some((c) => Option.isNone(c.name) && c.args.length > 0));
		const chain = (length: number): ReadonlyMap<string, string> =>
			new Map(Array.from({ length }, (_, i) => [`a${i}`, i === length - 1 ? "git push" : `a${i + 1}`] as const));
		assert.deepStrictEqual(
			ShellSyntax.parse("a0 x")
				.commands({ aliases: chain(32) })
				.map(show),
			["git push x"],
		);
		assert.deepStrictEqual(
			ShellSyntax.parse("a0 x")
				.commands({ aliases: chain(33) })
				.map(show),
			["? a32 x"],
		);
		assert.deepStrictEqual(
			ShellSyntax.parse("a0 x")
				.commands({ aliases: chain(100_000) })
				.map(show),
			["? a32 x"],
		);
	});

	it("resolves no alias through a prototype", () => {
		assert.deepStrictEqual(run({ a: "X" }, "constructor; __proto__"), ["constructor", "__proto__"]);
	});
});

describe("ShellScript.allCommands with aliases", () => {
	const walk = (aliases: Aliases, input: string, commandStrings = true) =>
		ShellSyntax.parse(input).allCommands({ aliases: new Map(Object.entries(aliases)), commandStrings });

	it("holds the expanded text, with offsets into it", () => {
		const result = walk({ c: "git commit" }, "c -m $(c)");
		const [root, nested] = result.scripts;
		assert.strictEqual(root?.script.source, "git commit  -m $(c)");
		assert.strictEqual(nested?.script.source, "git commit ");
		const part = Option.getOrThrow(nested?.substitution ?? Option.none());
		assert.strictEqual(root?.script.source.slice(part.start, part.end), "$(c)");
		assert.deepStrictEqual(result.commands().map(show), ["git commit -m $(c)", "git commit"]);
	});

	it("returns the script itself when it uses no alias", () => {
		const script = ShellSyntax.parse("X c");
		assert.strictEqual(script.allCommands({ aliases: new Map([["c", "Y"]]) }).scripts[0]?.script, script);
	});

	it("reads aliases in an eval, not in a new shell unless it is interactive", () => {
		assert.deepStrictEqual(walk({ c: "Y" }, "eval 'c a'").commands().map(show), ["eval c a", "Y a"]);
		assert.deepStrictEqual(walk({ c: "Y" }, "bash -c c").commands().map(show), ["bash -c c", "c"]);
		assert.deepStrictEqual(walk({ c: "Y" }, "bash -c 'eval c'").commands().map(show), [
			"bash -c eval c",
			"eval c",
			"c",
		]);
		assert.deepStrictEqual(walk({ c: "Y" }, "bash -ic c").commands().map(show), ["bash -ic c", "Y"]);
	});

	it("truncates an alias that reaches itself through a substitution", () => {
		// bash expands it again in each subshell and never stops.
		const result = walk({ a: "X $(a)" }, "a");
		assert.isTrue(result.truncated);
		assert.isAtMost(result.scripts.length, 17);
		assert.isTrue(walk({ a: "X $(a) $(a)" }, "a").truncated);
	});
});
