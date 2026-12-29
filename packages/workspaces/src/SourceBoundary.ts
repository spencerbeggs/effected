// biome-ignore-all lint/suspicious/noTemplateCurlyInString: the shipped fixtures are source text, and a template substitution inside one is the point
import * as GlobSet from "@effected/glob/GlobSet";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import type { LexedSource } from "./internal/sourceText.js";
import {
	isIdentifierChar,
	lex,
	locate,
	references,
	specifierImports,
	specifierLiterals,
} from "./internal/sourceText.js";
import { DEFAULT_EXTENSIONS, walkSources } from "./internal/sourceWalk.js";

/**
 * One rule a source file must keep.
 *
 * @remarks
 * `"process"` forbids a read of the global `process`. `"node:process"` forbids
 * importing `node:process` or `process`. `"stdout-write"` forbids a
 * `stdout.write` on anything, and a `stdout.end(chunk)`, which writes its
 * chunk before closing; an `end()` with no chunk is spared. It matches the
 * name `stdout`, so a renamed receiver (`const { stdout: o } = process`) is
 * not seen: the `"process"` rule is what backstops it, so waiving `"process"`
 * for a file waives that backstop too. `"console"` forbids any reference to the
 * global `console`. `"console-stdout"` forbids a reference to the global
 * `console` except a member access to one of the methods Node's console
 * writes to stderr: `error`, `warn`, `trace` and `assert`. A bare or aliased
 * reference (`const c = console`, `f(console)`, `console[m]`) is still
 * flagged, since it can reach the stdout methods. Neither console rule flags
 * core's `Console` service. `{ forbidImports }` forbids an import whose specifier
 * matches an entry: it equals the entry, is a subpath of it, or starts with the
 * entry's text before a trailing `*` (so `"node:*"` and `"@effect/platform*"`
 * are prefixes). A relative specifier is matched as it lands: its `.` and
 * `..` segments are folded first, so `./../x` is matched as `../x` and
 * `"./*"` does not admit it. `{ allowImports }` is its inverse: it reports every import
 * whose specifier matches no entry, matched the same way, so
 * `{ allowImports: ["effect", "./*"] }` lets a folder import only `effect`, its
 * subpaths and the files beside it (add `"../*"` to reach a parent, which also
 * reaches out of the folder). Either rule takes `forms`, the
 * {@link ImportForm}s it applies to, and ignores imports of any other form;
 * omitted, it applies to every form. So
 * `{ forbidImports: ["./telemetry.js"], forms: ["static"] }` lets
 * `./telemetry.js` load only through a dynamic `import()`, and
 * `forms: ["dynamic"]` forbids the inverse.
 *
 * `{ forbidTokens }` forbids each entry's exact text wherever it appears in
 * code (see {@link SourceBoundary.check} for how a token is matched). An entry
 * does match an object-literal key and a type member: `{ process: 1 }` holds
 * the token `process`, though the `"process"` rule reads neither as a read.
 * An entry never matches inside a string literal, a comment, template text or
 * a regex body, so an entry that holds a quote, a backtick or a comment opener
 * (`//`, `/*`), or is empty, can never match and is refused with a
 * {@link BoundaryRuleError}. An import specifier is a string literal:
 * `{ forbidImports }` is the rule that sees it.
 * `{ forbidImportedNames: { from, names } }` forbids importing any of `names`
 * from the module `from` while leaving its other exports free: a named import
 * (aliased or not, `type`-only included, and a string-literal name such as
 * `import { "App" as A }`), a default import (named `"default"`), a named
 * re-export (`export { App } from ...`), an `export * from` of the module,
 * and a member access on a namespace binding (`import * as m from ...` or the
 * TypeScript `import m = require(...)`, then `m.App`). `from` must equal the specifier
 * exactly; a subpath is a different module. `{ promiseInExclusive }` forbids
 * `Effect.promise(`, `Effect.runPromise(` and `Effect.runPromiseExit(` inside the argument span of a
 * `<lane>.run(` call, where `<lane>` is a name the same file binds from
 * `Exclusive.make` (`const lane = yield* Exclusive.make`) or one listed in
 * `lanes`. Core's `Effect.promise` abandons the promise when the lane's timeout
 * interrupts the body, so the permit is released while the work still runs;
 * `Exclusive.promise` aborts and waits. `Exclusive.promise` and
 * `Effect.tryPromise` are not flagged. The check is lexical: a helper called
 * from the body, a body bound to a variable before `run`, a member receiver
 * (`this.lane.run(`), an aliased import of `Effect`, a destructured `run` and a
 * call through a local alias of `Effect.promise` all pass. See
 * {@link SourceBoundary}'s remarks for what this lexer cannot see.
 *
 * To confine a token to named files rather than forbid it everywhere, forbid
 * it and waive the rule for those files through
 * {@link ScanOptions.allowRules}: the `"forbidTokens"` key names the files, and
 * `SourceScan.waived` then reports every use inside them, so a
 * confinement that no longer matches anything shows up there. The house rule
 * "`process.env.__PACKAGE_VERSION__` only in `version.ts`" is
 * `rules: [{ forbidTokens: ["process.env.__PACKAGE_VERSION__"] }]` with
 * `allowRules: { forbidTokens: ["version.ts"] }`.
 *
 * `"node:*"` matches only the `node:` spelling: a bare built-in such as `"fs"`
 * is not caught. To forbid both, spread Node's own list from the test file,
 * `{ forbidImports: ["node:*", ...builtinModules] }` with `builtinModules`
 * from `node:module`. That also forbids npm packages that share a built-in's
 * name (`events`, `buffer`, `punycode`). No built-in list ships here: it
 * would drift with Node releases. {@link SourceBoundary.platformFree} builds
 * the rule from that list.
 *
 * @public
 */
export type BoundaryRule =
	| "process"
	| "node:process"
	| "stdout-write"
	| "console"
	| "console-stdout"
	| { readonly forbidImports: ReadonlyArray<string>; readonly forms?: ReadonlyArray<ImportForm> | undefined }
	| { readonly allowImports: ReadonlyArray<string>; readonly forms?: ReadonlyArray<ImportForm> | undefined }
	| { readonly forbidTokens: ReadonlyArray<string> }
	| { readonly forbidImportedNames: ForbiddenImportedNames }
	| { readonly promiseInExclusive: PromiseInExclusiveOptions };

/**
 * How a module is imported, as the `forms` of an `{ forbidImports }` or
 * `{ allowImports }` rule names it.
 *
 * @remarks
 * `"static"` is a declaration: `import ... from "x"`, `import "x"`,
 * `export ... from "x"` (`type`-only forms included) and TypeScript's
 * `import m = require("x")`. `"dynamic"` is an `import("x")` call with a
 * literal argument, which includes a type-position `typeof import("x")`.
 * `"require"` is any other `require("x")` call.
 *
 * @public
 */
export type ImportForm = "static" | "dynamic" | "require";

/**
 * A {@link BoundaryRule} entry that can never match, refused before anything
 * is checked, so a rule that checks nothing never reads as green.
 *
 * @public
 */
