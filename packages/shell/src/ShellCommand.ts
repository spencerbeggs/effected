// Resolving a segment to the command it runs: skip the leading words that do
// not name a command (reserved words, compound-command heads, assignments),
// unwrap the wrappers that run another command, and read the command name
// only when it is a literal.

import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { splitEnvString } from "./internal/envSplit.js";
import { NO_VARS, SHELL_RESERVED_WORDS, removeContinuations } from "./internal/raw.js";
import type { ShellAssignmentBuiltin } from "./ShellAssignmentBuiltin.js";
import { readAssignmentBuiltin } from "./ShellAssignmentBuiltin.js";
import type { ShellRedirection } from "./ShellRedirection.js";
import { ShellSegment } from "./ShellSegment.js";
import { ShellWord } from "./ShellWord.js";
import { ShellOpaquePart, ShellSingleQuotedPart } from "./ShellWordPart.js";

interface WrapperSpec {
	/** Short options that take an argument, attached or as the next word. */
	readonly short: string;
	/** Short options that take none. */
	readonly flags: string;
	/** Long options (without `--`) that take an argument, after `=` or as the next word. */
	readonly long: ReadonlySet<string>;
	/** Long options that take none, or only an optional one written after `=`. */
	readonly longFlags: ReadonlySet<string>;
	/** Options whose argument the wrapper splits into words of its own argv: `env -S`. */
	readonly splitShort: string;
	readonly splitLong: ReadonlySet<string>;
	/** Short options that make the wrapper itself the command (it runs nothing). */
	readonly keepShort: string;
	/**
	 * Which `NAME=value` words are skipped before the command:
	 *
	 * - `"env"`: `env`'s argv after quote removal. Options are read only up to
	 *   `--` or the first word that is not one; from there every word holding
	 *   an `=` is an assignment, so `env -- -x=1 git` and `env =x git` run
	 *   `git`, while in `env A=1 -i git` the `-i` is the command.
	 * - `"sudo"`: `sudo`'s argv after quote removal, read as `parse_args.c`'s
	 *   `is_envar` and `got_end_of_args` read it. A word holding an `=` whose
	 *   first character is neither `/` nor `=` is an assignment, wherever it
	 *   sits among the options, unless the argv word right before it is
	 *   exactly `--`, an option's value included. So `sudo /opt/x=1/git`,
	 *   `sudo =x`, `sudo -- A=1` and `sudo -p -- A=1` run that word, while
	 *   `sudo A=1 -u root git`, `sudo ./g=1 git` and `sudo -p-- A=1 git` run
	 *   `git`. A word before it that may expand to `--` names no command.
	 * - `"shell"`: the unquoted source, as the shell reads an assignment after
	 *   the `time` reserved word.
	 *
	 * For `env` and `sudo`, an assignment word that may not reach the wrapper
	 * as one argv word (`env A=$v git`) names no command, since bash may split
	 * it into an assignment and the command.
	 */
	readonly assignments: "none" | "env" | "sudo" | "shell";
	/** Whether a lone `-` is an option, skipped without ending the options. */
	readonly dashAlone: boolean;
}

const none: ReadonlySet<string> = new Set();

// Each table is the union of the implementations a command string may meet,
// so that no option is read as taking no argument when one of them takes
// one: an option missing from a table resolves to no name rather than to the
// word after it. Long options resolve by unique prefix, as `getopt_long`
// reads them.
const WRAPPERS: ReadonlyMap<string, WrapperSpec> = new Map<string, WrapperSpec>([
	[
		// sudo 1.9 (`parse_args.c`: `+Aa:BbC:c:D:Eeg:Hh::iKklNnPp:R:r:SsT:t:U:u:Vv`).
		// `-h` takes the next word as a host when it does not start `-`.
		"sudo",
		{
			short: "aCcDghpRrTtUu",
			flags: "ABbEeHiKklNnPSsVv",
			long: new Set([
				"auth-type",
				"close-from",
				"login-class",
				"chdir",
				"group",
				"host",
				"prompt",
				"chroot",
				"role",
				"type",
				"command-timeout",
				"other-user",
				"user",
			]),
			longFlags: new Set([
				"askpass",
				"background",
				"bell",
				"preserve-env",
				"edit",
				"set-home",
				"help",
				"login",
				"remove-timestamp",
				"reset-timestamp",
				"list",
				"non-interactive",
				"no-update",
				"preserve-groups",
				"stdin",
				"shell",
				"version",
				"validate",
			]),
			splitShort: "",
			splitLong: none,
			keepShort: "",
			assignments: "sudo",
			dashAlone: false,
		},
	],
	[
		// GNU coreutils 9.x (`-a`/`--argv0` is new in 9.x), with BSD env's `-P`
		// and FreeBSD's `-L` and `-U`, which take an argument.
		"env",
		{
			short: "aCuPLU",
			flags: "i0v",
			long: new Set(["argv0", "chdir", "unset", "env0-from"]),
			longFlags: new Set([
				"ignore-environment",
				"null",
				"block-signal",
				"default-signal",
				"ignore-signal",
				"list-signal-handling",
				"debug",
				"help",
				"version",
			]),
			splitShort: "S",
			splitLong: new Set(["split-string"]),
			keepShort: "",
			assignments: "env",
			dashAlone: true,
		},
	],
	[
		// The bash builtin: `command [-pVv]`.
		"command",
		{
			short: "",
			flags: "p",
			long: none,
			longFlags: none,
			splitShort: "",
			splitLong: none,
			keepShort: "vV",
			assignments: "none",
			dashAlone: false,
		},
	],
	[
		// The bash builtin: `exec [-cl] [-a name]`.
		"exec",
		{
			short: "a",
			flags: "cl",
			long: none,
			longFlags: none,
			splitShort: "",
			splitLong: none,
			keepShort: "",
			assignments: "none",
			dashAlone: false,
		},
	],
	[
		// GNU nohup takes only `--help` and `--version`; BSD nohup only `--`.
		"nohup",
		{
			short: "",
			flags: "",
			long: none,
			longFlags: new Set(["help", "version"]),
			splitShort: "",
			splitLong: none,
			keepShort: "",
			assignments: "none",
			dashAlone: false,
		},
	],
	[
		// The bash reserved word (`-p`), GNU time 1.9 (`+af:o:pqvV`, with
		// `--format`, `--output`, `--append`, `--portability`, `--quiet`,
		// `--verbose`) and BSD time (`ahlo:p`).
		"time",
		{
			short: "fo",
			flags: "ahlpqvV",
			long: new Set(["format", "output"]),
			longFlags: new Set(["append", "help", "portability", "quiet", "verbose", "version"]),
			splitShort: "",
			splitLong: none,
			keepShort: "",
			assignments: "shell",
			dashAlone: false,
		},
	],
]);

