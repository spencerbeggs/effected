/**
 * The span scanner and index generator (kit telemetry).
 *
 * @remarks
 * Finds every tracing span a kit library declares (`Effect.fn("name")`, `Effect.withSpan`, `Effect.withSpanScoped`,
 * `Effect.makeSpan`, `Effect.useSpan`), checks each name against the naming rule, and renders one committed index
 * file per package under `plugin/skills/effected-packages/references/spans/`.
 *
 * It also reads the keys of span attributes and log annotations (`Effect.annotateCurrentSpan`, `Effect.annotateSpans`,
 * `Effect.annotateLogs` and the `attributes` option of a span call) and checks them against the package's `Attr`
 * registry in `src/internal/telemetry.ts`. A package with an attribute site and no registry is a violation; a package
 * with no attribute site needs none. A `// span-index-allow: <reason>` line comment directly above a site exempts that
 * one site, for caller-supplied or package-internal control keys; the reason is mandatory and the index lists the
 * exempt sites. A file that binds its own `Attr` (a declaration, or an import from anywhere but the package's
 * `telemetry` module) shadows the registry and is a violation.
 *
 * Every span must be sealed or veiled inside, so the exit it ends with holds no success value: a seal or a veil of
 * `@effected/telemetry` (or `OutputVeil.veil` of `@effected/commands`) among the pipeables of
 * `Effect.fn("name")(body, ...)`, or before `Effect.withSpan("name")` in its pipeline. A veil may be a `const` of the
 * file or one another file of the package exports. The functions are recognised by where they are imported from, never
 * by name alone: `SpanSeal.seal` and `SpanVeil.veil` of a namespace that is `import * as` the module subpath
 * (`@effected/telemetry/SpanSeal`) or imported by name from the package root, under any local name. Not recognised,
 * so reported as bare: any name imported by itself from the package or a module subpath, and a member reached through
 * a namespace of the whole package (`Telemetry.SpanSeal.seal`). A site whose body is applied somewhere the scanner cannot follow (an `Effect.fn("name")` passed as a
 * value, `Effect.useSpan`, `Effect.makeSpan`) needs a `// span-seal-allow: <reason>` line comment directly above it,
 * saying where the seal is; the comment is refused anywhere else, so it cannot excuse a bare site.
 *
 * It also indexes the metric instruments a library declares (`Metric.counter`, `Metric.gauge`, `Metric.histogram`,
 * `Metric.frequency`, `Metric.summary`, `Metric.summaryWithTimestamp` and `Metric.timer`: every constructor core ships
 * that takes a name). An instrument name must be a quoted string literal matching `effected.<segment>.<measure>` in
 * lowercase snake_case segments, unique across the kit, and declared in the package's `src/internal/metrics.ts`. The
 * index lists each instrument's kind, unit and description; Effect's `Metric` has no unit option, so the unit is the
 * `unit` key of the constructor's static `attributes`, which is where core's OTLP exporter reads it.
 *
 * The index also lists each instrument's tag keys and each key's closed value set, read from every
 * `Metric.withAttributes(instrument, { ... })` site and from any static attribute other than `unit`. A key is a string
 * literal, a bare name or a computed member of a local `as const` object (`[Tag.statusClass]`); a value is read
 * through string literals, `satisfies` and `as`, ternaries, a `Set.has(x) ? x : fallback` guard over a literal `Set`,
 * an annotated declaration or parameter, a local literal-union `type`, `Option.Option<T>` behind `.value`, the success
 * type of an annotated effect a data-first `Effect.flatMap` callback receives, and the return type (or the returned
 * expressions) of a local function. What none of those reads is listed in the index as not read statically, with its
 * source text, never guessed.
 *
 * A recording rule shared across packages (`@effected/http`'s `HttpMetrics`) writes its tag sites against a member of
 * the instruments it is handed (`Metric.withAttributes(instruments.requests, { ... })`). A package hands its own
 * instruments to it through a family declared in its `metrics.ts`, `const outbound = { requests: httpRequests, ... }
 * satisfies HttpMetrics.Instruments`, and the scanner copies each role's tag sites from the file exporting that
 * interface onto the instrument handed the role, so the package's index lists the tags as if it recorded them itself.
 * The type is written through a namespace import of the kit module's subpath, because several modules export an
 * `Instruments`. A family whose type is written another way or exported by no file, a role with no tag site and a
 * member that is no instrument of the file are violations.
 *
 * Metric tag keys are deliberately not held to the span-attribute key rule. They are short unprefixed snake_case names
 * (`status_class`, `hit`, `outcome`) or a semantic-convention key (`http.request.method`), declared next to the
 * instrument in `metrics.ts` from a fixed per-instrument set: the instrument name already carries the package, and a
 * backend multiplies cardinality by every key, so a namespaced key would add length and no information. The scanner
 * polices metric names instead, and never reads `Metric.withAttributes` or a constructor's `attributes` as span keys.
 *
 * Names and keys are quoted string literals. A template literal is never read as one, even without a substitution:
 * the scanner would read its raw text where the runtime uses the cooked value, and one spelling keeps every name
 * greppable. A description or unit is free text, so a substitution-free template is read there, cooked.
 *
 * `Effect` and `Metric` are recognised under any name a file imports them as (`import { Effect as E } from "effect"`,
 * `import * as M from "effect/Metric"`); a named `Metric` constructor import (`import { counter } from
 * "effect/Metric"`) and a destructured one (`const { counter } = Metric`) are recognised too. Known blind spots, none
 * of which the scanner reports: `Layer.withSpan` and `Stream.withSpan` attributes, `span.attribute(...)` on a span
 * value, a named `Effect` member import (`import { withSpan } from "effect/Effect"`), an `Attr` bound as a function
 * parameter or a destructured name, and an ambiguous two-argument call whose arguments are both expressions
 * (`Effect.withSpan(a, b)`, `Effect.annotateLogs(a, b)`), whose name or keys are reported as non-literal or
 * unreadable rather than read. Review covers them.
 *
 * - `generate` writes the index files and removes stale ones.
 * - `check` exits 1 on any naming, seal or attribute violation or when a regeneration differs from the committed files.
 * - Either takes `--root <dir>` to scan another checkout; the default is this repository.
 *
 * The installed `typescript` is the native port and exports no parser, so the scanner is a small hand-written lexer:
 * it walks the text once, skips comments, strings, template literals (and their `${ }` expressions) and unambiguous
 * regex literals, and reads the arguments of a call it recognises. The `testing` package is skipped entirely: it is
 * the private test kit, not a library, so it has no index and its spans are not checked.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** A span level as `Effect.fn` and `Effect.withSpan` take it in their options. */
export type SpanLevel = "Info" | "Debug" | "Trace";

/** The `Metric` constructors the scanner indexes: every one core ships that takes an instrument name. */
export type MetricKind = "counter" | "gauge" | "histogram" | "frequency" | "summary" | "summaryWithTimestamp" | "timer";

const METRIC_KINDS: ReadonlySet<string> = new Set([
	"counter",
	"gauge",
	"histogram",
	"frequency",
	"summary",
	"summaryWithTimestamp",
	"timer",
]);

/** One place a library declares a metric instrument. */
export interface MetricSite {
	readonly pkg: string;
	readonly file: string;
	readonly line: number;
	/** The instrument name; `undefined` when the first argument is not a quoted string literal. */
	readonly name: string | undefined;
	readonly kind: MetricKind;
	/** The string-literal `unit` key of the options, when present. */
	readonly unit?: string;
	/** The string-literal `description` of the options, when present. */
	readonly description?: string;
	/** The variable the instrument is assigned to (`export const httpRequests = Metric.counter(...)`), when it is. */
	readonly binding?: string;
}

/** One place a library declares a span. */
export interface SpanSite {
	readonly pkg: string;
	readonly file: string;
	readonly line: number;
	/** The span name; `undefined` when it is not a quoted string literal. */
	readonly name: string | undefined;
	/** The span level; `undefined` when the options carry a `level` (or are an expression) the scanner cannot read. */
	readonly level: SpanLevel | undefined;
	/** What keeps the success value out of the exit the span ends with. */
	readonly protection: SpanProtection;
	/**
	 * The reason of a `// span-seal-allow: <reason>` comment on the line directly above the site, trimmed; empty when
	 * the comment gives none. Absent when the site carries no such comment.
	 */
	readonly sealExempt?: string;
}

/**
 * How a span site keeps its success value from the tracer: `sealed` by a seal, `veiled` by a `veil(...)`, `bare`
 * when it is written in a form the scanner reads and has neither, and `unread` when its body is applied somewhere the
 * scanner cannot follow, the one kind a `span-seal-allow` comment may exempt.
 */
export type SpanProtection = "sealed" | "veiled" | "bare" | "unread";

/** A range of the scanned text: `start` inclusive, `end` exclusive. */
interface Range {
	readonly start: number;
	readonly end: number;
}

/** The `Effect` members the scanner reads: the ones that open a span from a name, then the ones that annotate. */
const SPAN_MEMBERS: ReadonlySet<string> = new Set([
	"fn",
	"withSpan",
	"withSpanScoped",
	"makeSpan",
	"useSpan",
	"annotateCurrentSpan",
	"annotateSpans",
	"annotateLogsScoped",
	"annotateLogs",
]);

/** The `Effect` members that attach attributes or log annotations; the lexer finds them with the span calls. */
const ANNOTATE_CALLS = new Set(["annotateCurrentSpan", "annotateSpans", "annotateLogs", "annotateLogsScoped"]);

const isIdentChar = (ch: string | undefined): boolean => ch !== undefined && /[A-Za-z0-9_$]/.test(ch);

const isSpace = (ch: string | undefined): boolean => ch !== undefined && /\s/.test(ch);

/** One identifier in code, with the bracket that encloses it and what came before it. */
interface Ident {
	readonly name: string;
	readonly start: number;
	readonly end: number;
	/** The index of the innermost open bracket around it, or -1 at the top level. */
	readonly open: number;
	/** The last non-space character before it. */
	readonly prev: string;
	/** The word directly before it, or `""` when the previous token is not a word. */
	readonly prevWord: string;
}

