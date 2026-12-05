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
 * exempt sites.
 *
 * It also indexes the metric instruments a library declares (`Metric.counter`, `Metric.gauge`, `Metric.histogram`,
 * `Metric.frequency`, `Metric.summary`, `Metric.summaryWithTimestamp` and `Metric.timer`: every constructor core ships
 * that takes a name). An instrument name must be a string literal matching `effected.<segment>.<measure>` in lowercase
 * snake_case segments, unique across the kit, and declared in the package's `src/internal/metrics.ts`. The index lists
 * each instrument's kind, unit and description; Effect's `Metric` has no unit option, so the unit is the `unit` key of
 * the constructor's static `attributes`, which is where core's OTLP exporter reads it.
 *
 * Metric tag keys are deliberately not held to the span-attribute key rule. They are short unprefixed snake_case names
 * (`status_class`, `hit`, `outcome`) or a semantic-convention key (`http.request.method`), declared next to the
 * instrument in `metrics.ts` from a fixed per-instrument set: the instrument name already carries the package, and a
 * backend multiplies cardinality by every key, so a namespaced key would add length and no information. The scanner
 * polices metric names instead, and never reads `Metric.withAttributes` or a constructor's `attributes` as span keys.
 *
 * Known blind spots, none of which the scanner reports: `Layer.withSpan` and `Stream.withSpan` attributes,
 * `span.attribute(...)` on a span value, a named-import `annotateCurrentSpan` or an aliased `Effect`, a generic call
 * such as `Effect.annotateCurrentSpan<X>(`, and a local `Attr` that shadows the registry. For metrics, an instrument
 * declared through an alias is not indexed: `import * as M from "effect/Metric"`, a named `counter` import, or a
 * destructured `const { counter } = Metric`. Review covers them.
 *
 * - `generate` writes the index files and removes stale ones.
 * - `check` exits 1 on any naming or attribute violation or when a regeneration differs from the committed files.
 *
 * The installed `typescript` is the native port and exports no parser, so the scanner is a small hand-written lexer:
 * it walks the text once, skips comments, strings, template literals (and their `${ }` expressions) and unambiguous
 * regex literals, and reads the arguments of a call it recognises. The `testing` package is skipped entirely: it is
 * the private test kit, not a library, so it has no index and its spans are not checked.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** A span level as `Effect.fn` and `Effect.withSpan` take it in their options. */
export type SpanLevel = "Info" | "Debug" | "Trace";

/** The `Metric` constructors the scanner indexes: every one core ships that takes an instrument name. */
export type MetricKind = "counter" | "gauge" | "histogram" | "frequency" | "summary" | "summaryWithTimestamp" | "timer";

/** One place a library declares a metric instrument. */
export interface MetricSite {
	readonly pkg: string;
	readonly file: string;
	readonly line: number;
	/** The instrument name; `undefined` when the first argument is not a plain string literal. */
	readonly name: string | undefined;
	readonly kind: MetricKind;
	/** The string-literal `unit` key of the options, when present. */
	readonly unit?: string;
	/** The string-literal `description` of the options, when present. */
	readonly description?: string;
}

/** One place a library declares a span. */
export interface SpanSite {
	readonly pkg: string;
	readonly file: string;
	readonly line: number;
	/** The span name; `undefined` when the first argument is not a plain string literal. */
	readonly name: string | undefined;
	readonly level: SpanLevel;
}