type LongOption = "argument" | "flag" | "split" | "unknown";

/**
 * A long option name as `getopt_long` resolves it: an exact match wins, then
 * a unique prefix of one known name. No match, or a prefix of more than one
 * name, is `"unknown"`: the tool rejects it, and the analyzer cannot tell
 * whether it would have taken an argument.
 */
const longOption = (spec: WrapperSpec, name: string): LongOption => {
	const kind = (option: string): LongOption =>
		spec.splitLong.has(option) ? "split" : spec.long.has(option) ? "argument" : "flag";
	if (spec.splitLong.has(name) || spec.long.has(name) || spec.longFlags.has(name)) return kind(name);
	let found: string | undefined;
	for (const set of [spec.splitLong, spec.long, spec.longFlags]) {
		for (const option of set) {
			if (!option.startsWith(name)) continue;
			if (found !== undefined) return "unknown";
			found = option;
		}
	}
	return found === undefined || name === "" ? "unknown" : kind(found);
};

const RESERVED: ReadonlySet<string> = new Set(SHELL_RESERVED_WORDS);

/** Words that open a compound command, after which `coproc NAME` names the coprocess. */
const COMPOUND_HEADS: ReadonlySet<string> = new Set(["{", "if", "while", "until", "for", "select", "case", "[["]);

/**
 * The word's text when it is one bare, unescaped part: the only form in
 * which the shell recognizes a reserved word.
 */
export const keyword = (word: ShellWord | undefined): string | undefined => {
	if (word === undefined) return undefined;
	const [only, ...rest] = word.parts;
	if (only === undefined || rest.length > 0 || only.kind !== "bare" || removeContinuations(only.raw) !== only.value)
		return undefined;
	return only.value;
};

/**
 * Whether an assignment or redirection starts in `[from, to)`, by binary
 * search over `prefixes`, their sorted start offsets.
 */
export const prefixedBetween = (prefixes: ReadonlyArray<number>, from: number, to: number): boolean => {
	let low = 0;
	let high = prefixes.length;
	while (low < high) {
		const mid = (low + high) >>> 1;
		if ((prefixes[mid] as number) < from) low = mid + 1;
		else high = mid;
	}
	return low < prefixes.length && (prefixes[low] as number) < to;
};

/** The start offsets of a segment's assignments and redirections, sorted. */
export const prefixesOf = (segment: ShellSegment): ReadonlyArray<number> => {
	const starts: Array<number> = [];
	for (const assignment of segment.assignments) starts.push(assignment.start);
	for (const redirection of segment.redirections) starts.push(redirection.start);
	return starts.sort((a, b) => a - b);
};

/** The arithmetic command `((…))`: a whole word that runs no command. */
const isArithmeticCommand = (word: ShellWord | undefined): boolean => {
	const [only, ...rest] = word?.parts ?? [];
	return only !== undefined && rest.length === 0 && only.kind === "arithmetic" && only.command;
};

/** `"[["` for a bare `[[` word, `"(("` for an arithmetic command, else `undefined`. */
const conditionalName = (word: ShellWord | undefined): "[[" | "((" | undefined =>
	keyword(word) === "[[" ? "[[" : isArithmeticCommand(word) ? "((" : undefined;

const startsCompound = (word: ShellWord | undefined): boolean => {
	const value = keyword(word);
	return (value !== undefined && COMPOUND_HEADS.has(value)) || isArithmeticCommand(word);
};

/**
 * An assignment as the shell reads one in prefix position, for a word the
 * lexer read outside command position (`time`'s GNU options, say): an unquoted
 * `NAME=` or `NAME[…]=`, once its backslash-newlines are gone. The lexer's own
 * command-position words reach `ShellSegment.assignments` and never come here.
 * The first part must be bare: a word split out of an `env -S` string is text
 * the shell never reads.
 */
const SHELL_ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*(?:\[[^\]]*\])?\+?=/;
export const isShellAssignment = (word: ShellWord): boolean =>
	word.parts[0]?.kind === "bare" && SHELL_ASSIGNMENT.test(removeContinuations(word.raw));

/**
 * The literal text a word starts with, after quote removal, up to its first
 * part the shell would expand. The whole word when it is literal.
 */
const literalPrefix = (word: ShellWord): string => {
	let prefix = "";
	for (const part of word.parts) {
		if (part.kind === "bare" || part.kind === "singleQuoted" || part.kind === "ansiC") prefix += part.value;
		else if (part.kind === "doubleQuoted" && part.expansions.length === 0) prefix += part.value;
		else break;
	}
	return prefix;
};

/** The last path segment: `/usr/bin/env` is `env`. */
const basename = (name: string): string => name.slice(name.lastIndexOf("/") + 1);

/** The shells whose `-c` takes a command string, by their last path segment. */
const SHELLS: ReadonlySet<string> = new Set(["bash", "sh", "dash", "zsh", "ksh"]);

/** Long options that take the next word as their argument: bash's two, and zsh's. */
const LONG_OPTIONS_WITH_ARGUMENT: ReadonlySet<string> = new Set(["--rcfile", "--init-file", "--emulate"]);

/**
 * bash's long options, which it also reads after a single dash, where every
 * other shell reads a cluster of letters: `-norc` holds a `c` in one only.
 */
const BASH_LONG_OPTIONS: ReadonlySet<string> = new Set([
	"debug",
	"debugger",
	"dump-po-strings",
	"dump-strings",
	"help",
	"init-file",
	"login",
	"noediting",
	"noprofile",
	"norc",
	"posix",
	"pretty-print",
	"protected",
	"rcfile",
	"restricted",
	"verbose",
	"version",
	"wordexp",
]);

/**
 * What a command runs as a command string:
 *
 * - `"none"`: it takes none (any other command, or a shell with no `-c`).
 * - `"input"`: a shell that takes none and no script file, so it reads its
 *   script from standard input. `interactive` as for `"read"`, and
 *   `elsewhere` when it reads another descriptor, whose text is not known.
 * - `"unread"`: it takes one, or may, that is not known.
 * - `"read"`: `script`. `sameShell` for `eval`, which runs it in the shell
 *   that reads it, aliases included, and `interactive` for a shell given `-i`,
 *   which reads its startup file's aliases.
 */
export type CommandString =
	| { readonly kind: "none" }
	| { readonly kind: "input"; readonly interactive: boolean; readonly elsewhere: boolean }
	| { readonly kind: "unread" }
	| {
			readonly kind: "read";
			readonly script: string;
			readonly sameShell: boolean;
			readonly interactive: boolean;
	  };

const NO_STRING: CommandString = { kind: "none" };
const UNREAD: CommandString = { kind: "unread" };