/** The scanner for one text. */
const lexer = (text: string, wanted: (word: string) => boolean = () => false) => {
	const lineStarts: Array<number> = [0];
	for (let i = 0; i < text.length; i++) {
		if (text[i] === "\n") lineStarts.push(i + 1);
	}
	const lineOf = (index: number): number => {
		let lo = 0;
		let hi = lineStarts.length - 1;
		while (lo < hi) {
			const mid = (lo + hi + 1) >> 1;
			if ((lineStarts[mid] ?? 0) <= index) lo = mid;
			else hi = mid - 1;
		}
		return lo + 1;
	};

	/** The index after the string literal that opens at `i`. */
	const skipString = (i: number): number => {
		const quote = text[i];
		let j = i + 1;
		while (j < text.length) {
			const ch = text[j];
			if (ch === "\\") j += 2;
			else if (ch === quote || ch === "\n") return j + 1;
			else j++;
		}
		return j;
	};

	/** The index after the regex literal that opens at `i`, or `i + 1` when it does not close on its line. */
	const skipRegex = (i: number): number => {
		let j = i + 1;
		let inClass = false;
		while (j < text.length) {
			const ch = text[j];
			if (ch === "\n") return i + 1;
			if (ch === "\\") j += 2;
			else if (inClass) {
				if (ch === "]") inClass = false;
				j++;
			} else if (ch === "[") {
				inClass = true;
				j++;
			} else if (ch === "/") return j + 1;
			else j++;
		}
		return i + 1;
	};

	/** The index after a comment that opens at `i`, or `i` when none does. */
	const skipComment = (i: number): number => {
		if (text[i] !== "/") return i;
		if (text[i + 1] === "/") {
			const end = text.indexOf("\n", i);
			return end === -1 ? text.length : end;
		}
		if (text[i + 1] === "*") {
			const end = text.indexOf("*/", i + 2);
			return end === -1 ? text.length : end + 2;
		}
		return i;
	};

	/** The index of the first character past whitespace and comments. */
	const skipTrivia = (from: number): number => {
		let i = from;
		for (;;) {
			while (isSpace(text[i])) i++;
			const next = skipComment(i);
			if (next === i) return i;
			i = next;
		}
	};

	/** Whether a `/` after `prev` (or the word `prevWord`) opens a regex literal rather than dividing. */
	const regexAllowed = (prev: string, prevWord: string): boolean =>
		prev === "" || "(,=:[!&|?{};+-*%<>~^".includes(prev) || prevWord === "return" || prevWord === "typeof";

	/**
	 * Walks code from `start` and returns where it stopped.
	 *
	 * - `top` runs to the end of the text.
	 * - `brace` runs to the `}` that closes a template expression, and returns the index after it.
	 * - `arg` runs to the `,`, `;`, `)`, `]` or `}` that ends one argument at depth zero, and returns its index.
	 *
	 * Sites (a wanted word not reached through a `.`) are collected in `top` and `brace` only.
	 */
	const walk = (
		start: number,
		mode: "top" | "brace" | "arg",
		sites: Array<{ index: number; word: string }>,
	): number => {
		let i = start;
		let depth = 0;
		let prev = "";
		let prevWord = "";
		while (i < text.length) {
			const ch = text[i] as string;
			const skippedComment = skipComment(i);
			if (skippedComment !== i) {
				i = skippedComment;
				continue;
			}
			if (ch === '"' || ch === "'") {
				i = skipString(i);
				prev = ch;
				prevWord = "";
				continue;
			}
			if (ch === "`") {
				i = skipTemplate(i, mode === "arg" ? [] : sites);
				prev = ch;
				prevWord = "";
				continue;
			}
			if (ch === "/") {
				if (regexAllowed(prev, prevWord)) {
					const end = skipRegex(i);
					if (end !== i + 1) {
						i = end;
						prev = "/";
						prevWord = "";
						continue;
					}
				}
				prev = ch;
				prevWord = "";
				i++;
				continue;
			}
			if (ch === "(" || ch === "[" || ch === "{") {
				depth++;
			} else if (ch === ")" || ch === "]" || ch === "}") {
				if (depth === 0) {
					if (mode === "brace" && ch === "}") return i + 1;
					if (mode === "arg") return i;
				} else depth--;
			} else if ((ch === "," || ch === ";") && depth === 0 && mode === "arg") {
				return i;
			}
			if (isIdentChar(ch)) {
				let j = i;
				while (isIdentChar(text[j])) j++;
				const word = text.slice(i, j);
				if (prev !== "." && mode !== "arg" && wanted(word)) sites.push({ index: i, word });
				prev = text[j - 1] as string;
				prevWord = word;
				i = j;
				continue;
			}
			if (!isSpace(ch)) {
				prev = ch;
				prevWord = "";
			}
			i++;
		}
		return i;
	};

	/** The index after the template literal that opens at `i`; its expressions are walked for sites. */
	const skipTemplate = (i: number, sites: Array<{ index: number; word: string }>): number => {
		let j = i + 1;
		while (j < text.length) {
			const ch = text[j];
			if (ch === "\\") j += 2;
			else if (ch === "`") return j + 1;
			else if (ch === "$" && text[j + 1] === "{") j = walk(j + 2, "brace", sites);
			else j++;
		}
		return j;
	};

	/**
	 * The comma-separated items of an argument list or an object literal whose body starts at `from` (just past the
	 * `(` or `{`), as text ranges with the leading trivia skipped. Stops at the closing bracket.
	 */
	const items = (from: number): Array<Range> => {
		const out: Array<Range> = [];
		let i = from;
		for (;;) {
			i = skipTrivia(i);
			const ch = text[i];
			if (ch === undefined || ch === ")" || ch === "}" || ch === "]") return out;
			const end = walk(i, "arg", []);
			out.push({ start: i, end });
			if (text[end] !== ",") return out;
			i = end + 1;
		}
	};

	/** The end of one expression starting at `from`, with trailing trivia trimmed. */
	const expressionEnd = (from: number): number => {
		let end = walk(from, "arg", []);
		while (end > from && isSpace(text[end - 1])) end--;
		return end;
	};

	/** The index after the type arguments that open at `i` (a `<`), or `undefined` when they do not close. */
	const skipTypeArgs = (i: number): number | undefined => {
		let depth = 0;
		let j = i;
		while (j < text.length && j < i + 4000) {
			const ch = text[j];
			if (ch === '"' || ch === "'") {
				j = skipString(j);
				continue;
			}
			if (ch === "<") depth++;
			else if (ch === ">" && text[j - 1] !== "=") {
				depth--;
				if (depth === 0) return j + 1;
			} else if (ch === ";") return undefined;
			j++;
		}
		return undefined;
	};

	/** After a callee ending at `from`: optional type arguments, then `(`. Answers the index past the `(`. */
	const callOpen = (from: number): number | undefined => {
		let i = skipTrivia(from);
		if (text[i] === "<") {
			const after = skipTypeArgs(i);
			if (after === undefined) return undefined;
			i = skipTrivia(after);
		}
		return text[i] === "(" ? i + 1 : undefined;
	};

	/** After a namespace ending at `from`: `.member`, optional type arguments, then `(`, for a member in `members`. */
	const memberCall = (from: number, members: ReadonlySet<string>): { member: string; args: number } | undefined => {
		let i = skipTrivia(from);
		if (text[i] !== ".") return undefined;
		i = skipTrivia(i + 1);
		let j = i;
		while (isIdentChar(text[j])) j++;
		const member = text.slice(i, j);
		if (!members.has(member)) return undefined;
		const args = callOpen(j);
		return args === undefined ? undefined : { member, args };
	};

	let shape: { idents: Array<Ident>; closeOf: Map<number, number>; parentOf: Map<number, number> } | undefined;

	/** Every identifier in code with its enclosing bracket, and every bracket pair; computed once, on first use. */
	const structure = () => {
		if (shape !== undefined) return shape;
		const idents: Array<Ident> = [];
		const closeOf = new Map<number, number>();
		const parentOf = new Map<number, number>();
		const templateOpens = new Set<number>();
		const stack: Array<number> = [];
		let prev = "";
		let prevWord = "";
		/** Scans template text from `j`; enters an expression (pushing its `{`) or returns past the closing backtick. */
		const templateText = (from: number): number => {
			let j = from;
			while (j < text.length) {
				const ch = text[j];
				if (ch === "\\") j += 2;
				else if (ch === "`") return j + 1;
				else if (ch === "$" && text[j + 1] === "{") {
					parentOf.set(j + 1, stack[stack.length - 1] ?? -1);
					stack.push(j + 1);
					templateOpens.add(j + 1);
					return j + 2;
				} else j++;
			}
			return j;
		};
		let i = 0;
		while (i < text.length) {
			const ch = text[i] as string;
			const skippedComment = skipComment(i);
			if (skippedComment !== i) {
				i = skippedComment;
				continue;
			}
			if (ch === '"' || ch === "'") {
				i = skipString(i);
				prev = ch;
				prevWord = "";
				continue;
			}
			if (ch === "`") {
				i = templateText(i + 1);
				prev = "`";
				prevWord = "";
				continue;
			}
			if (ch === "/" && regexAllowed(prev, prevWord)) {
				const end = skipRegex(i);
				if (end !== i + 1) {
					i = end;
					prev = "/";
					prevWord = "";
					continue;
				}
			}
			if (ch === "(" || ch === "[" || ch === "{") {
				parentOf.set(i, stack[stack.length - 1] ?? -1);
				stack.push(i);
			} else if (ch === ")" || ch === "]" || ch === "}") {
				const open = stack.pop();
				if (open !== undefined) {
					closeOf.set(open, i);
					if (templateOpens.has(open)) {
						i = templateText(i + 1);
						prev = "`";
						prevWord = "";
						continue;
					}
				}
			}
			if (isIdentChar(ch)) {
				let j = i;
				while (isIdentChar(text[j])) j++;
				const name = text.slice(i, j);
				if (!/^[0-9]/.test(name))
					idents.push({ name, start: i, end: j, open: stack[stack.length - 1] ?? -1, prev, prevWord });
				prev = text[j - 1] as string;
				prevWord = name;
				i = j;
				continue;
			}
			if (!isSpace(ch)) {
				prev = ch;
				prevWord = "";
			}
			i++;
		}
		shape = { idents, closeOf, parentOf };
		return shape;
	};

	return {
		lineOf,
		skipString,
		skipTrivia,
		skipTemplate,
		walk,
		items,
		expressionEnd,
		callOpen,
		memberCall,
		structure,
	};
};

type Lexer = ReturnType<typeof lexer>;

/** `text` with every comment replaced by spaces of the same length, newlines kept; strings and templates untouched. */
const blankComments = (text: string): string => {
	const lex = lexer(text);
	let out = "";
	let i = 0;
	while (i < text.length) {
		const ch = text[i] as string;
		const comment = (() => {
			if (ch !== "/") return i;
			if (text[i + 1] === "/" || text[i + 1] === "*") {
				return text[i + 1] === "/"
					? text.indexOf("\n", i) === -1
						? text.length
						: text.indexOf("\n", i)
					: text.indexOf("*/", i + 2) === -1
						? text.length
						: text.indexOf("*/", i + 2) + 2;
			}
			return i;
		})();
		if (comment !== i) {
			out += text.slice(i, comment).replace(/[^\n]/g, " ");
			i = comment;
		} else if (ch === '"' || ch === "'") {
			const end = lex.skipString(i);
			out += text.slice(i, end);
			i = end;
		} else if (ch === "`") {
			const end = lex.skipTemplate(i, []);
			out += text.slice(i, end);
			i = end;
		} else {
			out += ch;
			i++;
		}
	}
	return out;
};

/** One import specifier list: `import { a, b as c } from "src"`, value imports only. */
const importedNames = (code: string): Array<{ imported: string; local: string; source: string; index: number }> => {
	const out: Array<{ imported: string; local: string; source: string; index: number }> = [];
	for (const match of code.matchAll(/\bimport\s+(type\s+)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) {
		if (match[1] !== undefined) continue;
		for (const raw of (match[2] as string).split(",")) {
			const spec = raw.trim();
			if (spec === "" || spec.startsWith("type ")) continue;
			const parts = /^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/.exec(spec);
			if (parts === null) continue;
			out.push({
				imported: parts[1] as string,
				local: (parts[2] ?? parts[1]) as string,
				source: match[3] as string,
				index: match.index,
			});
		}
	}
	return out;
};

/** The local names a text binds a core module to, and the local names of its members imported or destructured. */
export function moduleNames(
	text: string,
	module: "Effect" | "Metric",
): { readonly namespaces: ReadonlySet<string>; readonly members: ReadonlyMap<string, string> } {
	const code = blankComments(text);
	const namespaces = new Set<string>([module]);
	const members = new Map<string, string>();
	for (const spec of importedNames(code)) {
		if (spec.source === "effect" && spec.imported === module) namespaces.add(spec.local);
		if (spec.source === `effect/${module}`) members.set(spec.local, spec.imported);
	}
	for (const match of code.matchAll(/\bimport\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s*["']([^"']+)["']/g))
		if (match[2] === `effect/${module}`) namespaces.add(match[1] as string);
	for (const match of code.matchAll(/\b(?:const|let|var)\s*\{([^}]*)\}\s*=\s*([A-Za-z_$][\w$]*)\s*[;\n]/g)) {
		if (!namespaces.has(match[2] as string)) continue;
		for (const raw of (match[1] as string).split(",")) {
			const parts = /^\s*([A-Za-z_$][\w$]*)\s*(?::\s*([A-Za-z_$][\w$]*))?\s*$/.exec(raw);
			if (parts !== null) members.set((parts[2] ?? parts[1]) as string, parts[1] as string);
		}
	}
	return { namespaces, members };
}

