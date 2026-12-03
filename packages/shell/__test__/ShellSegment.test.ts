// Segment structure a write guard reads (#1498): `<` and `>` inside `[[ … ]]`,
// `case` patterns and groupDepth, group identity, the segment roles, and
// pipeline and background membership. Each bash claim was checked against
// GNU bash 5.3.

import { assert, describe, it } from "@effect/vitest";
import { Option } from "effect";
import type { ShellSegment } from "../src/index.js";
import { ShellCommand, ShellSyntax } from "../src/index.js";

const segmentsOf = (input: string): ReadonlyArray<ShellSegment> => ShellSyntax.parse(input).segments;

const wordsOf = (segment: ShellSegment): ReadonlyArray<string> => segment.words.map((word) => word.raw);

/** Every redirection at every depth of substitution, as operator and target. */
const redirectionsOf = (input: string): ReadonlyArray<string> =>
	ShellSyntax.parse(input)
		.allCommands()
		.scripts.flatMap(({ script }) =>
			script.segments.flatMap((segment) =>
				segment.redirections.map((r) => `${r.operator}${r.target.kind === "word" ? r.target.raw : "<heredoc>"}`),
			),
		);

const namesOf = (input: string): ReadonlyArray<string | null> =>
	ShellSyntax.parse(input)
		.commands()
		.map((command) => Option.getOrNull(command.name));

describe("< and > inside [[ … ]]", () => {
	it.each([
		["a string comparison", "[[ $x > y ]]"],
		["a comparison after &&", "[[ -f a && a > /ro/b ]]"],
		["a comparison after ||", "[[ -f a || a < b ]]"],
		["glued to its operands", "[[ a>b ]]"],
		["inside parentheses", "[[ ( a < b ) ]]"],
		["across a newline after &&", "[[ a &&\n b > c ]]"],
		["inside a command substitution", "echo $([[ a > b ]])"],
	])("%s is an operator word, not a redirection", (_, input) => {
		assert.deepStrictEqual(redirectionsOf(input), []);
	});

	it("keeps the operator as a word of the test", () => {
		const [segment] = segmentsOf("[[ $x > y ]]");
		assert.deepStrictEqual(wordsOf(segment as ShellSegment), ["[[", "$x", ">", "y", "]]"]);
	});

	it.each([
		["after ]]", "[[ a ]] > f", [">f"]],
		["in the command after the test", "[[ a ]] && echo x > f", [">f"]],
		["after a test run into then", "if [[ a && b > c ]] then echo x > f; fi", [">f"]],
		// bash rejects these as syntax errors; the parse over-reports rather than hides.
		["an append, which [[ rejects", "[[ a >> b ]]", [">>b"]],
		["a descriptor redirection, which [[ rejects", "[[ a 2> b ]]", [">b"]],
		["after a newline that ends the test", "[[ a\n> b ]]", [">b"]],
		["after a ; that ends the test", "[[ a ; ]] > f", [">f"]],
	])("a redirection %s stays a redirection", (_, input, expected) => {
		assert.deepStrictEqual(redirectionsOf(input), expected);
	});

	it("opens no group for its parentheses", () => {
		const script = ShellSyntax.parse("[[ ( a < b ) && ( c ) ]]; rm x");
		assert.deepStrictEqual(
			script.segments.map((s) => s.groupDepth),
			[0, 0, 0],
		);
		assert.strictEqual(script.groups.length, 0);
	});

	it("still reads a process substitution", () => {
		assert.deepStrictEqual(
			ShellSyntax.parse("[[ -n <(cmd) ]]")
				.substitutions()
				.map((s) => s.body),
			["cmd"],
		);
	});

	it("marks the segments after && and || as the test's, which name no command", () => {
		const script = ShellSyntax.parse("[[ -f a && a > b || c ]] && rm d");
		assert.deepStrictEqual(
			script.segments.map((s) => s.role),
			["command", "conditional", "conditional", "command"],
		);
		assert.deepStrictEqual(namesOf("[[ -f a && a > b || c ]] && rm d"), ["[[", null, null, "rm"]);
		const continued = ShellCommand.fromSegment(script.segments[1] as ShellSegment);
		assert.deepStrictEqual(continued.args, []);
		assert.deepStrictEqual(
			continued.evaluated.map((w) => w.raw),
			["a", ">", "b"],
		);
	});

	it("names the command after the test's ]] in a later segment", () => {
		assert.deepStrictEqual(namesOf("if [[ a && b ]] then rm c; fi"), ["[[", "rm", null]);
	});
});