export class BoundaryRuleError extends Schema.TaggedError<BoundaryRuleError>()("BoundaryRuleError", {
	/** The rule kind the entry belongs to. */
	rule: Schema.Literals(["forbidTokens"]),
	/** The refused entry, verbatim. */
	entry: Schema.String,
	/**
	 * `quoted`: it holds a quote or a backtick, and a token never matches inside
	 * a string or template literal. `comment`: it holds `//` or `/*`, and a token
	 * never matches inside a comment. `empty`: it is the empty string.
	 */
	reason: Schema.Literals(["quoted", "comment", "empty"]),
}) {
	/** Names the entry, why it can never match, and the rule to use instead. */
	override get message(): string {
		const entry = JSON.stringify(this.entry);
		switch (this.reason) {
			case "quoted":
				return `${this.rule} entry ${entry} holds a quote, and a token never matches inside a string literal, so it can never match. An import specifier is a string literal: forbid the module with { forbidImports } instead`;
			case "comment":
				return `${this.rule} entry ${entry} holds a comment opener, and a token never matches inside a comment, so it can never match`;
			default:
				return `${this.rule} entry ${entry} is empty and can never match`;
		}
	}
}

/**
 * The names a `{ forbidImportedNames }` rule forbids, and the module they must
 * not be imported from.
 *
 * @public
 */
export interface ForbiddenImportedNames {
	/** The module specifier, matched exactly. */
	readonly from: string;
	/** The export names that must not be imported from it. `"default"` names the default export. */
	readonly names: ReadonlyArray<string>;
}

/**
 * The options of a `{ promiseInExclusive }` rule.
 *
 * @public
 */
export interface PromiseInExclusiveOptions {
	/** Names of lanes this file receives rather than binds from `Exclusive.make`, such as a parameter. */
	readonly lanes?: ReadonlyArray<string> | undefined;
}

/**
 * Options for the `process` rule.
 *
 * @public
 */
export interface ReferenceOptions {
	/**
	 * Exact tokens exempt from the `process` rule, each starting at the
	 * reference (`"process.env.MY_CONSTANT"`). `process.env.__PACKAGE_VERSION__`
	 * is always exempt: the bundler substitutes it at build time. To hold such a
	 * token to named files, forbid it with a `{ forbidTokens }` rule as well (see
	 * {@link BoundaryRule}).
	 */
	readonly ignoreTokens?: ReadonlyArray<string> | undefined;
}

/**
 * A snippet with the verdict one rule must reach on it.
 *
 * @public
 */
export interface BoundaryFixture {
	/** What the snippet exercises. */
	readonly name: string;
	/** The source text. */
	readonly source: string;
	/** The rule it is checked against. */
	readonly rule: BoundaryRule;
	/** Whether that rule must flag it. */
	readonly flagged: boolean;
}

/**
 * One place a source file breaks a {@link BoundaryRule}.
 *
 * @public
 */
export class Offence extends Schema.Class<Offence>("Offence")({
	/** The file, relative to the scanned root, with `/` separators. */
	file: Schema.String,
	/** The 1-based line. */
	line: Schema.Number,
	/** The 1-based column, in UTF-16 code units. */
	column: Schema.Number,
	/** The rule broken. */
	rule: Schema.Literals([
		"process",
		"node:process",
		"stdout-write",
		"console",
		"console-stdout",
		"forbidImports",
		"allowImports",
		"forbidTokens",
		"forbidImportedNames",
		"promiseInExclusive",
	]),
	/**
	 * What matched: the identifier, the call, the import specifier, the token,
	 * or, for `forbidImportedNames`, `<name> from <specifier>` (`*` for an
	 * `export * from`).
	 */
	detail: Schema.String,
}) {
	/** `file:line:column rule detail`, the form an assertion message reads best in. */
	get label(): string {
		return `${this.file}:${this.line}:${this.column} ${this.rule} ${this.detail}`;
	}
}

/**
 * The rule an {@link Offence} names: every string {@link BoundaryRule}, plus
 * `"forbidImports"` for any `{ forbidImports }` rule, `"allowImports"` for
 * any `{ allowImports }` rule, `"forbidTokens"` for
 * any `{ forbidTokens }` rule and `"forbidImportedNames"` for any
 * `{ forbidImportedNames }` rule and `"promiseInExclusive"` for any
 * `{ promiseInExclusive }` rule. These are the keys of
 * {@link ScanOptions.allowRules}.
 *
 * @public
 */
export type OffenceRule = Offence["rule"];

/**
 * One directory a scan walked, and how many source files it held.
 *
 * @public
 */
export class ScannedRoot extends Schema.Class<ScannedRoot>("ScannedRoot")({
	/** The directory as {@link ScanOptions.roots} named it, or {@link ScanOptions.root} when `roots` is omitted. */
	root: Schema.String,
	/** The source files found under it, `allow`ed files included. `0` means the root checked nothing. */
	fileCount: Schema.Number,
}) {}

/**
 * What a scan read and found.
 *
 * @public
 */
export class SourceScan extends Schema.Class<SourceScan>("SourceScan")({
	/**
	 * Every source file visited, relative to {@link ScanOptions.root} with `/`
	 * separators, sorted, each once however many roots reached it. Assert it is
	 * non-empty, or with several roots assert `emptyRoots` is `[]`.
	 */
	files: Schema.Array(Schema.String),
	/** Every directory walked, in the order given, with its file count. */
	roots: Schema.Array(ScannedRoot),
	/** The visited files an `allow` glob exempted from every rule. */
	allowed: Schema.Array(Schema.String),
	/** Every offence, sorted by file, then line, then column. */
	offences: Schema.Array(Offence),
	/**
	 * Every offence an `allowRules` glob waived, sorted like `offences`. Assert
	 * it is exactly what you meant to waive: a waiver that no longer waives
	 * anything, or waives more than intended, shows up here.
	 */
	waived: Schema.Array(Offence),
}) {
	/** One `file:line:column rule detail` label per offence: `[]` means clean. */
	get violations(): ReadonlyArray<string> {
		return this.offences.map((offence) => offence.label);
	}

	/** The roots that held no source file: `[]` means every root checked something. */
	get emptyRoots(): ReadonlyArray<string> {
		return this.roots.filter((root) => root.fileCount === 0).map((root) => root.root);
	}
}

/**
 * Options for {@link SourceBoundary.scan}.
 *
 * @public
 */
export interface ScanOptions extends ReferenceOptions {
	/**
	 * The directory to scan, and the base every reported file and every `allow`
	 * and `allowRules` glob is relative to.
	 */
	readonly root: string;
	/**
	 * Directories to scan instead of the whole of `root`, each relative to
	 * `root` (or absolute), such as every workspace member's `src`. Files keep
	 * their path from `root` (`packages/a/src/index.ts`), so one glob can name a
	 * file under any of them, and `SourceScan.roots` counts each root's files.
	 * A missing root fails the scan; an empty one is reported in
	 * `SourceScan.emptyRoots`. A file two roots reach is checked once.
	 */
	readonly roots?: ReadonlyArray<string> | undefined;
	/** The rules every non-allowed file must keep. */
	readonly rules: ReadonlyArray<BoundaryRule>;
	/** Globs, relative to `root` with `/` separators, naming files exempt from every rule. */
	readonly allow?: ReadonlyArray<string> | undefined;
	/**
	 * Globs per rule, matched like `allow`, naming files exempt from that one
	 * rule. A matching file is still checked against every other rule, and
	 * each offence a glob waives is reported in `SourceScan.waived`
	 * rather than dropped. The `"forbidImports"` key covers every
	 * `{ forbidImports }` rule, the `"forbidTokens"` key every
	 * `{ forbidTokens }` rule, which is how a token is confined to named files,
	 * and the `"forbidImportedNames"` key every `{ forbidImportedNames }` rule.
	 * A file `allow` matches is exempt from every rule, so nothing in it is
	 * waived.
	 */
	readonly allowRules?: { readonly [R in OffenceRule]?: ReadonlyArray<string> | undefined } | undefined;
	/**
	 * File extensions to scan. Defaults to `.ts`, `.mts`, `.cts`, `.js`,
	 * `.mjs` and `.cjs`; declaration files are always skipped.
	 */
	readonly extensions?: ReadonlyArray<string> | undefined;
}

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const byPosition = (a: Offence, b: Offence): number =>
	byCodeUnit(a.file, b.file) || a.line - b.line || a.column - b.column;

