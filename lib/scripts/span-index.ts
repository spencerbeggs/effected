/**
 * The span scanner and index generator (kit telemetry).
 *
 * @remarks
 * Finds every tracing span a kit library declares (`Effect.fn("name")`, `Effect.withSpan`, `Effect.withSpanScoped`,
 * `Effect.makeSpan`, `Effect.useSpan`), checks each name against the naming rule, and renders one committed index
 * file per package under `plugin/skills/effected-packages/references/spans/`.
 *
 * - `generate` writes the index files and removes stale ones.
 * - `check` exits 1 on any naming violation or when a regeneration differs from the committed files.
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

/** One place a library declares a span. */
export interface SpanSite {
	readonly pkg: string;
	readonly file: string;
	readonly line: number;
	/** The span name; `undefined` when the first argument is not a plain string literal. */
	readonly name: string | undefined;
	readonly level: SpanLevel;
}

/** The `Effect` members that open a span from a name. */
const SPAN_CALL = /\s*\.\s*(fn|withSpan|withSpanScoped|makeSpan|useSpan)\s*\(/y;

const LEVEL = /\blevel\s*:\s*["'](Info|Debug|Trace)["']/;

const isIdentChar = (ch: string | undefined): boolean => ch !== undefined && /[A-Za-z0-9_$]/.test(ch);

const isSpace = (ch: string | undefined): boolean => ch !== undefined && /\s/.test(ch);

/** The scanner for one text. */
const lexer = (text: string) => {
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
				if (word === "Effect" && prev !== "." && mode !== "arg") {
					SPAN_CALL.lastIndex = j;
					if (SPAN_CALL.exec(text) !== null) sites.push({ index: i });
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

	return { lineOf, skipString, skipTrivia, skipTemplate, walk };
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

/** The telemetry segment of a package: its directory name with every hyphen replaced by an underscore. */
export function telemetrySegment(pkg: string): string {
	return pkg.replaceAll("-", "_");
}

/** The characters a span name may hold. */
const NAME_CHARS = /^[A-Za-z0-9_.]*$/;

/**
 * The naming-rule violations across `sites`, one line each.
 *
 * @remarks
 * A name must be a string literal, start `effected.<segment>.` where the segment is {@link telemetrySegment} of the
 * package directory, hold only `[A-Za-z0-9_.]` and be used at one site in the kit.
 */
export function violations(sites: ReadonlyArray<SpanSite>): ReadonlyArray<string> {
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
	return out;
}

/** The sort key of a site: name, then file, then line. */
const compareSites = (a: SpanSite, b: SpanSite): number => {
	const an = a.name ?? "";
	const bn = b.name ?? "";
	if (an !== bn) return an < bn ? -1 : 1;
	if (a.file !== b.file) return a.file < b.file ? -1 : 1;
	return a.line - b.line;
};

/** The index file of one package: a heading and one table of name, level and file, sorted and byte-deterministic. */
export function render(pkg: string, sites: ReadonlyArray<SpanSite>): string {
	const rows = [...sites]
		.sort(compareSites)
		.map((s) => `| \`${s.name ?? "(non-literal)"}\` | ${s.level} | \`${s.file}\` |`);
	return [
		`# Spans in @effected/${pkg}`,
		"",
		"The tracing spans this package declares. Generated by `pnpm spans:generate`; never hand-edit.",
		"",
		"| Name | Level | File |",
		"| --- | --- | --- |",
		...rows,
		"",
	].join("\n");
}

/** The package whose index is skipped: the private test kit is not a library. */
const SKIPPED_PACKAGES = new Set(["testing"]);

const OUT_DIR = "plugin/skills/effected-packages/references/spans";

/** Every site in the tracked `packages/<pkg>/src` files under `root`. */
export function scanRepository(root: string): ReadonlyArray<SpanSite> {
	const listed = execFileSync("git", ["ls-files", "-z", "--", ":(glob)packages/*/src/**"], {
		cwd: root,
		encoding: "utf8",
		maxBuffer: 64 * 1024 * 1024,
	});
	const sites: Array<SpanSite> = [];
	for (const path of listed.split("\0")) {
		if (!/\.(ts|tsx|mts)$/.test(path)) continue;
		const pkg = path.split("/")[1];
		if (pkg === undefined || SKIPPED_PACKAGES.has(pkg)) continue;
		sites.push(...scanSpans(pkg, path, readFileSync(join(root, path), "utf8")));
	}
	return sites;
}

/** The rendered index, keyed by file name, for every package with at least one site. */
export function renderAll(sites: ReadonlyArray<SpanSite>): ReadonlyMap<string, string> {
	const byPkg = new Map<string, Array<SpanSite>>();
	for (const site of sites) {
		const same = byPkg.get(site.pkg);
		if (same === undefined) byPkg.set(site.pkg, [site]);
		else same.push(site);
	}
	const out = new Map<string, string>();
	for (const [pkg, same] of [...byPkg].sort(([a], [b]) => (a < b ? -1 : 1))) out.set(`${pkg}.md`, render(pkg, same));
	return out;
}

const DEFAULT_ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** Every problem the check reports for the repository at `root`: naming violations, then missing, stale or out-of-date index files. */
export function checkRepository(root: string): {
	readonly sites: ReadonlyArray<SpanSite>;
	readonly problems: ReadonlyArray<string>;
} {
	const dir = join(root, OUT_DIR);
	const sites = scanRepository(root);
	const rendered = renderAll(sites);
	const existing = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".md")) : [];
	const problems: Array<string> = [...violations(sites)];
	for (const [file, body] of rendered) {
		if (!existing.includes(file)) problems.push(`${OUT_DIR}/${file}: missing; run pnpm spans:generate`);
		else if (readFileSync(join(dir, file), "utf8") !== body)
			problems.push(`${OUT_DIR}/${file}: out of date; run pnpm spans:generate`);
	}
	for (const file of existing)
		if (!rendered.has(file)) problems.push(`${OUT_DIR}/${file}: stale; run pnpm spans:generate`);
	return { sites, problems };
}

if (import.meta.main) {
	const command = process.argv[2];
	const root = DEFAULT_ROOT;
	const dir = join(root, OUT_DIR);
	if (command === "generate") {
		const sites = scanRepository(root);
		const rendered = renderAll(sites);
		const existing = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".md")) : [];
		mkdirSync(dir, { recursive: true });
		for (const [file, body] of rendered) writeFileSync(join(dir, file), body);
		for (const file of existing) if (!rendered.has(file)) rmSync(join(dir, file));
		console.log(`wrote ${rendered.size} span index files for ${sites.length} sites`);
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