/** The script files that are the shell's own standard input. */
const INPUT_FILES: ReadonlySet<string> = new Set([
	"/dev/stdin",
	"/dev/fd/0",
	"/proc/self/fd/0",
	"/proc/thread-self/fd/0",
]);

/**
 * Whether a normalized path names a descriptor, from the root or from an
 * unknown directory: `dev/stdin`, `dev/fd/N`, or an `fd/N` below a process's
 * directory in `proc`. Read by segment, since a pattern for the last one
 * retries at every `proc` and is quadratic.
 */
const namesDescriptorFile = (path: string): boolean => {
	if (/(?:^|\/)dev\/(?:stdin$|fd\/)/.test(path)) return true;
	const segments = path.split("/");
	const proc = segments.indexOf("proc");
	return proc !== -1 && segments.lastIndexOf("fd", segments.length - 2) > proc + 1;
};

/** `path` without its empty, `.` and `..` segments, as far as its text says. */
const normalized = (path: string): string => {
	const segments: Array<string> = [];
	for (const segment of path.split("/")) {
		if (segment === "" || segment === ".") continue;
		if (segment === ".." && segments.length > 0 && segments.at(-1) !== "..") segments.pop();
		else if (segment !== ".." || !path.startsWith("/")) segments.push(segment);
	}
	return `${path.startsWith("/") ? "/" : ""}${segments.join("/")}`;
};

/**
 * Whether a shell given `word` as its script file reads a descriptor instead:
 * its own standard input, or another one, which a process substitution names
 * too. `undefined` for a script file.
 */
const descriptorFile = (word: ShellWord, name: string | undefined): "input" | "elsewhere" | undefined => {
	if (name === undefined) {
		return word.parts.some((part) => part.kind === "processSubstitution") ? "elsewhere" : undefined;
	}
	const path = normalized(name);
	if (INPUT_FILES.has(path)) return "input";
	return namesDescriptorFile(path) ? "elsewhere" : undefined;
};