describe("case", () => {
	it("keeps a pattern's ) from closing a group", () => {
		const script = ShellSyntax.parse("(cd d; case x in a) true;; esac; rm a.md); rm b.md");
		assert.deepStrictEqual(
			script.segments.map((s) => [wordsOf(s).join(" "), s.groupDepth]),
			[
				["cd d", 1],
				["case x in", 1],
				["a", 1],
				["true", 1],
				["esac", 1],
				["rm a.md", 1],
				["rm b.md", 0],
			],
		);
	});

	it("reads | between patterns as a separator, not a pipe", () => {
		const script = ShellSyntax.parse("case x in a|b) echo;; (c) x;; esac");
		assert.deepStrictEqual(
			script.segments.map((s) => [wordsOf(s).join(" "), Option.getOrNull(s.operator), s.role, s.groupDepth]),
			[
				["case x in", null, "command", 0],
				["a b", null, "casePattern", 0],
				["echo", ";;", "command", 0],
				["c", null, "casePattern", 0],
				["x", ";;", "command", 0],
				["esac", null, "command", 0],
			],
		);
		assert.isFalse(script.segments.some((s) => s.inPipeline));
	});

	it("names no command for a pattern", () => {
		assert.deepStrictEqual(namesOf("case x in rm) git commit;; esac"), ["case", null, "git", null]);
	});

	it.each([
		["a last clause with no ;;", "case x in a) echo a; esac; rm b", ["case", null, "echo", null, "rm"]],
		["in as the subject and a pattern", "case in in in) echo;; esac", ["case", null, "echo", null]],
		["a nested case", "case x in a) case y in b) echo;; esac;; esac", ["case", null, "case", null, "echo", null, null]],
		["a group in a clause", "case x in a) (cd d; rm e);; esac", ["case", null, "cd", "rm", null]],
		[
			";& and ;;& terminators",
			"case x in a) echo;& b) echo;;& c) echo;; esac",
			["case", null, "echo", null, "echo", null, "echo", null],
		],
	])("reads %s", (_, input, expected) => {
		assert.deepStrictEqual(namesOf(input), expected);
	});

	it("reads a substitution in a pattern", () => {
		assert.deepStrictEqual(
			ShellSyntax.parse("case x in $(cmd)) echo;; esac")
				.substitutions()
				.map((s) => s.body),
			["cmd"],
		);
	});

	it.each([
		["$( … )", "echo $(case x in a) echo hi;; esac); rm b"],
		["$( … ) in double quotes", 'echo "$(case x in a) echo hi;; esac)"; rm b'],
		["<( … )", "cat <(case x in a) echo hi;; esac); rm b"],
		["a nested case", "echo $(case x in a) case y in b) echo hi;; esac;; esac); rm b"],
		["a pattern with ( and |", "echo $(case x in (a|b) echo hi;; esac); rm b"],
		["a last clause with no ;;", "echo $(case x in a) echo hi; esac); rm b"],
		["a second clause", "echo $(case x in a) b;; c) d;; esac); rm b"],
		["a ;& terminator", "echo $(case x in a) b;& c) d;; esac); rm b"],
		["a ;;& terminator", "echo $(case x in a) b;;& c) d;; esac); rm b"],
		["a case after a reserved word", "echo $(! case x in a) b;; c) d;; esac); rm b"],
	])("in %s, ends the substitution at its own )", (_, input) => {
		const script = ShellSyntax.parse(input);
		assert.deepStrictEqual(script.diagnostics, []);
		const [substitution] = script.substitutions();
		assert.match(substitution?.body ?? "", /esac$/);
		const last = script.segments[script.segments.length - 1] as ShellSegment;
		assert.deepStrictEqual([wordsOf(last), last.groupDepth], [["rm", "b"], 0]);
	});

	it.each([
		["an argument", "echo $(echo case x in a) b", "echo case x in a"],
		["part of a word", "echo $({case x in a) b", "{case x in a"],
	])("is no case as %s in a substitution", (_, input, body) => {
		assert.deepStrictEqual(
			ShellSyntax.parse(input)
				.substitutions()
				.map((s) => s.body),
			[body],
		);
	});

	it("reads esac after a pattern separator as a pattern", () => {
		assert.deepStrictEqual(namesOf("case x in a|esac) rm x;; esac; rm y"), ["case", null, "rm", null, "rm"]);
	});

	it("ends a case left open with the group around it", () => {
		// bash rejects `(case)`; a later group at the same depth reads no
		// subject, `in` or pattern from it.
		assert.deepStrictEqual(
			segmentsOf("(case); (x in a) y); z").map((s) => [wordsOf(s).join(" "), s.groupDepth, s.role]),
			[
				["case", 1, "command"],
				["x in a", 1, "command"],
				["y", 0, "command"],
				["z", 0, "command"],
			],
		);
	});
});

