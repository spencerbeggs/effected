// A shell word: the source span of one argument, its parts with their
// quoting provenance, and the literal the shell would pass when there is one.

import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { removeContinuations } from "./internal/raw.js";
import type { ShellDoubleQuotedPart, ShellExpansionPart } from "./ShellWordPart.js";
import { ShellWordPart } from "./ShellWordPart.js";

/** A shell name, as bash's `legal_identifier` reads one. */
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Characters that make an unquoted expansion's value change on its way to
 * the command under the default `IFS`: field splitting on a blank, pathname
 * expansion on `*`, `?` or `[`, and an extglob opener under `shopt -s extglob`.
 */
const REWRITTEN_UNQUOTED = /[ \t\n*?[]|[+@!]\(/;

/** The value of a plain `$NAME` or `${NAME}` found in `vars`, else `undefined`. */
const plainValue = (part: ShellExpansionPart, vars: ReadonlyMap<string, string>): string | undefined => {
	if (part.kind !== "variable") return undefined;
	const name = removeContinuations(part.expression);
	return NAME.test(name) ? vars.get(name) : undefined;
};

/** A double-quoted part's text with each plain expansion substituted, else `undefined`. */
const doubleQuotedWith = (part: ShellDoubleQuotedPart, vars: ReadonlyMap<string, string>): string | undefined => {
	let text = "";
	for (const piece of part.pieces) {
		const value = typeof piece === "string" ? piece : plainValue(piece, vars);
		if (value === undefined) return undefined;
		text += value;
	}
	return text;
};

/**
 * Where a word is read: `"word"`, a command's argument, which bash splits
 * and globs, or `"assignment"`, an assignment's value, which it does not.
 *
 * @public
 */
export type ShellWordContext = "word" | "assignment";

/**
 * One word of a command line, as written.
 *
 * @remarks
 * `raw` is the source slice `[start, end)`, backslash-newlines included;
 * `joined` is that text as bash tokenizes it, with them removed. `parts`
 * record how each piece of it is quoted or expanded. `literal` is what the
 * shell would pass for the word, and is read only when nothing in it would
 * be expanded.
 *
 * This is deliberately not core `CommandLine`'s word type: analyzer output
 * describes untrusted text and must not be handed straight to a spawner.
 * Anything to run goes through `CommandLine` after validation.
 *
 * @public
 */
export class ShellWord extends Schema.Class<ShellWord>("ShellWord")({
	kind: Schema.tag("word"),
	start: Schema.Number,
	end: Schema.Number,
	raw: Schema.String,
	parts: Schema.Array(ShellWordPart),
}) {
	/**
	 * `raw` with its backslash-newlines removed, as bash removes them before
	 * it reads a token.
	 *
	 * @remarks
	 * Match a pattern against this, never against `raw`: the parse joins
	 * `\⏎` wherever it sits (`[\⏎[` is `[[`, `$\⏎{!x}` is `${!x}`), and a
	 * pattern over `raw` misses the split spelling. A `\⏎` survives where
	 * bash keeps it at the word's top level: inside a single-quoted or
	 * ANSI-C (`$'…'`) part, and after an escaping backslash (`a\\⏎b` keeps
	 * its newline). Inside any other part, a substitution, expansion, brace
	 * span or array value, every `\⏎` is removed, quoted text included,
	 * although bash keeps one inside single quotes there: re-parse a
	 * substitution's `body` for its exact reading. Quotes and other escapes
	 * stay as written.
	 */
	get joined(): string {
		let out = "";
		let cursor = 0;
		for (const part of this.parts) {
			if (part.kind !== "singleQuoted" && part.kind !== "ansiC") continue;
			const from = part.start - this.start;
			out += removeContinuations(this.raw.slice(cursor, from)) + this.raw.slice(from, part.end - this.start);
			cursor = part.end - this.start;
		}
		return out + removeContinuations(this.raw.slice(cursor));
	}

	/**
	 * The word's value after quote removal, when it contains no expansion.
	 *
	 * @remarks
	 * `Some` only when every part is `bare`, `singleQuoted`, `ansiC`, or
	 * `doubleQuoted` with no expansions, so a guard can compare it with
	 * `"git"` safely: the shell would pass exactly this string. Any variable,
	 * substitution, glob, brace, tilde or opaque part makes it `None`, because
	 * the shell would rewrite the word before the command saw it. ANSI-C
	 * escapes are decoded.
	 */
	get literal(): Option.Option<string> {
		let value = "";
		for (const part of this.parts) {
			switch (part.kind) {
				case "bare":
				case "singleQuoted":
				case "ansiC":
					value += part.value;
					break;
				case "doubleQuoted":
					if (part.expansions.length > 0) return Option.none();
					value += part.value;
					break;
				default:
					return Option.none();
			}
		}
		return Option.some(value);
	}

	/**
	 * The word's value after quote removal, with every plain `$NAME` or
	 * `${NAME}` in it replaced by that name's value in `vars`.
	 *
	 * @remarks
	 * {@link ShellWord.literal} extended by a set of known variables, for a
	 * caller that tracks some of them (a `cd` target, a simple assignment).
	 * The substitution is structural: it walks `parts`, and inside a
	 * double-quoted part it reads the source between that part's expansion
	 * spans, never a find-and-replace on the part's `value`. Every other part
	 * kind reads as `literal` reads it, so a single-quoted `'$x'`, an ANSI-C
	 * `$'…'` part and an escaped `\$x` stay literal text and are never
	 * substituted. A localized `$"…"` part is read as its text, as `literal`
	 * reads it.
	 *
	 * `None` when the word holds any expansion other than a plain name found
	 * in `vars`: a name `vars` lacks, an operator form (`${x:-y}`, `${#x}`,
	 * `${!x}`, `${x[0]}`), a positional or special parameter (`$1`, `$@`,
	 * `$?`), a command, process or arithmetic substitution, a glob, a brace
	 * span, a tilde or an opaque part.
	 *
	 * A substituted value is literal text: it is never parsed, re-split or
	 * expanded again. Inside double quotes that is what bash does. Unquoted,
	 * bash would split the value into fields and expand it as a pathname
	 * pattern, so an unquoted value is substituted only when that would leave
	 * it unchanged under the default `IFS`. The result is `None` when such a
	 * value holds a blank (space, tab, newline), `*`, `?`, `[` or an extglob
	 * opener (`+(`, `@(`, `!(`), and when the word is nothing but unquoted
	 * expansions whose values are all empty, since bash then passes no word
	 * at all.
	 *
	 * With `options.context` `"assignment"` the word is read as an
	 * assignment's value, which bash neither splits nor globs: a substituted
	 * value may hold blanks and pattern characters, a value that is empty
	 * stays an empty string, and an unquoted glob part is its text (`X=*`
	 * assigns `*`). Nothing else is relaxed: a brace span is still `None`,
	 * since bash expands one in a declaration builtin's argument
	 * (`export X=a{b,c}`), and so is a tilde part: the parse marks one
	 * wherever bash expands it, after the first `=` and each unquoted `:` of
	 * any word written `NAME=…` (`export X=~/a`, `make P=a:~/b`). Pass it for
	 * an assignment's `value` (or use `ShellAssignment.valueWith`), and
	 * for an argument of `declare`, `typeset`, `local`, `export` or
	 * `readonly` only when that argument is written as an assignment, an
	 * unquoted `NAME=` first, and the builtin is the command as written. bash
	 * splits `export $y`, `export "X"=$y` and `command export X=$y`, and
	 * `env X=$y` is an ordinary argument.
	 *
	 * `vars` is a `ReadonlyMap`, so no key such as `__proto__` or
	 * `constructor` resolves through a prototype; from a record, pass
	 * `new Map(Object.entries(record))`. With an empty map the result is
	 * exactly `literal`.
	 *
	 * @param word - The word to read.
	 * @param vars - The known variables, by name.
	 * @param options - `context`: `"word"` (the default) for a command's
	 * argument, `"assignment"` for an assignment's value.
	 * @returns The value the shell would pass for the word, or `None` when it
	 * cannot be known from `vars`.
	 */
	static literalWith(
		word: ShellWord,
		vars: ReadonlyMap<string, string>,
		options?: { readonly context?: ShellWordContext },
	): Option.Option<string> {
		const assignment = options?.context === "assignment";
		let value = "";
		let quoted = false;
		let substituted = false;
		for (const part of word.parts) {
			switch (part.kind) {
				case "bare":
					value += part.value;
					break;
				case "glob":
					if (!assignment) return Option.none();
					value += part.raw;
					break;
				case "singleQuoted":
				case "ansiC":
					quoted = true;
					value += part.value;
					break;
				case "doubleQuoted": {
					quoted = true;
					if (part.expansions.length === 0) {
						value += part.value;
						break;
					}
					const text = doubleQuotedWith(part, vars);
					if (text === undefined) return Option.none();
					value += text;
					break;
				}
				case "variable": {
					const text = plainValue(part, vars);
					if (text === undefined || (!assignment && REWRITTEN_UNQUOTED.test(text))) return Option.none();
					substituted = true;
					value += text;
					break;
				}
				default:
					return Option.none();
			}
		}
		return substituted && !quoted && !assignment && value === "" ? Option.none() : Option.some(value);
	}
}