/** `{a[$i]}`: a `$` or backtick in the subscript makes the parser keep the name as a word. */
const isExpandingName = (text: string): boolean =>
	/^\{[A-Za-z_]\w*\[/.test(text) && text.endsWith("]}") && /[$`]/.test(text);

/** The words of `segment` that may name a redirection's descriptor (`{a[$i]}<`). */
const descriptorWords = (segment: ShellSegment): ReadonlySet<ShellWord> => {
	const { redirections, words } = segment;
	if (redirections.length === 0) return new Set();
	const starts = new Set(redirections.map(({ start }) => start));
	return new Set(words.filter((word) => starts.has(word.end) && isExpandingName(word.joined)));
};

/**
 * Whether a redirection of `command` names its descriptor (`{fd}<`). Some
 * versions of bash read it so, and in others the name is an argument.
 */
const namesDescriptor = ({ segment }: ShellCommand): boolean =>
	segment.redirections.some(({ variable }) => Option.isSome(variable)) || descriptorWords(segment).size > 0;

/** The word a shell that knows no named descriptors reads in `{fd}<`. */
const variableWord = ({ start, variable }: ShellRedirection): ReadonlyArray<ShellWord> => {
	if (Option.isNone(variable)) return [];
	const raw = `{${variable.value}}`;
	const at = { start, end: start, raw };
	return [ShellWord.make({ ...at, parts: [ShellSingleQuotedPart.make({ ...at, value: raw })] })];
};

/** Whether two readings of a segment start their command at the same word. */
const sameWord = (a: ShellWord | undefined, b: ShellWord | undefined): boolean =>
	a === b || (a !== undefined && b !== undefined && a.start === b.start && a.end === b.end && a.raw === b.raw);

/** The options that make a shell print and exit, read only as its first word. */
const PRINTS_ONLY: ReadonlySet<string> = new Set(["--version", "--help"]);

/** A file name no shell expands or splits. */
const PLAIN_NAME = /^[\w./+:@%,=~-]+$/;

/**
 * A shell's `-c` script: the first word after its options, once `-c` is
 * among them. The shells read the same options in different ways, so a
 * spelling that hides the `-c` or the script in any of them is unread.
 */
const shellScript = (
	shell: string,
	args: ReadonlyArray<ShellWord>,
	vars: ReadonlyMap<string, string>,
): CommandString => {
	// Only these two are sure to take an `o`'s argument from the next word, whatever follows the `o`.
	const nextWord = shell === "bash" || shell === "dash";
	let command = false;
	let interactive = false;
	let input = false;
	let index = 0;
	while (index < args.length) {
		const value = Option.getOrUndefined(ShellWord.literalWith(args[index] as ShellWord, vars));
		// It may be, or hold, the `-c`.
		if (value === undefined) return UNREAD;
		if (value === "--" || value === "-") {
			index += 1;
			break;
		}
		if (value.startsWith("--")) {
			const takesNext = LONG_OPTIONS_WITH_ARGUMENT.has(value);
			if (takesNext && mayNotBeOneWord(args[index + 1])) return UNREAD;
			index += takesNext ? 2 : 1;
			continue;
		}
		if (value[0] !== "-" && value[0] !== "+") break;
		// A lone `+` is an option word in every shell, and `+c` is `-c` in most.
		if (value === "+" || (value[0] === "+" && value.includes("c"))) return UNREAD;
		if (value[0] === "-" && BASH_LONG_OPTIONS.has(value.slice(1))) return UNREAD;
		// A cluster: `-ec`, `-co pipefail`. Each `o` or `O` takes the next word.
		let taken = 0;
		for (let k = 1; k < value.length; k += 1) {
			// zsh ends its options at a `b` or an inner `-`, and mksh's `-T` takes the next word.
			if (value[k] === "-" || (value[k] === "b" && shell === "zsh")) return UNREAD;
			if (value[k] === "T" && !nextWord) return UNREAD;
			if (value[k] === "c") command = true;
			if (value[k] === "i" && value[0] === "-") interactive = true;
			if (value[k] === "s") input = true;
			if (value[k] !== "o" && value[k] !== "O") continue;
			// zsh and ksh read the rest of the word as the option's name, and `O` takes nothing in zsh.
			if (!nextWord && (k < value.length - 1 || value[k] === "O")) return UNREAD;
			taken += 1;
		}
		for (let k = 1; k <= taken; k += 1) {
			const argument = args[index + k];
			const name = argument && Option.getOrUndefined(ShellWord.literalWith(argument, vars));
			// ksh takes no option word as a name: `ksh -o -c '…'` runs the script.
			if (name === undefined || (!nextWord && /^[-+]/.test(name))) return UNREAD;
		}
		index += 1 + taken;
	}
	const word = args[index];
	if (!command) {
		const first = args[0] && Option.getOrUndefined(ShellWord.literalWith(args[0], vars));
		if (first !== undefined && PRINTS_ONLY.has(first)) return NO_STRING;
		if (word === undefined || input) return { kind: "input", interactive, elsewhere: false };
		const name = Option.getOrUndefined(ShellWord.literalWith(word, vars));
		const file = descriptorFile(word, name);
		if (file !== undefined) return { kind: "input", interactive, elsewhere: file === "elsewhere" };
		// ksh93 expands a script's name as shell text, so `ksh 'git push'` runs it. `sh` is ksh93 on some systems.
		if (shell !== "ksh" && shell !== "sh") return NO_STRING;
		return name !== undefined && PLAIN_NAME.test(name) ? NO_STRING : UNREAD;
	}
	const script = word === undefined ? undefined : Option.getOrUndefined(ShellWord.literalWith(word, vars));
	return script === undefined ? UNREAD : { kind: "read", script, sameShell: false, interactive };
};

/** `eval`'s command string: its words joined by spaces, past a leading `--`. */
const evalScript = (args: ReadonlyArray<ShellWord>, vars: ReadonlyMap<string, string>): CommandString => {
	const words: Array<string> = [];
	for (let index = 0; index < args.length; index += 1) {
		const value = Option.getOrUndefined(ShellWord.literalWith(args[index] as ShellWord, vars));
		if (value === undefined) return UNREAD;
		if (index === 0 && value === "--") continue;
		// An option eval does not take: bash rejects it.
		if (index === 0 && value.length > 1 && value[0] === "-") return UNREAD;
		words.push(value);
	}
	return { kind: "read", script: words.join(" "), sameShell: true, interactive: false };
};

/** Whether the command called `base` runs a string: a shell or `eval`. */
const runsString = (base: string): boolean => base === "eval" || SHELLS.has(base);

/** Whether the first of a command's `words` names a shell or `eval`. */
const startsWithShell = ([word]: ReadonlyArray<ShellWord>): boolean =>
	word !== undefined && Option.exists(word.literal, (name) => runsString(basename(name)));

/** The command string `command` runs, for `ShellCommand.commandString` and the walk. */
export const readCommandString = (
	command: ShellCommand,
	vars: ReadonlyMap<string, string> = NO_VARS,
): CommandString => {
	if (Option.isNone(command.name)) {
		// A descriptor may have cost a shell or `eval` its name: it still runs a string that was not read.
		if (!namesDescriptor(command)) return NO_STRING;
		const { words, without, every } = readings(command.segment);
		return [words, without, every].some(startsWithShell) ? UNREAD : NO_STRING;
	}
	const base = basename(command.name.value);
	if (!runsString(base)) return NO_STRING;
	if (namesDescriptor(command)) return UNREAD;
	return base === "eval" ? evalScript(command.args, vars) : shellScript(base, command.args, vars);
};

/** An unquoted heredoc's escapes: a backslash before any other character stays. */
const HEREDOC_ESCAPE = /\\([$`\\])/g;

/**
 * The text `command` reads on its standard input: a string when a redirection
 * gives it a literal one, `undefined` when one gives it anything else, and
 * `null` when none redirects descriptor 0, so the input is whatever the
 * command inherits. The last redirection wins, as in bash.
 */
export const readInput = (command: ShellCommand): string | undefined | null => {
	const last = command.segment.redirections.findLast(({ fd, variable, operator }) =>
		Option.isSome(fd) ? fd.value === 0 : Option.isNone(variable) && operator.startsWith("<"),
	);
	if (last === undefined) return null;
	const { target } = last;
	if (target.kind === "heredoc") {
		if (target.quoted) return target.text;
		return target.expansions.length > 0 ? undefined : target.joined.replace(HEREDOC_ESCAPE, "$1");
	}
	const value = Option.getOrUndefined(target.literal);
	if (last.operator === "<<<") return value;
	return last.operator === "<" && value === "/dev/null" ? "" : undefined;
};

/**
 * Skip, from `from`, the words before a command name that do not name one,
 * pushing the words of every `[[ … ]]` and `((…))` among them to `evaluated`:
 * reserved words, `[[ … ]]`, the arithmetic command `((…))`, the heads of
 * `for NAME`, `select NAME`, `function NAME` and `coproc NAME`, and
 * assignments. The shell lets a compound command's closing word be followed
 * directly by `then`, `do` or `{`, so `if [[ -n x ]] then git commit; fi`
 * is one segment whose command is `git`.
 */
export const skipPrefix = (
	words: ReadonlyArray<ShellWord>,
	from: number,
	evaluated: Array<ShellWord>,
	prefixes: ReadonlyArray<number>,
): number => {
	let index = from;
	while (index < words.length) {
		const word = words[index] as ShellWord;
		// After an assignment or a redirection, a reserved word is the
		// command's name, as bash reads it (`FOO=1 [[` runs `[[`).
		const after = index === 0 ? -1 : (words[index - 1] as ShellWord).end;
		if (prefixedBetween(prefixes, after, word.start)) return index;
		const value = keyword(word);
		if (value === "[[") {
			let close = index + 1;
			while (close < words.length && keyword(words[close]) !== "]]") close += 1;
			// An unclosed `[[` is the command: it and every word after it are its
			// test. A loop, not a spread: a megabyte of words overflows a call's
			// arguments.
			for (let k = index; k <= close && k < words.length; k += 1) evaluated.push(words[k] as ShellWord);
			if (close === words.length) return index;
			index = close + 1;
			continue;
		}
		if (value === "for" || value === "select") {
			if (isArithmeticCommand(words[index + 1])) {
				evaluated.push(words[index + 1] as ShellWord);
				index += 2;
				continue;
			}
			const after = keyword(words[index + 2]);
			if (words[index + 1] !== undefined && (after === "do" || after === "{")) {
				index += 2;
				continue;
			}
			return index;
		}
		if (value === "function") {
			index += 2;
			continue;
		}
		if (value === "coproc") {
			index += 1;
			if (!startsCompound(words[index]) && startsCompound(words[index + 1])) index += 1;
			continue;
		}
		if ((value !== undefined && RESERVED.has(value)) || isArithmeticCommand(word)) {
			if (isArithmeticCommand(word)) evaluated.push(word);
			index += 1;
			continue;
		}
		if (isShellAssignment(word)) {
			index += 1;
			continue;
		}
		return index;
	}
	return words.length;
};

/**
 * Whether `word` may reach the wrapper as more or fewer than one argv word:
 * an unquoted expansion, brace, glob or opaque part word-splits or expands to
 * several, and so does a `@` expansion in double quotes (`"$@"`,
 * `"${a[@]}"`). Bare, quoted and ANSI-C text, a tilde and any other
 * double-quoted expansion (`"$v"`, `"$*"`) stay one word.
 */
const mayNotBeOneWord = (word: ShellWord | undefined): boolean =>
	word?.parts.some((part) => {
		switch (part.kind) {
			case "bare":
			case "singleQuoted":
			case "ansiC":
			case "tilde":
				return false;
			case "doubleQuoted":
				return part.expansions.some((expansion) => expansion.kind === "variable" && expansion.expression.includes("@"));
			default:
				return true;
		}
	}) === true;

/**
 * Whether `word` is exactly `--` after quote removal: `"maybe"` when it has
 * no literal and its literal prefix could still grow into one.
 */
const endOfArgs = (word: ShellWord | undefined): "yes" | "no" | "maybe" => {
	if (word === undefined) return "no";
	if (Option.isSome(word.literal)) return word.literal.value === "--" ? "yes" : "no";
	return "--".startsWith(literalPrefix(word)) ? "maybe" : "no";
};

type Step =
	| { readonly kind: "next"; readonly index: number }
	| { readonly kind: "unknown"; readonly index: number }
	/** An `env -S` at `index`, whose string is the value `text` of `word`; the words after it start at `next`. */
	| {
			readonly kind: "split";
			readonly index: number;
			readonly word: ShellWord;
			readonly text: string;
			readonly next: number;
	  }
	| { readonly kind: "keep" };

/**
 * An option whose string the wrapper splits: `attached` when the string is
 * written in the option word, else the next word's literal.
 */
const splitStep = (words: ReadonlyArray<ShellWord>, index: number, attached: string | undefined): Step => {
	const word = words[attached === undefined ? index + 1 : index];
	const text = attached ?? (word === undefined ? undefined : Option.getOrUndefined(word.literal));
	if (word === undefined || text === undefined) return { kind: "unknown", index };
	return { kind: "split", index, word, text, next: index + (attached === undefined ? 2 : 1) };
};

/** Skip a wrapper's options (and, for `sudo`/`env`, its assignments) from `index`. */
const skipOptions = (words: ReadonlyArray<ShellWord>, from: number, spec: WrapperSpec): Step => {
	let index = from;
	let options = true;
	while (index < words.length) {
		const word = words[index] as ShellWord;
		if (spec.assignments === "shell" && isShellAssignment(word)) {
			index += 1;
			continue;
		}
		// The text the wrapper is sure to see: `env B="$X" git` expands the
		// value, but `B=` is literal, so `env` still reads an assignment.
		const prefix = literalPrefix(word);
		const option = options && prefix.startsWith("-");
		const assignment =
			spec.assignments === "env" || (spec.assignments === "sudo" && prefix[0] !== "/" && prefix[0] !== "=");
		if (!option && assignment && prefix.includes("=")) {
			if (spec.assignments === "sudo") {
				// sudo's `got_end_of_args`: the argv word before this one is
				// exactly `--`, whatever role it played, an option's value
				// included. One that may expand to `--` leaves the role unknown.
				const end = endOfArgs(words[index - 1]);
				if (end === "maybe") return { kind: "unknown", index };
				if (end === "yes") return { kind: "next", index };
			}
			// `env A=$v git` splits into `A=1` and the command `c1` when `v` is `1 c1`.
			if (mayNotBeOneWord(word)) return { kind: "unknown", index };
			// `env` reads no option after its first assignment.
			if (spec.assignments === "env") options = false;
			index += 1;
			continue;
		}
		const literal = word.literal;
		// A word with no literal ends resolution at it: the caller reports no name.
		if (Option.isNone(literal)) return { kind: "next", index };
		const value = literal.value;
		if (option) {
			if (value === "--") {
				// `env -- FOO=1 git` still reads `FOO=1` as an assignment.
				options = false;
				index += 1;
				continue;
			}
			if (value === "-") {
				if (!spec.dashAlone) return { kind: "next", index };
				index += 1;
				continue;
			}
			if (value.startsWith("--")) {
				const equals = value.indexOf("=");
				const resolved = longOption(spec, equals === -1 ? value.slice(2) : value.slice(2, equals));
				if (resolved === "unknown") return { kind: "unknown", index };
				if (resolved === "split") return splitStep(words, index, equals === -1 ? undefined : value.slice(equals + 1));
				if (equals === -1 && resolved === "argument") {
					if (mayNotBeOneWord(words[index + 1])) return { kind: "unknown", index };
					index += 2;
				} else index += 1;
				continue;
			}
			let consumed = 1;
			for (let k = 1; k < value.length; k += 1) {
				const short = value[k] as string;
				if (spec.splitShort.includes(short))
					return splitStep(words, index, k === value.length - 1 ? undefined : value.slice(k + 1));
				if (spec.keepShort.includes(short)) return { kind: "keep" };
				if (spec.short.includes(short)) {
					if (k === value.length - 1) consumed = 2;
					break;
				}
				// An option the table does not know may take an argument.
				if (!spec.flags.includes(short)) return { kind: "unknown", index };
			}
			// The value word an option takes: `env -u $v git` runs `c1` when `v`
			// is `X c1`, so a value that may split leaves the command unknown.
			if (consumed === 2 && mayNotBeOneWord(words[index + 1])) return { kind: "unknown", index };
			index += consumed;
			continue;
		}
		// `env - -i git`: a lone `-` after the options is `-i` too.
		if (value === "-" && spec.dashAlone) {
			index += 1;
			continue;
		}
		return { kind: "next", index };
	}
	return { kind: "next", index };
};

/**
 * The most `env -S` strings one segment's resolution splits. Each split copies
 * the words after it and re-reads at most the string it came from, so the cap
 * keeps `env -S-S-S…` and a run of `-S` options linear. Past it the command
 * has no name.
 */
const MAX_SPLITS = 16;

/**
 * The words `env` reads in place of an `-S` option, or `undefined` when the
 * string cannot be split exactly. Each has the span of the word its string was
 * written in and a part no shell rule reads: single-quoted text, or an opaque
 * part for an argument holding a `${NAME}`.
 */
const splitWords = (step: Extract<Step, { kind: "split" }>): ReadonlyArray<ShellWord> | undefined => {
	const { start, end } = step.word;
	return splitEnvString(step.text)?.map(({ raw, value }) =>
		ShellWord.make({
			start,
			end,
			raw,
			parts: [
				value === undefined
					? ShellOpaquePart.make({ start, end, raw, substitutions: [] })
					: ShellSingleQuotedPart.make({ start, end, raw, value }),
			],
		}),
	);
};

/**
 * One word of an `env -S` string, from {@link ShellCommand.splitString}.
 *
 * @public
 */
export interface ShellSplitWord {
	/** The word as written in the string. */
	readonly raw: string;
	/**
	 * Its text after `env`'s quotes and escapes, or `None` when it holds a
	 * `${NAME}`, which `env` reads from its own environment. A word that is
	 * nothing else may be no word at all.
	 */
	readonly value: Option.Option<string>;
}

/**
 * The command a segment runs, resolved from its words.
 *
 * @remarks
 * `name` is the literal command name after the words that name no command
 * are skipped (see {@link ShellCommand.reservedWords}) and wrappers
 * unwrapped, and `args` are the words after it. `wrappers` lists the wrapper
 * commands unwrapped on the way, outermost first, as written, so
 * `sudo env FOO=1 git commit` resolves to `git` with `wrappers`
 * `["sudo", "env"]`.
 *
 * A segment whose only command is a `[[ … ]]` or an arithmetic command
 * `((…))` resolves to the name `[[` or `((`, with the words after it as
 * `args`: bash evaluates it, and evaluation can run a command that no
 * substitution shows (`[[ 'a[$(cmd)]' -eq 0 ]]` runs `cmd`), so a guard
 * needs a name to refuse. Run straight into `then` or `do` in the same
 * segment (`if [[ x ]] then git commit; fi`) it is skipped, and the command
 * after it is the name.
 *
 * `evaluated` lists the words of every `[[ … ]]` and arithmetic command
 * `((…))` the segment evaluates, in source order, whether skipped on the way
 * to the name or the name itself: each `[[ … ]]` from `[[` to its `]]` (to
 * the segment's end when it has none), each `((…))` as its one word,
 * `for ((…))` included. So `if [[ x -eq 0 ]] then git commit; fi` names
 * `git`, with the `[[`, `x`, `-eq`, `0` and `]]` words in `evaluated`, and a
 * guard refuses arithmetic tests by reading it rather than the segment's
 * words. The segmenter splits a `[[ … ]]` on `&&` and `||`, so its later
 * operands sit in later segments whose `role` is `"conditional"`: such a
 * segment names no command up to the test's `]]`, puts those words in its
 * own `evaluated`, and resolves whatever follows the `]]` as usual
 * (`if [[ a && b ]] then git commit; fi` names `git` in its second
 * segment). A segment whose `role` is `"casePattern"` holds a `case`
 * clause's patterns and names no command either.
 *
 * Two shapes resolve to `None`, and a guard must tell them apart by `args`:
 *
 * - **No command at all**, with no args: a segment with no words, or only
 *   words that run nothing, such as `fi`, `}`, `done` or the assignments of
 *   `FOO=$(cmd)`. Any substitution inside one is still listed by
 *   `ShellScript.substitutions`.
 * - **A command the analyzer cannot name**, with `args` the words from the
 *   one resolution stopped at, inclusive: a command word with no literal
 *   (`$GIT commit` gives the args `$GIT`, `commit`), an `env -S` string that
 *   cannot be split exactly (`env -S "$x"`), a wrapper option its table does
 *   not know (`env --i FOO git` gives the args `--i`, `FOO`, `git`), or an
 *   alias `ShellScript.commands` was given and could not expand.
 *
 * `name` is the word as written: `/usr/bin/git` stays `/usr/bin/git`, so
 * compare its last path segment. Wrappers are matched by that segment, so
 * `/usr/bin/env git` unwraps. Commands that take a command string
 * (`bash -c`, `eval`, `xargs`, `find -exec`) are reported as their own name:
 * `ShellScript.allCommands` with `commandStrings` reads the first two.
 *
 * `args` are words of `segment`, except those split out of an `env -S`
 * string: such a word has the span of the word that string was written in, a
 * `raw` that is the argument as written in the string, and one part, a
 * `singleQuoted` one holding its text or, for an argument that holds a
 * `${NAME}` read from `env`'s environment, an `opaque` one, so its `literal`
 * is `None`.
 *
 * @public
 */
export class ShellCommand extends Schema.Class<ShellCommand>("ShellCommand")({
	segment: ShellSegment,
	name: Schema.Option(Schema.String),
	args: Schema.Array(ShellWord),
	wrappers: Schema.Array(Schema.String),
	evaluated: Schema.Array(ShellWord),
}) {
	/**
	 * The wrapper commands {@link ShellCommand.fromSegment} unwraps.
	 *
	 * @remarks
	 * `sudo` (sudo 1.9's options and `NAME=value` words), `env` (GNU
	 * coreutils 9.x, whose `-a NAME` / `--argv0` is new in 9.x, with BSD's
	 * `-P DIR` and FreeBSD's `-L` and `-U`, `-`, and `NAME=value` words),
	 * `command` (`-p`), `exec` (`-a NAME`, `-c`, `-l`), `nohup` and `time`
	 * (the reserved word's `-p`, GNU and BSD `time`'s options, and unquoted
	 * assignments, since `time` is a reserved word). Each option table is the
	 * union of those implementations, so no option one of them reads with an
	 * argument is read as a flag.
	 *
	 * Options are read as `getopt_long` reads them: a long option is its
	 * exact name or a unique prefix of one (`env --unse FOO` is `--unset`,
	 * `sudo --us root` is `--user`), clustered short options end at the
	 * first that takes an argument, and an option the table does not know,
	 * or a prefix of more than one name (`env --i`), stops resolution with no
	 * name, since it may take the word after it. `env` reads options up to
	 * `--` or its first other word, and from there every word holding an `=`
	 * is an assignment, so `env -- -x=1 git` and `env =x git` unwrap to `git`
	 * while `env A=1 -i git` runs `-i`; a lone `-` is skipped without ending
	 * the options, as BSD `env` reads it. `sudo` reads a `NAME=value` word
	 * among its options, but never one whose first character is `/` or `=`,
	 * and never one right after an argv word that is exactly `--`, an
	 * option's value included, so `sudo /opt/x=1/git`, `sudo =x` and
	 * `sudo -p -- A=1 git` run that word. A `NAME=value` word counts after
	 * quote removal for `env` and `sudo`, as they read their argv, so
	 * `env "FOO=a b" git` unwraps to `git`; a quoted option (`env "-i"`) is an
	 * option too. A word a wrapper steps over, an option's separate value or a
	 * `NAME=value` word, that may not reach it as exactly one argv word stops
	 * resolution with no name: an unquoted expansion, brace or glob
	 * (`env -u $v git`, `exec -a {x,y} git`), or a double-quoted `"$@"`, since
	 * bash splits it and the wrapper may run a word the analyzer never sees.
	 * A double-quoted `"$v"` is one word, so `env -u "$v" git` unwraps. A
	 * wrapper is recognized by its last path segment, so `/usr/bin/env`
	 * unwraps. `command -v` and `command -V` only look a name up, so they do
	 * not unwrap: the command is `command`. Other wrappers (`nice`,
	 * `xargs`, `timeout`, `stdbuf`) are reported as the command.
	 *
	 * `env -S STRING`, `--split-string=STRING` and a cluster such as `-iS`
	 * split the string by `env`'s own rules, which are not the shell's, and
	 * read the result as more of `env`'s arguments: blanks separate, `'…'` and
	 * `"…"` quote, `\_` is a blank (a separator outside quotes), `\c` and a `#`
	 * that would start an argument drop the rest, `\f`, `\n`, `\r`, `\t`, `\v`,
	 * `\"`, `\#`, `\$`, `\'` and `\\` name a character, and `${NAME}` is
	 * `env`'s own variable, never split. Those are the rules GNU coreutils and
	 * the BSD `env` of macOS share. A string with no literal, one `env` rejects
	 * (an unclosed quote, `$NAME`, an unknown escape), one only BSD accepts (a
	 * backslash before a blank), a `${NAME}` before the command's name, and a
	 * seventeenth `-S` in one segment all stop resolution with no name.
	 */
	static readonly wrapperNames: ReadonlyArray<string> = [...WRAPPERS.keys()];

	/**
	 * The reserved words skipped before a command name.
	 *
	 * @remarks
	 * `!`, `{`, `}`, `if`, `then`, `elif`, `else`, `fi`, `do`, `done`,
	 * `while`, `until`, `esac` and `coproc`, recognized only when written
	 * bare. They precede (or close around) a command, so skipping them finds
	 * the command in `if git diff --quiet; then git commit; fi`.
	 *
	 * Also skipped, because the shell lets a compound command's closing word
	 * run straight into `then`, `do` or `{`: a whole `[[ … ]]`, the arithmetic
	 * command `((…))`, `for NAME` and `select NAME` when `do` or `{` follows
	 * (and `for ((…))`), `function NAME`, the `NAME` of `coproc NAME` before a
	 * compound command, and unquoted assignments after any of these. So
	 * `if [[ -n x ]] then FOO=1 git commit; fi` resolves to `git`. A
	 * `for NAME in WORDS` list and a `case WORD in` head name no command and
	 * are reported as `for` and `case`.
	 */
	static readonly reservedWords: ReadonlyArray<string> = SHELL_RESERVED_WORDS;

	/**
	 * The command as an assignment builtin, `declare`, `typeset`, `local`,
	 * `export` or `readonly`: its `args` split into options and operands as
	 * bash reads them, and where its array values' keys become strings.
	 *
	 * @remarks
	 * `Some` when `name` is exactly one of the five, wrapped or not (a path
	 * such as `/bin/export` names no builtin), and `None` otherwise. Read the
	 * options from it rather than from `args`: `declare y=1 -i` has no `-i`
	 * option, and a word that may expand to one leaves `resolved` `false`.
	 * Read the keys from `associativeFrom`, never from the options: bash
	 * marks them from the words as written, so `declare -- -A x=([k]=1)`
	 * keeps `k` a string while `declare "-A" x=([k]=1)` evaluates it as
	 * arithmetic. See {@link ShellAssignmentBuiltin}.
	 *
	 * @example
	 * ```ts
	 * import { ShellCommand, ShellSyntax } from "@effected/shell";
	 * import { Option } from "effect";
	 *
	 * const [segment] = ShellSyntax.parse("declare -ix -- -A y=1").segments;
	 * const view = Option.getOrThrow(ShellCommand.fromSegment(segment!).assignmentBuiltin);
	 * console.log(view.options.map((w) => w.raw), view.operands.map((w) => w.raw), view.associativeFrom);
	 * // => [ '-ix' ] [ '-A', 'y=1' ] { _id: 'Option', _tag: 'Some', value: 1 }
	 * ```
	 */
	get assignmentBuiltin(): Option.Option<ShellAssignmentBuiltin> {
		if (Option.isNone(this.name)) return Option.none();
		const words = this.segment.words;
		const word = words[words.length - this.args.length - 1];
		return readAssignmentBuiltin(this.name.value, word, this.args, this.wrappers.length > 0);
	}

	/**
	 * The command string a shell or `eval` would run: the script of
	 * `bash -c '…'` or `sh -c '…'`, or the words of `eval '…'` joined by
	 * spaces, for the caller to parse with `ShellSyntax.parse`.
	 *
	 * @remarks
	 * A shell is `bash`, `sh`, `dash`, `zsh` or `ksh`, matched by the name's
	 * last path segment and reached through any wrapper
	 * (`sudo bash -c '…'`). Its options are read as bash reads them: a
	 * cluster such as `-ec`, `-lc` or `-cx` sets `-c` wherever the `c` sits,
	 * each `o` or `O` in a cluster takes the next word (`-o pipefail`,
	 * `-co pipefail`), `--rcfile`, `--init-file` and zsh's `--emulate` take the
	 * next word, other long options take none, and `--` or a lone `-` ends them. The script is
	 * the first word after the options, so `bash -c -e '…'` and
	 * `bash -c -- '…'` read it too; the words after it are its `$0`, `$1`
	 * and on. `eval` skips one leading `--`.
	 *
	 * The shells read some spellings differently, and one of them would hide
	 * the script, so each of these is `None`: an `o` with more of the word
	 * after it, or an `O`, outside bash and dash (`zsh -oerrexit -c '…'`), a
	 * lone `+`, `+c`, a long option after one dash (`bash -login -c '…'`),
	 * and, for `ksh` and `sh`, a script file whose name a shell would expand,
	 * because ksh93 runs it as text (`ksh 'git push'`). A walk with
	 * `commandStrings` lists the command in `unread`.
	 *
	 * Every word read on the way must have a value, through
	 * `ShellWord.literalWith(word, vars)` (`ShellWord.literal` with no
	 * `vars`), so `bash -c "$cmd"` is `None` unless `vars` holds `cmd`.
	 * `None` too for a shell with no `-c` (`bash script.sh`), a `-c` with no
	 * script, an option `eval` does not take, a command with no name, and
	 * any other command. `eval` with no words is `Some("")`.
	 *
	 * @example
	 * ```ts
	 * import { ShellCommand, ShellSyntax } from "@effected/shell";
	 * import { Option } from "effect";
	 *
	 * const [command] = ShellSyntax.parse("sudo bash -ec 'rm -rf build'").commands();
	 * console.log(Option.getOrNull(ShellCommand.commandString(command!)));
	 * // => rm -rf build
	 * ```
	 *
	 * @param command - The resolved command.
	 * @param vars - Variables whose plain `$NAME` / `${NAME}` the words may hold.
	 * @returns The command string, or `None` when it is not known.
	 */
	static commandString(command: ShellCommand, vars: ReadonlyMap<string, string> = NO_VARS): Option.Option<string> {
		const string = readCommandString(command, vars);
		return string.kind === "read" ? Option.some(string.script) : Option.none();
	}

	/**
	 * Split a string into words as `env -S` does.
	 *
	 * @remarks
	 * For a command that hands `env -S` its string without the shell running
	 * that `env` itself, such as `xargs env -S '…'` or
	 * `find . -exec env -S '…' ;`: {@link ShellCommand.fromSegment} reports
	 * those as `xargs` and `find`. It is `env`'s own grammar (quotes, escapes,
	 * `#` comments), not the shell's.
	 *
	 * `None` when `env` rejects the string, or GNU and BSD `env` read it
	 * differently: an open quote, a `$` that opens no `${NAME}`, an escape only
	 * one of them takes. A guard must refuse it.
	 *
	 * @example
	 * ```ts
	 * import { ShellCommand } from "@effected/shell";
	 * import { Option } from "effect";
	 *
	 * const words = ShellCommand.splitString("git commit -m 'a b'");
	 * console.log(Option.getOrThrow(words).map((word) => Option.getOrNull(word.value)));
	 * // => [ 'git', 'commit', '-m', 'a b' ]
	 * ```
	 *
	 * @param text - The string `env -S` is given, after the shell's own quote removal.
	 * @returns The words, or `None` when they are not known.
	 */
	static splitString(text: string): Option.Option<ReadonlyArray<ShellSplitWord>> {
		return Option.map(Option.fromUndefinedOr(splitEnvString(text)), (words) =>
			words.map(({ raw, value }) => ({ raw, value: Option.fromUndefinedOr(value) })),
		);
	}

	/**
	 * Resolve the command a segment runs.
	 *
	 * @example
	 * ```ts
	 * import { ShellCommand, ShellSyntax } from "@effected/shell";
	 * import { Option } from "effect";
	 *
	 * const [segment] = ShellSyntax.parse("sudo -u root FOO=1 git commit -m wip").segments;
	 * const command = ShellCommand.fromSegment(segment!);
	 * console.log(Option.getOrUndefined(command.name), command.wrappers);
	 * // => git [ 'sudo' ]
	 * ```
	 *
	 * @param segment - The segment to resolve.
	 * @returns The resolved command; pure and total.
	 */
	static fromSegment(segment: ShellSegment): ShellCommand {
		const { command, words } = resolve(segment, segment.words);
		if (!namesDescriptor(command)) return command;
		// When a descriptor's name changes which word is the command, it has no name.
		const { held, named, without, every } = readings(segment);
		// Where the name itself is the command, the other shells find none to run.
		const harmless = every[0] !== undefined && named.includes(every[0]);
		const agreed = sameWord(words[0], without[0]) && (harmless || sameWord(words[0], every[0]));
		// Nor has it one when an argument may be a descriptor: `git {a[$i]}<file push`.
		if (agreed && !words.some((word) => held.has(word))) return command;
		const { evaluated, wrappers } = command;
		// No name with no arguments would say that no shell runs anything.
		const args = [words, without, every].find((each) => each.length > 0) ?? [];
		return ShellCommand.make({ segment, name: Option.none(), args, wrappers, evaluated });
	}
}

/** A segment's command, and its words from the one that names it, or that may, on. */
interface Resolved {
	readonly command: ShellCommand;
	readonly words: ReadonlyArray<ShellWord>;
}

/**
 * A segment's command words, read each way a shell may: as parsed, `without`
 * the words that may name a descriptor, and with `every` such name a word.
 * bash since 4.1 takes `{fd}<` for a redirection, and other shells for a word.
 */
const readings = (segment: ShellSegment) => {
	const held = descriptorWords(segment);
	const named = segment.redirections.flatMap(variableWord);
	return {
		held,
		named,
		words: resolve(segment, segment.words).words,
		without: resolve(
			segment,
			segment.words.filter((each) => !held.has(each)),
		).words,
		every: resolve(
			segment,
			[...segment.words, ...named].sort((a, b) => a.start - b.start),
		).words,
	};
};

/** The command `segment` runs, read from `segmentWords`. */
const resolve = (segment: ShellSegment, segmentWords: ReadonlyArray<ShellWord>): Resolved => {
	let words = segmentWords;
	let splits = 0;
	const wrappers: Array<string> = [];
	const evaluated: Array<ShellWord> = [];
	const resolved = (name: Option.Option<string>, args: ReadonlyArray<ShellWord>, word?: ShellWord): Resolved => ({
		command: ShellCommand.make({ segment, name, args, wrappers, evaluated }),
		words: word === undefined ? args : [word, ...args],
	});
	let from = 0;
	// A `case` clause's patterns run nothing.
	if (segment.role === "casePattern") return resolved(Option.none(), []);
	if (segment.role === "conditional") {
		// A `[[ … ]]`'s later operands, to its `]]`, then whatever runs after it.
		let close = 0;
		while (close < words.length && keyword(words[close]) !== "]]") close += 1;
		for (let k = 0; k <= close && k < words.length; k += 1) evaluated.push(words[k] as ShellWord);
		if (close >= words.length - 1) return resolved(Option.none(), []);
		from = close + 1;
	}
	const prefixes = prefixesOf(segment);
	let index = skipPrefix(words, from, evaluated, prefixes);
	for (;;) {
		const word = words[index];
		if (word === undefined) {
			// Nothing named a command: a `[[ … ]]` or `((…))` skipped on the
			// way is the command, since bash evaluates it.
			for (let k = from; k < words.length; k += 1) {
				const test = conditionalName(words[k]);
				if (test !== undefined) return resolved(Option.some(test), words.slice(k + 1), words[k]);
			}
			return resolved(Option.none(), []);
		}
		const literal = word.literal;
		if (Option.isNone(literal)) return resolved(Option.none(), words.slice(index));
		const spec = WRAPPERS.get(basename(literal.value));
		if (spec === undefined) return resolved(literal, words.slice(index + 1), word);
		let step = skipOptions(words, index + 1, spec);
		while (step.kind === "split") {
			splits += 1;
			const split = splits > MAX_SPLITS ? undefined : splitWords(step);
			if (split === undefined) step = { kind: "unknown", index: step.index };
			else {
				// `env` reads its options again from the split words.
				words = split.concat(words.slice(step.next));
				step = skipOptions(words, 0, spec);
			}
		}
		if (step.kind === "keep") return resolved(literal, words.slice(index + 1), word);
		wrappers.push(literal.value);
		if (step.kind === "unknown") return resolved(Option.none(), words.slice(step.index));
		// `time` is a reserved word timing a whole pipeline: `time { git commit; }`.
		from = step.index;
		index = basename(literal.value) === "time" ? skipPrefix(words, step.index, evaluated, prefixes) : step.index;
	}
};