/** The argument ranges of a span call that carry its name and its options. */
const spanArguments = (
	text: string,
	call: string,
	args: ReadonlyArray<Range>,
): { readonly name?: Range; readonly options?: Range } => {
	const quoted = (range: Range | undefined): boolean => range !== undefined && /^["'`]/.test(text[range.start] ?? "");
	const [a0, a1, a2] = args;
	if (a0 === undefined) return {};
	if (call === "useSpan") return args.length >= 3 ? { name: a0, options: a1 } : { name: a0 };
	if (call === "fn" || call === "makeSpan") return a1 === undefined ? { name: a0 } : { name: a0, options: a1 };
	// withSpan and withSpanScoped: data-last is (name, options?, traceOptions?), data-first (self, name, options?).
	if (quoted(a0)) return a1 === undefined ? { name: a0 } : { name: a0, options: a1 };
	if (a1 === undefined) return { name: a0 };
	if (quoted(a1) || args.length >= 3) return a2 === undefined ? { name: a1 } : { name: a1, options: a2 };
	if (text[a1.start] === "{") return { name: a0, options: a1 };
	// Two expressions: (self, name) or (name, options). Neither reading gives a literal name, so the name is reported.
	return { name: a0 };
};

/** The level an options argument sets: `"Info"` when it sets none, `undefined` when it cannot be read. */
const levelOf = (text: string, lex: Lexer, options: Range | undefined): SpanLevel | undefined => {
	if (options === undefined) return "Info";
	if (text[options.start] !== "{") return undefined;
	for (const item of lex.items(options.start + 1)) {
		const entry = text.slice(item.start, item.end);
		if (entry.startsWith("...")) return undefined;
		const property = /^(?:level|"level"|'level')\s*(:)?/.exec(entry);
		if (property === null || /^[A-Za-z0-9_$]/.test(entry.slice(property[0].length))) continue;
		if (property[1] === undefined) return undefined;
		const value = /^\s*(["'])(Info|Debug|Trace)\1\s*$/.exec(entry.slice(property[0].length));
		return value === null ? undefined : (value[2] as SpanLevel);
	}
	return "Info";
};

/** A lexer that collects the names a text binds `Effect` to. */
const effectLexer = (text: string): Lexer => {
	const { namespaces } = moduleNames(text, "Effect");
	return lexer(text, (word) => namespaces.has(word));
};

/** The span and annotation calls of a text: each `<Effect>.<member>(` with its member and its argument ranges. */
const effectCalls = (
	text: string,
	lex: Lexer,
): Array<{ index: number; call: string; open: number; args: Array<Range> }> => {
	const { namespaces } = moduleNames(text, "Effect");
	const found: Array<{ index: number; word: string }> = [];
	lex.walk(0, "top", found);
	found.sort((a, b) => a.index - b.index);
	const out: Array<{ index: number; call: string; open: number; args: Array<Range> }> = [];
	for (const { index, word } of found) {
		if (!namespaces.has(word)) continue;
		const match = lex.memberCall(index + word.length, SPAN_MEMBERS);
		if (match === undefined) continue;
		out.push({ index, call: match.member, open: match.args - 1, args: lex.items(match.args) });
	}
	return out;
};

/**
 * Every span a text declares.
 *
 * @remarks
 * A site is `Effect.<call>(` (type arguments allowed) where the call opens a span: `Effect.fn(function*`, `Effect.fn((`,
 * `Effect.fn({`, `Effect.fn(<` and `Effect.fn(async` start a traced function, not a span, and `Effect.fnUntraced` is
 * never a site. The name is read from the argument that carries it: the first, or the second of a data-first
 * `withSpan` or `withSpanScoped`. It is the quoted string literal there, and `undefined` for a template literal, an
 * identifier or any other expression. The level is the top-level `level:` property of the options object (`useSpan`'s
 * options are its middle argument of three): `"Info"` when absent, `undefined` when it is not a literal level or the
 * options are not an object literal. The protection is read by the rules of {@link SpanProtection}; `veils` holds the
 * veils other files export, from {@link scanExportedVeils}.
 */
export function scanSpans(
	pkg: string,
	file: string,
	text: string,
	veils: ReadonlySet<string> = new Set(),
): ReadonlyArray<SpanSite> {
	const lex = effectLexer(text);
	const sites: Array<SpanSite> = [];
	const calls = effectCalls(text, lex);
	if (calls.length === 0) return sites;
	const protection = protectionReader(file, text, lex, veils);
	const allowed = new Map(sealAllowComments(text).map((comment) => [comment.line + 1, comment.reason]));
	for (const { index, call, open, args } of calls) {
		if (ANNOTATE_CALLS.has(call)) continue;
		const first = args[0];
		if (first === undefined) continue;
		if (call === "fn" && /^(\(|\{|<|function\b|async\b)/.test(text.slice(first.start, first.end))) continue;
		const shape = spanArguments(text, call, args);
		const name =
			shape.name === undefined ? undefined : quotedLiteral(text.slice(shape.name.start, shape.name.end).trim());
		const line = lex.lineOf(index);
		const sealExempt = allowed.get(line);
		sites.push({
			pkg,
			file,
			line,
			name,
			level: levelOf(text, lex, shape.options),
			protection: protection(index, call, open, shape.name !== undefined && shape.name !== first),
			...(sealExempt !== undefined ? { sealExempt } : {}),
		});
	}
	return sites;
}

/** A line comment that exempts the span site on the next line from the seal rule. */
const SEAL_ALLOW_COMMENT = /^\s*\/\/\s*span-seal-allow:(.*)$/;

/** Every `span-seal-allow` comment of a text, on a line of its own and in code rather than in a string. */
const sealAllowComments = (text: string): ReadonlyArray<{ readonly line: number; readonly reason: string }> => {
	if (!text.includes("span-seal-allow:")) return [];
	const code = blankComments(text).split("\n");
	return text.split("\n").flatMap((source, i) => {
		const comment = SEAL_ALLOW_COMMENT.exec(source);
		return comment === null || (code[i] ?? "").trim() !== ""
			? []
			: [{ line: i + 1, reason: (comment[1] ?? "").trim() }];
	});
};

/**
 * The `span-seal-allow` comments that exempt nothing, one line each: a comment whose next line holds no span site the
 * scanner cannot follow. A site it can follow is sealed or veiled, never exempted.
 */
export function scanUnusedSealAllows(
	file: string,
	text: string,
	sites: ReadonlyArray<SpanSite>,
): ReadonlyArray<string> {
	return sealAllowComments(text)
		.filter(({ line }) => !sites.some((site) => site.line === line + 1 && site.protection === "unread"))
		.map(
			({ line }) =>
				`${file}:${line}: span-seal-allow exempts nothing: the next line opens no span whose body is applied elsewhere; remove the comment, and seal or veil a span that needs it`,
		);
}

/** What one step of a pipeline does to the span it runs in; `undefined` for a step the seal rule does not concern. */
type SpanStep = "seal" | "veil" | "reparent" | undefined;

/** The key {@link scanExportedVeils} files a veil under: the path of its module without an extension, then its name. */
const veilKey = (path: string, name: string): string => `${path.replace(/\.[cm]?[jt]sx?$/, "")}#${name}`;

/**
 * The member of each `@effected/telemetry` module namespace that protects a span. `unveiled` wraps a function around
 * its span, so it is no step of one.
 */
const TELEMETRY_MEMBERS: ReadonlyMap<string, "seal" | "veil"> = new Map([
	["SpanSeal", "seal"],
	["SpanVeil", "veil"],
]);

/**
 * The local names a text binds to a telemetry module namespace, each with the module's name: `import * as S from` the
 * module subpath, or `import { SpanSeal as S } from` the package root. Type-only imports bind no value.
 */
const telemetryNamespaces = (code: string): ReadonlyMap<string, string> => {
	const out = new Map<string, string>();
	for (const spec of importedNames(code))
		if (spec.source === "@effected/telemetry" && TELEMETRY_MEMBERS.has(spec.imported))
			out.set(spec.local, spec.imported);
	for (const match of code.matchAll(
		/\bimport\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s*["']@effected\/telemetry\/(\w+)["']/g,
	))
		if (TELEMETRY_MEMBERS.has(match[2] as string)) out.set(match[1] as string, match[2] as string);
	return out;
};

/** Reads the steps of a pipeline against the bindings and imports of one text. */
const stepReader = (file: string, text: string, lex: Lexer, veils: ReadonlySet<string>) => {
	const code = blankComments(text);
	const { closeOf } = lex.structure();
	const { declarationOf } = resolver(text, lex);
	const effects = moduleNames(text, "Effect").namespaces;
	const imports = new Map(importedNames(code).map((spec) => [spec.local, spec]));
	const telemetry = telemetryNamespaces(code);

	/** How the kit function a callee names protects a span; `undefined` when it names none, or a local shadows it. */
	const kitStep = (name: string, member: string | undefined, at: number): "seal" | "veil" | undefined => {
		const spec = imports.get(name);
		const namespace = telemetry.get(name);
		if (member === undefined || (spec === undefined && namespace === undefined)) return undefined;
		if (declarationOf(name, at) !== undefined) return undefined;
		if (namespace !== undefined) return TELEMETRY_MEMBERS.get(namespace) === member ? member : undefined;
		return spec?.source === "@effected/commands" && spec.imported === "OutputVeil" && member === "veil"
			? "veil"
			: undefined;
	};

	const stepOf = (range: Range): SpanStep => {
		const { start } = range;
		const source = code.slice(start, range.end).trimEnd();
		const callee = /^([A-Za-z_$][\w$]*)(?:\s*\.\s*([A-Za-z_$][\w$]*))?/.exec(source);
		const name = callee?.[1];
		const member = callee?.[2];
		const head = callee?.[0] ?? "";
		if (name !== undefined && head === source) {
			if (kitStep(name, member, start) === "seal") return "seal";
			if (member !== undefined) return undefined;
			const declaration = declarationOf(name, start);
			if (declaration !== undefined)
				return declaration.kind === "var" &&
					declaration.init !== undefined &&
					/\bconst\s+$/.test(code.slice(Math.max(0, declaration.at - 20), declaration.at))
					? stepOf(declaration.init)
					: undefined;
			const spec = imports.get(name);
			return spec?.source.startsWith(".") === true &&
				veils.has(veilKey(posix.join(posix.dirname(file), spec.source), spec.imported))
				? "veil"
				: undefined;
		}
		const open = name === undefined ? undefined : lex.callOpen(start + head.length);
		if (name !== undefined && open !== undefined && closeOf.get(open - 1) === start + source.length - 1) {
			if (kitStep(name, member, start) === "veil") return "veil";
			if (!effects.has(name)) return undefined;
			return member === "withSpan" ||
				member === "withSpanScoped" ||
				member === "withParentSpan" ||
				(member === "provideService" && /^\s*(?:[A-Za-z_$][\w$]*\s*\.\s*)?ParentSpan\b/.test(code.slice(open)))
				? "reparent"
				: undefined;
		}
		// An inline function (`(self) => self.pipe(Effect.withSpan(...))`) that opens a span wraps what precedes it.
		return /\.\s*with(?:Parent)?Span(?:Scoped)?\b/.test(source) ? "reparent" : undefined;
	};
	return { code, stepOf };
};

/**
 * The veils a text exports, each as `<path without extension>#<name>`: an `export const x = veil(...)` that spans in
 * other files of the package apply by name.
 */
export function scanExportedVeils(file: string, text: string): ReadonlyArray<string> {
	if (!/\bveil\b/.test(text)) return [];
	const lex = lexer(text);
	const { code, stepOf } = stepReader(file, text, lex, new Set());
	return [...code.matchAll(/\bexport\s+const\s+([A-Za-z_$][\w$]*)\s*=\s*/g)].flatMap((match) => {
		const start = match.index + match[0].length;
		return stepOf({ start, end: lex.expressionEnd(start) }) === "veil" ? [veilKey(file, match[1] as string)] : [];
	});
}

/**
 * Reads how each span site of one text is protected.
 *
 * @remarks
 * The steps a site is judged by are the ones that run inside its span: the pipeables after the body of
 * `Effect.fn("name")(body, ...)`, and what precedes `Effect.withSpan("name")` in its `.pipe(...)` chain or `pipe(...)`
 * call. Each counts only as the last step. A step after a seal that this reader cannot follow may open a span of its
 * own, and the seal would land on that one; a step after a veil can end the span with a value or an error the veil never
 * saw, and `unveil` puts the real ones back. `withSpanScoped` ends with its scope, not its effect, so only a
 * seal covers it. A data-first `withSpan` has no steps, so it is bare. A generator body may instead return the sealed
 * or veiled effect itself, as `return yield* veiled(...)`.
 */
const protectionReader = (file: string, text: string, lex: Lexer, veils: ReadonlySet<string>) => {
	const { code, stepOf } = stepReader(file, text, lex, veils);
	const { idents, closeOf } = lex.structure();
	const enclosing = new Map(idents.map((id) => [id.start, id.open]));
	const openOf = new Map([...closeOf].map(([open, close]) => [close, open]));

	const protectedBy = (steps: ReadonlyArray<Range>): "sealed" | "veiled" | "bare" => {
		for (let i = steps.length - 1; i >= 0; i--) {
			const step = stepOf(steps[i] as Range);
			// Last only, for both: a later step this reader cannot follow may open a span of its own, and the seal
			// would then land on that one.
			if (step === "seal" && i === steps.length - 1) return "sealed";
			if (step === "veil" && i === steps.length - 1) return "veiled";
			if (step === "reparent") return "bare";
		}
		return "bare";
	};

	/** Where the callee `pipe` of the call opening at `open` starts, with whether it is a method; else `undefined`. */
	const pipeCall = (open: number): { readonly at: number; readonly method: boolean } | undefined => {
		const from = Math.max(0, open - 200);
		const callee = /(\.\s*)?(?<![\w$])pipe\s*$/.exec(code.slice(from, open));
		return callee === null ? undefined : { at: from + callee.index, method: callee[1] !== undefined };
	};

	/** The steps before the call at `index` in its pipeline, or `undefined` when it is no step of one. */
	const stepsBefore = (index: number, end: number): ReadonlyArray<Range> | undefined => {
		let open = enclosing.get(index) ?? -1;
		if (open === -1 || text[open] !== "(") return undefined;
		let call = pipeCall(open);
		if (call === undefined) return undefined;
		const items = lex.items(open + 1);
		const at = items.findIndex((item) => item.start === index && code.slice(end, item.end).trim() === "");
		if (at === -1) return undefined;
		const steps = items.slice(call.method ? 0 : 1, at);
		while (call?.method === true) {
			let before = call.at - 1;
			while (before >= 0 && isSpace(code[before])) before--;
			const previous = openOf.get(before);
			if (previous === undefined || text[previous] !== "(") break;
			open = previous;
			call = pipeCall(open);
			if (call !== undefined) steps.unshift(...lex.items(open + 1).slice(call.method ? 0 : 1));
		}
		return steps;
	};

	/**
	 * The protection a generator body gives itself, for a body whose type parameters a pipeable would lose: it takes no
	 * pipeable, and its only `return` is its last statement, `return yield* SpanSeal.seal(...)` or `return yield* veiled(...)`.
	 * A veil there misses a failure raised before it, so every earlier `yield*` must read a service by its class.
	 */
	const bodyProtection = (applied: number): "sealed" | "veiled" | "bare" => {
		const end = code.slice(0, closeOf.get(applied - 1) ?? applied).search(/\}\s*,?\s*$/);
		const block = openOf.get(end);
		if (block === undefined || block < applied || !/^\s*function\s*\*/.test(code.slice(applied))) return "bare";
		const inside = idents.filter((id) => id.start > block && id.end <= end);
		const at = inside.findIndex((id) => id.name === "return");
		const result = inside[at];
		if (result === undefined || result.open !== block) return "bare";
		const wrapped = /^\s*yield\s*\*\s*[A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)?\s*\(/.exec(
			code.slice(result.end, end),
		);
		const wrapper = inside[at + 2];
		if (wrapped === null || wrapper === undefined) return "bare";
		const close = closeOf.get(result.end + wrapped[0].length - 1);
		if (close === undefined || !/^\s*;?\s*$/.test(code.slice(close + 1, end))) return "bare";
		// The callee as a whole, `seal` or `SpanSeal.seal`: everything up to its `(`.
		const step = stepOf({ start: wrapper.start, end: result.end + wrapped[0].length - 1 });
		if (step === "seal") return "sealed";
		const servicesOnly = inside
			.slice(0, at)
			.filter((id) => id.name === "yield")
			.every((id) => /^\s*\*\s*(?:[A-Za-z_$][\w$]*\.)*[A-Z][\w$]*\s*;/.test(code.slice(id.end)));
		return step === "veil" && servicesOnly ? "veiled" : "bare";
	};

	return (index: number, call: string, open: number, dataFirst: boolean): SpanProtection => {
		const close = closeOf.get(open);
		if (close === undefined) return "unread";
		if (call === "fn") {
			const applied = lex.callOpen(close + 1);
			if (applied === undefined) return "unread";
			const found = protectedBy(lex.items(applied).slice(1));
			return found === "bare" ? bodyProtection(applied) : found;
		}
		if (call !== "withSpan" && call !== "withSpanScoped") return "unread";
		if (dataFirst) return "bare";
		const steps = stepsBefore(index, close + 1);
		if (steps === undefined) return "unread";
		const found = protectedBy(steps);
		return call === "withSpanScoped" && found === "veiled" ? "bare" : found;
	};
};

/**
 * The cooked value of the body of a string or template literal: each escape read as the character it stands for, and
 * a line continuation removed.
 */
const cookEscapes = (body: string): string =>
	body.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|\r\n|[\s\S])/g, (_, sequence: string) => {
		if (sequence.startsWith("u{")) return String.fromCodePoint(Number.parseInt(sequence.slice(2, -1), 16));
		if (sequence.length > 1 && (sequence[0] === "u" || sequence[0] === "x"))
			return String.fromCharCode(Number.parseInt(sequence.slice(1), 16));
		switch (sequence) {
			case "n":
				return "\n";
			case "r":
				return "\r";
			case "t":
				return "\t";
			case "b":
				return "\b";
			case "f":
				return "\f";
			case "v":
				return "\v";
			case "0":
				return "\0";
			case "\n":
			case "\r\n":
			case "\r":
			case "\u2028":
			case "\u2029":
				return "";
			default:
				return sequence;
		}
	});

/**
 * A string-literal property of an options object; the property name is spliced in.
 *
 * @remarks
 * The literal closes on its own quote character, so it may hold either of the others, and every escape is cooked
 * (`\n` is a newline, `\u0041` an `A`). A template literal is read when it has no substitution.
 */
const stringProperty = (property: string, text: string): string | undefined => {
	const found = new RegExp(
		`\\b${property}\\s*:\\s*(?:"((?:[^"\\\\]|\\\\.)*)"|'((?:[^'\\\\]|\\\\.)*)'|\`((?:[^\`\\\\$]|\\\\[\\s\\S]|\\$(?!\\{))*)\`)`,
	).exec(text);
	if (found === null) return undefined;
	return cookEscapes(found[1] ?? found[2] ?? found[3] ?? "");
};

/** The binding an expression starting at `index` is assigned to, as in `export const name = <expression>`. */
const bindingBefore = (text: string, index: number): string | undefined =>
	/(?:^|[\s;])(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;]+)?=\s*$/.exec(
		text.slice(Math.max(0, index - 300), index),
	)?.[1];

/** The `Metric` constructor and `withAttributes` calls of a text, under any name the file binds them to. */
const metricCalls = (text: string, lex: Lexer): Array<{ index: number; member: string; args: Array<Range> }> => {
	const found: Array<{ index: number; word: string }> = [];
	lex.walk(0, "top", found);
	found.sort((a, b) => a.index - b.index);
	const { namespaces, members } = moduleNames(text, "Metric");
	const wantedMembers = new Set([...METRIC_KINDS, "withAttributes"]);
	const out: Array<{ index: number; member: string; args: Array<Range> }> = [];
	for (const { index, word } of found) {
		if (namespaces.has(word)) {
			const match = lex.memberCall(index + word.length, wantedMembers);
			if (match !== undefined) out.push({ index, member: match.member, args: lex.items(match.args) });
			continue;
		}
		const member = members.get(word);
		if (member === undefined || !wantedMembers.has(member)) continue;
		const open = lex.callOpen(index + word.length);
		if (open !== undefined) out.push({ index, member, args: lex.items(open) });
	}
	return out;
};

/** The words a metric scan looks for: the `Metric` namespaces and member aliases of the text. */
const metricWanted = (text: string): ((word: string) => boolean) => {
	const { namespaces, members } = moduleNames(text, "Metric");
	return (word) => namespaces.has(word) || members.has(word);
};

/**
 * Every metric instrument a text declares.
 *
 * @remarks
 * A site is `Metric.<constructor>(` in code, under any namespace name the file imports `Metric` as, or a constructor
 * imported by name or destructured from `Metric`. The name is the first argument when it is a quoted string literal,
 * else `undefined`. The unit and description are the string-literal `unit:` and `description:` properties of the
 * second argument, when present; the binding is the variable the call is assigned to.
 */
export function scanMetrics(pkg: string, file: string, text: string): ReadonlyArray<MetricSite> {
	const lex = lexer(text, metricWanted(text));
	const sites: Array<MetricSite> = [];
	for (const { index, member, args } of metricCalls(text, lex)) {
		if (!METRIC_KINDS.has(member)) continue;
		const first = args[0];
		if (first === undefined) continue;
		const name = quotedLiteral(text.slice(first.start, first.end).trim());
		const options = args[1] === undefined ? "" : text.slice(args[1].start, args[1].end);
		const unit = stringProperty("unit", options);
		const description = stringProperty("description", options);
		const binding = bindingBefore(text, index);
		sites.push({
			pkg,
			file,
			line: lex.lineOf(index),
			name,
			kind: member as MetricKind,
			...(unit !== undefined ? { unit } : {}),
			...(description !== undefined ? { description } : {}),
			...(binding !== undefined ? { binding } : {}),
		});
	}
	return sites;
}

/** The instrument a tag site applies to. */
export type MetricTarget =
	/** The constructor's own static attributes: the instrument name. */
	| { readonly kind: "name"; readonly name: string }
	/** `Metric.withAttributes(binding, ...)`: the variable holding the instrument. */
	| { readonly kind: "binding"; readonly binding: string }
	/**
	 * `Metric.withAttributes(object.member, ...)`: a member of a value, such as an instrument family parameter. A
	 * shared family's recording module writes its tag sites this way; {@link resolveFamilies} claims them.
	 */
	| { readonly kind: "member"; readonly object: string; readonly member: string }
	/** A member site claimed by a shared family: the tags every instrument handed to that family's `role` takes. */
	| { readonly kind: "role"; readonly type: string; readonly role: string }
	/** Anything else, with its source text: a data-last call, a non-literal name, an expression. */
	| { readonly kind: "unreadable"; readonly text: string };

/** One tag key a library sets on a metric instrument, with the values the scanner read for it. */
export interface MetricTagSite {
	readonly pkg: string;
	readonly file: string;
	readonly line: number;
	readonly target: MetricTarget;
	/** The tag key; `undefined` when it is not read statically. */
	readonly key: string | undefined;
	/** The key's source text, for the index when the key is not read. */
	readonly keyText: string;
	/** The closed values read for the key, in source order. */
	readonly values: ReadonlyArray<string>;
	/** The source text of each value expression the scanner could not reduce to literals. */
	readonly unreadable: ReadonlyArray<string>;
}

/** Literal values read for an expression or a type, and what could not be read. */
interface Values {
	readonly values: ReadonlyArray<string>;
	readonly unreadable: ReadonlyArray<string>;
}

const merge = (...all: ReadonlyArray<Values>): Values => {
	const values: Array<string> = [];
	const unreadable: Array<string> = [];
	for (const v of all) {
		for (const x of v.values) if (!values.includes(x)) values.push(x);
		for (const x of v.unreadable) if (!unreadable.includes(x)) unreadable.push(x);
	}
	return { values, unreadable };
};

/** Source text as one short line, for the index. */
const brief = (source: string): string => {
	const flat = source.replace(/\s+/g, " ").trim();
	return flat.length > 80 ? `${flat.slice(0, 77)}...` : flat;
};

const cannotRead = (source: string): Values => ({ values: [], unreadable: [brief(source)] });

/** A declaration the resolver found for an identifier. */
type Declaration =
	| { readonly kind: "var"; readonly at: number; readonly type?: Range; readonly init?: Range }
	| { readonly kind: "param"; readonly at: number; readonly type?: Range; readonly effect?: Range }
	| { readonly kind: "function"; readonly at: number; readonly params: number };

/**
 * Reads the closed values of a tag value expression from one file's own declarations.
 *
 * @remarks
 * Every rule reads code the file holds: nothing is imported or type-checked, so whatever a rule cannot reach (a type
 * from another module, an unannotated variable, a computed string) is answered as unreadable with its text.
 */
const resolver = (text: string, lex: Lexer) => {
	const { idents, closeOf, parentOf } = lex.structure();
	const MAX_DEPTH = 12;

	/** The index of the first `target` at depth zero in `range` that is not part of a longer operator, or -1. */
	const topLevel = (range: Range, match: (at: number) => boolean): number => {
		let depth = 0;
		let i = range.start;
		while (i < range.end) {
			const ch = text[i];
			if (ch === '"' || ch === "'") {
				i = lex.skipString(i);
				continue;
			}
			if (ch === "`") {
				i = lex.skipTemplate(i, []);
				continue;
			}
			if (ch === "(" || ch === "[" || ch === "{") depth++;
			else if (ch === ")" || ch === "]" || ch === "}") depth--;
			else if (ch === "<" && /[\w$.]/.test(text[i - 1] ?? "")) {
				const after = (() => {
					let d = 0;
					for (let j = i; j < range.end; j++) {
						if (text[j] === "<") d++;
						else if (text[j] === ">" && text[j - 1] !== "=") {
							d--;
							if (d === 0) return j + 1;
						}
					}
					return undefined;
				})();
				if (after !== undefined && depth === 0 && !match(i)) {
					i = after;
					continue;
				}
			}
			if (depth === 0 && match(i)) return i;
			i++;
		}
		return -1;
	};

	const trimmed = (range: Range): Range => {
		let { start, end } = range;
		while (start < end && isSpace(text[start])) start++;
		while (end > start && isSpace(text[end - 1])) end--;
		// Outer parentheses that wrap the whole range.
		while (text[start] === "(" && closeOf.get(start) === end - 1) {
			start++;
			end--;
			while (start < end && isSpace(text[start])) start++;
			while (end > start && isSpace(text[end - 1])) end--;
		}
		return { start, end };
	};

	/** The whole of `range` as a quoted string literal's cooked value, or `undefined`. */
	const literalIn = (range: Range): string | undefined => {
		const quote = text[range.start];
		if (quote !== '"' && quote !== "'") return undefined;
		return lex.skipString(range.start) === range.end && text[range.end - 1] === quote
			? cookEscapes(text.slice(range.start + 1, range.end - 1))
			: undefined;
	};

	/** Whether a parameter list opening at `open` belongs to a function (an arrow or a `function`). */
	const isParameterList = (open: number): boolean => {
		const close = closeOf.get(open);
		if (close === undefined) return false;
		const after = lex.skipTrivia(close + 1);
		if (text.startsWith("=>", after)) return true;
		if (text[after] === ":") return true;
		if (text[after] === "{") {
			const before = text.slice(Math.max(0, open - 80), open);
			return /\bfunction\s*\*?\s*[\w$]*\s*(<[^>]*>)?\s*$/.test(before);
		}
		return false;
	};

	/** The end of the body of the function whose parameter list opens at `open`. */
	const functionBodyEnd = (open: number): number => {
		const close = closeOf.get(open) ?? open;
		const scan = text.slice(close + 1, close + 400);
		const arrow = scan.indexOf("=>");
		const brace = scan.indexOf("{");
		let start: number;
		if (arrow !== -1 && (brace === -1 || arrow < brace || scan.slice(0, arrow).includes(":"))) {
			start = lex.skipTrivia(close + 1 + arrow + 2);
		} else if (brace !== -1) start = close + 1 + brace;
		else return close;
		if (text[start] === "{") return closeOf.get(start) ?? start;
		return lex.expressionEnd(start);
	};

	/** The type annotation that starts at the `:` at `colon`, up to a `=` (not `=>`) or the end of a parameter. */
	const annotation = (colon: number, stop: "assign" | "param"): Range => {
		const start = lex.skipTrivia(colon + 1);
		const end =
			stop === "param"
				? lex.expressionEnd(start)
				: (() => {
						const at = topLevel(
							{ start, end: text.length },
							(i) =>
								(text[i] === "=" && text[i + 1] !== ">" && text[i + 1] !== "=" && text[i - 1] !== "=") ||
								text[i] === ";",
						);
						return at === -1 ? text.length : at;
					})();
		return trimmed({ start, end });
	};

	/** The declaration of `name` in scope at `use`: the nearest one before it whose scope holds it. */
	const declarationOf = (name: string, use: number): Declaration | undefined => {
		let best: Declaration | undefined;
		for (const id of idents) {
			if (id.name !== name || id.start >= use || id.prev === ".") continue;
			const scopeEnd = id.open === -1 ? text.length : (closeOf.get(id.open) ?? text.length);
			let found: Declaration | undefined;
			const next = lex.skipTrivia(id.end);
			if (id.prevWord === "const" || id.prevWord === "let" || id.prevWord === "var") {
				if (use > scopeEnd) continue;
				let type: Range | undefined;
				let at = next;
				if (text[next] === ":") {
					type = annotation(next, "assign");
					at = lex.skipTrivia(type.end);
				}
				const init =
					text[at] === "=" && text[at + 1] !== "="
						? trimmed({ start: lex.skipTrivia(at + 1), end: lex.expressionEnd(lex.skipTrivia(at + 1)) })
						: undefined;
				found = {
					kind: "var",
					at: id.start,
					...(type !== undefined ? { type } : {}),
					...(init !== undefined ? { init } : {}),
				};
			} else if (id.prevWord === "function") {
				const open = lex.callOpen(id.end);
				if (open === undefined) continue;
				found = { kind: "function", at: id.start, params: open - 1 };
			} else if (
				id.open !== -1 &&
				text[id.open] === "(" &&
				(id.prev === "(" || id.prev === ",") &&
				[":", ",", ")", "=", "?"].includes(text[next] ?? "") &&
				isParameterList(id.open)
			) {
				if (use < id.end || use > functionBodyEnd(id.open)) continue;
				if (text[next] === ":") found = { kind: "param", at: id.start, type: annotation(next, "param") };
				else {
					// An unannotated callback parameter: the success type of the effect a data-first call passes first.
					const call = parentOf.get(id.open) ?? -1;
					const callee =
						call === -1 ? null : /\.\s*(flatMap|map|tap|andThen)\s*$/.exec(text.slice(Math.max(0, call - 40), call));
					const args = callee === null ? [] : lex.items(call + 1);
					const effect = args.length >= 2 && args[1]?.start === id.open ? args[0] : undefined;
					found = { kind: "param", at: id.start, ...(effect !== undefined ? { effect } : {}) };
				}
			}
			if (found !== undefined && (best === undefined || found.at > best.at)) best = found;
		}
		return best;
	};

	/** The text of the local `type name = ...` declaration, or `undefined`. */
	const typeAlias = (name: string): Range | undefined => {
		for (const id of idents) {
			if (id.name !== name || id.prevWord !== "type" || id.prev === ".") continue;
			let at = lex.skipTrivia(id.end);
			if (text[at] === "<") {
				const close = (() => {
					let d = 0;
					for (let j = at; j < text.length; j++) {
						if (text[j] === "<") d++;
						else if (text[j] === ">") {
							d--;
							if (d === 0) return j + 1;
						}
					}
					return text.length;
				})();
				at = lex.skipTrivia(close);
			}
			if (text[at] !== "=") continue;
			const start = lex.skipTrivia(at + 1);
			return trimmed({ start, end: lex.expressionEnd(start) });
		}
		return undefined;
	};

	/** The type argument list of `Option.Option<T>`, `Effect.Effect<A, ...>` and the like, when `range` is one. */
	const typeArguments = (range: Range, wrappers: ReadonlyArray<string>): Array<Range> | undefined => {
		const head = /^([\w$.]+)\s*</.exec(text.slice(range.start, range.end));
		if (head === null || !wrappers.includes(head[1] as string) || text[range.end - 1] !== ">") return undefined;
		const open = range.start + head[0].length;
		const out: Array<Range> = [];
		let depth = 0;
		let from = open;
		for (let i = open; i < range.end - 1; i++) {
			const ch = text[i];
			if (ch === "<" || ch === "(" || ch === "[" || ch === "{") depth++;
			else if ((ch === ">" && text[i - 1] !== "=") || ch === ")" || ch === "]" || ch === "}") depth--;
			else if (ch === "," && depth === 0) {
				out.push(trimmed({ start: from, end: i }));
				from = i + 1;
			}
		}
		out.push(trimmed({ start: from, end: range.end - 1 }));
		return out;
	};

	/** The closed values of a type: a union of string literals, through local aliases and `unwrap` wrappers. */
	const typeValues = (range: Range, depth: number, unwrap?: ReadonlyArray<string>): Values => {
		const whole = trimmed(range);
		if (depth > MAX_DEPTH) return cannotRead(text.slice(whole.start, whole.end));
		if (unwrap !== undefined) {
			const inner = typeArguments(whole, unwrap)?.[0];
			return inner === undefined ? cannotRead(text.slice(whole.start, whole.end)) : typeValues(inner, depth + 1);
		}
		const members: Array<Range> = [];
		let from = whole.start;
		for (;;) {
			const bar = topLevel(
				{ start: from, end: whole.end },
				(i) => text[i] === "|" && text[i + 1] !== "|" && text[i - 1] !== "|",
			);
			members.push(trimmed({ start: from, end: bar === -1 ? whole.end : bar }));
			if (bar === -1) break;
			from = bar + 1;
		}
		return merge(
			...members
				.filter((m) => m.end > m.start)
				.map((member): Values => {
					const value = literalIn(member);
					if (value !== undefined) return { values: [value], unreadable: [] };
					const source = text.slice(member.start, member.end);
					if (/^[A-Za-z_$][\w$]*$/.test(source)) {
						const alias = typeAlias(source);
						if (alias !== undefined) return typeValues(alias, depth + 1);
					}
					return cannotRead(source);
				}),
		);
	};

	/** The literal members of a `new Set([...])` a variable is initialised with. */
	const setValues = (name: string, use: number): Values | undefined => {
		const declaration = declarationOf(name, use);
		if (declaration?.kind !== "var" || declaration.init === undefined) return undefined;
		const init = text.slice(declaration.init.start, declaration.init.end);
		const head = /^new\s+Set\s*(?:<[^>]*>)?\s*\(\s*\[/.exec(init);
		if (head === null) return undefined;
		const open = declaration.init.start + head[0].length - 1;
		return merge(
			...lex.items(open + 1).map((item): Values => {
				const value = literalIn(trimmed(item));
				return value === undefined ? cannotRead(text.slice(item.start, item.end)) : { values: [value], unreadable: [] };
			}),
		);
	};

	/** The values a local function returns: its closed return type, else its returned expressions. */
	const returnValues = (declaration: Declaration, depth: number): Values | undefined => {
		let params: number;
		if (declaration.kind === "function") params = declaration.params;
		else if (declaration.kind === "var" && declaration.init !== undefined) {
			let at = declaration.init.start;
			if (text.startsWith("async", at)) at = lex.skipTrivia(at + 5);
			if (text[at] !== "(") return undefined;
			params = at;
		} else return undefined;
		const close = closeOf.get(params);
		if (close === undefined) return undefined;
		let at = lex.skipTrivia(close + 1);
		if (text[at] === ":") {
			const start = lex.skipTrivia(at + 1);
			const end = topLevel(
				{ start, end: text.length },
				(i) => text.startsWith("=>", i) || (declaration.kind === "function" && text[i] === "{"),
			);
			if (end === -1) return undefined;
			const declared = typeValues({ start, end }, depth + 1);
			if (declared.unreadable.length === 0 && declared.values.length > 0) return declared;
			at = end;
		}
		if (text.startsWith("=>", at)) at = lex.skipTrivia(at + 2);
		if (text[at] !== "{") return valuesOf({ start: at, end: lex.expressionEnd(at) }, depth + 1);
		const bodyClose = closeOf.get(at) ?? at;
		const returns = idents.filter((id) => id.name === "return" && id.open === at && id.end < bodyClose);
		if (returns.length === 0) return undefined;
		return merge(
			...returns.map((id) => {
				const start = lex.skipTrivia(id.end);
				return valuesOf({ start, end: lex.expressionEnd(start) }, depth + 1);
			}),
		);
	};

	/** The closed values of a value expression. */
	const valuesOf = (range: Range, depth = 0): Values => {
		const whole = trimmed(range);
		const source = text.slice(whole.start, whole.end);
		if (depth > MAX_DEPTH || whole.end <= whole.start) return cannotRead(source);
		const value = literalIn(whole);
		if (value !== undefined) return { values: [value], unreadable: [] };

		// `x satisfies T` and `x as T`: the expression when it reads, else the type.
		const cast = topLevel(whole, (i) => {
			const before = text[i - 1];
			return (
				(text.startsWith("satisfies", i) || text.startsWith("as", i)) &&
				isSpace(before) &&
				isSpace(text[i + (text.startsWith("satisfies", i) ? 9 : 2)])
			);
		});
		if (cast !== -1) {
			const left = valuesOf({ start: whole.start, end: cast }, depth + 1);
			if (left.unreadable.length === 0) return left;
			const typeStart = cast + (text.startsWith("satisfies", cast) ? 9 : 2);
			return typeValues({ start: typeStart, end: whole.end }, depth + 1);
		}

		// `c ? a : b`, and `S.has(x) ? x : b` over a literal Set.
		const question = topLevel(
			whole,
			(i) => text[i] === "?" && text[i + 1] !== "." && text[i + 1] !== "?" && text[i - 1] !== "?",
		);
		if (question !== -1) {
			let nested = 0;
			const colon = topLevel({ start: question + 1, end: whole.end }, (i) => {
				if (text[i] === "?" && text[i + 1] !== "." && text[i + 1] !== "?" && text[i - 1] !== "?") nested++;
				else if (text[i] === ":") {
					if (nested === 0) return true;
					nested--;
				}
				return false;
			});
			if (colon !== -1) {
				const condition = text.slice(whole.start, question).trim();
				const consequent = trimmed({ start: question + 1, end: colon });
				const alternate = { start: colon + 1, end: whole.end };
				const guard = /^([A-Za-z_$][\w$]*)\.has\(\s*([A-Za-z_$][\w$]*)\s*\)$/.exec(condition);
				if (guard !== null && text.slice(consequent.start, consequent.end) === guard[2]) {
					const members = setValues(guard[1] as string, whole.start);
					if (members !== undefined) return merge(members, valuesOf(alternate, depth + 1));
				}
				return merge(valuesOf(consequent, depth + 1), valuesOf(alternate, depth + 1));
			}
		}

		const reference = /^([A-Za-z_$][\w$]*)(\.value)?$/.exec(source);
		if (reference !== null) {
			const declaration = declarationOf(reference[1] as string, whole.start);
			const unwrapOption = reference[2] === undefined ? undefined : ["Option.Option", "Option"];
			if (declaration?.kind === "var") {
				if (declaration.type !== undefined) return typeValues(declaration.type, depth + 1, unwrapOption);
				if (declaration.init !== undefined && unwrapOption === undefined) return valuesOf(declaration.init, depth + 1);
			} else if (declaration?.kind === "param") {
				if (declaration.type !== undefined) return typeValues(declaration.type, depth + 1, unwrapOption);
				if (declaration.effect !== undefined) {
					const effect = text.slice(declaration.effect.start, declaration.effect.end).trim();
					const holder = /^[A-Za-z_$][\w$]*$/.test(effect)
						? declarationOf(effect, declaration.effect.start)
						: undefined;
					if (holder?.kind === "var" && holder.type !== undefined) {
						const success = typeArguments(holder.type, ["Effect.Effect", "Effect"])?.[0];
						if (success !== undefined) return typeValues(success, depth + 1, unwrapOption);
					}
				}
			}
			return cannotRead(source);
		}

		const call = /^([A-Za-z_$][\w$]*)\s*\(/.exec(source);
		if (call !== null && closeOf.get(whole.start + call[0].length - 1) === whole.end - 1) {
			const declaration = declarationOf(call[1] as string, whole.start);
			const returned = declaration === undefined ? undefined : returnValues(declaration, depth + 1);
			if (returned !== undefined) return returned;
		}
		return cannotRead(source);
	};

	/** The key a computed or literal key expression names: a string literal, or a member of a local `as const` object. */
	const keyOf = (range: Range): string | undefined => {
		const whole = trimmed(range);
		const value = literalIn(whole);
		if (value !== undefined) return value;
		const member = /^([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)$/.exec(text.slice(whole.start, whole.end));
		if (member === null) return undefined;
		const declaration = declarationOf(member[1] as string, whole.start);
		if (declaration?.kind !== "var" || declaration.init === undefined || text[declaration.init.start] !== "{")
			return undefined;
		for (const item of lex.items(declaration.init.start + 1)) {
			const entry = text.slice(item.start, item.end);
			const pair = /^(?:([A-Za-z_$][\w$]*)|(["'])([^"'\\]*)\2)\s*:\s*/.exec(entry);
			if (pair === null || (pair[1] ?? pair[3]) !== member[2]) continue;
			return literalIn(trimmed({ start: item.start + pair[0].length, end: item.end }));
		}
		return undefined;
	};

	/** One entry of an object literal: its key and the range of its value. */
	const entryOf = (item: Range): { key: string | undefined; keyText: string; value: Range } | undefined => {
		const entry = text.slice(item.start, item.end);
		if (entry.startsWith("...")) return { key: undefined, keyText: brief(entry), value: item };
		if (text[item.start] === "[") {
			const close = closeOf.get(item.start);
			if (close === undefined) return undefined;
			const colon = lex.skipTrivia(close + 1);
			return {
				key: keyOf({ start: item.start + 1, end: close }),
				keyText: brief(text.slice(item.start, close + 1)),
				value: { start: colon + 1, end: item.end },
			};
		}
		if (text[item.start] === '"' || text[item.start] === "'") {
			const end = lex.skipString(item.start);
			const colon = lex.skipTrivia(end);
			return {
				key: literalIn({ start: item.start, end }),
				keyText: text.slice(item.start, end),
				value: { start: colon + 1, end: item.end },
			};
		}
		const name = /^([A-Za-z_$][\w$]*)\s*(:)?/.exec(entry);
		if (name === null) return { key: undefined, keyText: brief(entry), value: item };
		const keyEnd = item.start + (name[1] as string).length;
		return {
			key: name[1] as string,
			keyText: name[1] as string,
			value:
				name[2] === undefined
					? { start: item.start, end: keyEnd }
					: { start: item.start + name[0].length, end: item.end },
		};
	};

	return { valuesOf, keyOf, entryOf, declarationOf };
};

/**
 * Every tag key a text sets on a metric instrument, with the values read for it.
 *
 * @remarks
 * A site is `Metric.withAttributes(instrument, { ... })` (or the data-last `Metric.withAttributes({ ... })`, whose
 * instrument is unreadable), one per key, and each static attribute of a constructor other than `unit`. An attributes
 * argument that is not an object literal is one site with an unreadable key. Values are read by the rules in the
 * module summary; what they cannot read is kept as source text.
 */
export function scanMetricTags(pkg: string, file: string, text: string): ReadonlyArray<MetricTagSite> {
	const lex = lexer(text, metricWanted(text));
	const calls = metricCalls(text, lex);
	if (calls.length === 0) return [];
	const resolve = resolver(text, lex);
	const sites: Array<MetricTagSite> = [];
	const record = (target: MetricTarget, attributes: Range, skipUnit: boolean): void => {
		if (text[attributes.start] !== "{") {
			const source = brief(text.slice(attributes.start, attributes.end));
			sites.push({
				pkg,
				file,
				line: lex.lineOf(attributes.start),
				target,
				key: undefined,
				keyText: source,
				values: [],
				unreadable: [],
			});
			return;
		}
		for (const item of lex.items(attributes.start + 1)) {
			const entry = resolve.entryOf(item);
			if (entry === undefined) continue;
			if (skipUnit && entry.key === "unit") continue;
			const values = entry.key === undefined ? { values: [], unreadable: [] } : resolve.valuesOf(entry.value);
			sites.push({
				pkg,
				file,
				line: lex.lineOf(item.start),
				target,
				key: entry.key,
				keyText: entry.keyText,
				values: values.values,
				unreadable: values.unreadable,
			});
		}
	};
	for (const { member, args } of calls) {
		if (member === "withAttributes") {
			const [a0, a1] = args;
			if (a0 === undefined) continue;
			if (a1 === undefined) {
				record({ kind: "unreadable", text: "(data-last withAttributes)" }, a0, false);
				continue;
			}
			const instrument = text.slice(a0.start, a0.end).trim();
			const member = /^([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)$/.exec(instrument);
			record(
				/^[A-Za-z_$][\w$]*$/.test(instrument)
					? { kind: "binding", binding: instrument }
					: member !== null
						? { kind: "member", object: member[1] as string, member: member[2] as string }
						: { kind: "unreadable", text: brief(instrument) },
				a1,
				false,
			);
			continue;
		}
		const [a0, a1] = args;
		if (a0 === undefined || a1 === undefined || text[a1.start] !== "{") continue;
		for (const item of lex.items(a1.start + 1)) {
			const property = /^(?:attributes|"attributes"|'attributes')\s*:\s*/.exec(text.slice(item.start, item.end));
			if (property === null) continue;
			const name = quotedLiteral(text.slice(a0.start, a0.end).trim());
			record(
				name === undefined ? { kind: "unreadable", text: brief(text.slice(a0.start, a0.end)) } : { kind: "name", name },
				{ start: item.start + property[0].length, end: item.end },
				true,
			);
		}
	}
	return sites;
}

/**
 * One shared instrument family a package hands its own instruments to: an object literal of instrument bindings,
 * declared `const <name> = { <role>: <instrument>, ... } satisfies <Type>` or `const <name>: <Type> = { ... }`.
 */
export interface MetricFamily {
	readonly pkg: string;
	readonly file: string;
	readonly line: number;
	/** The interface the object satisfies, as written: `HttpMetrics.Instruments`. */
	readonly type: string;
	/**
	 * The key of the kit module's interface the type names, `<path>#<name>`. Absent when the type is not written through
	 * a namespace import of a module subpath, so it names no interface the scanner can find.
	 */
	readonly lookup?: string;
	/** Each role of the family and the instrument binding the package hands it. */
	readonly members: ReadonlyArray<{ readonly role: string; readonly binding: string }>;
}

const FAMILY_SATISFIES =
	/(?:^|\n)\s*(?:export\s+)?const\s+[A-Za-z_$][\w$]*\s*=\s*\{([^{}]*)\}\s*satisfies\s+([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?)\s*;/g;
const FAMILY_ANNOTATED =
	/(?:^|\n)\s*(?:export\s+)?const\s+[A-Za-z_$][\w$]*\s*:\s*([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?)\s*=\s*\{([^{}]*)\}\s*;/g;
/** A namespace of a kit module subpath, type-only or not: its local name, package and module. */
const KIT_MODULE_NAMESPACE =
	/\bimport\s+(?:type\s+)?\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s*["']@effected\/([\w-]+)\/([A-Z]\w*)["']/g;

/**
 * Every shared instrument family a package's `src/internal/metrics.ts` declares.
 *
 * @remarks
 * Only that file is read: the instruments live there, so their family does too. A member is `role: binding` or the
 * shorthand `binding`. Comments are blanked first, so a commented-out family is not read.
 */
export function scanMetricFamilies(pkg: string, file: string, text: string): ReadonlyArray<MetricFamily> {
	if (file !== `packages/${pkg}/src/internal/metrics.ts`) return [];
	const code = blankComments(text);
	const lineOf = (index: number): number => code.slice(0, index).split("\n").length;
	const membersOf = (body: string) =>
		body
			.split(",")
			.map((entry) => entry.trim())
			.filter((entry) => entry !== "")
			.map((entry) => {
				const [role, binding] = entry.split(":").map((part) => part.trim());
				return { role: role ?? "", binding: binding ?? role ?? "" };
			});
	const modules = new Map(
		[...code.matchAll(KIT_MODULE_NAMESPACE)].map((match) => [
			match[1] as string,
			`packages/${match[2]}/src/${match[3]}.ts`,
		]),
	);
	const typed = (type: string): { readonly type: string; readonly lookup?: string } => {
		const [namespace, name] = type.split(".");
		const module = name === undefined ? undefined : modules.get(namespace as string);
		return module === undefined ? { type } : { type, lookup: `${module}#${name}` };
	};
	const out: Array<MetricFamily> = [];
	for (const match of code.matchAll(FAMILY_SATISFIES))
		out.push({
			pkg,
			file,
			line: lineOf(match.index + match[0].search(/\S/)),
			...typed(match[2] as string),
			members: membersOf(match[1] as string),
		});
	for (const match of code.matchAll(FAMILY_ANNOTATED))
		out.push({
			pkg,
			file,
			line: lineOf(match.index + match[0].search(/\S/)),
			...typed(match[1] as string),
			members: membersOf(match[2] as string),
		});
	return out.sort((a, b) => a.line - b.line);
}

/** The interfaces a text exports, by name: the candidates for a family's type once keyed by their file. */
export function scanExportedInterfaces(text: string): ReadonlyArray<string> {
	return [...blankComments(text).matchAll(/\bexport\s+interface\s+([A-Za-z_$][\w$]*)/g)].map(
		(match) => match[1] as string,
	);
}

/**
 * The family members a file updates with no tag: each `<role>` of a `Metric.update(<name>.<role>, ...)`, comments
 * skipped, keyed `<path>#<role>` for {@link resolveFamilies}.
 */
export function scanUntaggedUpdates(path: string, text: string): ReadonlyArray<string> {
	const roles = new Set<string>();
	for (const match of blankComments(text).matchAll(/\bMetric\s*\.\s*update\s*\(\s*[\w$]+\s*\.\s*([\w$]+)\s*,/g))
		roles.add(`${path}#${match[1]}`);
	return [...roles];
}

/**
 * Attributes a shared family's tag sites to the instruments each package hands it.
 *
 * @remarks
 * A family's type is found as the interface the kit module it names exports (`SpawnMetrics.Instruments`), `interfaces`
 * being keyed `<path>#<name>`; that module's file is the family's recording module. Its member tag sites (`Metric.withAttributes(instruments.requests, ...)`) are its roles: each is
 * copied onto every instrument a family declaration hands that role, in the declaring package, and the original is
 * re-targeted as a `role` site so the recording module's own index names it as shared rather than unread. A family
 * whose type names no module or no exported interface, a member whose role has no tag site, and a member whose binding is no instrument of the
 * declaring file are problems. A member the recording module updates with no tag (`untagged`, as
 * {@link scanUntaggedUpdates} keys them) has no tag site to copy and is no problem: a duration histogram is one.
 */
export function resolveFamilies(
	metrics: ReadonlyArray<MetricSite>,
	tags: ReadonlyArray<MetricTagSite>,
	families: ReadonlyArray<MetricFamily>,
	interfaces: ReadonlyMap<string, string>,
	untagged: ReadonlySet<string> = new Set(),
): { readonly tags: ReadonlyArray<MetricTagSite>; readonly problems: ReadonlyArray<string> } {
	const problems: Array<string> = [];
	const derived: Array<MetricTagSite> = [];
	const claimed = new Map<MetricTagSite, { type: string; role: string }>();
	for (const family of families) {
		const where = `${family.file}:${family.line}`;
		if (family.lookup === undefined) {
			problems.push(
				`${where}: instrument family type ${family.type} is not written through a namespace import of its kit module's subpath`,
			);
			continue;
		}
		const home = interfaces.get(family.lookup);
		if (home === undefined) {
			problems.push(`${where}: instrument family type ${family.type} is exported by no packages/*/src file`);
			continue;
		}
		for (const { role, binding } of family.members) {
			if (!metrics.some((m) => m.file === family.file && m.binding === binding))
				problems.push(`${where}: family member ${role}: ${binding} is not an instrument declared in ${family.file}`);
			const roleSites = tags.filter((t) => t.file === home && t.target.kind === "member" && t.target.member === role);
			if (roleSites.length === 0) {
				if (untagged.has(`${home}#${role}`)) continue;
				problems.push(
					`${where}: family member ${role} has no Metric.withAttributes(<instruments>.${role}, ...) site in ${home}`,
				);
				continue;
			}
			for (const site of roleSites) {
				claimed.set(site, { type: family.type, role });
				derived.push({
					...site,
					pkg: family.pkg,
					file: family.file,
					line: family.line,
					target: { kind: "binding", binding },
				});
			}
		}
	}
	const resolved = tags.map((site) => {
		const role = claimed.get(site);
		return role === undefined ? site : { ...site, target: { kind: "role", ...role } as const };
	});
	return { tags: [...resolved, ...derived], problems };
}

/** How one attribute or log-annotation key is written at a call site. */
export type AttributeKey =
	/** `Attr.member`, bare or computed in an object. */
	| { readonly kind: "member"; readonly member: string }
	/** A string literal. */
	| { readonly kind: "literal"; readonly value: string }
	/** A bare name: a shorthand property or an unquoted key, which names no registry member. */
	| { readonly kind: "identifier"; readonly name: string }
	/** A spread, a variable or a call passed as the whole object, or a computed key that is not an `Attr` member. */
	| { readonly kind: "unreadable" };

/** One attribute or log-annotation key a library writes. */
export interface AttributeSite {
	readonly pkg: string;
	readonly file: string;
	/** The line of the key, or of the argument when the keys are unreadable. */
	readonly line: number;
	/** The `Effect` member that carries the key, or `attributes` for the options object of a span call. */
	readonly call: string;
	readonly key: AttributeKey;
	/**
	 * The reason of a `// span-index-allow: <reason>` comment on the line directly above the site, trimmed; empty when
	 * the comment gives none. Absent when the site carries no such comment.
	 */
	readonly exempt?: string;
}

/** A line comment that exempts the attribute site on the next line from the attribute rules. */
const EXEMPT_COMMENT = /^\s*\/\/\s*span-index-allow:(.*)$/;

const SPAN_OPTION_CALLS = new Set(["fn", "withSpan", "withSpanScoped", "makeSpan", "useSpan"]);

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/** Whether an argument is written as a key: a quoted string literal or an `Attr` member. */
const keyLike = (head: string): boolean => /^["'`]/.test(head) || /^Attr\.[A-Za-z_$][\w$]*$/.test(head);

/**
 * Every attribute and log-annotation key a text writes.
 *
 * @remarks
 * Reads `Effect.annotateCurrentSpan` and `Effect.annotateLogsScoped` in the key and value form and the record form, and
 * `Effect.annotateSpans` and `Effect.annotateLogs` in those and their data-first forms, by arity: one argument is a
 * record or a key, three are `(self, key, value)`, and two are `(key, value)` when the first is written as a key and
 * `(self, record)` when the second is an object literal. Any other two-argument call is unreadable. It also reads the
 * `attributes: { ... }` object in the options of a span call. One site per key. A whole argument the scanner cannot
 * read as an object literal or a key, a spread and a computed key that is not an `Attr` member come back as
 * `unreadable`.
 */
export function scanAttributes(pkg: string, file: string, text: string): ReadonlyArray<AttributeSite> {
	const lex = effectLexer(text);

	const sites: Array<AttributeSite> = [];
	const classify = (call: string, start: number, end: number): void => {
		const key = readKey(text.slice(start, end).trim());
		sites.push({ pkg, file, line: lex.lineOf(start), call, key });
	};
	/** One site per entry of the object literal whose `{` is at `open`. */
	const objectKeys = (call: string, open: number): void => {
		for (const item of lex.items(open + 1)) {
			const entry = text.slice(item.start, item.end).trim();
			sites.push({ pkg, file, line: lex.lineOf(item.start), call, key: readEntryKey(entry) });
		}
	};
	/** A key argument, or an object of keys, starting at `start`. */
	const keyOrRecord = (call: string, start: number, end: number): void => {
		if (text[start] === "{") objectKeys(call, start);
		else classify(call, start, end);
	};
	const unreadable = (call: string, at: number): void => {
		sites.push({ pkg, file, line: lex.lineOf(at), call, key: { kind: "unreadable" } });
	};

	for (const { call, args } of effectCalls(text, lex)) {
		const first = args[0];
		if (first === undefined) continue;
		const head = text.slice(first.start, first.end).trim();
		if (call === "annotateCurrentSpan" || call === "annotateLogsScoped") {
			keyOrRecord(call, first.start, first.end);
		} else if (ANNOTATE_CALLS.has(call)) {
			const second = args[1];
			if (second === undefined) keyOrRecord(call, first.start, first.end);
			else if (args.length >= 3) keyOrRecord(call, second.start, second.end);
			else if (keyLike(head) || head.startsWith("{")) keyOrRecord(call, first.start, first.end);
			else if (text[second.start] === "{") objectKeys(call, second.start);
			else unreadable(call, first.start);
		} else if (SPAN_OPTION_CALLS.has(call)) {
			if (call === "fn" && /^(\(|\{|<|function\b|async\b)/.test(head)) continue;
			const { options } = spanArguments(text, call, args);
			if (options === undefined) continue;
			if (text[options.start] !== "{") {
				unreadable("attributes", options.start);
				continue;
			}
			for (const item of lex.items(options.start + 1)) {
				const entry = text.slice(item.start, item.end);
				if (entry.startsWith("...")) {
					unreadable("attributes", item.start);
					continue;
				}
				const property = /^(?:attributes|"attributes"|'attributes')\s*(:\s*)?/.exec(entry);
				if (property === null) continue;
				if (property[1] === undefined && /^[A-Za-z0-9_$]/.test(entry.slice(property[0].length))) continue;
				const valueStart = item.start + property[0].length;
				if (property[1] !== undefined && text[valueStart] === "{") objectKeys("attributes", valueStart);
				else unreadable("attributes", valueStart);
			}
		}
	}
	const lines = text.split("\n");
	return sites.map((site) => {
		const above = site.line >= 2 ? EXEMPT_COMMENT.exec(lines[site.line - 2] ?? "") : null;
		return above === null ? site : { ...site, exempt: (above[1] as string).trim() };
	});
}

/**
 * The places a file binds its own `Attr`, shadowing the package's registry, one line each.
 *
 * @remarks
 * A `const`, `let`, `var`, `function`, `class` or `enum` named `Attr`, a namespace or default import named `Attr`, and
 * a named import bound to `Attr` that is not the `Attr` export of a `telemetry` module. The package's own
 * `src/internal/telemetry.ts` declares the registry and is never reported. A type-only declaration does not shadow the
 * value and is not reported.
 */
export function scanAttrShadows(pkg: string, file: string, text: string): ReadonlyArray<string> {
	if (file === `packages/${pkg}/src/internal/telemetry.ts`) return [];
	const code = blankComments(text);
	const lex = lexer(text);
	const out: Array<string> = [];
	const report = (index: number, how: string): void => {
		out.push(
			`${file}:${lex.lineOf(index)}: ${how} shadows the @effected/${pkg} Attr registry: import Attr from src/internal/telemetry.ts and give the local another name`,
		);
	};
	const { idents } = lex.structure();
	for (const id of idents) {
		if (id.name !== "Attr" || id.prev === ".") continue;
		if (["const", "let", "var", "function", "class", "enum"].includes(id.prevWord))
			report(id.start, `a local ${id.prevWord} Attr`);
	}
	for (const spec of importedNames(code))
		if (spec.local === "Attr" && (spec.imported !== "Attr" || !/(?:^|\/)telemetry(?:\.[cm]?[jt]s)?$/.test(spec.source)))
			report(spec.index, `an Attr imported from "${spec.source}"`);
	for (const match of code.matchAll(/\bimport\s+(?:\*\s+as\s+)?Attr\b\s*(?:,[^;]*)?from\s*["']([^"']+)["']/g))
		report(match.index, `an Attr imported from "${match[1]}"`);
	return out;
}

/** The quoted string literal that `expression` is as a whole, cooked, or `undefined`; a template literal never is. */
const quotedLiteral = (expression: string): string | undefined => {
	const quote = expression[0];
	if (quote !== '"' && quote !== "'") return undefined;
	if (expression.length < 2 || expression[expression.length - 1] !== quote) return undefined;
	const body = expression.slice(1, -1);
	if (/[\n\r]/.test(body)) return undefined;
	// The body may not hold an unescaped closing quote: then the expression is more than one literal.
	if (new RegExp(`(?:^|[^\\\\])(?:\\\\\\\\)*${quote}`).test(body)) return undefined;
	return cookEscapes(body);
};

/** A whole expression read as a key: an `Attr` member or a quoted string literal, else unreadable. */
const readKey = (expression: string): AttributeKey => {
	const member = /^Attr\.([A-Za-z_$][A-Za-z0-9_$]*)$/.exec(expression);
	if (member !== null) return { kind: "member", member: member[1] as string };
	const value = quotedLiteral(expression);
	return value === undefined ? { kind: "unreadable" } : { kind: "literal", value };
};

/** The key of one object-literal entry. */
const readEntryKey = (entry: string): AttributeKey => {
	if (entry.startsWith("...")) return { kind: "unreadable" };
	if (entry.startsWith("[")) {
		const close = entry.indexOf("]");
		return close === -1 ? { kind: "unreadable" } : readKey(entry.slice(1, close).trim());
	}
	if (entry[0] === '"' || entry[0] === "'") {
		const colon = /^(["'])([^"'\\]*)\1\s*:/.exec(entry);
		return colon === null ? { kind: "unreadable" } : { kind: "literal", value: colon[2] as string };
	}
	const name = /^([A-Za-z_$][A-Za-z0-9_$]*)\s*(?::|$)/.exec(entry);
	return name !== null && IDENTIFIER.test(name[1] as string)
		? { kind: "identifier", name: name[1] as string }
		: { kind: "unreadable" };
};

/** One entry of a package's `Attr` registry. */
export interface RegistryEntry {
	readonly member: string;
	/** The key string, or `undefined` when the entry is not a `member: "string"` pair. */
	readonly value: string | undefined;
	readonly line: number;
}

/** The `Attr` registry a package declares in `src/internal/telemetry.ts`. */
export interface Registry {
	readonly pkg: string;
	readonly file: string;
	readonly entries: ReadonlyArray<RegistryEntry>;
}

/** What follows `Attr` in a registry declaration, up to and including the opening brace. */
const REGISTRY_OPEN = /\s*(?::[^=]+)?=\s*\{/y;

const COMMENTS = /\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;

/**
 * The registry an `src/internal/telemetry.ts` text exports as `Attr`, or `undefined` when it exports none.
 *
 * @remarks
 * The declaration is searched in real code: the lexer skips comments and strings, so an example in a TSDoc block is
 * not the registry. An entry that is not `member: "key"` followed only by trivia has an `undefined` value; a template
 * literal value is not a `"key"`.
 */
export function readRegistry(pkg: string, file: string, text: string): Registry | undefined {
	const lex = lexer(text, (word) => word === "Attr");
	const found: Array<{ index: number; word: string }> = [];
	lex.walk(0, "top", found);
	for (const { index } of found) {
		if (!/export\s+const\s+$/.test(text.slice(Math.max(0, index - 40), index))) continue;
		REGISTRY_OPEN.lastIndex = index + "Attr".length;
		const open = REGISTRY_OPEN.exec(text);
		if (open === null) continue;
		const entries = lex.items(REGISTRY_OPEN.lastIndex).map((item): RegistryEntry => {
			const entry = text.slice(item.start, item.end).trim();
			const pair = /^(?:([A-Za-z_$][A-Za-z0-9_$]*)|(["'])([^"'\\]*)\2)\s*:\s*(["'])([^"'\\]*)\4/.exec(entry);
			const line = lex.lineOf(item.start);
			if (pair === null || entry.slice(pair[0].length).replace(COMMENTS, "").trim() !== "")
				return { member: entry.split(/[:\s]/)[0] ?? "", value: undefined, line };
			return { member: (pair[1] ?? pair[3]) as string, value: pair[5] as string, line };
		});
		return { pkg, file, entries };
	}
	return undefined;
}

/** The registry a `src/internal/telemetry.ts` yields, or the problem when it yields none. */
export function classifyTelemetryFile(
	pkg: string,
	file: string,
	text: string,
): { readonly registry?: Registry; readonly problem?: string } {
	const registry = readRegistry(pkg, file, text);
	return registry === undefined
		? {
				problem: `${file}: exports no readable Attr registry: declare it as export const Attr = { member: "key", ... } as const`,
			}
		: { registry };
}

/**
 * The OpenTelemetry semantic-convention keys a call site may write as a literal.
 *
 * @remarks
 * Any other literal key is a violation: a kit key lives in the package's `Attr` registry. Add a key here only when it is
 * the standard name for that fact. A key whose value is a filesystem location (`file.path`, `file.directory`,
 * `process.executable.path`, `process.working_directory`) never belongs here: the kit records none.
 */
export const SEMCONV: ReadonlySet<string> = new Set([
	"http.request.method",
	"http.response.status_code",
	"server.address",
	"url.template",
	"file.size",
	"error.type",
	"process.exit.code",
]);

/** The telemetry segment of a package: its directory name with every hyphen replaced by an underscore. */
export function telemetrySegment(pkg: string): string {
	return pkg.replaceAll("-", "_");
}

/** The characters a span name may hold. */
const NAME_CHARS = /^[A-Za-z0-9_.]*$/;

/**
 * The naming-rule and attribute-rule violations, one line each.
 *
 * @remarks
 * A span name must be a quoted string literal, start `effected.<segment>.` where the segment is
 * {@link telemetrySegment} of the package directory, hold only `[A-Za-z0-9_.]` and be used at one site in the kit. A
 * span level must be a literal `Info`, `Debug` or `Trace` in an options object literal. A span must be sealed or
 * veiled, or carry a reasoned `span-seal-allow` comment where the scanner cannot follow it.
 *
 * With `attributes` and `registries`: a package with at least one attribute site and no registry is reported once, and each registry
 * value must match `^effected\.<segment>\.[a-z0-9_.]+$`, and each key at a call site must be a member of the registry
 * (`Attr.member`) or a literal in {@link SEMCONV}. A kit key written as a string literal, a literal outside the
 * allowlist, a bare name, an `Attr` member the registry lacks and keys the scanner cannot read are each reported.
 *
 * With `metrics`: an instrument name must be a quoted string literal, start `effected.<segment>.`, match
 * {@link METRIC_NAME}, be used once in the kit, and be declared in `packages/<pkg>/src/internal/metrics.ts`.
 */
export function violations(
	sites: ReadonlyArray<SpanSite>,
	attributes: ReadonlyArray<AttributeSite> = [],
	registries: ReadonlyMap<string, Registry> = new Map(),
	metrics: ReadonlyArray<MetricSite> = [],
): ReadonlyArray<string> {
	const out: Array<string> = [];
	const byName = new Map<string, Array<SpanSite>>();
	for (const site of sites) {
		const where = `${site.file}:${site.line}`;
		if (site.level === undefined)
			out.push(
				`${where}: non-literal level: write the span options as an object literal with level: "Debug" or "Trace"`,
			);
		out.push(...sealViolations(site));
		if (site.name === undefined) {
			out.push(
				`${where}: non-literal name: a span name must be a quoted string literal, not a template or an expression`,
			);
			continue;
		}
		const prefix = `effected.${telemetrySegment(site.pkg)}.`;
		if (!site.name.startsWith(prefix)) {
			out.push(`${where}: "${site.name}" must start with "${prefix}"`);
		}
		if (!NAME_CHARS.test(site.name)) {
			out.push(`${where}: "${site.name}" has a character outside [A-Za-z0-9_.]`);
		}
		const same = byName.get(site.name);
		if (same === undefined) byName.set(site.name, [site]);
		else same.push(site);
	}
	for (const [name, same] of byName) {
		if (same.length < 2) continue;
		const first = same[0] as SpanSite;
		out.push(
			`${first.file}:${first.line}: duplicate name "${name}" at ${same.map((s) => `${s.file}:${s.line}`).join(", ")}`,
		);
	}

	for (const registry of registries.values()) {
		const pattern = new RegExp(`^effected\\.${telemetrySegment(registry.pkg)}\\.[a-z0-9_.]+$`);
		const owners = new Map<string, string>();
		for (const entry of registry.entries) {
			const where = `${registry.file}:${entry.line}`;
			if (entry.value !== undefined) {
				const first = owners.get(entry.value);
				if (first === undefined) owners.set(entry.value, entry.member);
				else out.push(`${where}: registry value "${entry.value}" is already used by Attr.${first}`);
			}
			if (entry.value === undefined) out.push(`${where}: registry entry "${entry.member}" is not a member: "key" pair`);
			else if (!pattern.test(entry.value))
				out.push(`${where}: registry value "${entry.value}" must match ${pattern.source}`);
		}
	}
	const unregistered = new Set<string>();
	for (const site of attributes) {
		// A semantic-convention key names no kit key, so a package whose only keys are those needs no registry.
		const semconv = site.key.kind === "literal" && SEMCONV.has(site.key.value);
		if (!registries.has(site.pkg) && site.exempt === undefined && !semconv) {
			if (!unregistered.has(site.pkg)) {
				unregistered.add(site.pkg);
				out.push(
					`${site.file}:${site.line}: @effected/${site.pkg} has attribute sites but no src/internal/telemetry.ts registry: add an Attr registry`,
				);
			}
			continue;
		}
		const where = `${site.file}:${site.line}`;
		const key = site.key;
		if (site.exempt !== undefined) {
			if (site.exempt === "") out.push(`${where}: span-index-allow needs a reason after the colon`);
			continue;
		}
		if (key.kind === "unreadable") {
			out.push(
				`${where}: unreadable attribute keys in ${site.call}: write quoted literal keys or computed Attr members, not a template, a spread, a variable or a call`,
			);
		} else if (key.kind === "member") {
			const registry = registries.get(site.pkg);
			if (registry?.entries.some((e) => e.member === key.member) !== true)
				out.push(`${where}: Attr.${key.member} is not in the registry of @effected/${site.pkg}`);
		} else {
			const text = key.kind === "literal" ? key.value : key.name;
			if (key.kind === "literal" && SEMCONV.has(text)) continue;
			if (key.kind === "literal" && text.startsWith("effected."))
				out.push(`${where}: kit key "${text}" written as a string literal: reference it through Attr`);
			else
				out.push(
					`${where}: attribute key "${text}" is neither an Attr member nor a semantic-convention key (SEMCONV): add it to the registry`,
				);
		}
	}
	out.push(...metricViolations(metrics));
	return out;
}

/** The seal-rule violation of one span site, if any: a site neither sealed, veiled nor exempt. */
const sealViolations = (site: SpanSite): ReadonlyArray<string> => {
	const where = `${site.file}:${site.line}: span ${site.name === undefined ? "(non-literal name)" : `"${site.name}"`}`;
	if (site.protection === "bare")
		return [
			`${where} is neither sealed nor veiled: pass SpanSeal.seal from @effected/telemetry/SpanSeal last to Effect.fn("name")(body, SpanSeal.seal), or pipe it directly before Effect.withSpan; where a failure can hold a secret or a child's output, apply SpanVeil.veil(...) there instead`,
		];
	if (site.protection !== "unread") return [];
	if (site.sealExempt === undefined)
		return [
			`${where} is applied where the scanner cannot see whether it is sealed: seal it there and name that place in a span-seal-allow comment on the line above, or write it as Effect.fn("name")(body, SpanSeal.seal)`,
		];
	return site.sealExempt === "" ? [`${where}: span-seal-allow needs a reason after the colon`] : [];
};

/** The shape of a metric name: `effected`, then two or more lowercase snake_case segments. */
export const METRIC_NAME = /^effected\.[a-z0-9_]+(\.[a-z0-9_]+)+$/;

/** The naming-rule violations of the metric instruments, one line each. */
const metricViolations = (metrics: ReadonlyArray<MetricSite>): ReadonlyArray<string> => {
	const out: Array<string> = [];
	const byName = new Map<string, Array<MetricSite>>();
	for (const site of metrics) {
		const where = `${site.file}:${site.line}`;
		const home = `packages/${site.pkg}/src/internal/metrics.ts`;
		if (site.file !== home)
			out.push(`${where}: Metric.${site.kind} declared outside ${home}: declare every instrument there`);
		if (site.name === undefined) {
			out.push(
				`${where}: non-literal metric name: an instrument name must be a quoted string literal, not a template or an expression`,
			);
			continue;
		}
		const prefix = `effected.${telemetrySegment(site.pkg)}.`;
		if (!site.name.startsWith(prefix)) out.push(`${where}: metric "${site.name}" must start with "${prefix}"`);
		if (!METRIC_NAME.test(site.name)) out.push(`${where}: metric "${site.name}" must match ${METRIC_NAME.source}`);
		const same = byName.get(site.name);
		if (same === undefined) byName.set(site.name, [site]);
		else same.push(site);
	}
	for (const [name, same] of byName) {
		if (same.length < 2) continue;
		const first = same[0] as MetricSite;
		out.push(
			`${first.file}:${first.line}: duplicate metric name "${name}" at ${same.map((s) => `${s.file}:${s.line}`).join(", ")}`,
		);
	}
	return out;
};

/** A table cell holding free text: pipes escaped and line breaks flattened, so neither can break the table. */
const cell = (text: string): string => text.replaceAll("|", "\\|").replace(/\r\n|[\r\n\u2028\u2029]/g, " ");

/** The metrics section of an index file: a table of the instruments sorted by name, or nothing without one. */
const metricTable = (metrics: ReadonlyArray<MetricSite>): ReadonlyArray<string> => {
	if (metrics.length === 0) return [];
	const rows = sortMetrics(metrics).map(
		(m) =>
			`| \`${m.name ?? "(non-literal)"}\` | ${m.kind} | ${m.unit === undefined ? "" : `\`${cell(m.unit)}\``} | ${cell(m.description ?? "")} | \`${m.file}\` |`,
	);
	return [
		"## Metrics",
		"",
		"The metric instruments this package declares in `src/internal/metrics.ts`.",
		"",
		"| Name | Kind | Unit | Description | File |",
		"| --- | --- | --- | --- | --- |",
		...rows,
		"",
	];
};

const sortMetrics = (metrics: ReadonlyArray<MetricSite>): Array<MetricSite> =>
	[...metrics].sort((a, b) => {
		const an = a.name ?? "";
		const bn = b.name ?? "";
		if (an !== bn) return an < bn ? -1 : 1;
		if (a.file !== b.file) return a.file < b.file ? -1 : 1;
		return a.line - b.line;
	});

/** A code span for the index. */
const code = (text: string): string => `\`${cell(text)}\``;

/**
 * The metric tags section of an index file: one row per instrument and tag key with the key's values, an untagged
 * instrument as one `(none)` row, and tag sites whose instrument cannot be read listed after them.
 */
const metricTagTable = (
	metrics: ReadonlyArray<MetricSite>,
	tags: ReadonlyArray<MetricTagSite>,
): ReadonlyArray<string> => {
	if (metrics.length === 0 && tags.length === 0) return [];
	const ordered = [...tags].sort((a, b) => (a.file !== b.file ? (a.file < b.file ? -1 : 1) : a.line - b.line));
	const byBinding = new Map<string, string>();
	for (const m of metrics) if (m.binding !== undefined && m.name !== undefined) byBinding.set(m.binding, m.name);
	const metricOf = (site: MetricTagSite): string | undefined =>
		site.target.kind === "name"
			? site.target.name
			: site.target.kind === "binding"
				? byBinding.get(site.target.binding)
				: undefined;
	const rowsFor = (label: string, sites: ReadonlyArray<MetricTagSite>): Array<string> => {
		const keys = new Map<string, Values>();
		for (const site of sites) {
			const key = site.key === undefined ? `(not read statically: ${site.keyText})` : site.key;
			keys.set(key, merge(keys.get(key) ?? { values: [], unreadable: [] }, site));
		}
		if (keys.size === 0) return [`| ${label} | (none) | |`];
		return [...keys]
			.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
			.map(([key, values]) => {
				const read = values.values.map(code).join(", ");
				const unread =
					values.unreadable.length === 0 ? "" : `not read statically: ${values.unreadable.map(code).join(", ")}`;
				const keyCell = key.startsWith("(not read statically: ") ? cell(key) : code(key);
				return `| ${label} | ${keyCell} | ${[read, unread].filter((part) => part !== "").join("; ")} |`;
			});
	};
	const rows: Array<string> = [];
	const named = new Set<string>();
	for (const m of sortMetrics(metrics)) {
		if (m.name === undefined || named.has(m.name)) continue;
		named.add(m.name);
		rows.push(
			...rowsFor(
				code(m.name),
				ordered.filter((site) => metricOf(site) === m.name),
			),
		);
	}
	const orphans = ordered.filter((site) => {
		const name = metricOf(site);
		return name === undefined || !named.has(name);
	});
	const orphanLabels = new Map<string, Array<MetricTagSite>>();
	for (const site of orphans) {
		const target = site.target;
		const label =
			target.kind === "role"
				? `(shared: ${target.type}.${target.role}, recorded on each instrument a family hands it)`
				: target.kind === "binding"
					? `(not read statically: ${target.binding})`
					: target.kind === "member"
						? `(not read statically: ${target.object}.${target.member})`
						: target.kind === "unreadable"
							? `(not read statically: ${target.text})`
							: `(not read statically: ${target.name})`;
		orphanLabels.set(label, [...(orphanLabels.get(label) ?? []), site]);
	}
	for (const [label, sites] of [...orphanLabels].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
		rows.push(...rowsFor(`${cell(label)} in \`${sites[0]?.file}\``, sites));
	return [
		"## Metric tags",
		"",
		"The tag keys each instrument is updated with, and each key's closed value set, read from `Metric.withAttributes`",
		"and the constructor's static attributes. A value the scanner cannot reduce to literals is listed as not read",
		"statically, with its source text.",
		"",
		"| Metric | Tag key | Values |",
		"| --- | --- | --- |",
		...rows,
		"",
	];
};

/** The sort key of a site: name, then file, then line. */
const compareSites = (a: SpanSite, b: SpanSite): number => {
	const an = a.name ?? "";
	const bn = b.name ?? "";
	if (an !== bn) return an < bn ? -1 : 1;
	if (a.file !== b.file) return a.file < b.file ? -1 : 1;
	return a.line - b.line;
};

/** The attributes section of an index file: a table of the registry's keys sorted by key, or nothing without a registry. */
const attributeTable = (registry: Registry | undefined): ReadonlyArray<string> => {
	if (registry === undefined) return [];
	const rows = registry.entries
		.flatMap((e) => (e.value === undefined ? [] : [{ key: e.value, member: e.member }]))
		.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
		.map((e) => `| \`${e.key}\` | \`Attr.${e.member}\` |`);
	return [
		"## Attributes",
		"",
		"The span attribute and log annotation keys this package declares in its `Attr` registry.",
		"",
		"| Key | Registry member |",
		"| --- | --- |",
		...rows,
		"",
	];
};

/** How an exempt site's key reads in the index: `Attr.member`, the literal, the bare name, or `(computed)`. */
const keyLabel = (key: AttributeKey): string =>
	key.kind === "member"
		? `Attr.${key.member}`
		: key.kind === "literal"
			? key.value
			: key.kind === "identifier"
				? key.name
				: "(computed)";

/**
 * The exempt sites section of an index file: a table of file, key and reason, sorted, one row per distinct triple
 * however many sites share it, or nothing without an exempt site.
 */
const exemptTable = (exempt: ReadonlyArray<AttributeSite>): ReadonlyArray<string> => {
	const rows = exempt
		.flatMap((s) =>
			s.exempt === undefined || s.exempt === "" ? [] : [{ file: s.file, key: keyLabel(s.key), reason: s.exempt }],
		)
		.sort((a, b) =>
			a.file !== b.file
				? a.file < b.file
					? -1
					: 1
				: a.key < b.key
					? -1
					: a.key > b.key
						? 1
						: a.reason < b.reason
							? -1
							: a.reason > b.reason
								? 1
								: 0,
		)
		.map((r) => `| \`${r.file}\` | \`${cell(r.key)}\` | ${cell(r.reason)} |`);
	const distinct = rows.filter((row, i) => row !== rows[i - 1]);
	if (distinct.length === 0) return [];
	return [
		"## Exempt sites",
		"",
		"Attribute sites exempted by a `span-index-allow` comment: caller-supplied or package-internal control keys.",
		"",
		"| File | Key | Reason |",
		"| --- | --- | --- |",
		...distinct,
		"",
	];
};

/** What a span's exit holds back, for the index: its protection, or why the scanner takes the seal on trust. */
const exitCell = (site: SpanSite): string =>
	site.protection === "unread" ? `not read: ${cell(site.sealExempt ?? "")}` : site.protection;

/**
 * The index file of one package: a heading, one table of name, level, exit and file and, with a registry, one of its keys,
 * with exempt sites a table of them and with instruments a table of those and one of their tags; sorted and
 * byte-deterministic.
 */
export function render(
	pkg: string,
	sites: ReadonlyArray<SpanSite>,
	registry?: Registry,
	exempt: ReadonlyArray<AttributeSite> = [],
	metrics: ReadonlyArray<MetricSite> = [],
	tags: ReadonlyArray<MetricTagSite> = [],
): string {
	const rows = [...sites]
		.sort(compareSites)
		.map(
			(s) => `| \`${s.name ?? "(non-literal)"}\` | ${s.level ?? "(non-literal)"} | ${exitCell(s)} | \`${s.file}\` |`,
		);
	return [
		`# Spans in @effected/${pkg}`,
		"",
		"The tracing spans this package declares. Generated by `pnpm spans:generate`; never hand-edit.",
		"",
		...(rows.length === 0
			? ["This package declares no tracing spans.", ""]
			: [
					"A `sealed` span ends without its success value and keeps its failure. A `veiled` span also ends with a stand-in",
					"for each error, without the fields that can hold a secret or a child's output. The caller receives the real ones.",
					"",
					"| Name | Level | Exit | File |",
					"| --- | --- | --- | --- |",
					...rows,
					"",
				]),
		...attributeTable(registry),
		...exemptTable(exempt),
		...metricTable(metrics),
		...metricTagTable(metrics, tags),
	].join("\n");
}

/** The package whose index is skipped: the private test kit is not a library. */
const SKIPPED_PACKAGES = new Set(["testing"]);

const OUT_DIR = "plugin/skills/effected-packages/references/spans";

/** What a scan of the repository finds. */
export interface RepositoryScan {
	readonly sites: ReadonlyArray<SpanSite>;
	readonly attributes: ReadonlyArray<AttributeSite>;
	/** The registry of each package that has `src/internal/telemetry.ts`, keyed by package directory. */
	readonly registries: ReadonlyMap<string, Registry>;
	/** A `src/internal/telemetry.ts` that yields no registry: its package would otherwise leave the rules. */
	readonly registryProblems: ReadonlyArray<string>;
	/** A file that shadows its package's `Attr` registry. */
	readonly shadowProblems: ReadonlyArray<string>;
	/** A `span-seal-allow` comment that exempts nothing. */
	readonly sealProblems: ReadonlyArray<string>;
	readonly metrics: ReadonlyArray<MetricSite>;
	/** Every tag site, with each shared family's tags copied onto the instruments it is handed. */
	readonly tags: ReadonlyArray<MetricTagSite>;
	/** The shared instrument families the packages declare. */
	readonly families: ReadonlyArray<MetricFamily>;
	/** A family that names no exported type, hands a role no tag site records, or hands a non-instrument. */
	readonly familyProblems: ReadonlyArray<string>;
}

/**
 * The `packages/<pkg>/src` files under `root` the scan reads: tracked files and untracked files that are not
 * ignored, each once, less any tracked file no longer on disk. A new source file is scanned before it is added, so
 * `check` cannot pass over a span the index lacks.
 */
export function sourceFiles(root: string): ReadonlyArray<string> {
	const listed = execFileSync(
		"git",
		["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ":(glob)packages/*/src/**"],
		{ cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
	);
	return [...new Set(listed.split("\0"))].filter((path) => path !== "" && existsSync(join(root, path)));
}

/** Every span site, attribute site, registry, instrument and tag site in the `packages/<pkg>/src` files under `root`. */
export function scanAll(root: string): RepositoryScan {
	const sites: Array<SpanSite> = [];
	const attributes: Array<AttributeSite> = [];
	const registries = new Map<string, Registry>();
	const registryProblems: Array<string> = [];
	const shadowProblems: Array<string> = [];
	const sealProblems: Array<string> = [];
	const metrics: Array<MetricSite> = [];
	const tags: Array<MetricTagSite> = [];
	const families: Array<MetricFamily> = [];
	const interfaces = new Map<string, string>();
	const files = sourceFiles(root).flatMap((path) => {
		const pkg = path.split("/")[1];
		return !/\.(ts|tsx|mts)$/.test(path) || pkg === undefined || SKIPPED_PACKAGES.has(pkg)
			? []
			: [{ path, pkg, text: readFileSync(join(root, path), "utf8") }];
	});
	// Read first: a span may apply a veil another file exports.
	const veils = new Set(files.flatMap(({ path, text }) => scanExportedVeils(path, text)));
	const untagged = new Set(files.flatMap(({ path, text }) => scanUntaggedUpdates(path, text)));
	for (const { path, pkg, text } of files) {
		metrics.push(...scanMetrics(pkg, path, text));
		tags.push(...scanMetricTags(pkg, path, text));
		families.push(...scanMetricFamilies(pkg, path, text));
		for (const name of scanExportedInterfaces(text)) interfaces.set(`${path}#${name}`, path);
		if (path === `packages/${pkg}/src/internal/telemetry.ts`) {
			const { registry, problem } = classifyTelemetryFile(pkg, path, text);
			if (registry !== undefined) registries.set(pkg, registry);
			if (problem !== undefined) registryProblems.push(problem);
			continue;
		}
		const spans = scanSpans(pkg, path, text, veils);
		sites.push(...spans);
		sealProblems.push(...scanUnusedSealAllows(path, text, spans));
		attributes.push(...scanAttributes(pkg, path, text));
		shadowProblems.push(...scanAttrShadows(pkg, path, text));
	}
	const resolved = resolveFamilies(metrics, tags, families, interfaces, untagged);
	return {
		sites,
		attributes,
		registries,
		registryProblems,
		shadowProblems,
		sealProblems,
		metrics,
		tags: resolved.tags,
		families,
		familyProblems: resolved.problems,
	};
}

/** The rendered index, keyed by file name, for every package with a span, a registry, an exempt site or an instrument. */
export function renderAll(
	sites: ReadonlyArray<SpanSite>,
	registries: ReadonlyMap<string, Registry> = new Map(),
	attributes: ReadonlyArray<AttributeSite> = [],
	metrics: ReadonlyArray<MetricSite> = [],
	tags: ReadonlyArray<MetricTagSite> = [],
): ReadonlyMap<string, string> {
	const byPkg = new Map<string, Array<SpanSite>>();
	for (const site of sites) {
		const same = byPkg.get(site.pkg);
		if (same === undefined) byPkg.set(site.pkg, [site]);
		else same.push(site);
	}
	for (const pkg of registries.keys()) if (!byPkg.has(pkg)) byPkg.set(pkg, []);
	for (const site of attributes) if (site.exempt !== undefined && !byPkg.has(site.pkg)) byPkg.set(site.pkg, []);
	for (const site of metrics) if (!byPkg.has(site.pkg)) byPkg.set(site.pkg, []);
	for (const site of tags) if (!byPkg.has(site.pkg)) byPkg.set(site.pkg, []);
	const out = new Map<string, string>();
	for (const [pkg, same] of [...byPkg].sort(([a], [b]) => (a < b ? -1 : 1)))
		out.set(
			`${pkg}.md`,
			render(
				pkg,
				same,
				registries.get(pkg),
				attributes.filter((a) => a.pkg === pkg && a.exempt !== undefined),
				metrics.filter((m) => m.pkg === pkg),
				tags.filter((t) => t.pkg === pkg),
			),
		);
	return out;
}

const DEFAULT_ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** Every problem the check reports for the repository at `root`: violations, then missing, stale or out-of-date index files. */
export function checkRepository(root: string): RepositoryScan & { readonly problems: ReadonlyArray<string> } {
	const dir = join(root, OUT_DIR);
	const scan = scanAll(root);
	const rendered = renderAll(scan.sites, scan.registries, scan.attributes, scan.metrics, scan.tags);
	const existing = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".md")) : [];
	const problems: Array<string> = [
		...violations(scan.sites, scan.attributes, scan.registries, scan.metrics),
		...scan.registryProblems,
		...scan.shadowProblems,
		...scan.sealProblems,
		...scan.familyProblems,
	];
	for (const [file, body] of rendered) {
		if (!existing.includes(file)) problems.push(`${OUT_DIR}/${file}: missing; run pnpm spans:generate`);
		else if (readFileSync(join(dir, file), "utf8") !== body)
			problems.push(`${OUT_DIR}/${file}: out of date; run pnpm spans:generate`);
	}
	for (const file of existing)
		if (!rendered.has(file)) problems.push(`${OUT_DIR}/${file}: stale; run pnpm spans:generate`);
	return { ...scan, problems };
}

/** Writes every index file for the repository at `root` and removes the stale ones; answers what it wrote. */
export function generateRepository(root: string): { readonly files: number; readonly sites: number } {
	const dir = join(root, OUT_DIR);
	const { sites, registries, attributes, metrics, tags } = scanAll(root);
	const rendered = renderAll(sites, registries, attributes, metrics, tags);
	const existing = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".md")) : [];
	mkdirSync(dir, { recursive: true });
	for (const [file, body] of rendered) writeFileSync(join(dir, file), body);
	for (const file of existing) if (!rendered.has(file)) rmSync(join(dir, file));
	return { files: rendered.size, sites: sites.length };
}

if (import.meta.main) {
	const [command, ...rest] = process.argv.slice(2);
	const rootAt = rest.indexOf("--root");
	const root = rootAt === -1 ? DEFAULT_ROOT : rest[rootAt + 1];
	const extra = rootAt === -1 ? rest : rest.filter((_, i) => i !== rootAt && i !== rootAt + 1);
	if (root === undefined || extra.length > 0 || (command !== "generate" && command !== "check")) {
		console.error("usage: span-index.ts generate | check [--root <dir>]");
		process.exitCode = 64;
	} else if (command === "generate") {
		const { files, sites } = generateRepository(resolve(root));
		console.log(`wrote ${files} span index files for ${sites} sites`);
	} else {
		const { sites, problems } = checkRepository(resolve(root));
		if (problems.length > 0) {
			for (const problem of problems) console.error(problem);
			console.error(`${problems.length} span problem(s) across ${sites.length} sites`);
			process.exitCode = 1;
		} else console.log(`${sites.length} spans, no violations, index up to date`);
	}
}
