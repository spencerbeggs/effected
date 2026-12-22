// Alias expansion: rewrite a script's text as bash rewrites it before it
// parses, for the aliases a caller knows. Private, not exported from the
// index: `ShellScript.commands` and `ShellScript.allCommands` call it.
//
// bash expands aliases while it tokenizes, so a body can change how the text
// after it reads. Only a body that cannot is expanded here (`readBody`), so
// the words found in the text as written stay the right ones, and one parse
// of the rewritten text gives the commands. Any other use of an alias is
// left as written and marked with an `UnreadAlias` diagnostic. Checked
// against GNU bash 5.0 to 5.3 and 3.2: where they differ, a use is unread.

import { SHELL_RESERVED_WORDS, removeContinuations } from "./internal/raw.js";
import type { MaterializedScript } from "./materialize.js";
import { materialize } from "./materialize.js";
import { isShellAssignment, keyword, prefixedBetween, prefixesOf, skipPrefix } from "./ShellCommand.js";
import { ShellDiagnostic } from "./ShellDiagnostic.js";
import type { ShellSegment } from "./ShellSegment.js";
import type { ShellWord } from "./ShellWord.js";

/** How deep aliases may expand inside aliases. The recursion below is bounded by it. */
const MAX_NESTING = 32;

/** The rewritten text may be this many times the text and the alias bodies together. */
const GROWTH = 16;

/** Names bash reads as syntax. An alias of one changes the grammar itself. */
const SYNTAX: ReadonlySet<string> = new Set([
	...SHELL_RESERVED_WORDS,
	"[[",
	"case",
	"for",
	"function",
	"select",
	"time",
	// What `time` reads after itself.
	"-p",
	"--",
]);

/** Operators a body may hold: not a `case` terminator, which would end a clause of the text around it. */
const BODY_OPERATORS: ReadonlySet<string> = new Set(["&&", "||", ";", "|", "|&", "&"]);

/** Where the word of a segment that bash reads as its command sits. */
interface Site {
	readonly segment: ShellSegment;
	/** The first word that can name the segment's command, or the words' length. */
	readonly index: number;
	/** Whether bash versions disagree on what the words before it leave after them. */
	readonly disputed: boolean;
	/** Whether a word before it is one only bash reads: skipped operands, or `coproc`. */
	readonly skipped: boolean;
}

interface Text {
	readonly source: string;
	readonly sites: ReadonlyArray<Site | undefined>;
	/** The offsets of the names in `NAME()` definitions, which bash expands too. */
	readonly heads: ReadonlySet<number>;
}

/** The aliases a caller knows, with each body read once. */
export interface AliasTable {
	readonly aliases: ReadonlyMap<string, string>;
	/** The bodies' total length. */
	readonly characters: number;
	/** Whether an alias has the name of a word bash reads as syntax. */
	readonly syntax: boolean;
	readonly bodies: Map<string, Text | undefined>;
}

export const aliasTable = (aliases: ReadonlyMap<string, string>): AliasTable => {
	let characters = 0;
	let syntax = false;
	for (const [name, body] of aliases) {
		characters += body.length;
		if (SYNTAX.has(name)) syntax = true;
	}
	return { aliases, characters, syntax, bodies: new Map() };
};

const siteOf = (segment: ShellSegment): Site | undefined => {
	if (segment.role === "casePattern") return undefined;
	const { words } = segment;
	let from = 0;
	if (segment.role === "conditional") {
		while (from < words.length && keyword(words[from]) !== "]]") from += 1;
		if (from >= words.length - 1) return undefined;
		from += 1;
	}
	const prefixes = prefixesOf(segment);
	const evaluated: Array<ShellWord> = [];
	let index = skipPrefix(words, from, evaluated, prefixes);
	let timed = false;
	let disputed = false;
	// `time` is a reserved word, so an alias may follow it.
	while (keyword(words[index]) === "time") {
		const word = words[index] as ShellWord;
		if (prefixedBetween(prefixes, words[index - 1]?.end ?? -1, word.start)) break;
		// bash 3.2 runs a second `time` as a command, and 5.0 a `--`.
		if (timed) disputed = true;
		timed = true;
		index += 1;
		if (keyword(words[index]) === "-p") index += 1;
		if (keyword(words[index]) === "--") {
			disputed = true;
			index += 1;
		}
		index = skipPrefix(words, index, evaluated, prefixes);
	}
	const skipped = evaluated.length > 0 || words.slice(0, index).some((word) => keyword(word) === "coproc");
	return { segment, index, disputed, skipped };
};