describe("group identity", () => {
	it("tells separate groups from one group", () => {
		const apart = segmentsOf("(cd a); (rm x)");
		const together = segmentsOf("(cd a; rm x)");
		assert.deepStrictEqual(
			apart.map((s) => Option.getOrNull(s.group)),
			[0, 1],
		);
		assert.deepStrictEqual(
			together.map((s) => Option.getOrNull(s.group)),
			[0, 0],
		);
	});

	it("lists every group with its span and parent", () => {
		const script = ShellSyntax.parse("(a; (b); c) && (d");
		assert.deepStrictEqual(
			script.groups.map((g) => [g.start, g.end, Option.getOrNull(g.parent), g.closed]),
			[
				[0, 11, null, true],
				[4, 7, 0, true],
				[15, 17, null, false],
			],
		);
		assert.deepStrictEqual(
			script.segments.map((s) => [Option.getOrNull(s.group), s.groupDepth]),
			[
				[0, 1],
				[1, 2],
				[0, 1],
				[2, 1],
			],
		);
	});

	it("opens no group for a function definition's ()", () => {
		const script = ShellSyntax.parse("f() { cd x; }; rm y");
		assert.deepStrictEqual(script.groups, []);
		assert.isTrue(script.segments.every((s) => s.groupDepth === 0 && Option.isNone(s.group)));
	});

	it("gives a segment outside every group no group", () => {
		assert.deepStrictEqual(
			segmentsOf("a; (b); c").map((s) => Option.getOrNull(s.group)),
			[null, 0, null],
		);
	});
});

describe("pipeline and background membership", () => {
	const membership = (input: string): ReadonlyArray<ReadonlyArray<string | boolean>> =>
		segmentsOf(input).map((s) => [wordsOf(s).join(" "), s.inPipeline, s.background]);

	it.each([
		[
			"a pipeline",
			"cd a | b; c",
			[
				["cd a", true, false],
				["b", true, false],
				["c", false, false],
			],
		],
		[
			"|&",
			"cd a |& b",
			[
				["cd a", true, false],
				["b", true, false],
			],
		],
		[
			"a pipe across a newline",
			"cd a |\n b",
			[
				["cd a", true, false],
				["b", true, false],
			],
		],
		[
			"a background command",
			"cd a & b",
			[
				["cd a", false, true],
				["b", false, false],
			],
		],
		[
			"&& and ||",
			"cd a && b || c",
			[
				["cd a", false, false],
				["b", false, false],
				["c", false, false],
			],
		],
		[
			"a piped brace group",
			"{ cd a; b; } | c",
			[
				["{ cd a", true, false],
				["b", true, false],
				["}", true, false],
				["c", true, false],
			],
		],
		[
			"a loop at a pipe's end",
			"a | while read l; do cd x; done; y",
			[
				["a", true, false],
				["while read l", true, false],
				["do cd x", true, false],
				["done", true, false],
				["y", false, false],
			],
		],
		[
			"a background if",
			"if a; then cd b; fi & c",
			[
				["if a", false, true],
				["then cd b", false, true],
				["fi", false, true],
				["c", false, false],
			],
		],
		[
			"a background group",
			"(cd a; b) & c",
			[
				["cd a", false, true],
				["b", false, true],
				["c", false, false],
			],
		],
		[
			"a piped group",
			"(cd a; b) | c",
			[
				["cd a", true, false],
				["b", true, false],
				["c", true, false],
			],
		],
		[
			"a brace group that is not piped",
			"{ cd a; } && b | c",
			[
				["{ cd a", false, false],
				["}", false, false],
				["b", true, false],
				["c", true, false],
			],
		],
		[
			"a ;& case terminator",
			"case x in a) cd b;& c) d;; esac",
			[
				["case x in", false, false],
				["a", false, false],
				["cd b", false, false],
				["c", false, false],
				["d", false, false],
				["esac", false, false],
			],
		],
	])("%s", (_, input, expected) => {
		assert.deepStrictEqual(membership(input), expected);
	});
});
