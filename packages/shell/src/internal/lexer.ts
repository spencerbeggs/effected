// The shell-syntax engine: one forward scan over the source producing raw
// segment, word, redirection, heredoc, comment and diagnostic records.
//
// Contract: total. Nothing here throws on any input, nothing recurses on the
// input's nesting depth, and nothing is expanded or evaluated. Opaque bodies
// (`$(…)`, `${…}`, backticks, process substitutions) are skipped by the
// explicit-stack scanner in `nested.ts`. Every loop advances, so the scan is
// linear in the input length.

import { decodeAnsiC } from "./ansiC.js";
import { consumeHeredocBodies, endsWord, readHeredocDelimiter } from "./heredoc.js";
import type { NestedRoot, NestedScan } from "./nested.js";
import { ARITH_BRACKET, ARITH_GROUP, ARITH_SUBST, BACKTICK, BRACE, SUBST, backtickBody, scanNested } from "./nested.js";
import type {
	RawCommandSubstitution,
	RawComment,
	RawDiagnostic,
	RawDiagnosticCode,
	RawExpansion,
	RawFunction,
	RawGroup,
	RawHeredoc,
	RawOperator,
	RawPart,
	RawRedirection,
	RawRedirectionOperator,
	RawScript,
	RawSegment,
	RawSubstitution,
	RawWord,
} from "./raw.js";
import { SHELL_RESERVED_WORDS, removeContinuations, skipContinuations } from "./raw.js";

/** Lexing a word in command position or as an argument. */
const NORMAL = 0;
/** Lexing the value of an assignment: no glob or brace expansion, tilde after `:`. */
const ASSIGNMENT_VALUE = 1;
type WordMode = typeof NORMAL | typeof ASSIGNMENT_VALUE;

/** `tildeEquals`: not a word written as an assignment. */
const TILDE_NONE = -1;
/** `tildeEquals`: a subscripted name, whose `=` the word's scan finds. */
const TILDE_SUBSCRIPTED = -2;
/** An assignment's value: tilde after each `:`, its start read as a word start. */
const TILDE_VALUE = -3;

