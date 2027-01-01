// @module-tag hostile
// Hostile input: the parse must return for every string, never throw, and
// stay linear in the input length. Nesting depth lives on explicit stacks, so
// a megabyte of openers is one pass, not a stack overflow or a quadratic scan.

import { assert, describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import { Option } from "effect";
import type * as ShellScript from "../src/ShellScript.js";
import * as ShellSyntax from "../src/ShellSyntax.js";

const MEGABYTE = 1 << 20;

const repeatTo = (unit: string, length: number): string =>
	unit.repeat(Math.ceil(length / unit.length)).slice(0, length);

/** The size growth is measured to: 64 KiB, from a quarter of that. */
const MEASURED = MEGABYTE / 16;

/**
 * The growth ratio of a parse from `build(from)` to `build(4 * from)`, `from` a quarter of `MEASURED` unless given, as
 * `Growth.measure` times it, with `label` (the unit, for a check defined in the loop below) named in any message it
 * fails with: linear
 * is near 4, quadratic near 16. Each size is the fastest of five CPU-time samples, a sample shorter than 5 ms is a
 * batch of repeats, so a fast parse is measured on real work and not on timer noise, and a ratio of 10 or more is
 * measured again, over two seconds of CPU, so one pause cannot fail a linear parse, while a quadratic one fails every
 * round. `full.script` is the parse of the whole megabyte, for the units that read it.
 *
 * Growth is measured to 64 KiB, not to the megabyte the unit parses: a quadratic scan reads 16x at any size, and a
 * short parse is repeated until it can be timed. To a quarter megabyte every unit read 3.7x to 4.7x on macOS, but
 * the worst of the 86 read 8.6x on a Linux runner, against the bound of 10.
 *
 * Three units, `$((`, `((` and `$(`, are also measured from one megabyte to four (`ACROSS_A_MEGABYTE`). Each keeps
 * a scanner frame live per opener, and `$((` a recorded substitution too: over a million of them at four megabytes.
 * Kept as objects they made the collector's work grow faster than the input (#1387, #1429). Held in typed arrays
 * allocated on every parse, they were tens of megabytes of external memory per parse, for which V8 requests
 * collections, and the fastest of five samples missed those at the smaller size but not at the larger, so the ratio
 * measured when the collector ran. The scanner now reuses its buffers between parses, so a repeated parse allocates
 * none, and the three read 4.0x to 4.3x in this file on macOS and 3.8x to 4.7x in a Linux container. On macOS they
 * also pass on the old scanner (4.3x to 5.5x, and 4.9x to 8.0x with an object per `$((`), so there they only guard
 * against a return to super-linear work; the evidence for the fix is the Linux container, where the allocating
 * scanner read up to 8.9x and the reusing one stayed under 4.7x (okf/modules/shell.md).
 *
 * The ratio is the whole bound: no unit asserts an absolute time. A ceiling of 10 s of CPU on the full run measured the
 * machine, not the parse. CPU time here is the process's, GC helper threads included (about 1.4x the wall time of a
 * parse here), V8 coverage roughly doubles it again, and CI runners differ by about 1.7x for the same commit, so a
 * megabyte of `a;` that takes 1.6 s of CPU locally took 14.7 s on a slow runner while its ratio stayed linear. The
 * 60 s test timeout is the absolute backstop.
 */
const measure = (
	build: (length: number) => string,
	from = MEASURED / 4,
	label?: string,
): {
	readonly full: { readonly script: ShellScript.ShellScript };
	readonly ratio: number;
	readonly detail: string;
	readonly length: number;
} => {
	const { ratio, detail } = Growth.measure(
		(size) => {
			const input = build(size);
			return () => ShellSyntax.parse(input);
		},
		{ from, bound: 10, ...(label === undefined ? {} : { label }) },
	);
	return { full: { script: ShellSyntax.parse(build(MEGABYTE)) }, ratio, detail, length: MEGABYTE };
};

// Each unit is a construct whose naive handling is quadratic or recursive:
// openers that never close, quotes that pair up, brackets with no `]`, braces
// with no `}`, pending heredocs, and very many small segments.
const UNITS: ReadonlyArray<string> = [
	'"',
	"'",
	"$(",
	"${",
	"$((",
	"`",
	"<(",
	'"$(',
	"(",
	")",
	"[",
	"{",
	"{a,",
	"\\",
	"$'",
	"<<a ",
	"a;",
	"a&&",
	"x ",
	"> ",
	"~",
	// No `a=(` unit: repeating it leaves the first array unterminated, so the
	// parse stops at once. The one-array tests below hold a megabyte of keys and
	// of substitutions in a single array instead.
	"\n",
	"# \n",
	"((",
	"((a)",
	"(((a)b)",
	"((a<<b ",
	"$((a)",
	"`\\`",
	"{a,$(b)}",
	// No `x=($(a) ` unit, for the same reason: see "one array holding a
	// megabyte of substitutions" below.
	"env -- ",
	"[[ ",
	"$[",
	"$[a<<b ",
	"a[",
	"a[1<<b]=x ",
	"x[ ",
	"$(a[",
	"a\\\n[",
	"$\\\n[",
	"(\\\n(",
	"\\\n",
	"$\\\n",
	"a\\\n",
	"<\\\n<",
	"<<\\\n-a ",
	"$(a\\\n[",
	"$(\\\n#",
	"time -p ",
	"time -- ",
	"coproc C ",
	"function f ",
	"a[$(x)]=1 ",
	"[[ a ]] then ",
	"<<$( ",
	"<<$[ ",
	"<<`",
	"$(<<$( ",
	"<<$'",
	"<<a\na\\\n",
	"$(a[1<<b] ",
	"$( a ",
	// A quoted run inside an expansion is read twice: to match, then for openers.
	"${'",
	`"\${x:-'$(a)'}" `,
	"$(('",
	"$(('$(a)' ",
	"$['",
	"a['$(a)']=1 ",
	// No unit covers an array key: repeating `x=(['$(a)']=1 ` closes nothing,
	// so the parse stops at the second `x=(` after a few characters. The
	// one-array test below holds a megabyte of keys in a single array instead.
	// An array key is a matched pair across blanks; an unclosed one runs to the end.
	"x=([ ",
	"${$'",
	// An ANSI-C run inside an expansion is decoded before its opener check.
	`"\${x:-$'\\x24' `,
	// A quoted run ending in \$ is checked against the character after it.
	`"\${x:-$'$'(a)} `,
	"a['$'(a)]=1 ",
	// A literal or escaped `$` reaching an expansion through a `"…"` run or a backslash.
	`"\${x:-"$"(a)} `,
	"a[\\$\\(a\\)]=1 ",
	`"\${x:-\\$(a)} `,
	// A bare `$` before an escaped `(` in a re-read frame, and `$$` in double quotes.
	"a[$\\(a\\)]=1 ",
	`"\${x:-"$$"} `,
	// A wrapper's value word is checked for splitting.
	"env -u $v ",
	// A quoted run in a double-quoted `${…}` is read a third time, as POSIX mode would.
	`"\${x:-'}'} `,
	`"\${x:-'\${y:-"a"}'} `,
	"env --u ",
	"sudo --c ",
	// An assignment builtin's array argument, its subscripted name matched
	// through quotes, the token read on after its `)`, and a name whose `[`
	// never matches before an `=(`.
	"declare x=(a)# ",
	'declare y["]"]=(a)b ',
	"declare y[[[=( ",
	// `case` in command text and in a substitution's skip scan: an open case,
	// a clause per unit, nested cases, and the blanks a command start reads
	// back over.
	"case x in ",
	"case x in a) ",
	"case x in (a|b) a;; ",
	"$(case x in ",
	"$(case x in a) ",
	"$(case x in a) b;; ",
	"$(a;            case x in a) ",
	// `[[ … ]]`'s operator words and its split on `&&`, compound commands
	// whose extent sets pipeline membership, unmatched closers, and the
	// parentheses of a function definition.
	"[[ ( a > b ) && ",
	"{ a; ",
	"( { a; ",
	"fi; done; } ",
	"a | while b; do ",
	"f() ",
	// Words written as assignments, whose tilde after `=` and each `:` the
	// lexer marks: a value of colons, a subscripted name whose `=` the scan
	// finds, one that never comes, and a name that never reaches its `=`.
	"echo X=~:~:~/a ",
	"echo X[a b]=~:~ ",
	"echo X[a:~:~ ",
	"echo abcdefgh",
	// Function definitions and coprocs: heads whose body opens and never
	// closes, heads that get no body, and reserved words after a prefix.
	"f() { ",
	"function f { ",
	"f() echo x; ",
	"f() ( ",
	"coproc { ",
	"coproc ( ",
	"FOO=1 [[ a || ",
	">x { ",
];

/** The units whose growth is also measured from one megabyte to four. */
const ACROSS_A_MEGABYTE: ReadonlyArray<string> = ["$((", "((", "$("];

describe("hostile input", () => {
	for (const unit of UNITS) {
		it(`a megabyte of ${JSON.stringify(unit)} parses in linear time`, { timeout: 60_000 }, () => {
			const { full, ratio, detail, length } = measure(
				(size) => repeatTo(unit, size),
				MEASURED / 4,
				JSON.stringify(unit),
			);
			assert.strictEqual(full.script.source.length, length);
			assert.isBelow(ratio, 10, `${JSON.stringify(unit)}: ${detail}`);
		});
	}

	for (const unit of ACROSS_A_MEGABYTE) {
		it(`four megabytes of ${JSON.stringify(unit)} parse in linear time from one megabyte`, { timeout: 60_000 }, () => {
			const { ratio, detail } = measure((size) => repeatTo(unit, size), MEGABYTE, JSON.stringify(unit));
			assert.isBelow(ratio, 10, `${JSON.stringify(unit)}: ${detail}`);
		});
	}

	it("a megabyte of compound openers and then of unmatched closers parses in linear time", { timeout: 60_000 }, () => {
		// Reserved words keep command position, so each `{` opens a compound
		// and each `fi` is a closer matching none of them, in one segment each.
		const build = (length: number): string => `${repeatTo("{ ", length / 2)}${repeatTo("fi ", length / 2)}`;
		const { full, ratio } = measure(build);
		assert.isAbove(full.script.segments.length, 0);
		assert.isBelow(ratio, 10);
	});

	it("a megabyte of groups holding open compounds, then their closers, parses in linear time", {
		timeout: 60_000,
	}, () => {
		const build = (length: number): string => `${repeatTo("( { a; ", length / 2)}${repeatTo(") ", length / 2)}`;
		const { full, ratio } = measure(build);
		assert.isTrue(full.script.groups.every((group) => group.closed));
		assert.isBelow(ratio, 10);
	});

	it.each([
		["an unclosed [[", "[[ "],
		["a [[ split on &&", "[[ a && "],
	])("resolves the commands of %s holding a megabyte of words", (_, head) => {
		// Every word of the test goes to `evaluated`, so none may be passed as
		// a call's arguments: a spread of that many overflows the stack.
		const [command] = ShellSyntax.parse(`${head}${repeatTo("b ", MEGABYTE)}`)
			.commands()
			.slice(-1);
		assert.isAbove(command?.evaluated.length ?? 0, MEGABYTE / 4);
	});

	it("one array holding a megabyte of blank-holding keys parses in linear time", { timeout: 60_000 }, () => {
		const build = (length: number): string => `x=(${repeatTo("[ '$(a)' ]=1 ", length)})`;
		const { ratio } = measure(build);
		assert.isBelow(ratio, 10);
	});

	it("one array holding a megabyte of substitutions parses in linear time", { timeout: 60_000 }, () => {
		const { full, ratio } = measure((length) => `x=(${repeatTo("$(a) ", length)})`);
		assert.deepStrictEqual(full.script.diagnostics, []);
		assert.isBelow(ratio, 10);
	});

	it("a heredoc line joined from a megabyte of continuations parses in linear time", { timeout: 60_000 }, () => {
		const { ratio } = measure((length) => `cat <<E\n${repeatTo("x\\\n", length)}`);
		assert.isBelow(ratio, 10);
	});

	it("one megabyte-long quoted run inside a braced expansion is checked for openers in linear time", {
		timeout: 60_000,
	}, () => {
		const build = (length: number): string => `echo "\${x:-'${repeatTo("a$ ", length)}'}"`;
		const { full, ratio } = measure(build);
		// A quoted `$` in the run is reported once, whatever follows it.
		assert.deepStrictEqual(
			full.script.diagnostics.map((d) => d.code),
			["QuotedSubstitutionInExpansion"],
		);
		assert.isBelow(ratio, 10);
	});

	it("one megabyte-long ANSI-C run of escaped openers inside a braced expansion is decoded in linear time", {
		timeout: 60_000,
	}, () => {
		const build = (length: number): string => `echo "\${x:-$'${repeatTo("\\x24", length)}'}"`;
		const { full, ratio } = measure(build);
		assert.deepStrictEqual(
			full.script.diagnostics.map((d) => d.code),
			["QuotedSubstitutionInExpansion"],
		);
		assert.isBelow(ratio, 10);
	});

	it("one megabyte-long double-quoted run of literal $ inside a braced expansion is checked in linear time", {
		timeout: 60_000,
	}, () => {
		const build = (length: number): string => `echo "\${x:-"${repeatTo("$ ", length)}"}"`;
		const { full, ratio } = measure(build);
		assert.deepStrictEqual(
			full.script.diagnostics.map((d) => d.code),
			["QuotedSubstitutionInExpansion"],
		);
		assert.isBelow(ratio, 10);
	});

	it("one megabyte-long quoted run of openers is read as POSIX mode would in linear time", {
		timeout: 60_000,
	}, () => {
		// Every `${` stays open, so the reader's stack grows with the run.
		const build = (length: number): string => `echo "\${x:-'${repeatTo('${"', length)}'}"`;
		const { full, ratio } = measure(build);
		assert.deepStrictEqual(
			full.script.diagnostics.map((d) => d.code),
			["QuotedSubstitutionInExpansion", "QuotedCloserInExpansion"],
		);
		assert.isBelow(ratio, 10);
	});

	it("a megabyte of $( is one opaque word with one diagnostic", () => {
		const script = ShellSyntax.parse(repeatTo("$(", MEGABYTE));
		assert.lengthOf(script.segments, 1);
		assert.deepStrictEqual(
			script.segments[0]?.words.map((w) => w.parts.map((p) => [p.kind, p.start, p.end])),
			[[["opaque", 0, MEGABYTE]]],
		);
		assert.deepStrictEqual(
			script.diagnostics.map((d) => d.code),
			["UnterminatedCommandSubstitution"],
		);
	});

	it('a megabyte of " pairs into empty double-quoted parts of one word', () => {
		const script = ShellSyntax.parse(repeatTo('"', MEGABYTE));
		const [word] = script.segments[0]?.words ?? [];
		assert.strictEqual(word?.parts.length, MEGABYTE / 2);
		assert.strictEqual(Option.getOrNull(word?.literal ?? Option.none()), "");
		assert.lengthOf(script.diagnostics, 0);
	});

	it("deeply nested closed substitutions still resolve", () => {
		const depth = 100_000;
		const input = `echo ${"$(".repeat(depth)}x${")".repeat(depth)} done`;
		const script = ShellSyntax.parse(input);
		assert.deepStrictEqual(
			script.segments[0]?.words.map((w) => w.parts[0]?.kind),
			["bare", "commandSubstitution", "bare"],
		);
		assert.lengthOf(script.diagnostics, 0);
	});

	it("200,000 words come back in order", () => {
		const count = 200_000;
		const script = ShellSyntax.parse("x ".repeat(count));
		const words = script.segments[0]?.words ?? [];
		assert.strictEqual(words.length, count);
		assert.strictEqual(words[count - 1]?.start, 2 * (count - 1));
	});

	it("a megabyte of { has no brace part and a matching } still pairs", () => {
		const open = ShellSyntax.parse(repeatTo("{", MEGABYTE));
		assert.deepStrictEqual(
			open.segments[0]?.words[0]?.parts.map((p) => p.kind),
			["bare"],
		);
		const closed = ShellSyntax.parse(`${"{".repeat(1000)}a,b${"}".repeat(1000)}`);
		assert.deepStrictEqual(
			closed.segments[0]?.words[0]?.parts.map((p) => p.kind),
			["bare", "brace", "bare"],
		);
	});
});

/** The growth ratio of `work` over `build(size)` to `MEASURED`, as `measure` times a parse. */
const growth = (build: (length: number) => string, work: (script: ShellScript.ShellScript) => void, label: string) =>
	Growth.measure(
		(size) => {
			const input = build(size);
			return () => work(ShellSyntax.parse(input));
		},
		{ from: MEASURED / 4, bound: 10, label },
	);

describe("hostile env -S strings", () => {
	// Each builds one segment. A string is read once per `-S` that holds it, and
	// a run of `-S` options copies the words after each, so both stop at a cap.
	const shapes: ReadonlyArray<readonly [string, (length: number) => string]> = [
		["one string of words", (n) => `env -S '${repeatTo("a ", n)}'`],
		["one string of quotes", (n) => `env -S 'X ${repeatTo('"a" ', n - (n % 4))}'`],
		["one string of escapes", (n) => `env -S 'X ${repeatTo("\\_\\t", n - (n % 4))}'`],
		["one string of variables", (n) => `env -S 'X ${repeatTo("${X}", n - (n % 4))}'`],
		["one string of unclosed names", (n) => `env -S 'X ${repeatTo("${", n)}'`],
		["one long unclosed name", (n) => `env -S 'X \${${repeatTo("a", n)}'`],
		["a string in a string", (n) => `env ${repeatTo("-S", n)}`],
		["a run of -S options", (n) => `env ${repeatTo("-S-i ", n)}git`],
		["a run of empty strings", (n) => `env ${repeatTo("-S '' ", n)}git`],
		["an env per string", (n) => repeatTo("env -S 'git push'; ", n)],
	];
	for (const [label, build] of shapes) {
		it(`${label} resolves in linear time`, { timeout: 60_000 }, () => {
			const { ratio, detail } = growth(build, (script) => script.commands(), label);
			assert.isBelow(ratio, 10, detail);
		});
	}
});

describe("hostile alias uses", () => {
	const aliases = new Map([
		["c", "git commit"],
		["s", "sudo "],
		["n0", "n1"],
		["n1", "n2; n2"],
		["n2", "X"],
		["q", "X 'open"],
		// Every use doubles, forty times over: always at the growth bound.
		...Array.from({ length: 40 }, (_, i) => [`d${i}`, `d${i + 1}; d${i + 1}`] as const),
	]);
	const units = [
		"c;",
		"c ",
		"s ",
		"s c;",
		"n0;",
		"q ",
		"q;",
		"d0;",
		"A=1 ",
		"s 'a' ",
		"time ",
		"! c;",
		">f c;",
		"$(c) ",
		"x;",
	];
	for (const unit of units) {
		it(`${JSON.stringify(unit)} expands in linear time`, { timeout: 60_000 }, () => {
			const { ratio, detail } = growth(
				(size) => repeatTo(unit, size),
				(script) => script.commands({ aliases }),
				JSON.stringify(unit),
			);
			assert.isBelow(ratio, 10, detail);
		});
	}

	it("a walk over substitutions that reach their own alias stops at its budget", { timeout: 60_000 }, () => {
		const { ratio, detail } = growth(
			(size) => repeatTo("a;", size / 16),
			(script) => {
				const walk = script.allCommands({ aliases: new Map([["a", "X $(a) $(a)"]]) });
				assert.isTrue(walk.truncated);
				assert.isAtMost(walk.scripts.length, 10_000);
			},
			"a=X $(a) $(a)",
		);
		assert.isBelow(ratio, 10, detail);
	});
});

describe("hostile command strings", () => {
	const shapes: ReadonlyArray<readonly [string, (length: number) => string, number | undefined]> = [
		["nested evals", (n) => `${repeatTo("eval ", n - (n % 5))}git`, undefined],
		["nested evals with no depth cap", (n) => `${repeatTo("eval ", n - (n % 5))}git`, Number.POSITIVE_INFINITY],
		["a bash -c per segment", (n) => repeatTo("bash -c 'git push';", n), undefined],
		["a bash -c of substitutions", (n) => `bash -c '${repeatTo("$(eval a) ", n - (n % 10))}'`, undefined],
		["an unread eval per segment", (n) => repeatTo('eval "$x";', n), undefined],
	];
	for (const [label, build, maxDepth] of shapes) {
		it(`${label} walk in linear time`, { timeout: 60_000 }, () => {
			const { ratio, detail } = growth(
				build,
				(script) => script.allCommands({ commandStrings: true, ...(maxDepth === undefined ? {} : { maxDepth }) }),
				label,
			);
			assert.isBelow(ratio, 10, detail);
		});
	}
});