const EXEMPT: ReadonlyArray<string> = ["process.env.__PACKAGE_VERSION__"];
/**
 * The console methods Node writes to stderr. nodejs.org/api/console.html has
 * `error` and `trace` print to stderr and `warn` alias `error`; it names no
 * stream for `assert`, and a probe over a `Console` built on two capturing
 * streams sent a failing `assert` to stderr. Everything else that writes
 * (`log`, `info`, `debug`, `dir`, `dirxml`, `table`, `count`, `group`,
 * `time`) writes to stdout.
 */
const STDERR_METHODS: ReadonlySet<string> = new Set(["error", "warn", "trace", "assert"]);
const STDOUT_WRITE = /stdout\s*(?:\?\.|\.)\s*(write|end)/gu;

/** An `end(` call that passes a final chunk, which `Writable.end` writes before closing. */
const END_WITH_CHUNK = /^\s*\(\s*[^\s)]/u;

/** Whether the reference at `at` is itself a member access (`globalThis.process`), which no ignore token exempts. */
const isMemberAccess = (code: string, at: number): boolean => {
	let j = at - 1;
	while (j >= 0 && /\s/.test(code[j] ?? "")) j--;
	return code[j] === ".";
};

const processReads = (code: string, ignoreTokens: ReadonlyArray<string>): ReadonlyArray<number> =>
	references(code, "process").filter(
		(at) =>
			isMemberAccess(code, at) ||
			!ignoreTokens.some((token) => code.startsWith(token, at) && !isIdentifierChar(code[at + token.length])),
	);

const stdoutWrites = (code: string): ReadonlyArray<{ readonly at: number; readonly method: string }> =>
	[...code.matchAll(STDOUT_WRITE)]
		.map((match) => ({
			at: match.index ?? 0,
			end: (match.index ?? 0) + match[0].length,
			method: match[1] ?? "write",
		}))
		.filter(({ at, end }) => !isIdentifierChar(code[at - 1]) && code[at - 1] !== "#" && !isIdentifierChar(code[end]))
		.filter(({ end, method }) => method === "write" || END_WITH_CHUNK.test(code.slice(end)))
		.map(({ at, method }) => ({ at, method }));

/** The member directly after the reference at `at` (`console.log` → `"log"`, `console?.log` too) and its offset, or `undefined` when it is not a named member access. */
const memberAt = (
	code: string,
	at: number,
	name: string,
): { readonly name: string; readonly at: number } | undefined => {
	let j = at + name.length;
	while (j < code.length && /\s/.test(code[j] ?? "")) j++;
	if (code[j] === "?" && code[j + 1] === ".") j++;
	if (code[j] !== ".") return undefined;
	j++;
	while (j < code.length && /\s/.test(code[j] ?? "")) j++;
	let end = j;
	while (isIdentifierChar(code[end])) end++;
	return end > j ? { name: code.slice(j, end), at: j } : undefined;
};

/** The member name directly after the reference at `at`, or `undefined` when it is not a named member access. */
const memberAfter = (code: string, at: number, name: string): string | undefined => memberAt(code, at, name)?.name;

/** One token of an import or export clause, as the code view holds it. */
interface ClauseToken {
	readonly text: string;
	readonly at: number;
	/** For a string-literal name (`text` is `""`), the characters between its quotes, escapes as written. */
	readonly literal?: string;
}

/**
 * The tokens of the clause between an `import`/`export` keyword and its
 * `from`: identifiers, `{`, `}`, `,`, `*`, and a string-literal name (as
 * `""`, carrying its value from `literals`, keyed by the opening quote's
 * offset). `undefined` when anything else appears, so the text is not a
 * clause.
 */
const clauseTokens = (
	code: string,
	start: number,
	end: number,
	literals: ReadonlyMap<number, string>,
): ReadonlyArray<ClauseToken> | undefined => {
	const tokens: Array<ClauseToken> = [];
	let i = start;
	while (i < end) {
		const char = code[i] ?? "";
		if (/\s/.test(char)) {
			i++;
		} else if (isIdentifierChar(char)) {
			let j = i;
			while (j < end && isIdentifierChar(code[j])) j++;
			tokens.push({ text: code.slice(i, j), at: i });
			i = j;
		} else if (char === '"' || char === "'") {
			// The code view blanks a literal's contents and keeps its quotes.
			const close = code.indexOf(char, i + 1);
			if (close === -1 || close >= end) return undefined;
			const literal = literals.get(i);
			tokens.push(literal === undefined ? { text: '""', at: i } : { text: '""', at: i, literal });
			i = close + 1;
		} else if ("{},*".includes(char)) {
			tokens.push({ text: char, at: i });
			i++;
		} else {
			return undefined;
		}
	}
	return tokens;
};

/**
 * A TypeScript import-equals declaration ending at the `(` of its `require(`:
 * `import m = require(`, `import type m = require(` or `export import m =
 * require(`. Group 1 is the binding.
 */