const isNameStart = (c: string | undefined): boolean =>
	c !== undefined && ((c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c === "_");

const isNameChar = (c: string | undefined): boolean => isNameStart(c) || (c !== undefined && c >= "0" && c <= "9");

const isDigit = (c: string | undefined): boolean => c !== undefined && c >= "0" && c <= "9";

const isSpecialParameter = (c: string | undefined): boolean =>
	c === "*" || c === "@" || c === "#" || c === "?" || c === "-" || c === "$" || c === "!";

/**
 * The most diagnostics one parse records. Past it a single
 * `DiagnosticLimitReached` is added and the rest are dropped, so a megabyte
 * of `;;` costs one array of bounded size, while a script with any problem
 * still carries a diagnostic.
 */
const MAX_DIAGNOSTICS = 1000;

/**
 * Words that keep command position, from bash's `reserved_word_acceptable`.
 * `time` joins them here; `-p` and `--` after it are `FOLLOWS_TIME` states.
 */
const PRECEDES_ASSIGNMENT: ReadonlySet<string> = new Set<string>([...SHELL_RESERVED_WORDS, "time"]);

/**
 * Command words after which bash reads `NAME=(` as a compound assignment
 * (`parse.y` sets `PST_ASSIGNOK` for an `ASSIGNMENT_BUILTIN`, `eval` and
 * `let`). Recognized only when written bare: `\declare x=(1)` and
 * `"declare" x=(1)` are syntax errors under bash 5.3.
 */
const ASSIGNMENT_BUILTINS: ReadonlySet<string> = new Set([
	"declare",
	"typeset",
	"local",
	"export",
	"readonly",
	"alias",
	"eval",
	"let",
]);

/**
 * Whether `text`, a word with its backslash-newlines removed, is the head of
 * an assignment as bash's `token_is_assignment` reads one outside command
 * position: `NAME=` or `NAME+=`, or `NAME[…]=` / `NAME[…]+=` whose `[`
 * matches its `]` with nesting, quotes and escapes honoured (`y["]"]=` is
 * one). A shape it does not recognize is no assignment, which only splits
 * the array off as a subshell.
 */
const assignsArray = (text: string): boolean => {
	let i = 0;
	if (!isNameStart(text[i])) return false;
	while (isNameChar(text[i])) i += 1;
	if (text[i] === "[") {
		let depth = 0;
		for (; i < text.length; i += 1) {
			const c = text[i];
			if (c === "\\") i += 1;
			else if (c === "'") {
				const close = text.indexOf("'", i + 1);
				if (close === -1) return false;
				i = close;
			} else if (c === '"') {
				i += 1;
				while (i < text.length && text[i] !== '"') i += text[i] === "\\" ? 2 : 1;
				if (i >= text.length) return false;
			} else if (c === "[") depth += 1;
			else if (c === "]") {
				depth -= 1;
				if (depth === 0) break;
			}
		}
		if (depth !== 0) return false;
		i += 1;
	}
	const operator = text.slice(i);
	return operator === "=" || operator === "+=";
};

/** What the previous word of the segment means for the next one's position. */
const FOLLOWS_NOTHING = 0;
/** After `time`: `-p` and `--` keep command position (TIMEOPT, TIMEIGN). */
const FOLLOWS_TIME = 1;
/** After `time -p`: `--` keeps command position (TIMEIGN). */
const FOLLOWS_TIME_OPTION = 2;
/** After `function` or `coproc`: bash re-arms command position past the next word. */
const FOLLOWS_NAMER = 3;
/** After `for` or `select`: the next word is the name. */
const FOLLOWS_LOOP = 4;
/** After `for NAME` or `((…))`: a reserved word (`do`, `then`, `{`) re-arms command position. */
const FOLLOWS_CLOSED = 5;
type Follows =
	| typeof FOLLOWS_NOTHING
	| typeof FOLLOWS_TIME
	| typeof FOLLOWS_TIME_OPTION
	| typeof FOLLOWS_NAMER
	| typeof FOLLOWS_LOOP
	| typeof FOLLOWS_CLOSED;

/** After `case`: the next word is the subject. */
const CASE_SUBJECT = 0;
/** After `case WORD`: the next word must be `in`. */
const CASE_IN = 1;
/** Where a clause's patterns are read: after `in`, `;;`, `;&` or `;;&`. */
const CASE_PATTERN = 2;
/** A clause's commands, after the patterns' `)`. */
const CASE_BODY = 3;

/**
 * The compound commands whose extent sets pipeline and background
 * membership: `{ … }`, `if … fi`, the loops' `… done`, `case … esac`, a
 * `( … )` group, and `[[ … ]]`.
 */
const COMPOUND_BRACE = 0;
const COMPOUND_IF = 1;
const COMPOUND_LOOP = 2;
const COMPOUND_CASE = 3;
const COMPOUND_GROUP = 4;

/** The reserved words that open a compound command, by the compound they open. */
const COMPOUND_OPENERS: ReadonlyMap<string, number> = new Map([
	["{", COMPOUND_BRACE],
	["if", COMPOUND_IF],
	["while", COMPOUND_LOOP],
	["until", COMPOUND_LOOP],
	["for", COMPOUND_LOOP],
	["select", COMPOUND_LOOP],
]);

/** The reserved words that close one, `esac` aside, which the `case` state reads. */
const COMPOUND_CLOSERS: ReadonlyMap<string, number> = new Map([
	["}", COMPOUND_BRACE],
	["fi", COMPOUND_IF],
	["done", COMPOUND_LOOP],
]);

const pipes = (operator: RawOperator | undefined): boolean => operator === "|" || operator === "|&";

/** A raw word's text when it is one bare, unescaped part, the only form of a reserved word. */
const keywordOf = (source: string, word: RawWord): string | undefined => {
	const [only, ...rest] = word.parts;
	if (only === undefined || rest.length > 0 || only.kind !== "bare") return undefined;
	return only.value === removeContinuations(source.slice(only.start, only.end)) ? only.value : undefined;
};

/** Push every command and process substitution directly inside `part`. */
const collectSubstitutions = (part: RawPart, out: Array<RawSubstitution>): void => {
	switch (part.kind) {
		case "commandSubstitution":
		case "processSubstitution":
			out.push(part);
			break;
		case "variable":
		case "arithmetic":
		case "brace":
		case "opaque":
			for (const inner of part.substitutions) out.push(inner);
			break;
		case "doubleQuoted":
			for (const expansion of part.expansions) {
				if (expansion.kind === "commandSubstitution") out.push(expansion);
				else for (const inner of expansion.substitutions) out.push(inner);
			}
			break;
		default:
			break;
	}
};

const NO_SUBSTITUTIONS: ReadonlyArray<RawSubstitution> = [];

const isTildeUserChar = (c: string | undefined): boolean => isNameChar(c) || c === "." || c === "-";

/**
 * The value of an unquoted run `source[from, to)`: a backslash escapes the
 * next character, and a backslash-newline disappears. A backslash before a
 * CRLF escapes the CR: the LF still ends the command, as in bash.
 *
 * @internal
 */
export const bareValue = (source: string, from: number, to: number): string => {
	let value = "";
	let run = from;
	let i = from;
	while (i < to) {
		if (source[i] !== "\\") {
			i += 1;
			continue;
		}
		value += source.slice(run, i);
		if (i + 1 >= to) {
			value += "\\";
			i += 1;
		} else if (source[i + 1] === "\n") {
			i += 2;
		} else {
			value += source[i + 1];
			i += 2;
		}
		run = i;
	}
	return value + source.slice(run, to);
};

interface DoubleQuotedContent {
	readonly value: string;
	readonly expansions: ReadonlyArray<RawExpansion>;
	readonly end: number;
	readonly terminated: boolean;
}

/**
 * Lex a whole script.
 *
 * @internal
 */
export const lex = (source: string): RawScript => new Lexer(source).run();

/** A pre-scanned span of a word that `lexWord` keeps as one `opaque` part. */
interface Span {
	readonly start: number;
	readonly end: number;
	readonly substitutions: ReadonlyArray<RawSubstitution>;
}

/** Brace-expansion events recorded while lexing a word's unquoted text. */
const BRACE_OPEN = 0;
const BRACE_SEPARATOR = 1;
const BRACE_CLOSE = 2;

/** A character that ends an unquoted word. */
const ENDS_WORD = /[ \t\n;&|()<>]/;

class Lexer {
	private readonly source: string;
	private readonly length: number;
	private readonly segments: Array<RawSegment> = [];
	private readonly comments: Array<RawComment> = [];
	private readonly diagnostics: Array<RawDiagnostic> = [];
	private pending: Array<RawHeredoc> = [];
	private current: RawSegment | undefined = undefined;
	// A segment ended by `(` or `)` takes the next control operator.
	private awaiting: RawSegment | undefined = undefined;
	private depth = 0;
	// Every `[` before this offset is known to have no closing `]` in its word.
	private bracketFailUntil = -1;
	// A `((` before this offset is not tried as an arithmetic command: an
	// earlier `((` covering it turned out to be two subshells.
	private arithmeticFailUntil = -1;
	// A `<<` before this offset opens no heredoc: it sits inside parentheses
	// that may be arithmetic, where `<<` is a shift. Reading a heredoc that is
	// not there would hide the lines after it; not reading one only reports
	// its body as commands.
	private heredocOffUntil = -1;
	private diagnosticsDropped = false;
	// Reset with each segment: what the previous word means for the next one.
	private follows: Follows = FOLLOWS_NOTHING;
	// Inside `[[ … ]]`, which `&&` and `||` split into segments: `<`, `>`,
	// `(` and `)` are operator words there, and `]]` closes it. Any other
	// control operator ends it too, since bash rejects one inside.
	private conditional = false;
	private conditionalFirst = -1;
	// Every `( … )` group, and the ids of the open ones, innermost last.
	private readonly groups: Array<RawGroup> = [];
	private readonly openGroups: Array<number> = [];
	// The open `case` commands: a `CASE_*` state and the group depth it
	// opened at, two numbers each.
	private readonly cases: Array<number> = [];
	// The open compound commands: a `COMPOUND_*` kind and the index of their
	// first segment, two numbers each; and the closed ones' segment ranges,
	// first and last, two numbers each.
	private readonly compounds: Array<number> = [];
	private readonly ranges: Array<number> = [];
	// Every function definition, the ids of the open ones (a head awaiting
	// its body, or a body), innermost last, the id awaiting its body and the
	// one awaiting its name after `function`, -1 for none; and the open
	// bodies, the index in `compounds` of the body's opener and the
	// function's id, two numbers each.
	private readonly functions: Array<RawFunction> = [];
	private readonly openFunctions: Array<number> = [];
	private functionHead = -1;
	private functionNaming = -1;
	// The last word read as a command's first word, which a `()` after it
	// makes a function's name.
	private commandWord: RawWord | undefined = undefined;
	private readonly bodies: Array<number> = [];
	// The segment holding a `coproc` that may still take a compound, -1 for
	// none; the open compounds it runs, the index in `compounds` of the
	// opener and the coproc's first segment, two numbers each; and the
	// segment ranges that run asynchronously, first and last.
	private coprocSegment = -1;
	private readonly coprocBodies: Array<number> = [];
	private readonly asyncRanges: Array<number> = [];

	constructor(source: string) {
		this.source = source;
		this.length = source.length;
	}

	run(): RawScript {
		const source = this.source;
		const n = this.length;
		let i = 0;
		while (i < n) {
			const c = source[i] as string;
			// The next token character: a backslash-newline is gone before bash
			// tokenizes, so `&\⏎&` and `(\⏎(` are one token each.
			const after = skipContinuations(source, i + 1);
			const next = source[after];
			if (c === " " || c === "\t") {
				i += 1;
				continue;
			}
			if (c === "\\" && source[i + 1] === "\n") {
				i += 2;
				continue;
			}
			if (c === "\n" || (c === "\r" && source[i + 1] === "\n")) {
				const width = c === "\n" ? 1 : 2;
				this.control("newline", i, width);
				i += width;
				if (this.pending.length > 0) i = this.consumeHeredocs(i);
				continue;
			}
			if (c === "#") {
				const newline = source.indexOf("\n", i);
				let end = newline === -1 ? n : newline;
				if (newline !== -1 && source[end - 1] === "\r") end -= 1;
				this.comments.push({ start: i, end });
				i = end;
				continue;
			}
			const caseState = this.caseState();
			if (caseState === CASE_PATTERN && (c === "(" || c === "|")) {
				// An optional `(` before the patterns, and the `|` between them.
				i += 1;
				continue;
			}
			if (caseState === CASE_PATTERN && c === ")") {
				this.endSegment();
				this.setCaseState(CASE_BODY);
				i += 1;
				continue;
			}
			if (
				this.conditional &&
				(c === "(" ||
					c === ")" ||
					((c === "<" || c === ">") && next !== "(" && this.redirectionOperator(i).end === i + 1))
			) {
				i = this.operatorWord(i);
				continue;
			}
			if (c === "&") {
				if (next === "&") {
					this.control("&&", i, after + 1 - i);
					i = after + 1;
				} else if (next === ">") {
					i = this.redirection(i, i, undefined);
				} else {
					this.control("&", i, 1);
					i += 1;
				}
				continue;
			}
			if (c === "|") {
				if (next === "|") {
					this.control("||", i, after + 1 - i);
					i = after + 1;
				} else if (next === "&") {
					this.control("|&", i, after + 1 - i);
					i = after + 1;
				} else {
					this.control("|", i, 1);
					i += 1;
				}
				continue;
			}
			if (c === ";") {
				if (next === ";") {
					const third = skipContinuations(source, after + 1);
					if (source[third] === "&") {
						this.control(";;&", i, third + 1 - i);
						i = third + 1;
					} else {
						this.control(";;", i, after + 1 - i);
						i = after + 1;
					}
				} else if (next === "&") {
					this.control(";&", i, after + 1 - i);
					i = after + 1;
				} else {
					this.control(";", i, 1);
					i += 1;
				}
				continue;
			}
			if (c === "(" && next === "(" && i >= this.arithmeticFailUntil) {
				const end = this.arithmeticCommand(i, after + 1);
				if (end !== -1) {
					i = end;
					continue;
				}
			}
			if (c === "(" && next === ")") {
				// A function definition's `NAME()`: bash rejects an empty
				// subshell, so this opens no group.
				this.functionParentheses(i);
				this.endSegment();
				i = after + 1;
				continue;
			}
			if (c === "(") {
				this.openGroup(i);
				i += 1;
				continue;
			}
			if (c === ")") {
				this.closeGroup(i);
				i += 1;
				continue;
			}
			if ((c === "<" || c === ">") && next !== "(") {
				i = this.redirection(i, i, undefined);
				continue;
			}
			if (isDigit(c)) {
				let j = after;
				while (j < n && isDigit(source[j])) j = skipContinuations(source, j + 1);
				const op = source[j];
				const digits = removeContinuations(source.slice(i, j));
				if (digits.length <= 9 && (op === "<" || op === ">") && source[skipContinuations(source, j + 1)] !== "(") {
					i = this.redirection(j, i, Number(digits));
					continue;
				}
			}
			if (c === "{" && !this.conditional) {
				const end = this.descriptorVariable(i);
				if (end !== -1) {
					i = this.redirection(end, i, undefined, removeContinuations(source.slice(after, end)).slice(0, -1));
					continue;
				}
				const wordEnd = this.word(i);
				this.expandingDescriptor(i, wordEnd);
				i = wordEnd;
				continue;
			}
			i = this.word(i);
		}
		if (this.current !== undefined) this.segments.push(this.current);
		this.current = undefined;
		this.membership();
		for (const heredoc of this.pending) {
			heredoc.start = n;
			heredoc.end = n;
			this.diagnose("UnterminatedHeredoc", heredoc.operatorStart, heredoc.operatorEnd - heredoc.operatorStart);
		}
		this.pending = [];
		return {
			segments: this.segments,
			groups: this.groups,
			functions: this.functions,
			comments: this.comments,
			diagnostics: this.diagnostics,
		};
	}

	// --- segments ----------------------------------------------------------

	private segment(at: number): RawSegment {
		if (this.current === undefined) {
			const role = this.conditional ? "conditional" : this.caseState() === CASE_PATTERN ? "casePattern" : "command";
			this.current = {
				start: at,
				end: at,
				groupDepth: this.depth,
				commandPosition: role === "command",
				prefixed: false,
				compoundAssignment: false,
				role,
				group: this.innermostGroup(),
				function: this.innermostFunction(),
				inPipeline: false,
				background: false,
				words: [],
				assignments: [],
				redirections: [],
				operator: undefined,
			};
			this.awaiting = undefined;
			this.follows = FOLLOWS_NOTHING;
		}
		return this.current;
	}

	private control(operator: RawOperator, at: number, width: number): void {
		// A newline straight after `&&` or `||` continues a `[[ … ]]`; any other
		// operator ends it, which over-reports a redirection after it, never
		// hides one.
		if (
			this.conditional &&
			operator !== "&&" &&
			operator !== "||" &&
			!(operator === "newline" && this.current === undefined)
		) {
			this.endConditional(this.current === undefined ? this.segments.length - 1 : this.segments.length);
		}
		this.coprocSegment = -1;
		// Only a newline may stand between a head and its body.
		if (operator !== "newline") this.abandonHead(at, undefined);
		if ((operator === ";;" || operator === ";&" || operator === ";;&") && this.caseState() === CASE_BODY) {
			this.setCaseState(CASE_PATTERN);
		}
		if (this.current !== undefined) {
			this.current.operator = operator;
			this.segments.push(this.current);
			this.current = undefined;
			this.awaiting = undefined;
		} else if (this.awaiting !== undefined) {
			this.awaiting.operator = operator;
			this.awaiting = undefined;
		} else if (operator !== "newline") {
			this.diagnose("EmptyCommand", at, width);
		}
	}

	/** End the current segment without an operator: it takes the next one. */
	private endSegment(): void {
		if (this.current !== undefined) {
			this.segments.push(this.current);
			this.awaiting = this.current;
			this.current = undefined;
		}
	}

	private openGroup(at: number): void {
		this.endSegment();
		const id = this.groups.length;
		this.groups.push({ start: at, end: this.length, parent: this.innermostGroup(), closed: false });
		this.openGroups.push(id);
		this.depth = this.openGroups.length;
		const opener = this.compounds.length;
		this.compounds.push(COMPOUND_GROUP, this.segments.length);
		// `f() ( … )`, `coproc ( … )`: the group is the body.
		this.bodyOpened(opener, this.segments.length - 1);
	}

	/** The id of the innermost open function definition, or -1. */
	private innermostFunction(): number {
		const open = this.openFunctions;
		return open.length === 0 ? -1 : (open[open.length - 1] as number);
	}

	/** Open a function definition at `start`, its head in `segment`. */
	private openFunction(start: number, name: string, segment: RawSegment): number {
		const id = this.functions.length;
		this.functions.push({ start, end: this.length, name, parent: this.innermostFunction(), closed: false });
		this.openFunctions.push(id);
		this.functionHead = id;
		segment.function = id;
		return id;
	}

	/**
	 * The `()` of `NAME()` at `at`: the command word just read names a
	 * function, unless `function NAME` already opened it.
	 */
	private functionParentheses(at: number): void {
		const segment = this.current;
		const name = this.commandWord;
		if (this.functionHead !== -1 || segment === undefined || name === undefined) return;
		if (segment.words[segment.words.length - 1] !== name || name.end > at) return;
		this.openFunction(name.start, removeContinuations(this.source.slice(name.start, name.end)), segment);
	}

	/**
	 * A compound command opened at `opener` in `compounds`: the body of a
	 * function head or a `coproc` whose segment is `coprocAt`.
	 */
	private bodyOpened(opener: number, coprocAt: number): void {
		if (this.functionHead !== -1) {
			this.bodies.push(opener, this.functionHead);
			this.functionHead = -1;
		}
		if (this.coprocSegment !== -1 && this.coprocSegment === coprocAt) {
			this.coprocBodies.push(opener, this.coprocSegment);
		}
		this.coprocSegment = -1;
	}

	/**
	 * A function head that got no body it can track: it ends at `at`,
	 * unclosed, and `segment`, the one holding what came instead, is no part
	 * of it. bash takes only a compound command as a body and rejects
	 * anything else; a `[[ … ]]` or `(( … ))` body it accepts is left
	 * unmarked, which over-reports.
	 */
	private abandonHead(at: number, segment: RawSegment | undefined): void {
		if (this.functionHead === -1) return;
		const fn = this.functions[this.functionHead] as RawFunction;
		fn.end = at;
		this.openFunctions.pop();
		this.functionHead = -1;
		if (segment !== undefined) segment.function = this.innermostFunction();
	}

	/**
	 * Close the bodies whose opener is at or past `opener` in `compounds`,
	 * their last segment `last`: a function definition ends at `end`, and a
	 * `coproc`'s segments run asynchronously.
	 */
	private closeBodies(opener: number, last: number, end: number, closed: boolean): void {
		const bodies = this.bodies;
		while (bodies.length > 0 && (bodies[bodies.length - 2] as number) >= opener) {
			const fn = this.functions[bodies[bodies.length - 1] as number] as RawFunction;
			fn.end = end;
			fn.closed = closed;
			this.openFunctions.pop();
			bodies.length -= 2;
		}
		const coprocs = this.coprocBodies;
		while (coprocs.length > 0 && (coprocs[coprocs.length - 2] as number) >= opener) {
			this.asyncRanges.push(coprocs[coprocs.length - 1] as number, last);
			coprocs.length -= 2;
		}
	}

	/** The id of the innermost open group, or -1. */
	private innermostGroup(): number {
		const open = this.openGroups;
		return open.length === 0 ? -1 : (open[open.length - 1] as number);
	}

	/** A `)` at `at`. One with no `(` open closes nothing. */
	private closeGroup(at: number): void {
		this.endSegment();
		const id = this.openGroups.pop();
		if (id === undefined) return;
		const group = this.groups[id] as RawGroup;
		group.end = at + 1;
		group.closed = true;
		this.depth = this.openGroups.length;
		this.closeCompound(COMPOUND_GROUP, this.segments.length - 1, at + 1);
		// A `case` left open inside the group ends with it.
		while (this.cases.length > 0 && (this.cases[this.cases.length - 1] as number) > this.depth) this.cases.length -= 2;
	}

	/** The innermost `case`'s state, or -1 when none is open at this group depth. */
	private caseState(): number {
		const n = this.cases.length;
		return n > 0 && this.cases[n - 1] === this.depth ? (this.cases[n - 2] as number) : -1;
	}

	private setCaseState(state: number): void {
		this.cases[this.cases.length - 2] = state;
	}

	private closeCase(end: number): void {
		this.cases.length -= 2;
		this.closeCompound(COMPOUND_CASE, this.segments.length, end);
	}

	/**
	 * Close the innermost open compound, of `kind`, whose last segment is
	 * `last`. A reserved word closes only the compound on top, so a run of
	 * unmatched closers costs nothing each; bash rejects one that does not
	 * match. A group's `)` closes its group and every compound left open
	 * inside it, each entry popped once. A function body or `coproc` among
	 * them closes with it, at `end`.
	 */
	private closeCompound(kind: number, last: number, end: number): void {
		const compounds = this.compounds;
		let at = compounds.length - 2;
		if (kind === COMPOUND_GROUP) while (at >= 0 && compounds[at] !== COMPOUND_GROUP) at -= 2;
		if (at < 0 || compounds[at] !== kind) return;
		for (let k = compounds.length - 2; k >= at; k -= 2) this.ranges.push(compounds[k + 1] as number, last);
		compounds.length = at;
		this.closeBodies(at, last, end, true);
	}

	private endConditional(last: number): void {
		this.conditional = false;
		this.ranges.push(this.conditionalFirst, last);
	}

	/**
	 * Set every segment's `inPipeline` and `background`: its own operator and
	 * the one before it, and those of every compound command around it, read
	 * through one difference array each so nesting stays linear. A `coproc`
	 * and the compound it runs are background too.
	 */
	private membership(): void {
		const segments = this.segments;
		const n = segments.length;
		if (this.conditional) this.endConditional(n - 1);
		for (let k = this.compounds.length - 2; k >= 0; k -= 2) this.ranges.push(this.compounds[k + 1] as number, n - 1);
		this.compounds.length = 0;
		this.closeBodies(0, n - 1, this.length, false);
		const piped = new Int32Array(n + 1);
		const background = new Int32Array(n + 1);
		const ranges = this.ranges;
		for (let k = 0; k < ranges.length; k += 2) {
			const first = ranges[k] as number;
			const last = ranges[k + 1] as number;
			if (last < first || first < 0) continue;
			const closing = (segments[last] as RawSegment).operator;
			if (pipes(closing) || (first > 0 && pipes((segments[first - 1] as RawSegment).operator))) {
				piped[first] = (piped[first] as number) + 1;
				piped[last + 1] = (piped[last + 1] as number) - 1;
			}
			if (closing === "&") {
				background[first] = (background[first] as number) + 1;
				background[last + 1] = (background[last + 1] as number) - 1;
			}
		}
		// A `coproc` and the compound it runs are asynchronous whatever ends them.
		const running = this.asyncRanges;
		for (let k = 0; k < running.length; k += 2) {
			const first = running[k] as number;
			const last = Math.min(running[k + 1] as number, n - 1);
			if (last < first || first < 0) continue;
			background[first] = (background[first] as number) + 1;
			background[last + 1] = (background[last + 1] as number) - 1;
		}
		let inPipeline = 0;
		let inBackground = 0;
		for (let k = 0; k < n; k += 1) {
			const segment = segments[k] as RawSegment;
			inPipeline += piped[k] as number;
			inBackground += background[k] as number;
			segment.inPipeline =
				inPipeline > 0 || pipes(segment.operator) || (k > 0 && pipes((segments[k - 1] as RawSegment).operator));
			segment.background = inBackground > 0 || segment.operator === "&";
		}
	}

	/** A one-character operator word of `[[ … ]]`: `<`, `>`, `(` or `)`. */
	private operatorWord(at: number): number {
		const segment = this.segment(at);
		const c = this.source[at] as string;
		const word: RawWord = { start: at, end: at + 1, parts: [{ kind: "bare", start: at, end: at + 1, value: c }] };
		segment.words.push(word);
		this.position(segment, word);
		segment.end = at + 1;
		return at + 1;
	}

	private diagnose(code: RawDiagnosticCode, offset: number, length: number): void {
		if (this.diagnostics.length < MAX_DIAGNOSTICS) {
			this.diagnostics.push({ code, offset, length });
		} else if (!this.diagnosticsDropped) {
			this.diagnosticsDropped = true;
			this.diagnostics.push({ code: "DiagnosticLimitReached", offset, length: 0 });
		}
	}

	/**
	 * `scanNested`, reporting every quoted run it found that bash may expand
	 * anyway (`QuotedSubstitutionInExpansion`), and every one POSIX-mode bash
	 * would read as syntax (`QuotedCloserInExpansion`). Every scan the lexer
	 * keeps goes through here; a demoted arithmetic root reports none.
	 * `inDoubleQuotes` is whether the opener sat in double quotes or a heredoc
	 * body.
	 */
	private nested(from: number, limit: number, root: NestedRoot, inDoubleQuotes = false): NestedScan {
		const scan = scanNested(this.source, from, limit, root, inDoubleQuotes);
		this.quotedRuns(scan);
		return scan;
	}

	private quotedRuns(scan: NestedScan): void {
		for (const run of scan.quoted) this.diagnose("QuotedSubstitutionInExpansion", run.start, run.end - run.start);
		for (const run of scan.closers) this.diagnose("QuotedCloserInExpansion", run.start, run.end - run.start);
	}

	/**
	 * Try the `((` at `at`, whose body starts at `bodyStart`, as an arithmetic
	 * command. Returns the offset after it, or -1 when it is two subshells
	 * (`((cmd) )`), which the caller then lexes as groups. An unterminated one
	 * runs to the end of the input.
	 */
	private arithmeticCommand(at: number, bodyStart: number): number {
		const n = this.length;
		const scan = this.nested(bodyStart, n, ARITH_GROUP);
		if (scan.demoted) {
			this.arithmeticFailUntil = scan.end;
			this.heredocOffUntil = Math.max(this.heredocOffUntil, scan.end);
			return -1;
		}
		const segment = this.segment(at);
		let word: RawWord;
		if (!scan.terminated) {
			this.diagnose("UnterminatedArithmetic", at, n - at);
			word = { start: at, end: n, parts: [{ kind: "opaque", start: at, end: n, substitutions: scan.substitutions }] };
		} else {
			const part: RawPart = {
				kind: "arithmetic",
				command: true,
				start: at,
				end: scan.end,
				bodyStart,
				bodyEnd: scan.end - 2,
				substitutions: scan.substitutions,
			};
			word = { start: at, end: scan.end, parts: [part] };
		}
		this.abandonHead(at, segment);
		segment.words.push(word);
		segment.commandPosition = false;
		this.follows = FOLLOWS_CLOSED;
		segment.end = word.end;
		return word.end;
	}

	// --- words and assignments ---------------------------------------------

	private word(at: number): number {
		const segment = this.segment(at);
		const source = this.source;
		if (segment.commandPosition && isNameStart(source[at])) {
			let j = skipContinuations(source, at + 1);
			while (isNameChar(source[j])) j = skipContinuations(source, j + 1);
			if (source[j] === "[") return this.subscriptedWord(segment, at, j);
			const equals = this.assignmentOperator(j);
			if (equals !== -1) {
				const name = removeContinuations(source.slice(at, j));
				return this.assignment(segment, at, name, source[j] === "+", equals, NO_SUBSTITUTIONS);
			}
		}
		// The dispatcher only calls this on a word character, so the word is
		// never empty and the scan always advances.
		let word = this.lexWord(at, NORMAL);
		if (
			segment.compoundAssignment &&
			source[word.end] === "(" &&
			assignsArray(removeContinuations(source.slice(at, word.end)))
		) {
			word = this.withArrayValue(word);
		}
		segment.words.push(word);
		this.position(segment, word);
		segment.end = word.end;
		return word.end;
	}

	/** The offset past the `=` or `+=` at `at`, or -1. */
	private assignmentOperator(at: number): number {
		const source = this.source;
		if (source[at] === "=") return at + 1;
		if (source[at] !== "+") return -1;
		const equals = skipContinuations(source, at + 1);
		return source[equals] === "=" ? equals + 1 : -1;
	}

	private assignment(
		segment: RawSegment,
		at: number,
		name: string,
		append: boolean,
		valueStart: number,
		subscript: ReadonlyArray<RawSubstitution>,
	): number {
		const value = this.lexWord(skipContinuations(this.source, valueStart), ASSIGNMENT_VALUE);
		segment.assignments.push({ start: at, end: value.end, name, append, value, subscript });
		segment.prefixed = true;
		this.abandonHead(at, segment);
		// An assignment keeps command position, whatever its subscript holds.
		this.follows = FOLLOWS_NOTHING;
		segment.end = value.end;
		return value.end;
	}

	/**
	 * Update command position past a word, by bash's
	 * `reserved_word_acceptable`. Over-arming is safe: it only stops a `<<` from
	 * opening a heredoc, which reports the lines after it rather than hiding them.
	 */
	private position(segment: RawSegment, word: RawWord): void {
		const text = keywordOf(this.source, word);
		const armed = segment.commandPosition;
		// A reserved word only as the first word: after an assignment or a
		// redirection it is a command name (`FOO=1 [[` runs `[[`).
		const keyword = armed && !segment.prefixed;
		const follows = this.follows;
		this.follows = FOLLOWS_NOTHING;
		const reserved = text !== undefined && PRECEDES_ASSIGNMENT.has(text);
		if (this.functionNaming !== -1) {
			// The NAME after `function`.
			(this.functions[this.functionNaming] as RawFunction).name = removeContinuations(
				this.source.slice(word.start, word.end),
			);
			this.functionNaming = -1;
		} else if (
			this.functionHead !== -1 &&
			!(keyword && text !== undefined && (COMPOUND_OPENERS.has(text) || text === "case"))
		) {
			// bash takes only a compound command as a body.
			this.abandonHead(word.start, segment);
		}
		if (this.conditional) {
			segment.commandPosition = text === "]]";
			segment.prefixed = false;
			if (text === "]]") this.endConditional(this.segments.length);
			return;
		}
		const caseState = this.caseState();
		if (caseState === CASE_SUBJECT) {
			this.setCaseState(CASE_IN);
			segment.commandPosition = false;
			return;
		}
		if (caseState === CASE_IN) {
			if (text === "in") {
				this.setCaseState(CASE_PATTERN);
				segment.commandPosition = false;
				this.endSegment();
				return;
			}
			// No `in`: not a case command bash runs (it rejects it), so stop
			// reading one; the word is read as it would be without it.
			this.cases.length -= 2;
			this.compounds.length -= 2;
			this.closeBodies(this.compounds.length, this.segments.length, word.start, false);
		} else if (caseState === CASE_PATTERN) {
			// A clause's patterns, or the `esac` that ends the patterns' place.
			segment.commandPosition = false;
			if (text === "esac" && segment.words.length === 1) {
				segment.role = "command";
				this.closeCase(word.end);
			}
			return;
		}
		if (follows === FOLLOWS_LOOP) {
			segment.commandPosition = false;
			this.follows = FOLLOWS_CLOSED;
			return;
		}
		if (follows === FOLLOWS_CLOSED && reserved) {
			segment.commandPosition = true;
			segment.prefixed = false;
			return;
		}
		if ((follows === FOLLOWS_TIME || follows === FOLLOWS_TIME_OPTION) && text === "--") return;
		if (follows === FOLLOWS_TIME && text === "-p") {
			this.follows = FOLLOWS_TIME_OPTION;
			return;
		}
		if (follows === FOLLOWS_NAMER && !reserved) {
			segment.commandPosition = true;
			segment.prefixed = false;
			return;
		}
		if (armed && !reserved && text !== undefined && ASSIGNMENT_BUILTINS.has(text)) segment.compoundAssignment = true;
		if (keyword && text === "time") this.follows = FOLLOWS_TIME;
		else if (keyword && (text === "function" || text === "coproc")) {
			this.follows = FOLLOWS_NAMER;
			if (text === "function") this.functionNaming = this.openFunction(word.start, "", segment);
			else {
				// A coproc runs asynchronously: its segment, and the compound
				// it may take, which `bodyOpened` records.
				this.coprocSegment = this.segments.length;
				this.asyncRanges.push(this.segments.length, this.segments.length);
			}
		} else if (keyword && (text === "for" || text === "select")) this.follows = FOLLOWS_LOOP;
		else if (keyword && text === "[[") {
			this.conditional = true;
			this.conditionalFirst = this.segments.length;
		}
		if (keyword && text !== undefined) {
			const opens = COMPOUND_OPENERS.get(text);
			const closes = COMPOUND_CLOSERS.get(text);
			const opener = this.compounds.length;
			if (opens !== undefined) {
				this.compounds.push(opens, this.segments.length);
				this.bodyOpened(opener, this.segments.length);
			} else if (closes !== undefined) this.closeCompound(closes, this.segments.length, word.end);
			else if (text === "case") {
				this.cases.push(CASE_SUBJECT, this.depth);
				this.compounds.push(COMPOUND_CASE, this.segments.length);
				this.bodyOpened(opener, this.segments.length);
			} else if (text === "esac" && caseState === CASE_BODY) this.closeCase(word.end);
		}
		this.commandWord = keyword && !reserved ? word : undefined;
		// `keyword` held, so nothing prefixes this word and `prefixed` is false.
		segment.commandPosition = keyword && reserved;
	}

	/**
	 * A command-position word starting `NAME[`, whose subscript opens at `open`.
	 * The subscript is scanned as a bracket span; then an `=` or `+=` makes the
	 * word an assignment, with any substitutions in the subscript on it, and
	 * otherwise it is a word with the subscript as one `opaque` part. An
	 * unterminated subscript runs to the end of the input, as bash reads it.
	 */
	private subscriptedWord(segment: RawSegment, at: number, open: number): number {
		const source = this.source;
		const n = this.length;
		const scan = this.nested(open + 1, n, ARITH_BRACKET);
		if (!scan.terminated) {
			this.diagnose("UnterminatedSubscript", at, n - at);
			const word: RawWord = {
				start: at,
				end: n,
				parts: [{ kind: "opaque", start: at, end: n, substitutions: scan.substitutions }],
			};
			segment.words.push(word);
			segment.commandPosition = false;
			segment.end = n;
			return n;
		}
		const close = scan.end;
		const operator = skipContinuations(source, close);
		const equals = this.assignmentOperator(operator);
		if (equals !== -1) {
			const name = removeContinuations(source.slice(at, close));
			return this.assignment(segment, at, name, source[operator] === "+", equals, scan.substitutions);
		}
		const word = this.lexWord(at, NORMAL, {
			start: open,
			end: close,
			substitutions: scan.substitutions,
		});
		segment.words.push(word);
		this.position(segment, word);
		segment.end = word.end;
		return word.end;
	}

	/**
	 * An assignment builtin's argument `word`, which stops at the `(` of an
	 * array value (`declare -a x=(…)`), extended over the array and, when its
	 * `)` closed it, the rest of the token: bash reads on after the `)`, so
	 * `declare x=(a)#` holds no comment.
	 */
	private withArrayValue(word: RawWord): RawWord {
		const value = this.arrayValue(word.end);
		const parts = [...word.parts, value.part];
		if (!value.closed) return { start: word.start, end: value.part.end, parts };
		const rest = this.lexWord(value.part.end, NORMAL);
		return { start: word.start, end: rest.end, parts: [...parts, ...rest.parts] };
	}

	/**
	 * Lex one word from `start`. `subscript` is a scanned `[ … ]` span to
	 * keep as one `opaque` part. An assignment value starting `(` is an array
	 * value, and bash reads on after its `)` into the same token, so
	 * `x=(a)#` holds no comment.
	 */
	/**
	 * Where a word written as an assignment, `NAME=` or `NAME+=` unquoted,
	 * starts its value, which bash tilde-expands after that `=` and after
	 * each unquoted `:` in any word, not only a declaration builtin's
	 * argument (bash 5.3; POSIX mode only there). `TILDE_SUBSCRIPTED` for
	 * `NAME[`, whose first unquoted `=` the caller finds, so a subscript
	 * holding quotes or blanks is read too; `TILDE_NONE` otherwise. Reads
	 * the name once, so the word stays linear.
	 */
	private tildeEquals(start: number): number {
		const source = this.source;
		if (!isNameStart(source[start])) return TILDE_NONE;
		let i = skipContinuations(source, start + 1);
		while (isNameChar(source[i])) i = skipContinuations(source, i + 1);
		if (source[i] === "[") return TILDE_SUBSCRIPTED;
		const value = this.assignmentOperator(i);
		return value === -1 ? TILDE_NONE : skipContinuations(source, value);
	}

	private lexWord(start: number, mode: WordMode, subscript?: Span): RawWord {
		const source = this.source;
		const n = this.length;
		const parts: Array<RawPart> = [];
		const events: Array<number> = [];
		const eventKinds: Array<number> = [];
		let bareStart = -1;
		// Where a tilde-prefix may start past `=` or `:`, -1 for none: in an
		// assignment's value, and in a word written as one (`tildeEquals`).
		let tildeAt = -1;
		const tildes = mode === ASSIGNMENT_VALUE ? TILDE_VALUE : this.tildeEquals(start);
		// A subscripted name: its first `=` is read in the loop.
		let pendingEquals = tildes === TILDE_SUBSCRIPTED;
		if (tildes >= 0) tildeAt = tildes;
		let i = start;

		const flush = (at: number): void => {
			if (bareStart !== -1 && at > bareStart) {
				parts.push({ kind: "bare", start: bareStart, end: at, value: bareValue(source, bareStart, at) });
			}
			bareStart = -1;
		};
		const bare = (): void => {
			if (bareStart === -1) bareStart = i;
		};

		const arrayAt = mode === ASSIGNMENT_VALUE && source[start] === "(" ? start : -1;

		while (i < n && (i === arrayAt || !this.endsWordHere(i))) {
			const c = source[i] as string;
			if (i === arrayAt) {
				flush(i);
				const value = this.arrayValue(i);
				parts.push(value.part);
				// Unclosed, or cut off at a metacharacter: the word ends with it.
				if (!value.closed) return { start, end: value.part.end, parts };
				i = value.part.end;
				continue;
			}
			if (subscript !== undefined && i === subscript.start) {
				flush(i);
				parts.push({ kind: "opaque", ...subscript });
				i = subscript.end;
				continue;
			}
			if (c === "\\") {
				bare();
				if (i + 1 >= n) i += 1;
				else i += 2;
				continue;
			}
			if (c === "'") {
				flush(i);
				const close = source.indexOf("'", i + 1);
				if (close === -1) {
					this.diagnose("UnterminatedSingleQuote", i, n - i);
					parts.push({ kind: "opaque", start: i, end: n, substitutions: NO_SUBSTITUTIONS });
					i = n;
					break;
				}
				parts.push({ kind: "singleQuoted", start: i, end: close + 1, value: source.slice(i + 1, close) });
				i = close + 1;
				continue;
			}
			if (c === '"') {
				flush(i);
				const part = this.doubleQuoted(i, i + 1, false);
				parts.push(part);
				i = part.end;
				if (part.kind === "opaque") break;
				continue;
			}
			if (c === "$") {
				const part = this.dollar(i, false, n);
				if (part === undefined) {
					bare();
					i += 1;
					continue;
				}
				flush(i);
				parts.push(part);
				i = part.end;
				if (part.kind === "opaque") break;
				continue;
			}
			if (c === "`") {
				flush(i);
				const part = this.backtick(i, n, false);
				parts.push(part);
				i = part.end;
				if (part.kind === "opaque") break;
				continue;
			}
			if (c === "<" || c === ">") {
				// `endsWord` let this through, so a `(` follows: process substitution.
				flush(i);
				const bodyStart = skipContinuations(source, i + 1) + 1;
				const scan = this.nested(bodyStart, n, SUBST);
				if (!scan.terminated) {
					this.diagnose("UnterminatedProcessSubstitution", i, n - i);
					parts.push({ kind: "opaque", start: i, end: n, substitutions: scan.substitutions });
					i = n;
					break;
				}
				parts.push({
					kind: "processSubstitution",
					direction: c,
					start: i,
					end: scan.end,
					bodyStart,
					bodyEnd: scan.end - 1,
				});
				i = scan.end;
				continue;
			}
			if (c === "~" && (i === start || i === tildeAt)) {
				let j = i + 1;
				if (source[j] === "+" || source[j] === "-") j += 1;
				else while (j < n && isTildeUserChar(source[j])) j += 1;
				if (j >= n || source[j] === "/" || this.endsWordHere(j) || source[j] === ":") {
					flush(i);
					parts.push({ kind: "tilde", start: i, end: j, user: source.slice(i + 1, j) });
					i = j;
					continue;
				}
				bare();
				i += 1;
				continue;
			}
			if (mode === NORMAL && (c === "*" || c === "?")) {
				flush(i);
				this.glob(parts, i, i + 1);
				i += 1;
				continue;
			}
			if (mode === NORMAL && c === "[") {
				const close = this.bracketClose(i);
				if (close !== -1) {
					flush(i);
					this.glob(parts, i, close + 1);
					i = close + 1;
					continue;
				}
				bare();
				i += 1;
				continue;
			}
			if (c === ":" && tildes !== TILDE_NONE && !pendingEquals) {
				tildeAt = skipContinuations(source, i + 1);
			} else if (c === "=" && pendingEquals) {
				pendingEquals = false;
				tildeAt = skipContinuations(source, i + 1);
			}
			if (mode === NORMAL) {
				if (c === "{") {
					events.push(i);
					eventKinds.push(BRACE_OPEN);
				} else if (c === "}") {
					events.push(i);
					eventKinds.push(BRACE_CLOSE);
				} else if (c === "," || (c === "." && source[i + 1] === ".")) {
					events.push(i);
					eventKinds.push(BRACE_SEPARATOR);
				}
			}
			bare();
			i += 1;
		}
		flush(i);
		const end = i;
		if (events.length === 0) return { start, end, parts };
		return { start, end, parts: this.braceExpansions(parts, events, eventKinds) };
	}

	/**
	 * An array assignment value, `(…)`, from its `(` at `start`: one `opaque`
	 * part holding the substitutions of its elements, which are lexed as words
	 * so `x=($(cmd))` cannot hide `cmd`. `closed` is whether its `)` ended it.
	 */
	private arrayValue(start: number): { readonly part: RawPart; readonly closed: boolean } {
		const source = this.source;
		const n = this.length;
		const substitutions: Array<RawSubstitution> = [];
		let j = start + 1;
		for (;;) {
			while (j < n) {
				const c = source[j];
				if (c === " " || c === "\t" || c === "\n") j += 1;
				else if ((c === "\r" || c === "\\") && source[j + 1] === "\n") j += 2;
				else if (c === "#") {
					const newline = source.indexOf("\n", j);
					j = newline === -1 ? n : newline;
				} else break;
			}
			if (j >= n) {
				this.diagnose("UnterminatedArrayAssignment", start, n - start);
				return { part: { kind: "opaque", start, end: n, substitutions }, closed: false };
			}
			if (source[j] === ")") {
				j += 1;
				return { part: { kind: "opaque", start, end: j, substitutions }, closed: true };
			}
			if (this.endsWordHere(j)) {
				// Another metacharacter inside an array is a syntax error. bash
				// discards the rest of that line and runs the next one, so the
				// array must not read on, and nothing on the line is a heredoc.
				const newline = source.indexOf("\n", j);
				const end = newline === -1 ? n : newline;
				this.diagnose("UnterminatedArrayAssignment", start, end - start);
				return { part: { kind: "opaque", start, end, substitutions }, closed: false };
			}
			const key = source[j] === "[" ? this.arrayKey(j) : undefined;
			if (key === null) {
				// An unclosed key: bash reads it to the end of the input and rejects it.
				return { part: { kind: "opaque", start, end: n, substitutions }, closed: false };
			}
			const element = this.lexWord(j, NORMAL, key);
			for (const part of element.parts) collectSubstitutions(part, substitutions);
			j = element.end;
		}
	}

	/**
	 * The `[key]` of an array element whose `[` is at `open`, as a subscript
	 * span for `lexWord`, or `null` when it is unclosed. bash reads a `[` that
	 * starts an element as a matched pair, so the key runs to its matching `]`
	 * across blanks, newlines, `)`, `#` and `;` (`x=([ '$(cmd)' ]=1)` is one
	 * element). It evaluates an indexed array's key as arithmetic, where a
	 * quoted run still expands, so a key followed by `=` or `+=` reports its
	 * quoted runs. An unclosed key is opaque to the end with
	 * `UnterminatedSubscript`, as in command position. The scan starts where
	 * the element does and the element resumes after it, so each character is
	 * read once.
	 */
	private arrayKey(open: number): Span | null {
		const n = this.length;
		const scan = scanNested(this.source, open + 1, n, ARITH_BRACKET);
		if (!scan.terminated) {
			this.diagnose("UnterminatedSubscript", open, n - open);
			return null;
		}
		if (this.assignmentOperator(skipContinuations(this.source, scan.end)) !== -1) this.quotedRuns(scan);
		return { start: open, end: scan.end, substitutions: scan.substitutions };
	}

	/** `endsWord`, except that `<(` and `>(` continue a word as a process substitution. */
	private endsWordHere(i: number): boolean {
		const c = this.source[i];
		if ((c === "<" || c === ">") && this.source[skipContinuations(this.source, i + 1)] === "(") return false;
		return endsWord(this.source, i);
	}

	private glob(parts: Array<RawPart>, start: number, end: number): void {
		const last = parts[parts.length - 1];
		if (last !== undefined && last.kind === "glob" && last.end === start) {
			parts[parts.length - 1] = { kind: "glob", start: last.start, end };
		} else {
			parts.push({ kind: "glob", start, end });
		}
	}

	/**
	 * The offset of the `]` closing a bracket expression opened at `open`, or
	 * -1. A failed search is cached: any later `[` before the failure point
	 * would fail at the same point, so a run of `[` is linear, not quadratic.
	 */
	private bracketClose(open: number): number {
		if (open < this.bracketFailUntil) return -1;
		const source = this.source;
		const n = this.length;
		let j = open + 1;
		if (source[j] === "!" || source[j] === "^") j += 1;
		if (source[j] === "]") j += 1;
		while (j < n) {
			const c = source[j];
			if (c === "]") return j;
			if (endsWord(source, j) || c === "'" || c === '"' || c === "\\" || c === "$" || c === "`") break;
			j += 1;
		}
		this.bracketFailUntil = j;
		return -1;
	}

	/**
	 * Replace the spans of the word that brace expansion would rewrite with
	 * `brace` parts. Braces are matched with a stack over the recorded events,
	 * and a pair expands only when a `,` or `..` sits directly inside it.
	 * Range boundaries always fall on unquoted characters, so only `bare`
	 * parts are ever split.
	 */
	private braceExpansions(
		parts: ReadonlyArray<RawPart>,
		events: ReadonlyArray<number>,
		kinds: ReadonlyArray<number>,
	): Array<RawPart> {
		const stack: Array<number> = [];
		const separated: Array<boolean> = [];
		const ranges: Array<{ start: number; end: number }> = [];
		for (let k = 0; k < events.length; k += 1) {
			const kind = kinds[k];
			if (kind === BRACE_OPEN) {
				stack.push(events[k] as number);
				separated.push(false);
			} else if (kind === BRACE_SEPARATOR) {
				if (separated.length > 0) separated[separated.length - 1] = true;
			} else if (stack.length > 0) {
				const open = stack.pop() as number;
				if (separated.pop() === true) ranges.push({ start: open, end: (events[k] as number) + 1 });
			}
		}
		if (ranges.length === 0) return [...parts];
		ranges.sort((a, b) => a.start - b.start);
		const merged: Array<{ start: number; end: number }> = [];
		for (const range of ranges) {
			const last = merged[merged.length - 1];
			if (last !== undefined && range.start < last.end) last.end = Math.max(last.end, range.end);
			else merged.push({ ...range });
		}
		const out: Array<RawPart> = [];
		let r = 0;
		let emitted = -1;
		let inside: Array<RawSubstitution> = [];
		for (const part of parts) {
			let cursor = part.start;
			while (cursor < part.end) {
				while (r < merged.length && (merged[r] as { end: number }).end <= cursor) r += 1;
				const range = merged[r];
				if (range === undefined || range.start >= part.end) {
					out.push(this.slicePart(part, cursor, part.end));
					break;
				}
				if (range.start > cursor) out.push(this.slicePart(part, cursor, range.start));
				if (emitted !== r) {
					// The brace part stands for everything in its span, so the
					// substitutions inside it ride on it.
					inside = [];
					out.push({ kind: "brace", start: range.start, end: range.end, substitutions: inside });
					emitted = r;
				}
				collectSubstitutions(part, inside);
				cursor = range.end;
			}
		}
		return out;
	}

	private slicePart(part: RawPart, from: number, to: number): RawPart {
		if (from === part.start && to === part.end) return part;
		return { kind: "bare", start: from, end: to, value: bareValue(this.source, from, to) };
	}

	// --- quotes and expansions ---------------------------------------------

	private doubleQuoted(start: number, contentStart: number, localized: boolean): RawPart {
		const content = this.doubleQuotedContent(contentStart, this.length, true, false);
		if (!content.terminated) {
			this.diagnose("UnterminatedDoubleQuote", start, this.length - start);
			const substitutions: Array<RawSubstitution> = [];
			for (const expansion of content.expansions) collectSubstitutions(expansion, substitutions);
			return { kind: "opaque", start, end: this.length, substitutions };
		}
		return {
			kind: "doubleQuoted",
			start,
			end: content.end,
			value: content.value,
			localized,
			expansions: content.expansions,
		};
	}

	/**
	 * Lex double-quote context from `i`: `\` escapes `$`, backtick, `\` and
	 * newline (and `"` unless this is a heredoc body); `$` and backticks open
	 * expansions. `value` keeps each expansion's source text in place.
	 */
	private doubleQuotedContent(i: number, limit: number, stopAtQuote: boolean, heredoc: boolean): DoubleQuotedContent {
		const source = this.source;
		const expansions: Array<RawExpansion> = [];
		let value = "";
		let run = i;
		while (i < limit) {
			const c = source[i];
			if (stopAtQuote && c === '"') {
				return { value: value + source.slice(run, i), expansions, end: i + 1, terminated: true };
			}
			if (c === "\\") {
				if (i + 1 >= limit) {
					i += 1;
					continue;
				}
				const next = source[i + 1];
				if (next === "\n") {
					value += source.slice(run, i);
					i += 2;
					run = i;
				} else if (next === "$" || next === "`" || next === "\\" || (next === '"' && !heredoc)) {
					value += source.slice(run, i) + next;
					i += 2;
					run = i;
				} else {
					i += 2;
				}
				continue;
			}
			if (c === "$" || c === "`") {
				const part = c === "$" ? this.dollar(i, true, limit) : this.backtick(i, limit, !heredoc);
				if (part === undefined) {
					i += 1;
					continue;
				}
				if (part.kind === "opaque") {
					return { value: value + source.slice(run, limit), expansions, end: limit, terminated: false };
				}
				expansions.push(part as RawExpansion);
				i = part.end;
				continue;
			}
			i += 1;
		}
		return { value: value + source.slice(run, limit), expansions, end: limit, terminated: !stopAtQuote };
	}

	/**
	 * Lex what a `$` at `i` introduces, or `undefined` when it is a literal
	 * `$`. Inside double quotes `$'…'` and `$"…"` are not special.
	 */
	private dollar(i: number, inDoubleQuotes: boolean, limit: number): RawPart | undefined {
		const source = this.source;
		const open = skipContinuations(source, i + 1, limit);
		const next = open < limit ? source[open] : undefined;
		if (next === "(") {
			const inner = skipContinuations(source, open + 1, limit);
			const arithmetic = inner < limit && source[inner] === "(";
			const scan = arithmetic
				? this.nested(inner + 1, limit, ARITH_SUBST, inDoubleQuotes)
				: this.nested(open + 1, limit, SUBST);
			if (!scan.terminated) {
				this.diagnose(scan.arithmetic ? "UnterminatedArithmetic" : "UnterminatedCommandSubstitution", i, limit - i);
				return { kind: "opaque", start: i, end: limit, substitutions: scan.substitutions };
			}
			if (scan.arithmetic) {
				return {
					kind: "arithmetic",
					command: false,
					start: i,
					end: scan.end,
					bodyStart: inner + 1,
					bodyEnd: scan.end - 2,
					substitutions: scan.substitutions,
				};
			}
			return {
				kind: "commandSubstitution",
				style: "dollar",
				start: i,
				end: scan.end,
				bodyStart: open + 1,
				bodyEnd: scan.end - 1,
				body: source.slice(open + 1, scan.end - 1),
			};
		}
		if (next === "[") {
			// The legacy arithmetic expansion `$[…]`: like `$((…))`, a `<<`
			// inside it is a shift, never a heredoc.
			const scan = this.nested(open + 1, limit, ARITH_BRACKET, inDoubleQuotes);
			if (!scan.terminated) {
				this.diagnose("UnterminatedArithmetic", i, limit - i);
				return { kind: "opaque", start: i, end: limit, substitutions: scan.substitutions };
			}
			return {
				kind: "arithmetic",
				command: false,
				start: i,
				end: scan.end,
				bodyStart: open + 1,
				bodyEnd: scan.end - 1,
				substitutions: scan.substitutions,
			};
		}
		if (next === "{") {
			const scan = this.nested(open + 1, limit, BRACE, inDoubleQuotes);
			if (!scan.terminated) {
				this.diagnose("UnterminatedParameterExpansion", i, limit - i);
				return { kind: "opaque", start: i, end: limit, substitutions: scan.substitutions };
			}
			if (scan.end - 1 === open + 1) this.diagnose("EmptyParameterExpansion", i, scan.end - i);
			return {
				kind: "variable",
				braced: true,
				start: i,
				end: scan.end,
				expressionStart: open + 1,
				expressionEnd: scan.end - 1,
				substitutions: scan.substitutions,
			};
		}
		if (next === "'" && !inDoubleQuotes) return this.ansiC(i, open + 1, limit);
		if (next === '"' && !inDoubleQuotes) return this.doubleQuoted(i, open + 1, true);
		if (isNameStart(next)) {
			let j = open + 1;
			for (;;) {
				const at = skipContinuations(source, j, limit);
				if (at >= limit || !isNameChar(source[at])) break;
				j = at + 1;
			}
			return {
				kind: "variable",
				braced: false,
				start: i,
				end: j,
				expressionStart: open,
				expressionEnd: j,
				substitutions: [],
			};
		}
		if (isDigit(next) || isSpecialParameter(next)) {
			return {
				kind: "variable",
				braced: false,
				start: i,
				end: open + 1,
				expressionStart: open,
				expressionEnd: open + 1,
				substitutions: [],
			};
		}
		return undefined;
	}

	private ansiC(i: number, bodyStart: number, limit: number): RawPart {
		const source = this.source;
		let j = bodyStart;
		while (j < limit && source[j] !== "'") j += source[j] === "\\" ? 2 : 1;
		if (j >= limit) {
			this.diagnose("UnterminatedAnsiCQuote", i, limit - i);
			return { kind: "opaque", start: i, end: limit, substitutions: NO_SUBSTITUTIONS };
		}
		const decoded = decodeAnsiC(source, bodyStart, j);
		for (const bad of decoded.invalid) this.diagnose("InvalidAnsiCEscape", bad.offset, bad.length);
		return { kind: "ansiC", start: i, end: j + 1, value: decoded.value };
	}

	/**
	 * A backtick substitution at `i`. `inDoubleQuotes` says whether bash also
	 * removes the backslash before `"` in its body.
	 */
	private backtick(i: number, limit: number, inDoubleQuotes: boolean): RawCommandSubstitution | RawPart {
		const scan = this.nested(i + 1, limit, BACKTICK);
		if (!scan.terminated) {
			this.diagnose("UnterminatedBacktick", i, limit - i);
			return { kind: "opaque", start: i, end: limit, substitutions: NO_SUBSTITUTIONS };
		}
		return {
			kind: "commandSubstitution",
			style: "backtick",
			start: i,
			end: scan.end,
			bodyStart: i + 1,
			bodyEnd: scan.end - 1,
			body: backtickBody(this.source, i + 1, scan.end - 1, inDoubleQuotes),
		};
	}

	// --- redirections and heredocs -----------------------------------------

	/**
	 * The offset of the redirection operator right after the `{name}` or
	 * `{name[subscript]}` at `at`, or -1. A subscript holding any `$` or
	 * backtick, quoted or not, answers -1 too: bash may expand it (`{a[$i]}`,
	 * `{a['$i']}`), and as a word the commands inside it stay found.
	 */
	private descriptorVariable(at: number): number {
		const source = this.source;
		const n = this.length;
		let j = skipContinuations(source, at + 1);
		if (!isNameStart(source[j])) return -1;
		while (isNameChar(source[j])) j = skipContinuations(source, j + 1);
		if (source[j] === "[") {
			const open = j;
			let depth = 0;
			// The `"` or `'` the scan is inside, if any.
			let quote = "";
			for (; j < n; j += 1) {
				const c = source[j] as string;
				if (c === "$" || c === "`") {
					return -1;
				} else if (quote === "'") {
					if (c === "'") quote = "";
				} else if (c === "\\") {
					const escaped = source[j + 1];
					if (escaped === "$" || escaped === "`") return -1;
					j += 1;
				} else if (quote !== "") {
					if (c === quote) quote = "";
				} else if (c === '"' || c === "'") {
					quote = c;
				} else if (c === "[") {
					depth += 1;
				} else if (c === "]") {
					depth -= 1;
					if (depth === 0) break;
				} else if (ENDS_WORD.test(c)) {
					return -1;
				}
			}
			if (j >= n || skipContinuations(source, open + 1) === j) return -1;
			j = skipContinuations(source, j + 1);
		}
		if (source[j] !== "}") return -1;
		j = skipContinuations(source, j + 1);
		const op = source[j];
		return (op === "<" || op === ">") && source[skipContinuations(source, j + 1)] !== "(" ? j : -1;
	}

	/**
	 * Report what is quoted in the subscript of a `{name[subscript]}` word that
	 * names a descriptor and was kept as a word: bash expands an indexed
	 * array's subscript whatever its quotes. The scan stays inside the word.
	 */
	private expandingDescriptor(at: number, end: number): void {
		const source = this.source;
		const operator = skipContinuations(source, end);
		if (source[operator] !== "<" && source[operator] !== ">") return;
		let j = skipContinuations(source, at + 1);
		if (!isNameStart(source[j])) return;
		while (isNameChar(source[j])) j = skipContinuations(source, j + 1);
		if (source[j] === "[" && j < end) this.nested(j + 1, end, ARITH_BRACKET);
	}

	/**
	 * Lex a redirection whose operator starts at `at` (after any fd digits or
	 * `{variable}`, which start at `from`). Returns the offset after its target.
	 */
	private redirection(at: number, from: number, fd: number | undefined, variable?: string): number {
		const source = this.source;
		const n = this.length;
		const { operator, end: operatorEnd } = this.redirectionOperator(at);
		const segment = this.segment(from);
		// `declare 2>/dev/null x=(a)` is a syntax error: bash clears PST_ASSIGNOK.
		segment.compoundAssignment = false;
		let j = operatorEnd;
		for (;;) {
			if (source[j] === " " || source[j] === "\t") j += 1;
			else if (source[j] === "\\" && source[j + 1] === "\n") j += 2;
			else break;
		}
		const missing = (): { readonly target: RawWord; readonly end: number } => {
			this.diagnose("MissingRedirectionTarget", from, operatorEnd - from);
			// The empty target sits right after the operator, inside the segment's span.
			const here = operatorEnd;
			return {
				target: {
					start: here,
					end: here,
					parts: [{ kind: "opaque", start: here, end: here, substitutions: NO_SUBSTITUTIONS }],
				},
				end: here,
			};
		};
		let resolved: { readonly target: RawWord | RawHeredoc; readonly end: number };
		if ((operator === "<<" || operator === "<<-") && from >= this.heredocOffUntil) {
			const word = j < n && source[j] !== "#" ? readHeredocDelimiter(source, j, n) : undefined;
			if (word === undefined) {
				resolved = missing();
			} else if (word.opaque) {
				// Its delimiter cannot be known, so no body is read: the lines
				// after it stay commands, and the diagnostic says why.
				this.diagnose("ExpansionInHeredocDelimiter", from, word.end - from);
				const target = this.lexWord(j, NORMAL);
				resolved = { target, end: target.end };
			} else {
				const heredoc: RawHeredoc = {
					kind: "heredoc",
					delimiter: word.delimiter,
					quoted: word.quoted,
					stripTabs: operator === "<<-",
					operatorStart: from,
					operatorEnd: word.end,
					start: -1,
					end: -1,
					terminated: false,
					expansions: [],
				};
				this.pending.push(heredoc);
				resolved = { target: heredoc, end: word.end };
			}
		} else if (j >= n || source[j] === "#" || this.endsWordHere(j)) {
			resolved = missing();
		} else {
			const word = this.lexWord(j, NORMAL);
			resolved = { target: word, end: word.end };
		}
		const redirection: RawRedirection = {
			start: from,
			end: resolved.end,
			fd,
			variable,
			operator,
			target: resolved.target,
		};
		segment.redirections.push(redirection);
		segment.prefixed = true;
		this.abandonHead(from, segment);
		segment.end = redirection.end;
		return redirection.end;
	}

	private redirectionOperator(at: number): { readonly operator: RawRedirectionOperator; readonly end: number } {
		const s = this.source;
		const c = s[at];
		const second = skipContinuations(s, at + 1);
		const third = skipContinuations(s, second + 1);
		const a = s[second];
		const b = s[third];
		const one = (operator: RawRedirectionOperator) => ({ operator, end: at + 1 });
		const two = (operator: RawRedirectionOperator) => ({ operator, end: second + 1 });
		const three = (operator: RawRedirectionOperator) => ({ operator, end: third + 1 });
		if (c === "&") return a === ">" && b === ">" ? three("&>>") : two("&>");
		if (c === ">") {
			if (a === ">") return two(">>");
			if (a === "&") return two(">&");
			if (a === "|") return two(">|");
			return one(">");
		}
		if (a === "<") {
			if (b === "<") return three("<<<");
			if (b === "-") return three("<<-");
			return two("<<");
		}
		if (a === ">") return two("<>");
		if (a === "&") return two("<&");
		return one("<");
	}

	private consumeHeredocs(p: number): number {
		const pending = this.pending;
		this.pending = [];
		const { next, bodies } = consumeHeredocBodies(this.source, p, this.length, pending);
		for (let k = 0; k < pending.length; k += 1) {
			const heredoc = pending[k] as RawHeredoc;
			const body = bodies[k] as { start: number; end: number; terminated: boolean };
			heredoc.start = body.start;
			heredoc.end = body.end;
			heredoc.terminated = body.terminated;
			if (!body.terminated) {
				this.diagnose("UnterminatedHeredoc", heredoc.operatorStart, heredoc.operatorEnd - heredoc.operatorStart);
			}
			if (!heredoc.quoted) {
				heredoc.expansions = this.doubleQuotedContent(body.start, body.end, false, true).expansions;
			}
		}
		return next;
	}
}
