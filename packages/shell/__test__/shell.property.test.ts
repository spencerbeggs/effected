// @module-tag property
// Structural invariants over random shell-dense strings: the parse is total and
// every span it reports tiles the source. Split from the hostile file so its run
// count reads Depth: the ordinary count on every run, ten times that at full depth.

import { describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import { Arbitrary, Option, Schema } from "effect";
import * as ShellSyntax from "../src/ShellSyntax.js";
import * as ShellWord from "../src/ShellWord.js";

describe("structural invariants over random shell-dense strings", () => {
	// Every character the lexer branches on, so random strings hit quotes,
	// expansions, operators, redirections, heredocs and brace/glob syntax.
	const ALPHABET = [
		"a",
		"1",
		" ",
		"\t",
		"\n",
		"\r",
		"\\",
		"'",
		'"',
		"`",
		"$",
		"(",
		")",
		"{",
		"}",
		"[",
		"]",
		",",
		".",
		"*",
		"?",
		"~",
		"/",
		":",
		"=",
		"+",
		"-",
		"#",
		";",
		"&",
		"|",
		"<",
		">",
		"!",
		"@",
		"é",
		"\uD83D",
	];
	const shellish = Arbitrary.array(Arbitrary.schema(Schema.Literals(ALPHABET)), { maxLength: 64 }).pipe(
		Arbitrary.map((chars) => chars.join("")),
	);

	const wordTiles = (source: string, word: ShellWord.ShellWord): boolean => {
		if (word.raw !== source.slice(word.start, word.end)) return false;
		if (word.parts.length === 0) return word.start === word.end;
		let cursor = word.start;
		for (const part of word.parts) {
			if (part.start !== cursor || part.end < part.start) return false;
			if (part.raw !== source.slice(part.start, part.end)) return false;
			cursor = part.end;
		}
		return cursor === word.end;
	};

	const NO_VARS: ReadonlyMap<string, string> = new Map();
	const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

	// A double-quoted part's value keeps each expansion's source text in
	// place, so substituting every plain variable with its own source text
	// must give back the value: this pins literalWith's decoding of the runs
	// between expansions to the lexer's. With no vars it is exactly literal.
	const literalWithHolds = (word: ShellWord.ShellWord): boolean => {
		// Each double-quoted part's pieces: its expansions in order, no empty
		// text, and text joined with each expansion's source giving `value`.
		for (const part of word.parts) {
			if (part.kind !== "doubleQuoted") continue;
			const pieces = part.pieces;
			const expansions = pieces.filter((piece) => typeof piece !== "string");
			if (expansions.length !== part.expansions.length) return false;
			if (expansions.some((piece, index) => piece !== part.expansions[index])) return false;
			if (pieces.some((piece) => piece === "")) return false;
			if (pieces.map((piece) => (typeof piece === "string" ? piece : piece.raw)).join("") !== part.value) return false;
		}
		const literal = Option.getOrNull(word.literal);
		if (Option.getOrNull(ShellWord.literalWith(word, NO_VARS)) !== literal) return false;
		const vars = new Map<string, string>();
		let expected = "";
		for (const part of word.parts) {
			if (part.kind === "bare" || part.kind === "singleQuoted" || part.kind === "ansiC") {
				expected += part.value;
				continue;
			}
			if (part.kind !== "doubleQuoted") return true;
			for (const expansion of part.expansions) {
				if (expansion.kind !== "variable") return true;
				const name = expansion.expression.replaceAll("\\\n", "");
				if (!NAME.test(name) || (vars.get(name) ?? expansion.raw) !== expansion.raw) return true;
				vars.set(name, expansion.raw);
			}
			expected += part.value;
		}
		return Option.getOrNull(ShellWord.literalWith(word, vars)) === expected;
	};

	const holds = (source: string): boolean => {
		const script = ShellSyntax.parse(source);
		let previousEnd = 0;
		for (const segment of script.segments) {
			if (segment.start < previousEnd || segment.end < segment.start || segment.end > source.length) return false;
			previousEnd = segment.end;
			const words = [
				...segment.words,
				...segment.assignments.map((a) => a.value),
				...segment.redirections.flatMap((r) => (r.target.kind === "word" ? [r.target] : [])),
			];
			for (const word of words) {
				if (word.start < segment.start || word.end > segment.end || !wordTiles(source, word)) return false;
				if (!literalWithHolds(word)) return false;
			}
			for (const heredoc of segment.heredocs) {
				if (heredoc.body !== source.slice(heredoc.start, heredoc.end)) return false;
			}
		}
		// A segment's group is the innermost one open, and a group's parent
		// comes before it.
		for (const segment of script.segments) {
			if (Option.isNone(segment.group) !== (segment.groupDepth === 0)) return false;
			if (Option.isSome(segment.group) && segment.group.value >= script.groups.length) return false;
		}
		for (const segment of script.segments) {
			if (Option.isSome(segment.function) && segment.function.value >= script.functions.length) return false;
		}
		for (const [index, definition] of script.functions.entries()) {
			if (Option.isSome(definition.parent) && definition.parent.value >= index) return false;
			if (definition.end < definition.start || definition.end > source.length) return false;
		}
		for (const [index, group] of script.groups.entries()) {
			if (Option.isSome(group.parent) && group.parent.value >= index) return false;
			if (group.end <= group.start || group.end > source.length) return false;
		}
		for (const diagnostic of script.diagnostics) {
			if (diagnostic.offset < 0 || diagnostic.offset + diagnostic.length > source.length) return false;
		}
		for (const substitution of script.substitutions()) {
			const slice = source.slice(substitution.bodyStart, substitution.bodyEnd);
			// A backtick body is the slice after escape removal, so it differs
			// only when the slice holds a backslash.
			const backtick = substitution.kind === "commandSubstitution" && substitution.style === "backtick";
			if (backtick ? substitution.body !== slice && !slice.includes("\\") : substitution.body !== slice) return false;
			// A nested parse must be total too.
			ShellSyntax.parse(substitution.body);
		}
		script.commands();
		return true;
	};

	it.prop("parse is total and every span tiles the source", [shellish], ([source]) => holds(source), {
		arbitrary: { runs: Depth.pick({ sample: 3_000, full: 30_000 }), size: 64 },
	});

	// Double-quoted words dense in escapes and plain variables, which random
	// strings over the whole alphabet rarely produce.
	const DOUBLE_QUOTED = ["a", " ", "'", "$", "$a", `\${a}`, "$b", '\\"', "\\\\", "\\$", "\\`", "\\\n", "\\a"];
	const doubleQuoted = Arbitrary.all([
		Arbitrary.schema(Schema.Literals(["", "$", "a"])),
		Arbitrary.array(Arbitrary.schema(Schema.Literals(DOUBLE_QUOTED)), { maxLength: 16 }),
	]).pipe(Arbitrary.map(([prefix, runs]) => `${prefix}"${runs.join("")}"`));

	it.prop(
		"literalWith decodes double-quoted runs as the lexer does",
		[doubleQuoted],
		([source]) => ShellSyntax.parse(source).segments.every((segment) => segment.words.every(literalWithHolds)),
		{ arbitrary: { runs: Depth.pick({ sample: 1_000, full: 10_000 }), size: 16 } },
	);
});
