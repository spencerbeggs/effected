// How `env -S` splits its string into arguments. Not shell grammar: its own
// quotes, escapes, `${NAME}` and `#`, from GNU coreutils' `build_argv`
// (checked against 9.4, 9.7 and 9.12) and FreeBSD's `split_spaces`, which
// macOS ships.

/** One argument split out of an `env -S` string. */
export interface EnvArgument {
	/** The argument as written in the string. */
	readonly raw: string;
	/**
	 * Its text, or `undefined` when it holds a `${NAME}`: `env` reads that from
	 * its own environment, which the caller does not know, and an argument that
	 * is nothing else may be no argument at all.
	 */
	readonly value: string | undefined;
}

// A set, not one string: a minifier inlines a constant string, which can put its control characters in a bundle raw.
const BLANKS: ReadonlySet<string> = new Set([" ", "\t", "\n", "\v", "\f", "\r"]);

/** The escapes that name a character, in every quoting but single quotes. */
const ESCAPES: ReadonlyMap<string, string> = new Map([
	["f", "\f"],
	["n", "\n"],
	["r", "\r"],
	["t", "\t"],
	["v", "\v"],
	['"', '"'],
	["#", "#"],
	["$", "$"],
	["'", "'"],
	["\\", "\\"],
]);

/** The only expansion `env` reads. Sticky, so a match starts at `lastIndex`. */
const VARIABLE = /\$\{[A-Za-z_][A-Za-z0-9_]*\}/y;

/**
 * Split `text` as `env -S` does, or `undefined` when `env` rejects it or when
 * GNU and BSD `env` disagree: an unclosed quote, an escape neither or only one
 * of them reads (BSD takes a backslash before a blank, GNU rejects it), `\c`
 * in double quotes, a trailing backslash, a `$` that opens no `${NAME}`, a `#`
 * right after a `${NAME}` that may be unset, or a NUL. One forward pass.
 */
export const splitEnvString = (text: string): ReadonlyArray<EnvArgument> | undefined => {
	const args: Array<EnvArgument> = [];
	let quote = "";
	// Where the open argument starts in `text`, or -1 between arguments.
	let from = -1;
	let value = "";
	let known = true;
	// The open argument is nothing but `${NAME}`s so far: no argument at all
	// when they are unset, so a `#` after them may start a comment.
	let unset = false;
	const close = (end: number): void => {
		if (from !== -1) args.push({ raw: text.slice(from, end), value: known ? value : undefined });
		from = -1;
		value = "";
		known = true;
		unset = false;
	};
	let i = 0;
	while (i < text.length) {
		const at = i;
		const c = text[i] as string;
		i += 1;
		if (c === "\0") return undefined;
		if (quote === "" && BLANKS.has(c)) {
			close(at);
			continue;
		}
		// `#` where an argument would start drops the rest of the string.
		if (c === "#" && from === -1) return args;
		if (c === "#" && unset) return undefined;
		if (c === "\\" && quote !== "'") {
			const next = text[i];
			i += 1;
			if (next === "_" && quote === "") {
				close(at);
				continue;
			}
			if (next === "c") {
				if (quote !== "") return undefined;
				close(at);
				return args;
			}
			const escaped = next === "_" ? " " : ESCAPES.get(next ?? "");
			if (escaped === undefined) return undefined;
			if (from === -1) from = at;
			unset = false;
			value += escaped;
			continue;
		}
		if (from === -1) {
			from = at;
			unset = c === "$";
		}
		if (c !== "$" || quote !== "") unset = false;
		if (c === quote) quote = "";
		else if (quote === "" && (c === "'" || c === '"')) quote = c;
		else if (c === "$" && quote !== "'") {
			VARIABLE.lastIndex = at;
			const match = VARIABLE.exec(text);
			if (match === null) return undefined;
			i = at + match[0].length;
			known = false;
		} else if (c === "\\" && (text[i] === "\\" || text[i] === "'")) {
			// The two escapes single quotes read.
			value += text[i] as string;
			i += 1;
		} else value += c;
	}
	if (quote !== "") return undefined;
	close(text.length);
	return args;
};