const readText = (source: string, script: Pick<MaterializedScript, "segments" | "functions">): Text => ({
	source,
	sites: script.segments.map(siteOf),
	heads: new Set(script.functions.map((definition) => definition.start)),
});

/** Whether a parenthesis sits outside every word, assignment and redirection. */
const groups = (source: string, segments: ReadonlyArray<ShellSegment>): boolean => {
	const spans = segments
		.flatMap((segment) => [...segment.words, ...segment.assignments, ...segment.redirections])
		.sort((a, b) => a.start - b.start);
	let cursor = 0;
	for (const { start, end } of [...spans, { start: source.length, end: source.length }]) {
		if (/[()]/.test(source.slice(cursor, start))) return true;
		cursor = Math.max(cursor, end);
	}
	return false;
};

/**
 * Read an alias body, or `undefined` when its text could change how the text
 * after it reads: anything the parse could not finish, a line break, a
 * comment, a heredoc, a group, a definition, a compound command, a trailing
 * operator or backslash, or nothing at all. What is left is a list of simple
 * commands whose last one takes the words after the alias.
 */
const readBody = (source: string): Text | undefined => {
	let escapes = 0;
	while (source[source.length - 1 - escapes] === "\\") escapes += 1;
	if (escapes % 2 === 1 || /[\n\r\0]/.test(source)) return undefined;
	const script = materialize(source);
	const { segments } = script;
	const last = segments[segments.length - 1];
	if (last === undefined || last.operator._tag === "Some") return undefined;
	if (script.diagnostics.length > 0 || script.comments.length > 0) return undefined;
	// A group, a definition or a stray `)` that would close one around it.
	if (groups(source, segments)) return undefined;
	const text = readText(source, script);
	for (const site of text.sites) {
		if (site === undefined || site.skipped) return undefined;
		const { words, operator, heredocs } = site.segment;
		if (heredocs.length > 0 || (operator._tag === "Some" && !BODY_OPERATORS.has(operator.value))) return undefined;
		// `!` and `time` lead a pipeline. Every other word of the grammar opens
		// or closes a compound command, before the command's name or as it.
		for (let k = 0; k <= site.index && k < words.length; k += 1) {
			const name = keyword(words[k]);
			if (name !== undefined && SYNTAX.has(name) && !["!", "time", "-p", "--"].includes(name)) return undefined;
		}
		// A body that is only a prefix leaves the next word the command: an
		// assignment does so in every version, `time` or a redirection may not.
		if (site !== text.sites[text.sites.length - 1] || site.index < words.length) continue;
		if (words.length > 0 || site.segment.redirections.length > 0) return undefined;
	}
	return text;
};

/**
 * Whether bash marks a token quoted, which leaves a trailing blank's flag set
 * for the word after it: `"maybe"` when the only quotes sit in a part whose
 * inside bash may read apart.
 */