const IMPORT_EQUALS =
	/(?<![\p{ID_Continue}$.])import\s+(?:type\s+)?([\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*)\s*=\s*require\s*\($/u;

/** An `import` or `export` keyword that is a statement keyword, not a member or part of a longer name. */
const CLAUSE_KEYWORD = /(?<![\p{ID_Continue}$.])(import|export)(?![\p{ID_Continue}$])/gu;

/** The last `import`/`export` keyword before `end` and its offset; `at` is `-1` when there is none. */
const clauseKeyword = (code: string, end: number): { readonly keyword: "import" | "export"; readonly at: number } => {
	let found: { readonly keyword: "import" | "export"; readonly at: number } = { keyword: "import", at: -1 };
	for (const match of code.slice(0, end).matchAll(CLAUSE_KEYWORD)) {
		found = { keyword: match[1] === "export" ? "export" : "import", at: match.index ?? -1 };
	}
	return found;
};

/**
 * The imported names of a `{ ... }` list (`a`, `a as b`, `type a`), and a
 * string-literal name (`"a" as b`, an arbitrary module namespace name) by its
 * value.
 */
const namedImports = (
	tokens: ReadonlyArray<ClauseToken>,
): ReadonlyArray<{ readonly name: string; readonly at: number }> => {
	const names: Array<{ readonly name: string; readonly at: number }> = [];
	let element: Array<ClauseToken> = [];
	const flush = (): void => {
		const [first, second] = element;
		const name = first?.text === "type" && second !== undefined && second.text !== "as" ? second : first;
		if (name !== undefined) {
			if (name.text !== '""') names.push({ name: name.text, at: name.at });
			else if (name.literal !== undefined) names.push({ name: name.literal, at: name.at });
		}
		element = [];
	};
	for (const token of tokens) {
		if (token.text === ",") flush();
		else element.push(token);
	}
	flush();
	return names;
};

/**
 * Where lexed source imports one of `rule.names` from `rule.from`: named and
 * default bindings (a string-literal name included), named re-exports and
 * `export *`, and member accesses on a namespace binding of the module —
 * `import * as m from` or the TypeScript `import m = require(...)`.
 */
const importedNameUses = (
	lexed: LexedSource,
	rule: ForbiddenImportedNames,
): ReadonlyArray<{ readonly offset: number; readonly detail: string }> => {
	const { code } = lexed;
	const forbidden = new Set(rule.names);
	const found: Array<{ readonly offset: number; readonly detail: string }> = [];
	const report = (offset: number, name: string): void => {
		found.push({ offset, detail: `${name} from ${rule.from}` });
	};
	const literalAt = new Map(lexed.literals.map((literal) => [literal.start, literal.value] as const));
	/** Report every forbidden member access on the namespace binding `binding`. */
	const namespaceMembers = (binding: string): void => {
		for (const reference of references(code, binding)) {
			const member = memberAt(code, reference, binding);
			if (member !== undefined && forbidden.has(member.name)) report(member.at, member.name);
		}
	};
	for (const literal of specifierLiterals(lexed)) {
		if (literal.value !== rule.from) continue;
		let j = literal.start - 1;
		while (j >= 0 && /\s/.test(code[j] ?? "")) j--;
		if (code[j] === "(") {
			// `import m = require("<module>")`: a namespace binding, like `import * as m`.
			// Any other `require(...)` or `import(...)` binds nothing the lexer can follow.
			const binding = IMPORT_EQUALS.exec(code.slice(0, j + 1))?.[1];
			if (binding !== undefined) namespaceMembers(binding);
			continue;
		}
		// Only `... from "<module>"` carries bindings; `import "<module>"` does not.
		if (code.slice(j - 3, j + 1) !== "from" || isIdentifierChar(code[j - 4])) continue;
		const { keyword, at } = clauseKeyword(code, j - 3);
		if (at === -1) continue;
		const tokens = clauseTokens(code, at + keyword.length, j - 3, literalAt);
		if (tokens === undefined || tokens.length === 0) continue;
		// `import type X` / `export type { X }`: the modifier, not a binding named `type`.
		const rest = tokens[0]?.text === "type" && tokens.length > 1 && tokens[1]?.text !== "," ? tokens.slice(1) : tokens;
		const open = rest.findIndex((token) => token.text === "{");
		const close = rest.findIndex((token) => token.text === "}");
		if (open !== -1 && close > open) {
			for (const { name, at: nameAt } of namedImports(rest.slice(open + 1, close))) {
				if (forbidden.has(name)) report(nameAt, name);
			}
		}
		const star = rest.findIndex((token) => token.text === "*");
		if (keyword === "export") {
			// `export * from` and `export * as ns from` hand on every name, the forbidden ones included.
			if (star !== -1 && forbidden.size > 0) report(rest[star]?.at ?? at, "*");
			continue;
		}
		const first = rest[0];
		if (first !== undefined && first.text !== "{" && first.text !== "*" && forbidden.has("default")) {
			report(first.at, "default");
		}
		const namespace = star === -1 || rest[star + 1]?.text !== "as" ? undefined : rest[star + 2];
		if (namespace === undefined || !isIdentifierChar(namespace.text[0])) continue;
		namespaceMembers(namespace.text);
	}
	return found;
};

/**
 * Every offset where `token` appears in `code` as whole text: a token that
 * starts with an identifier character must not continue one (nor follow `#`),
 * and one that ends with an identifier character must not run into another.
 */
const tokenOccurrences = (code: string, token: string): ReadonlyArray<number> => {
	if (token.length === 0) return [];
	const guardStart = isIdentifierChar(token[0]);
	const guardEnd = isIdentifierChar(token[token.length - 1]);
	const found: Array<number> = [];
	for (let at = code.indexOf(token); at !== -1; at = code.indexOf(token, at + 1)) {
		if (guardStart && (isIdentifierChar(code[at - 1]) || code[at - 1] === "#")) continue;
		if (guardEnd && isIdentifierChar(code[at + token.length])) continue;
		found.push(at);
	}
	return found;
};

/**
 * A relative specifier with its `.` and `..` segments folded lexically, so it
 * names where it lands: `./../x` is `../x` and `./a/../b` is `./b`. A
 * specifier that is not relative is returned as given.
 */
const normalizeRelative = (specifier: string): string => {
	if (!specifier.startsWith("./") && !specifier.startsWith("../")) return specifier;
	const out: Array<string> = [];
	let up = 0;
	const segments = specifier.split("/");
	for (const [index, segment] of segments.entries()) {
		if (segment === "." || (segment === "" && index < segments.length - 1)) continue;
		if (segment === "..") {
			if (out.length > 0) out.pop();
			else up += 1;
			continue;
		}
		out.push(segment);
	}
	const head = up > 0 ? Array.from({ length: up }, () => "..").join("/") : ".";
	return out.length === 0 ? `${head}/` : `${head}/${out.join("/")}`;
};

/** Whether `specifier`, a relative one folded first, matches an `{ forbidImports }` or `{ allowImports }` entry. */
const matchesEntry = (entry: string, raw: string): boolean => {
	const specifier = normalizeRelative(raw);
	return entry.endsWith("*")
		? specifier.startsWith(entry.slice(0, -1))
		: specifier === entry || specifier.startsWith(`${entry}/`);
};

/** The first `{ forbidTokens }` entry in `rules` that can never match, as the error that refuses it. */
const unmatchableEntry = (rules: ReadonlyArray<BoundaryRule>): BoundaryRuleError | undefined => {
	for (const rule of rules) {
		if (typeof rule === "string" || !("forbidTokens" in rule)) continue;
		for (const entry of rule.forbidTokens) {
			const reason =
				entry.length === 0
					? "empty"
					: /["'`]/u.test(entry)
						? "quoted"
						: entry.includes("//") || entry.includes("/*")
							? "comment"
							: undefined;
			if (reason !== undefined) return BoundaryRuleError.make({ rule: "forbidTokens", entry, reason });
		}
	}
	return undefined;
};

const isNodeModule = (specifier: string, module: string): boolean =>
	[module, `node:${module}`].some((name) => specifier === name || specifier.startsWith(`${name}/`));

const LANE_BINDING =
	/(?<![\p{ID_Continue}$.#])(?:const|let|var)\s+([\p{ID_Start}$_][\p{ID_Continue}$]*)\s*=\s*(?:(?:yield\s*\*|await)\s*)?Exclusive\s*\.\s*make(?![\p{ID_Continue}$])/gu;
const PROMISE_CALL =
	/(?<![\p{ID_Continue}$.#])Effect\s*\.\s*(promise|runPromiseExit|runPromise)\s*(?:<[^()]*>\s*)?\(/gu;

/** Where `code` calls `<lane>.run(`, as the offsets just inside the opening paren and of the matching close (end of text when unbalanced). */
const runSpans = (code: string, lane: string): ReadonlyArray<{ readonly from: number; readonly to: number }> => {
	const call = new RegExp(
		`(?<![\\p{ID_Continue}$.#])${lane.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}\\s*(?:\\?\\.|\\.)\\s*run\\s*\\(`,
		"gu",
	);
	return [...code.matchAll(call)].map((match) => {
		const from = (match.index ?? 0) + match[0].length;
		let depth = 1;
		let to = from;
		for (; to < code.length && depth > 0; to++) {
			if (code[to] === "(") depth++;
			else if (code[to] === ")") depth--;
		}
		return { from, to };
	});
};

/** Every `Effect.promise(` or `Effect.runPromise(` lexically inside a `<lane>.run(` call, for each lane the file binds from `Exclusive.make` or `lanes` names. */
const promisesInLanes = (
	code: string,
	lanes: ReadonlyArray<string>,
): ReadonlyArray<{ readonly offset: number; readonly detail: string }> => {
	const names = new Set([...[...code.matchAll(LANE_BINDING)].map((match) => match[1] ?? ""), ...lanes]);
	names.delete("");
	const found = new Map<number, string>();
	for (const lane of names) {
		for (const { from, to } of runSpans(code, lane)) {
			for (const call of code.slice(from, to).matchAll(PROMISE_CALL)) {
				const offset = from + (call.index ?? 0);
				if (!found.has(offset)) found.set(offset, `${lane}.run: Effect.${call[1]}`);
			}
		}
	}
	return [...found].map(([offset, detail]) => ({ offset, detail }));
};

const FIXTURES: ReadonlyArray<BoundaryFixture> = [
	{ name: "process: destructuring", source: "const { env } = process;", rule: "process", flagged: true },
	{ name: "process: bracket access", source: 'const env = process["env"];', rule: "process", flagged: true },
	{
		name: "process: a member of globalThis",
		source: "const cwd = globalThis.process?.cwd();",
		rule: "process",
		flagged: true,
	},
	{
		name: "process: a template substitution",
		source: "const where = `cwd: ${process.cwd()}`;",
		rule: "process",
		flagged: true,
	},
	{
		name: "process: after a string holding a comment opener",
		source: 'const open = "/*"; const argv = process.argv; const close = "*/";',
		rule: "process",
		flagged: true,
	},
	{
		name: "process: after a regex holding a quote",
		source: 'const re = /"/; const argv = process.argv; const q = "x";',
		rule: "process",
		flagged: true,
	},
	{
		name: "process: after a division",
		source: "const half = total / 2; const argv = process.argv; const r = 1 / 4;",
		rule: "process",
		flagged: true,
	},
	{ name: "process: a comment", source: "// process.exit(1)\n/* process.cwd() */", rule: "process", flagged: false },
	{ name: "process: a string", source: 'const label = "process.env";', rule: "process", flagged: false },
	{
		name: "process: template text",
		source: "const help = `run process.exit to quit`;",
		rule: "process",
		flagged: false,
	},
	{ name: "process: a regex literal", source: "const re = /process\\.env/g;", rule: "process", flagged: false },
	{
		name: "process: a member of another object",
		source: "const pid = child.process;",
		rule: "process",
		flagged: false,
	},
	{
		name: "process: the build-time version constant",
		source: "const version = process.env.__PACKAGE_VERSION__;",
		rule: "process",
		flagged: false,
	},
	// The lexer-ambiguity corpus: each snippet once hid a real read (or invented one).
	{
		name: "process: the version constant reached through globalThis",
		source: "const version = globalThis.process.env.__PACKAGE_VERSION__;",
		rule: "process",
		flagged: true,
	},
	{
		name: "process: after a non-null assertion divided",
		source: "const y = x! / 2; const a = process.argv; const b = 1 / 4;",
		rule: "process",
		flagged: true,
	},
	{
		name: "process: after a postfix increment divided",
		source: "const y = i++ / 2; const a = process.argv; const b = 1 / 4;",
		rule: "process",
		flagged: true,
	},
	{
		name: "process: after a call divided",
		source: "const y = f(x) / 2; const a = process.argv; const b = 1 / 4;",
		rule: "process",
		flagged: true,
	},
	{
		name: "process: after a regex that follows an if condition",
		source: "if (x) /\\/*/.test(s);\nconst a = process.argv;\n/* c */",
		rule: "process",
		flagged: true,
	},
	{ name: "process: a ternary branch", source: "const p = ok ? process : fallback;", rule: "process", flagged: true },
	{ name: "process: an object-literal key", source: "const o = { process: 1 };", rule: "process", flagged: false },
	{ name: "process: a type member", source: "interface I { process?: string }", rule: "process", flagged: false },
	{
		name: "node:process: a static import",
		source: 'import { env } from "node:process";',
		rule: "node:process",
		flagged: true,
	},
	{
		name: "node:process: a dynamic import",
		source: 'const p = await import("process");',
		rule: "node:process",
		flagged: true,
	},
	{
		name: "node:process: a string that is not a specifier",
		source: 'const s = "node:process";',
		rule: "node:process",
		flagged: false,
	},
	{
		name: "node:process: an unrelated specifier",
		source: 'import { ChildProcess } from "effect/process";',
		rule: "node:process",
		flagged: false,
	},
	{ name: "stdout-write: a direct write", source: 'process.stdout.write("x");', rule: "stdout-write", flagged: true },
	{
		name: "stdout-write: an end with a chunk",
		source: 'process.stdout.end("x");',
		rule: "stdout-write",
		flagged: true,
	},
	{
		name: "stdout-write: an end without a chunk",
		source: "process.stdout.end();",
		rule: "stdout-write",
		flagged: false,
	},
	{ name: "stdout-write: a string", source: 'const s = "stdout.write";', rule: "stdout-write", flagged: false },
	{ name: "console: console.log", source: 'console.log("x");', rule: "console", flagged: true },
	{ name: "console: console.error", source: "console.error(e);", rule: "console", flagged: true },
	{
		name: "console: the Console service",
		source: "const current = yield* Console.Console;",
		rule: "console",
		flagged: false,
	},
	{ name: "console-stdout: console.log", source: 'console.log("x");', rule: "console-stdout", flagged: true },
	{ name: "console-stdout: a bare alias", source: "const c = console;", rule: "console-stdout", flagged: true },
	{ name: "console-stdout: console.error", source: "console.error(e);", rule: "console-stdout", flagged: false },
	{
		name: "console-stdout: a stderr method through globalThis",
		source: 'globalThis.console.warn("x");',
		rule: "console-stdout",
		flagged: false,
	},
	{
		name: "console-stdout: the Console service",
		source: "const current = yield* Console.Console;",
		rule: "console-stdout",
		flagged: false,
	},
	{
		name: "forbidImports: a platform package",
		source: 'import { NodeServices } from "@effect/platform-node";',
		rule: { forbidImports: ["@effect/platform*"] },
		flagged: true,
	},
	{
		name: "forbidImports: a commented-out import",
		source: '// import { NodeServices } from "@effect/platform-node";',
		rule: { forbidImports: ["@effect/platform*"] },
		flagged: false,
	},
	{
		name: "forbidTokens: the build-time version constant",
		source: "export const version = process.env.__PACKAGE_VERSION__;",
		rule: { forbidTokens: ["process.env.__PACKAGE_VERSION__"] },
		flagged: true,
	},
	{
		name: "forbidTokens: the token reached through globalThis",
		source: "const version = globalThis.process.env.__PACKAGE_VERSION__;",
		rule: { forbidTokens: ["process.env.__PACKAGE_VERSION__"] },
		flagged: true,
	},
	{
		name: "forbidTokens: a string and a comment",
		source: 'const s = "process.env.__PACKAGE_VERSION__"; // process.env.__PACKAGE_VERSION__',
		rule: { forbidTokens: ["process.env.__PACKAGE_VERSION__"] },
		flagged: false,
	},
	{
		name: "forbidTokens: a longer identifier",
		source: "const v = process.env.__PACKAGE_VERSION__X;",
		rule: { forbidTokens: ["process.env.__PACKAGE_VERSION__"] },
		flagged: false,
	},
	{
		name: "forbidTokens: the tail of a longer identifier",
		source: "const v = xprocess.env.__PACKAGE_VERSION__;",
		rule: { forbidTokens: ["process.env.__PACKAGE_VERSION__"] },
		flagged: false,
	},
	{
		name: "forbidTokens: after a variable named of, divided",
		source: "const of = 8; const x = of / 2; const v = process.env.__PACKAGE_VERSION__; const y = 8 / 2;",
		rule: { forbidTokens: ["process.env.__PACKAGE_VERSION__"] },
		flagged: true,
	},
	{
		name: "forbidImportedNames: an aliased named import",
		source: 'import { AppConfig, App as Application } from "@effected/app";',
		rule: { forbidImportedNames: { from: "@effected/app", names: ["App"] } },
		flagged: true,
	},
	{
		name: "forbidImportedNames: a member of a namespace import",
		source: 'import * as app from "@effected/app";\nconst layer = app.App.layer;',
		rule: { forbidImportedNames: { from: "@effected/app", names: ["App"] } },
		flagged: true,
	},
	{
		name: "forbidImportedNames: a named re-export",
		source: 'export { type AppStore } from "@effected/app";',
		rule: { forbidImportedNames: { from: "@effected/app", names: ["AppStore"] } },
		flagged: true,
	},
	{
		name: "forbidImportedNames: an allowed name and an allowed namespace member",
		source: 'import { AppConfig } from "@effected/app";\nimport * as app from "@effected/app";\napp.AppConfig;',
		rule: { forbidImportedNames: { from: "@effected/app", names: ["App"] } },
		flagged: false,
	},
	{
		name: "forbidImportedNames: the name from another module, and in a comment",
		source: 'import { App } from "./App.js"; // import { App } from "@effected/app";',
		rule: { forbidImportedNames: { from: "@effected/app", names: ["App"] } },
		flagged: false,
	},
	{
		name: "forbidImportedNames: a string-literal import name",
		source: 'import { "App" as Application } from "@effected/app";',
		rule: { forbidImportedNames: { from: "@effected/app", names: ["App"] } },
		flagged: true,
	},
	{
		name: "forbidImportedNames: a member of an import-equals binding",
		source: 'import app = require("@effected/app");\nconst layer = app.App.layer;',
		rule: { forbidImportedNames: { from: "@effected/app", names: ["App"] } },
		flagged: true,
	},
	{
		name: "forbidImportedNames: an allowed member of an import-equals binding",
		source: 'import app = require("@effected/app");\nconst config = app.AppConfig;',
		rule: { forbidImportedNames: { from: "@effected/app", names: ["App"] } },
		flagged: false,
	},
	{
		name: "forbidImportedNames: a local alias named like a forbidden name",
		source: 'import { AppConfig as App } from "@effected/app";',
		rule: { forbidImportedNames: { from: "@effected/app", names: ["App"] } },
		flagged: false,
	},
	{
		name: "promiseInExclusive: Effect.promise in a lane body",
		source: 'const lane = yield* Exclusive.make;\nlane.run(Effect.promise(() => f()), { timeout: "1s" });',
		rule: { promiseInExclusive: {} },
		flagged: true,
	},
	{
		name: "promiseInExclusive: Effect.promise nested in Effect.gen in a lane body",
		source:
			"const lane = yield* Exclusive.make;\nlane.run(Effect.gen(function* () { yield* Effect.promise(() => f()); }), { timeout: 1 });",
		rule: { promiseInExclusive: {} },
		flagged: true,
	},
	{
		name: "promiseInExclusive: Effect.runPromise in a lane body",
		source: "const lane = yield* Exclusive.make;\nlane.run(Effect.sync(() => Effect.runPromise(g)), { timeout: 1 });",
		rule: { promiseInExclusive: {} },
		flagged: true,
	},
	{
		name: "promiseInExclusive: Effect.promise with a type argument in a lane body",
		source: "const lane = yield* Exclusive.make;\nlane.run(Effect.promise<void>(() => f()), { timeout: 1 });",
		rule: { promiseInExclusive: {} },
		flagged: true,
	},
	{
		name: "promiseInExclusive: Effect.runPromiseExit in a lane body",
		source:
			"const lane = yield* Exclusive.make;\nlane.run(Effect.sync(() => Effect.runPromiseExit(g)), { timeout: 1 });",
		rule: { promiseInExclusive: {} },
		flagged: true,
	},
	{
		name: "promiseInExclusive: a lane passed in and named in lanes",
		source: "lane.run(Effect.promise(() => f()), { timeout: 1 });",
		rule: { promiseInExclusive: { lanes: ["lane"] } },
		flagged: true,
	},
	{
		name: "promiseInExclusive: Exclusive.promise in a lane body",
		source: "const lane = yield* Exclusive.make;\nlane.run(Exclusive.promise(lane, (s) => f(s)), { timeout: 1 });",
		rule: { promiseInExclusive: {} },
		flagged: false,
	},
	{
		name: "promiseInExclusive: Effect.promise after the run call closes",
		source:
			"const lane = yield* Exclusive.make;\nlane.run(body, { timeout: 1 });\nconst p = Effect.promise(() => f());",
		rule: { promiseInExclusive: {} },
		flagged: false,
	},
	{
		name: "promiseInExclusive: the call named in a string",
		source: 'const lane = yield* Exclusive.make;\nlane.run(Effect.succeed("Effect.promise(x)"), { timeout: 1 });',
		rule: { promiseInExclusive: {} },
		flagged: false,
	},
	{
		name: "promiseInExclusive: the call named in a comment",
		source: "const lane = yield* Exclusive.make;\nlane.run(body /* Effect.promise(x) */, { timeout: 1 });",
		rule: { promiseInExclusive: {} },
		flagged: false,
	},
	{
		name: "promiseInExclusive: a receiver nothing binds from Exclusive.make",
		source: "other.run(Effect.promise(() => f()), { timeout: 1 });",
		rule: { promiseInExclusive: {} },
		flagged: false,
	},
	{
		name: "forbidTokens: a private field",
		source: "const v = this.#process.env.__PACKAGE_VERSION__;",
		rule: { forbidTokens: ["process.env.__PACKAGE_VERSION__"] },
		flagged: false,
	},
	{
		name: "forbidTokens: an object-literal key",
		source: "const o = { process: 1 };",
		rule: { forbidTokens: ["process"] },
		flagged: true,
	},
	{
		name: "allowImports: a module outside the list",
		source: 'import { Effect } from "effect";\nimport { chunk } from "lodash";',
		rule: { allowImports: ["effect", "./*"] },
		flagged: true,
	},
	{
		name: "allowImports: a listed module, its subpath and a sibling file",
		source: 'import { Effect } from "effect";\nimport * as Schema from "effect/Schema";\nimport { a } from "./a.js";',
		rule: { allowImports: ["effect", "./*"] },
		flagged: false,
	},
	{
		name: "allowImports: a parent file outside a sibling-only list",
		source: 'import { a } from "../a.js";',
		rule: { allowImports: ["./*"] },
		flagged: true,
	},
	{
		name: "forbidImports: the static form of a static-only rule",
		source: 'import { start } from "./telemetry.js";',
		rule: { forbidImports: ["./telemetry.js"], forms: ["static"] },
		flagged: true,
	},
	{
		name: "forbidImports: a dynamic import under a static-only rule",
		source: 'const { start } = await import("./telemetry.js");',
		rule: { forbidImports: ["./telemetry.js"], forms: ["static"] },
		flagged: false,
	},
	{
		name: "forbidImports: the dynamic form of a dynamic-only rule",
		source: 'const { start } = await import("./telemetry.js");',
		rule: { forbidImports: ["./telemetry.js"], forms: ["dynamic"] },
		flagged: true,
	},
	{
		name: "forbidImports: a static re-export under a dynamic-only rule",
		source: 'export { start } from "./telemetry.js";',
		rule: { forbidImports: ["./telemetry.js"], forms: ["dynamic"] },
		flagged: false,
	},
	{
		name: "forbidImports: an import-equals declaration is static",
		source: 'import telemetry = require("./telemetry.js");',
		rule: { forbidImports: ["./telemetry.js"], forms: ["static"] },
		flagged: true,
	},
	{
		name: "forbidImports: an import-equals declaration is not a require call",
		source: 'import telemetry = require("./telemetry.js");',
		rule: { forbidImports: ["./telemetry.js"], forms: ["require"] },
		flagged: false,
	},
	{
		name: "forbidImports: a require call under a require-only rule",
		source: 'const telemetry = require("./telemetry.js");',
		rule: { forbidImports: ["./telemetry.js"], forms: ["require"] },
		flagged: true,
	},
];

/**
 * Source-text boundary checks: which files read `process`, import a forbidden
 * module, or write to stdout or the console.
 *
 * @remarks
 * Every check runs over one lexer pass that separates code from comments,
 * strings, template text and regex bodies, so `process` in prose, in a string
 * or in an embedded script's template text never counts, and a `/*` inside a
 * string never hides the code behind it. A `/` after an operand divides (an
 * identifier, `)`, `]`, a postfix `++`/`--` or a non-null `!`), while one after
 * an operator, a keyword or the `)` of an `if`/`while`/`for`/`with` condition
 * opens a regex. An object-literal key or type member named `process`
 * (`{ process: 1 }`) is not a read.
 *
 * It is a lexer, not a type checker, and these misses are known:
 *
 * - there is no scope analysis, so ANY local binding named `process` or
 *   `console` is flagged like the global: a parameter
 *   (`(process: Handle) => process.kill()`), a variable, a label, or an
 *   unannotated class field (`process = 1`). An annotated class field
 *   (`process: T`) reads as a type member and is spared. Prefer renaming the
 *   binding; otherwise waive that one rule for the file with an
 *   `allowRules` glob, which leaves every other rule in force and reports
 *   what it waived. An `allow` glob exempts the file from every rule;
 *
 * - a computed access through a string key (`globalThis["process"]`) and a
 *   destructuring of a global (`const { process: p } = globalThis`) are not seen;
 *
 * - a regex literal directly after a block-closing `}` reads as a division, so
 *   a quote or `/*` inside it can hide the code after it;
 *
 * - JSX text reads as code;
 *
 * - a variable named `yield` or `await` in a sloppy-mode script reads as the
 *   keyword, so a `/` after it opens a regex (module and strict code reserve
 *   both words);
 *
 * - `forbidImports: ["node:*"]` does not catch a bare built-in such as
 *   `"fs"` (see {@link BoundaryRule});
 *
 * - `{ forbidImportedNames }` reads static `import` and `export ... from`
 *   clauses and member accesses on a namespace binding (an `import * as m` or
 *   an `import m = require(...)`). It does not see a
 *   name taken from a dynamic `import()` or a plain `require()` call
 *   (`const { App } = await import(...)`), a computed member (`m["App"]`), a
 *   string-literal name written with an escape (`"\u0041pp"` reads as its
 *   escaped text, not `App`), a
 *   destructuring of a namespace binding (`const { App } = m`), or a
 *   namespace binding passed on whole. Without scope analysis, a local that
 *   shadows the namespace binding's name is read as the binding.
 *
 * Assert on {@link SourceBoundary.verifyFixtures} beside your own scan: it
 * proves the scanner you are trusting still flags what it must and spares
 * what it must.
 *
 * @example
 * ```ts
 * import { SourceBoundary } from "@effected/workspaces/testing";
 *
 * const offences = SourceBoundary.check("src/a.ts", "const { env } = process;", ["process"]);
 * const clean = SourceBoundary.verifyFixtures().length === 0;
 * console.log(offences.map((offence) => offence.label), clean);
 * // => [ 'src/a.ts:1:17 process process' ] true
 * ```
 *
 * @public
 */
export class SourceBoundary {
	private constructor() {}

	/** `text` with every comment blanked to spaces; strings, templates and regexes untouched, length and line breaks kept. */
	static readonly stripComments = (text: string): string => lex(text).withoutComments;

	/** Whether `text` reads the global `process` in code (see {@link BoundaryRule}). */
	static readonly referencesProcess = (text: string, options?: ReferenceOptions): boolean =>
		processReads(lex(text).code, [...EXEMPT, ...(options?.ignoreTokens ?? [])]).length > 0;

	/**
	 * Every module specifier `text` imports: static, side-effect, re-export, type-only, `import(...)` with a literal, and `require(...)`.
	 *
	 * @remarks
	 * One entry per occurrence, in source order: a module imported twice appears twice. Wrap the result in
	 * `new Set(...)` for the set of modules.
	 */
	static readonly importSpecifiers = (text: string): ReadonlyArray<string> =>
		specifierLiterals(lex(text)).map((literal) => literal.value);

	/**
	 * The rule for platform-free code: every Node built-in, bare or `node:`-prefixed, and `@effect/platform*`.
	 *
	 * @remarks
	 * Pass `builtinModules` from `node:module` as `builtins`; no list ships here because it would drift with Node
	 * releases. A bare-name list also forbids npm packages that share a built-in's name (`events`, `buffer`,
	 * `punycode`).
	 */
	static readonly platformFree = (builtins: ReadonlyArray<string>): BoundaryRule => ({
		forbidImports: ["node:*", "@effect/platform*", ...builtins],
	});

	/** Whether `text` imports the Node built-in `module`, in either its `node:` or bare form. */
	static readonly importsNode = (text: string, module: string): boolean =>
		SourceBoundary.importSpecifiers(text).some((specifier) => isNodeModule(specifier, module));

	/**
	 * Every place `text` breaks one of `rules`, in source order, attributed to `file`.
	 *
	 * @remarks
	 * A `{ forbidTokens }` entry matches its exact text in code only: comments,
	 * strings, template text and regex bodies are blanked first, so a token that
	 * itself contains a string literal never matches, and whitespace inside a
	 * token must match byte for byte. A token that starts with an identifier
	 * character does not match inside a longer identifier or after `#`, and one
	 * that ends with one does not match when an identifier character follows.
	 * A member access is still a match: `globalThis.process.env.X` contains the
	 * token `process.env.X`. A token listed twice is reported once. A token with
	 * no identifier character at either end (`"=>"`, `"?."`) has no edge guard,
	 * so it matches inside longer punctuation, and consecutive matches of it can
	 * overlap. An object-literal key and a type member are code, so a token
	 * matches them.
	 *
	 * Throws a {@link BoundaryRuleError} when a `{ forbidTokens }` entry can
	 * never match (it holds a quote, a backtick or a comment opener, or is
	 * empty), before checking anything.
	 */
	static readonly check = (
		file: string,
		text: string,
		rules: ReadonlyArray<BoundaryRule>,
		options?: ReferenceOptions,
	): ReadonlyArray<Offence> => {
		const unmatchable = unmatchableEntry(rules);
		if (unmatchable !== undefined) throw unmatchable;
		const lexed = lex(text);
		const at = locate(text);
		const specifiers = specifierImports(lexed);
		const found: Array<{ readonly offset: number; readonly rule: Offence["rule"]; readonly detail: string }> = [];
		for (const rule of rules) {
			if (rule === "process") {
				for (const offset of processReads(lexed.code, [...EXEMPT, ...(options?.ignoreTokens ?? [])])) {
					found.push({ offset, rule, detail: "process" });
				}
			} else if (rule === "node:process") {
				for (const { literal } of specifiers) {
					if (isNodeModule(literal.value, "process"))
						found.push({ offset: literal.start, rule, detail: literal.value });
				}
			} else if (rule === "stdout-write") {
				for (const { at, method } of stdoutWrites(lexed.code))
					found.push({ offset: at, rule, detail: `stdout.${method}` });
			} else if (rule === "console") {
				for (const offset of references(lexed.code, "console")) found.push({ offset, rule, detail: "console" });
			} else if (rule === "console-stdout") {
				for (const offset of references(lexed.code, "console")) {
					const member = memberAfter(lexed.code, offset, "console");
					if (member !== undefined && STDERR_METHODS.has(member)) continue;
					found.push({ offset, rule, detail: member === undefined ? "console" : `console.${member}` });
				}
			} else if ("forbidImportedNames" in rule) {
				for (const { offset, detail } of importedNameUses(lexed, rule.forbidImportedNames)) {
					found.push({ offset, rule: "forbidImportedNames", detail });
				}
			} else if ("promiseInExclusive" in rule) {
				for (const { offset, detail } of promisesInLanes(lexed.code, rule.promiseInExclusive.lanes ?? [])) {
					found.push({ offset, rule: "promiseInExclusive", detail });
				}
			} else if ("forbidTokens" in rule) {
				for (const token of new Set(rule.forbidTokens)) {
					for (const offset of tokenOccurrences(lexed.code, token))
						found.push({ offset, rule: "forbidTokens", detail: token });
				}
			} else {
				const forms = rule.forms === undefined ? undefined : new Set(rule.forms);
				const allow = "allowImports" in rule;
				const entries = allow ? rule.allowImports : rule.forbidImports;
				for (const { literal, form } of specifiers) {
					if (forms !== undefined && !forms.has(form)) continue;
					if (entries.some((entry) => matchesEntry(entry, literal.value)) !== allow) {
						found.push({
							offset: literal.start,
							rule: allow ? "allowImports" : "forbidImports",
							detail: literal.value,
						});
					}
				}
			}
		}
		return found
			.sort((a, b) => a.offset - b.offset)
			.map(({ offset, rule, detail }) => Offence.make({ file, ...at(offset), rule, detail }));
	};

	/**
	 * Check every source file under `root`, or under each of `roots`, against `rules`.
	 *
	 * @remarks
	 * A `{ forbidTokens }` entry that can never match fails the scan with a
	 * {@link BoundaryRuleError} before any file is read.
	 *
	 * Walks with the shared source walker (`internal/sourceWalk.ts`, which the
	 * `ImportGraph` checks also use): each real directory is visited once (via
	 * `realPath`), so a symlink loop terminates and a linked directory is not
	 * scanned twice, and `node_modules` is never entered. Paths come back relative
	 * and `/`-separated whatever the platform's separator, and that is also
	 * what `allow` globs match against. A missing root fails; it never scans
	 * nothing. A dangling symlink under the root is skipped, having nothing to
	 * scan; any other entry that cannot be read fails the scan.
	 *
	 * With `roots`, each root is walked the same way and its file count lands in
	 * `SourceScan.roots`; assert `emptyRoots` is `[]` so a root that names an
	 * empty directory cannot pass vacuously.
	 *
	 * @example
	 * ```ts
	 * import * as NodeServices from "@effect/platform-node/NodeServices";
	 * import { SourceBoundary } from "@effected/workspaces/testing";
	 * import { Effect } from "effect";
	 *
	 * const scan = SourceBoundary.scan({
	 *   root: "/repo/packages/engine/src",
	 *   rules: ["process", "node:process", { forbidImports: ["node:*", "@effect/platform*"] }],
	 * }).pipe(Effect.provide(NodeServices.layer));
	 * ```
	 *
	 * @example
	 * ```ts
	 * import * as NodeServices from "@effect/platform-node/NodeServices";
	 * import { SourceBoundary } from "@effected/workspaces/testing";
	 * import { Effect } from "effect";
	 *
	 * // No member but packages/cli imports the telemetry module.
	 * const scan = SourceBoundary.scan({
	 *   root: "/repo",
	 *   roots: ["packages/cli/src", "packages/engine/src", "packages/mcp/src"],
	 *   rules: [{ forbidImports: ["@acme/telemetry"] }],
	 *   allow: ["packages/cli/src/**"],
	 * }).pipe(Effect.provide(NodeServices.layer));
	 * ```
	 */
	static readonly scan = Effect.fn("effected.workspaces.SourceBoundary.scan")(function* (options: ScanOptions) {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const unmatchable = unmatchableEntry(options.rules);
		if (unmatchable !== undefined) return yield* Effect.fail(unmatchable);
		const allow = yield* GlobSet.compile(options.allow ?? []);
		const allowRules = new Map<string, GlobSet.GlobSet>();
		for (const [rule, patterns] of Object.entries(options.allowRules ?? {})) {
			if (patterns !== undefined) allowRules.set(rule, yield* GlobSet.compile(patterns));
		}
		const files: Array<string> = [];
		const allowed: Array<string> = [];
		const offences: Array<Offence> = [];
		const waived: Array<Offence> = [];
		const roots: Array<ScannedRoot> = [];
		const seen = new Set<string>();
		for (const root of options.roots ?? [options.root]) {
			const directory = path.isAbsolute(root) ? root : path.join(options.root, root);
			// Files stay relative to `root`, so one set of globs covers every root.
			const prefix = path.relative(options.root, directory).split(path.sep).join("/");
			const walked = yield* walkSources({ root: directory, extensions: options.extensions ?? DEFAULT_EXTENSIONS });
			roots.push(ScannedRoot.make({ root, fileCount: walked.length }));
			for (const source of walked) {
				const file = prefix === "" ? source.file : `${prefix}/${source.file}`;
				if (seen.has(file)) continue;
				seen.add(file);
				files.push(file);
				if (allow.matches(file)) {
					allowed.push(file);
					continue;
				}
				const text = yield* fs.readFileString(source.path);
				for (const offence of SourceBoundary.check(file, text, options.rules, options)) {
					(allowRules.get(offence.rule)?.matches(file) === true ? waived : offences).push(offence);
				}
			}
		}
		return SourceScan.make({
			files: files.sort(byCodeUnit),
			roots,
			allowed: allowed.sort(byCodeUnit),
			offences: offences.sort(byPosition),
			waived: waived.sort(byPosition),
		});
	}, SpanSeal.seal);

	/** The shipped positive- and negative-control snippets, at least one of each per rule kind. */
	static readonly fixtures: ReadonlyArray<BoundaryFixture> = FIXTURES;

	/** The names of shipped fixtures the scanner gets wrong; `[]` means it still flags and spares what it must. */
	static readonly verifyFixtures = (): ReadonlyArray<string> =>
		FIXTURES.filter(
			(fixture) => SourceBoundary.check("fixture.ts", fixture.source, [fixture.rule]).length > 0 !== fixture.flagged,
		).map((fixture) => `${fixture.flagged ? "missed" : "false positive"}: ${fixture.name}`);
}