/** The `Effect` members the scanner reads: the ones that open a span from a name, then the ones that annotate. */
const SPAN_CALL =
	/\s*\.\s*(fn|withSpan|withSpanScoped|makeSpan|useSpan|annotateCurrentSpan|annotateSpans|annotateLogsScoped|annotateLogs)\s*\(/y;

/** The `Effect` members that attach attributes or log annotations; the lexer finds them with the span calls. */
const ANNOTATE_CALLS = new Set(["annotateCurrentSpan", "annotateSpans", "annotateLogs", "annotateLogsScoped"]);

const LEVEL = /\blevel\s*:\s*["'](Info|Debug|Trace)["']/;

const isIdentChar = (ch: string | undefined): boolean => ch !== undefined && /[A-Za-z0-9_$]/.test(ch);

const isSpace = (ch: string | undefined): boolean => ch !== undefined && /\s/.test(ch);

/** The scanner for one text. */
const lexer = (text: string, wanted?: (word: string) => boolean) => {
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

	/**
	 * Walks code from `start` and returns where it stopped.
	 *
	 * - `top` runs to the end of the text.
	 * - `brace` runs to the `}` that closes a template expression, and returns the index after it.
	 * - `arg` runs to the `,`, `)`, `]` or `}` that ends one argument at depth zero, and returns its index.
	 *
	 * Sites are collected in `top` and `brace` only.
	 */
	const walk = (start: number, mode: "top" | "brace" | "arg", sites: Array<{ index: number }>): number => {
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
				const regexAllowed =
					prev === "" || "(,=:[!&|?{};+-*%<>~^".includes(prev) || prevWord === "return" || prevWord === "typeof";
				if (regexAllowed) {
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
			} else if (ch === "," && depth === 0 && mode === "arg") {
				return i;
			}
			if (isIdentChar(ch)) {
				let j = i;
				while (isIdentChar(text[j])) j++;
				const word = text.slice(i, j);
				if (prev !== "." && mode !== "arg") {
					if (wanted === undefined) {
						if (word === "Effect") {
							SPAN_CALL.lastIndex = j;
							if (SPAN_CALL.exec(text) !== null) sites.push({ index: i });
						}
					} else if (wanted(word)) sites.push({ index: i });
				}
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
	const skipTemplate = (i: number, sites: Array<{ index: number }>): number => {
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
	const items = (from: number): Array<{ start: number; end: number }> => {
		const out: Array<{ start: number; end: number }> = [];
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

	return { lineOf, skipString, skipTrivia, skipTemplate, walk, items };
};

/**
 * Every span a text declares.
 *
 * @remarks
 * A site is `Effect.<call>(` where the first argument is not a function or an object literal: `Effect.fn(function*`,
 * `Effect.fn((`, `Effect.fn({` and `Effect.fn(async` start a traced function, not a span, and `Effect.fnUntraced` is
 * never a site. The name is the first argument when it is a string literal (or a template without a substitution), and
 * `undefined` for an identifier, a template with a substitution or any other expression. The level is the string-literal
 * `level:` property of the options argument, `"Info"` when absent.
 */
export function scanSpans(pkg: string, file: string, text: string): ReadonlyArray<SpanSite> {
	const lex = lexer(text);
	const found: Array<{ index: number }> = [];
	lex.walk(0, "top", found);
	found.sort((a, b) => a.index - b.index);

	const sites: Array<SpanSite> = [];
	for (const { index } of found) {
		SPAN_CALL.lastIndex = index + "Effect".length;
		const match = SPAN_CALL.exec(text);
		if (match === null) continue;
		const call = match[1] as string;
		if (ANNOTATE_CALLS.has(call)) continue;
		const argStart = lex.skipTrivia(SPAN_CALL.lastIndex);
		const first = text[argStart];
		if (first === undefined || first === ")") continue;
		if (call === "fn") {
			if (first === "(" || first === "{" || first === "<") continue;
			let end = argStart;
			while (isIdentChar(text[end])) end++;
			const word = text.slice(argStart, end);
			if (word === "function" || word === "async") continue;
		}

		let name: string | undefined;
		if (first === '"' || first === "'") {
			const end = lex.skipString(argStart);
			const after = text[lex.skipTrivia(end)];
			if ((after === "," || after === ")") && text[end - 1] === first) name = text.slice(argStart + 1, end - 1);
		} else if (first === "`") {
			const end = lex.skipTemplate(argStart, []);
			const body = text.slice(argStart + 1, end - 1);
			const after = text[lex.skipTrivia(end)];
			if ((after === "," || after === ")") && !body.includes("${")) name = body;
		}

		let level: SpanLevel = "Info";
		const firstEnd = lex.walk(argStart, "arg", []);
		if (text[firstEnd] === ",") {
			const optionsEnd = lex.walk(firstEnd + 1, "arg", []);
			const found = LEVEL.exec(text.slice(firstEnd + 1, optionsEnd));
			if (found !== null) level = found[1] as SpanLevel;
		}
		sites.push({ pkg, file, line: lex.lineOf(index), name, level });
	}
	return sites;
}

/** The `Metric` constructors, read after the `Metric` identifier. */
const METRIC_CALL = /\s*\.\s*(counter|gauge|histogram|frequency|summaryWithTimestamp|summary|timer)\s*\(/y;

/**
 * A string-literal property of an options object; the property name is spliced in.
 *
 * @remarks
 * The literal closes on its own quote character, so it may hold either of the others, and a backslash escape is read
 * as the character it escapes. A template literal with a substitution is not read.
 */
const stringProperty = (property: string, text: string): string | undefined => {
	const found = new RegExp(
		`\\b${property}\\s*:\\s*(?:"((?:[^"\\\\]|\\\\.)*)"|'((?:[^'\\\\]|\\\\.)*)'|\`((?:[^\`\\\\$]|\\\\.|\\$(?!\\{))*)\`)`,
	).exec(text);
	if (found === null) return undefined;
	return (found[1] ?? found[2] ?? found[3] ?? "").replace(/\\(.)/g, "$1");
};

/**
 * Every metric instrument a text declares.
 *
 * @remarks
 * A site is `Metric.<constructor>(` in code. The name is the first argument when it is a string literal (or a template
 * without a substitution), else `undefined`. The unit and description are the string-literal `unit:` and
 * `description:` properties of the second argument, when present.
 */
export function scanMetrics(pkg: string, file: string, text: string): ReadonlyArray<MetricSite> {
	const lex = lexer(text, (word) => word === "Metric");
	const found: Array<{ index: number }> = [];
	lex.walk(0, "top", found);
	found.sort((a, b) => a.index - b.index);

	const sites: Array<MetricSite> = [];
	for (const { index } of found) {
		METRIC_CALL.lastIndex = index + "Metric".length;
		const match = METRIC_CALL.exec(text);
		if (match === null) continue;
		const args = lex.items(METRIC_CALL.lastIndex);
		const first = args[0];
		if (first === undefined) continue;
		const name = literalOf(text.slice(first.start, first.end).trim());
		const options = args[1] === undefined ? "" : text.slice(args[1].start, args[1].end);
		const unit = stringProperty("unit", options);
		const description = stringProperty("description", options);
		sites.push({
			pkg,
			file,
			line: lex.lineOf(index),
			name,
			kind: match[1] as MetricKind,
			...(unit !== undefined ? { unit } : {}),
			...(description !== undefined ? { description } : {}),
		});
	}
	return sites;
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

/**
 * Every attribute and log-annotation key a text writes.
 *
 * @remarks
 * Reads `Effect.annotateCurrentSpan`, `Effect.annotateSpans` and `Effect.annotateLogs` in the key and value form, the
 * record form and (for the last two) the data-first form, plus the `attributes: { ... }` object in the options of a
 * span call. One site per key. A whole argument the scanner cannot read as an object literal or a key, a spread and a
 * computed key that is not an `Attr` member come back as `unreadable`.
 */
export function scanAttributes(pkg: string, file: string, text: string): ReadonlyArray<AttributeSite> {
	const lex = lexer(text);
	const found: Array<{ index: number }> = [];
	lex.walk(0, "top", found);
	found.sort((a, b) => a.index - b.index);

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

	for (const { index } of found) {
		SPAN_CALL.lastIndex = index + "Effect".length;
		const match = SPAN_CALL.exec(text);
		if (match === null) continue;
		const call = match[1] as string;
		const args = lex.items(SPAN_CALL.lastIndex);
		const first = args[0];
		if (first === undefined) continue;
		if (call === "annotateCurrentSpan" || call === "annotateLogsScoped") {
			keyOrRecord(call, first.start, first.end);
		} else if (ANNOTATE_CALLS.has(call)) {
			const head = text.slice(first.start, first.end).trim();
			const keyed = head.startsWith("{") || /^["'`]/.test(head) || /^Attr\.[A-Za-z_$]/.test(head) || args.length === 1;
			const at = keyed ? first : (args[1] ?? first);
			keyOrRecord(call, at.start, at.end);
		} else if (SPAN_OPTION_CALLS.has(call)) {
			const head = text.slice(first.start, first.end).trim();
			if (call === "fn" && /^(\(|\{|<|function\b|async\b)/.test(head)) continue;
			// The name comes first, so the options are second. A data-first call puts the effect first, then the name.
			const options = /^["'`]/.test(head) || args.length < 3 ? args[1] : args[2];
			if (options === undefined) continue;
			const optionsText = text.slice(options.start, options.end).trim();
			if (!/^["'`]/.test(head) && /^["'`]/.test(optionsText)) continue;
			if (text[options.start] !== "{") {
				sites.push({ pkg, file, line: lex.lineOf(options.start), call: "attributes", key: { kind: "unreadable" } });
				continue;
			}
			for (const item of lex.items(options.start + 1)) {
				const entry = text.slice(item.start, item.end);
				if (entry.startsWith("...")) {
					sites.push({ pkg, file, line: lex.lineOf(item.start), call: "attributes", key: { kind: "unreadable" } });
					continue;
				}
				const property = /^(?:attributes|"attributes"|'attributes')\s*(:\s*)?/.exec(entry);
				if (property === null) continue;
				if (property[1] === undefined && /^[A-Za-z0-9_$]/.test(entry.slice(property[0].length))) continue;
				const valueStart = item.start + property[0].length;
				if (property[1] !== undefined && text[valueStart] === "{") objectKeys("attributes", valueStart);
				else sites.push({ pkg, file, line: lex.lineOf(valueStart), call: "attributes", key: { kind: "unreadable" } });
			}
		}
	}
	const lines = text.split("\n");
	return sites.map((site) => {
		const above = site.line >= 2 ? EXEMPT_COMMENT.exec(lines[site.line - 2] ?? "") : null;
		return above === null ? site : { ...site, exempt: (above[1] as string).trim() };
	});
}

/** The string literal that `expression` is as a whole, or `undefined`. */
const literalOf = (expression: string): string | undefined => {
	const quote = expression[0];
	if (quote !== '"' && quote !== "'" && quote !== "`") return undefined;
	if (expression.length < 2 || expression[expression.length - 1] !== quote) return undefined;
	const body = expression.slice(1, -1);
	if (body.includes(quote) || body.includes("\\") || (quote === "`" && body.includes("${"))) return undefined;
	return body;
};

/** A whole expression read as a key: an `Attr` member or a string literal, else unreadable. */
const readKey = (expression: string): AttributeKey => {
	const member = /^Attr\.([A-Za-z_$][A-Za-z0-9_$]*)$/.exec(expression);
	if (member !== null) return { kind: "member", member: member[1] as string };
	const value = literalOf(expression);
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
 * not the registry. An entry that is not `member: "key"` followed only by trivia has an `undefined` value.
 */
export function readRegistry(pkg: string, file: string, text: string): Registry | undefined {
	const lex = lexer(text, (word) => word === "Attr");
	const found: Array<{ index: number }> = [];
	lex.walk(0, "top", found);
	for (const { index } of found) {
		if (!/export\s+const\s+$/.test(text.slice(Math.max(0, index - 40), index))) continue;
		REGISTRY_OPEN.lastIndex = index + "Attr".length;
		const open = REGISTRY_OPEN.exec(text);
		if (open === null) continue;
		const entries = lex.items(REGISTRY_OPEN.lastIndex).map((item): RegistryEntry => {
			const entry = text.slice(item.start, item.end).trim();
			const pair = /^(?:([A-Za-z_$][A-Za-z0-9_$]*)|(["'])([^"'\\]*)\2)\s*:\s*(["'`])([^"'`\\]*)\4/.exec(entry);
			const line = lex.lineOf(item.start);
			if (pair === null || entry.slice(pair[0].length).replace(COMMENTS, "").trim() !== "")
				return { member: entry.split(/[:\s]/)[0] ?? "", value: undefined, line };
			return { member: (pair[1] ?? pair[3]) as string, value: pair[5] as string, line };
		});
		return { pkg, file, entries };
	}
	return undefined;
}

/** The registry a tracked `src/internal/telemetry.ts` yields, or the problem when it yields none. */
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
 * the standard name for that fact.
 */
export const SEMCONV: ReadonlySet<string> = new Set([
	"http.request.method",
	"http.response.status_code",
	"server.address",
	"url.template",
	"file.path",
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
 * A span name must be a string literal, start `effected.<segment>.` where the segment is {@link telemetrySegment} of the
 * package directory, hold only `[A-Za-z0-9_.]` and be used at one site in the kit.
 *
 * With `attributes` and `registries`: a package with at least one attribute site and no registry is reported once, and each registry
 * value must match `^effected\.<segment>\.[a-z0-9_.]+$`, and each key at a call site must be a member of the registry
 * (`Attr.member`) or a literal in {@link SEMCONV}. A kit key written as a string literal, a literal outside the
 * allowlist, a bare name, an `Attr` member the registry lacks and keys the scanner cannot read are each reported.
 *
 * With `metrics`: an instrument name must be a string literal, start `effected.<segment>.`, match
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
		if (site.name === undefined) {
			out.push(`${where}: non-literal name: a span name must be a string literal`);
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
		if (!registries.has(site.pkg) && site.exempt === undefined) {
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
				`${where}: unreadable attribute keys in ${site.call}: write literal keys or computed Attr members, not a spread, a variable or a call`,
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
			out.push(`${where}: non-literal metric name: an instrument name must be a string literal`);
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

/** A table cell holding free text: pipes escaped so they cannot break the table. */
const cell = (text: string): string => text.replaceAll("|", "\\|");

/** The metrics section of an index file: a table of the instruments sorted by name, or nothing without one. */
const metricTable = (metrics: ReadonlyArray<MetricSite>): ReadonlyArray<string> => {
	if (metrics.length === 0) return [];
	const rows = [...metrics]
		.sort((a, b) => {
			const an = a.name ?? "";
			const bn = b.name ?? "";
			if (an !== bn) return an < bn ? -1 : 1;
			if (a.file !== b.file) return a.file < b.file ? -1 : 1;
			return a.line - b.line;
		})
		.map(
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

/** The exempt sites section of an index file: a table of file, key and reason, sorted, or nothing without an exempt site. */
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
		.map((r) => `| \`${r.file}\` | \`${r.key}\` | ${cell(r.reason)} |`);
	if (rows.length === 0) return [];
	return [
		"## Exempt sites",
		"",
		"Attribute sites exempted by a `span-index-allow` comment: caller-supplied or package-internal control keys.",
		"",
		"| File | Key | Reason |",
		"| --- | --- | --- |",
		...rows,
		"",
	];
};

/**
 * The index file of one package: a heading, one table of name, level and file and, with a registry, one of its keys,
 * with exempt sites a table of them and with instruments a table of those; sorted and byte-deterministic.
 */
export function render(
	pkg: string,
	sites: ReadonlyArray<SpanSite>,
	registry?: Registry,
	exempt: ReadonlyArray<AttributeSite> = [],
	metrics: ReadonlyArray<MetricSite> = [],
): string {
	const rows = [...sites]
		.sort(compareSites)
		.map((s) => `| \`${s.name ?? "(non-literal)"}\` | ${s.level} | \`${s.file}\` |`);
	return [
		`# Spans in @effected/${pkg}`,
		"",
		"The tracing spans this package declares. Generated by `pnpm spans:generate`; never hand-edit.",
		"",
		...(rows.length === 0
			? ["This package declares no tracing spans.", ""]
			: ["| Name | Level | File |", "| --- | --- | --- |", ...rows, ""]),
		...attributeTable(registry),
		...exemptTable(exempt),
		...metricTable(metrics),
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
	/** A tracked `src/internal/telemetry.ts` that yields no registry: its package would otherwise leave the rules. */
	readonly registryProblems: ReadonlyArray<string>;
	readonly metrics: ReadonlyArray<MetricSite>;
}

/** Every span site, attribute site and registry in the tracked `packages/<pkg>/src` files under `root`. */
export function scanAll(root: string): RepositoryScan {
	const listed = execFileSync("git", ["ls-files", "-z", "--", ":(glob)packages/*/src/**"], {
		cwd: root,
		encoding: "utf8",
		maxBuffer: 64 * 1024 * 1024,
	});
	const sites: Array<SpanSite> = [];
	const attributes: Array<AttributeSite> = [];
	const registries = new Map<string, Registry>();
	const registryProblems: Array<string> = [];
	const metrics: Array<MetricSite> = [];
	for (const path of listed.split("\0")) {
		if (!/\.(ts|tsx|mts)$/.test(path)) continue;
		const pkg = path.split("/")[1];
		if (pkg === undefined || SKIPPED_PACKAGES.has(pkg)) continue;
		const text = readFileSync(join(root, path), "utf8");
		metrics.push(...scanMetrics(pkg, path, text));
		if (path === `packages/${pkg}/src/internal/telemetry.ts`) {
			const { registry, problem } = classifyTelemetryFile(pkg, path, text);
			if (registry !== undefined) registries.set(pkg, registry);
			if (problem !== undefined) registryProblems.push(problem);
			continue;
		}
		sites.push(...scanSpans(pkg, path, text));
		attributes.push(...scanAttributes(pkg, path, text));
	}
	return { sites, attributes, registries, registryProblems, metrics };
}

/** The rendered index, keyed by file name, for every package with a span, a registry, an exempt site or an instrument. */
export function renderAll(
	sites: ReadonlyArray<SpanSite>,
	registries: ReadonlyMap<string, Registry> = new Map(),
	attributes: ReadonlyArray<AttributeSite> = [],
	metrics: ReadonlyArray<MetricSite> = [],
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
			),
		);
	return out;
}

const DEFAULT_ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** Every problem the check reports for the repository at `root`: violations, then missing, stale or out-of-date index files. */
export function checkRepository(root: string): RepositoryScan & { readonly problems: ReadonlyArray<string> } {
	const dir = join(root, OUT_DIR);
	const scan = scanAll(root);
	const rendered = renderAll(scan.sites, scan.registries, scan.attributes, scan.metrics);
	const existing = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".md")) : [];
	const problems: Array<string> = [
		...violations(scan.sites, scan.attributes, scan.registries, scan.metrics),
		...scan.registryProblems,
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
	const { sites, registries, attributes, metrics } = scanAll(root);
	const rendered = renderAll(sites, registries, attributes, metrics);
	const existing = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".md")) : [];
	mkdirSync(dir, { recursive: true });
	for (const [file, body] of rendered) writeFileSync(join(dir, file), body);
	for (const file of existing) if (!rendered.has(file)) rmSync(join(dir, file));
	return { files: rendered.size, sites: sites.length };
}

if (import.meta.main) {
	const command = process.argv[2];
	const root = DEFAULT_ROOT;
	if (command === "generate") {
		const { files, sites } = generateRepository(root);
		console.log(`wrote ${files} span index files for ${sites} sites`);
	} else if (command === "check") {
		const { sites, problems } = checkRepository(root);
		if (problems.length > 0) {
			for (const problem of problems) console.error(problem);
			console.error(`${problems.length} span problem(s) across ${sites.length} sites`);
			process.exitCode = 1;
		} else console.log(`${sites.length} spans, no violations, index up to date`);
	} else {
		console.error("usage: span-index.ts generate | check");
		process.exitCode = 64;
	}
}