const quoted = (word: ShellWord): "yes" | "no" | "maybe" => {
	let answer: "no" | "maybe" = "no";
	for (const part of word.parts) {
		switch (part.kind) {
			case "singleQuoted":
			case "doubleQuoted":
			case "ansiC":
				return "yes";
			case "bare":
				if (removeContinuations(part.raw) !== part.value) return "yes";
				break;
			case "variable":
			case "commandSubstitution":
			case "arithmetic":
			case "processSubstitution":
				break;
			default:
				if (/['"\\]/.test(part.raw)) answer = "maybe";
		}
	}
	return answer;
};

/** What bash would do with an alias name read next. */
interface Position {
	/** The word names a command. */
	readonly command: boolean;
	/** An assignment came before it, so no reserved word is read. */
	readonly prefixed: boolean;
	/** An alias ending in a blank came before it. `"maybe"` where bash versions differ. */
	readonly blank: "yes" | "no" | "maybe";
}

const START: Position = { command: true, prefixed: false, blank: "no" };

const doubt = (blank: Position["blank"]): Position["blank"] => (blank === "no" ? "no" : "maybe");

/**
 * Rewrite `script`'s text with `table`'s aliases expanded, as bash's default
 * mode expands them: only a bare word in command position (after reserved
 * words and assignments too), or after an alias whose body ends in a blank,
 * and never an alias inside its own expansion.
 *
 * @returns The new text and its script, with an `UnreadAlias` diagnostic for
 * each use not expanded, or `undefined` when no alias is used. The text is at
 * most `limit` characters longer than it was.
 */
export const expandAliases = (
	source: string,
	script: Pick<MaterializedScript, "segments" | "functions">,
	table: AliasTable,
	limit: number,
): { readonly source: string; readonly script: MaterializedScript } | undefined => {
	const { aliases, bodies, syntax } = table;
	const allowed = Math.min(limit, GROWTH * (source.length + table.characters));
	const out: Array<string> = [];
	const unread: Array<{ readonly offset: number; readonly length: number }> = [];
	const active = new Set<string>();
	let length = 0;
	let added = 0;
	const emit = (text: string): void => {
		out.push(text);
		length += text.length;
	};
	const bodyOf = (name: string): Text | undefined => {
		if (!bodies.has(name)) bodies.set(name, readBody(aliases.get(name) as string));
		return bodies.get(name);
	};
	const run = (text: Text, entry: Position): Position => {
		let cursor = 0;
		let at = entry;
		const refuse = (word: ShellWord): void => {
			emit(text.source.slice(cursor, word.start));
			cursor = word.start;
			unread.push({ offset: length, length: word.end - word.start });
		};
		text.sites.forEach((site, n) => {
			// bash 5.3 drops the flag of a trailing blank at an operator, older versions keep it.
			if (n > 0) at = { ...START, blank: doubt(at.blank) };
			if (site === undefined) {
				at = { command: false, prefixed: false, blank: "no" };
				return;
			}
			const { words, redirections, assignments } = site.segment;
			if (syntax) {
				// The parse read these words as syntax, or as a name, before the alias.
				const word = words.find((w) => {
					const name = keyword(w);
					return name !== undefined && SYNTAX.has(name) && aliases.has(name);
				});
				if (word !== undefined) {
					refuse(word);
					at = { command: false, prefixed: false, blank: "no" };
					return;
				}
			}
			// Reserved words lead only a command with nothing before it.
			let i = at.command && !at.prefixed ? site.index : 0;
			// `coproc NAME {`: bash reads the name as an alias first.
			for (let k = 1; k < i; k += 1) {
				const name = keyword(words[k]);
				if (keyword(words[k - 1]) !== "coproc" || name === undefined || !aliases.has(name)) continue;
				refuse(words[k] as ShellWord);
				at = { command: false, prefixed: false, blank: "no" };
				return;
			}
			if (i > 0) at = { ...at, blank: doubt(at.blank) };
			if (assignments.length > 0) at = { ...at, prefixed: true, blank: doubt(at.blank) };
			let disputed = site.disputed;
			let redirection = 0;
			for (; i < words.length; i += 1) {
				const word = words[i] as ShellWord;
				while ((redirections[redirection]?.start ?? Number.POSITIVE_INFINITY) < word.start) {
					// `>f c`: bash 3.2 reads no alias there, and no version does in `A=1 >f c`.
					redirection += 1;
					disputed = true;
					at = { ...at, blank: "no" };
				}
				if (!at.command && at.blank === "no") break;
				const name = keyword(word);
				if (name !== undefined && aliases.has(name) && !active.has(name)) {
					const body = bodyOf(name);
					const known = at.command ? !disputed : at.blank === "yes";
					const fits = active.size < MAX_NESTING && body !== undefined && added + body.source.length + 1 <= allowed;
					if (!known || !fits || text.heads.has(word.start)) {
						refuse(word);
						at = { command: false, prefixed: false, blank: "no" };
						break;
					}
					added += body.source.length + 1;
					emit(text.source.slice(cursor, word.start));
					cursor = word.end;
					active.add(name);
					at = run(body, at);
					active.delete(name);
					// bash ends a body with a blank, so `c>f` never joins the two.
					emit(" ");
					continue;
				}
				const quotes = quoted(word);
				if (at.command && isShellAssignment(word)) {
					at = { command: true, prefixed: true, blank: quotes === "no" ? "no" : doubt(at.blank) };
					continue;
				}
				at = {
					command: false,
					prefixed: false,
					blank: quotes === "yes" ? at.blank : quotes === "no" ? "no" : doubt(at.blank),
				};
			}
			if (i < words.length) at = { command: false, prefixed: false, blank: "no" };
		});
		emit(text.source.slice(cursor));
		// Only bash 5.3 carries an inner alias's blank past the end of this one.
		return { ...at, blank: /[ \t]$/.test(text.source) ? "yes" : doubt(at.blank) };
	};
	run(readText(source, script), START);
	if (added === 0 && unread.length === 0) return undefined;
	const expanded = out.join("");
	const parsed = materialize(expanded);
	return {
		source: expanded,
		script: {
			...parsed,
			diagnostics: [
				...parsed.diagnostics,
				...unread.map((use) => ShellDiagnostic.make({ code: "UnreadAlias", ...use })),
			],
		},
	};
};
