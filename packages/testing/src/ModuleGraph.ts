import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

/**
 * Reads one module's text. {@link ModuleGraph.walk} reads the disk by default; {@link ModuleGraph.files} is the
 * in-memory reader for a mutation control.
 */
export type ModuleGraphRead = (file: string) => string;

/**
 * Options for {@link ModuleGraph.walk} and {@link ModuleGraph.specifiers}.
 */
export interface ModuleGraphOptions {
	/**
	 * Reads a module's text. Defaults to the disk, which throws for a file that is not there, so a relative import
	 * the walk cannot follow fails the test rather than reading as clean. Pass {@link ModuleGraph.files} for a
	 * mutation control.
	 */
	readonly read?: ModuleGraphRead;
	/**
	 * The extension a relative `.js` specifier is read as. Unset, a specifier is read as written, which is right for a
	 * built `dist` graph; `".ts"` walks `src/`, whose imports name the `.js` they compile to, and `".d.ts"` walks a
	 * built package's declaration files.
	 */
	readonly extension?: ".ts" | ".d.ts";
	/** Whether a dynamic `import("<literal>")` is an edge. Defaults to `true`; `false` walks the static graph alone. */
	readonly dynamic?: boolean;
	/**
	 * Whether an `import type` or `export type` statement is an edge. Defaults to `true`; `false` walks only what
	 * runs, since the compiler erases those statements. An inline `import { type A }` always counts: the statement
	 * still loads its module.
	 */
	readonly typeImports?: boolean;
}

/**
 * What {@link ModuleGraph.walk} reached from an entry.
 */
export interface ModuleGraphResult {
	/** Every module the walk read, the entry included, as absolute paths, sorted. */
	readonly modules: ReadonlyArray<string>;
	/**
	 * Every bare specifier a reached module loads (`effect`, `effect/http`, `node:fs`), sorted, a core Effect module
	 * folded into `effect` ({@link ModuleGraph.foldCoreModule}): the reachable closure a dependency check reads
	 * ("does the root entry reach `yaml`?"). Walk with
	 * `typeImports: false` for what loads at run time alone; {@link ModuleGraph.nodeImports} names the module each
	 * `node:` one sits in.
	 */
	readonly packages: ReadonlyArray<string>;
	/** Each reached module's own specifiers, as written, in source order: for naming the file an offender sits in. */
	readonly imports: ReadonlyMap<string, ReadonlyArray<string>>;
}

/** The words after which a `/` starts a regular expression rather than dividing. */
const REGEX_AFTER_WORD = new Set([
	"await",
	"case",
	"delete",
	"do",
	"else",
	"in",
	"instanceof",
	"new",
	"of",
	"return",
	"throw",
	"typeof",
	"void",
	"yield",
]);
const IDENTIFIER = /[\w$]/;

/** One string literal's value and the offset of its opening quote. */
interface Literal {
	readonly start: number;
	readonly value: string;
}

/**
 * Lexes `text` into its code with every comment, string and template body blanked to spaces (newlines kept, so
 * offsets hold), plus each single- or double-quoted string literal. Regular-expression literals are blanked too, by
 * the usual heuristic: a `/` after a punctuator, a keyword or nothing starts one.
 */
const lex = (text: string): { readonly code: string; readonly literals: ReadonlyArray<Literal> } => {
	const out: Array<string> = [];
	const literals: Array<Literal> = [];
	const blank = (from: number, to: number) => {
		for (let at = from; at < to; at++) out.push(text[at] === "\n" ? "\n" : " ");
	};
	/** The template-literal nesting: each entry is the brace depth a `${` opened at. */
	const templates: Array<number> = [];
	let braces = 0;
	let i = 0;
	const regexAllowed = (): boolean => {
		let at = out.length - 1;
		while (at >= 0 && /\s/.test(out[at] ?? "")) at--;
		if (at < 0) return true;
		const last = out[at] ?? "";
		if (!IDENTIFIER.test(last)) return last !== ")" && last !== "]" && last !== "}";
		let start = at;
		while (start > 0 && IDENTIFIER.test(out[start - 1] ?? "")) start--;
		return REGEX_AFTER_WORD.has(out.slice(start, at + 1).join(""));
	};
	/** Scans a template body from `i` to its closing backtick or a `${`, blanking it. */
	const templateBody = () => {
		const from = i;
		while (i < text.length) {
			const char = text[i];
			if (char === "\\") i += 2;
			else if (char === "`") {
				blank(from, i);
				out.push("`");
				i++;
				return;
			} else if (char === "$" && text[i + 1] === "{") {
				blank(from, i);
				out.push("$", "{");
				i += 2;
				templates.push(braces);
				braces++;
				return;
			} else i++;
		}
		blank(from, text.length);
	};
	while (i < text.length) {
		const char = text[i] ?? "";
		const next = text[i + 1];
		if (char === "/" && next === "/") {
			const end = text.indexOf("\n", i);
			const stop = end === -1 ? text.length : end;
			blank(i, stop);
			i = stop;
		} else if (char === "/" && next === "*") {
			const end = text.indexOf("*/", i + 2);
			const stop = end === -1 ? text.length : end + 2;
			blank(i, stop);
			i = stop;
		} else if (char === '"' || char === "'") {
			let at = i + 1;
			let value = "";
			while (at < text.length && text[at] !== char && text[at] !== "\n") {
				if (text[at] === "\\") {
					value += text[at + 1] ?? "";
					at += 2;
				} else value += text[at++];
			}
			literals.push({ start: i, value });
			out.push(char);
			blank(i + 1, Math.min(at, text.length));
			if (at < text.length && text[at] === char) out.push(char);
			else if (at < text.length) blank(at, at + 1);
			i = at + 1;
		} else if (char === "`") {
			out.push("`");
			i++;
			templateBody();
		} else if (char === "/" && regexAllowed()) {
			let at = i + 1;
			let inClass = false;
			while (at < text.length && text[at] !== "\n") {
				const c = text[at];
				if (c === "\\") at += 2;
				else {
					if (c === "[") inClass = true;
					else if (c === "]") inClass = false;
					else if (c === "/" && !inClass) break;
					at++;
				}
			}
			at++;
			while (at < text.length && IDENTIFIER.test(text[at] ?? "")) at++;
			const stop = Math.min(at, text.length);
			blank(i, stop);
			i = stop;
		} else if (char === "{") {
			braces++;
			out.push(char);
			i++;
		} else if (char === "}") {
			braces--;
			out.push(char);
			i++;
			if (templates.length > 0 && templates[templates.length - 1] === braces) {
				templates.pop();
				templateBody();
			}
		} else {
			out.push(char);
			i++;
		}
	}
	return { code: out.join(""), literals };
};

/** A core Effect module's own subpath, `effect/Schema`: PascalCase, and one segment deep. */
const CORE_MODULE = /^effect\/[A-Z][^/]*$/;

/** What precedes a specifier literal: `from`, `import(`, `require(`, or a side-effect `import`. */
const BEFORE_SPECIFIER = /(?:\bfrom|\bimport\s*\(|\brequire\s*\(|\bimport)\s*$/;
const DYNAMIC = /\bimport\s*\(\s*$/;
/** A `require(` is never type-only, so no `import type` or `export type` before it decides its kind. */
const REQUIRE = /\brequire\s*\(\s*$/;
/** The statement keyword a `from` belongs to, and whether `type` follows it. */
const STATEMENT = /\b(?:import|export)\b(\s+type\b(?!\s*(?:,|from\b)))?/g;

const specifiersIn = (text: string, options: ModuleGraphOptions): ReadonlyArray<string> => {
	const { code, literals } = lex(text);
	const specifiers: Array<string> = [];
	for (const { start, value } of literals) {
		const before = code.slice(Math.max(0, start - 4096), start);
		if (!BEFORE_SPECIFIER.test(before)) continue;
		if (DYNAMIC.test(before)) {
			if (options.dynamic !== false) specifiers.push(value);
			continue;
		}
		if (options.typeImports === false && !REQUIRE.test(before)) {
			const keywords = [...before.matchAll(STATEMENT)];
			if (keywords.at(-1)?.[1] !== undefined) continue;
		}
		specifiers.push(value);
	}
	return specifiers;
};

/**
 * The import graph of one module, walked through its relative imports: the bare specifiers it reaches, for a test
 * that pins what an entry loads (an engine kept behind its subpath, no `node:` module on a platform-free entry).
 *
 * @remarks
 * A specifier is a single- or double-quoted literal after `from` (an import or a re-export), after a side-effect
 * `import`, or inside `import(...)` or `require(...)`. The text is lexed first, so a specifier quoted in a comment, a string, a template
 * or a regular expression is never an edge: a TSDoc example's `import … from "…"` is not one. A relative specifier is
 * followed (see {@link ModuleGraphOptions.extension}); every other one is recorded and not followed.
 *
 * Prove the walk can fail with {@link ModuleGraph.files}: walk an in-memory graph that reaches the forbidden specifier
 * through a relative import, and one that only mentions it in a comment.
 *
 * @example
 * ```ts
 * import { ModuleGraph } from "@effected/testing";
 *
 * const { packages } = ModuleGraph.walk(join(BUILT, "index.js"));
 * assert.notInclude(packages, "@effected/yaml");
 * // the mutation control
 * const read = ModuleGraph.files({ "/p/index.js": 'export * from "./a.js";', "/p/a.js": 'import "@effected/yaml";' });
 * assert.include(ModuleGraph.walk("/p/index.js", { read }).packages, "@effected/yaml");
 * ```
 */
export class ModuleGraph {
	/** Walks every module reachable from `entry` through relative imports, and the bare specifiers they load. */
	static readonly walk = (entry: string, options: ModuleGraphOptions = {}): ModuleGraphResult => {
		const read = options.read ?? ((file: string) => readFileSync(file, "utf8"));
		const imports = new Map<string, ReadonlyArray<string>>();
		const packages = new Set<string>();
		const queue = [resolve(entry)];
		while (queue.length > 0) {
			const file = queue.pop();
			if (file === undefined || imports.has(file)) continue;
			const specifiers = specifiersIn(read(file), options);
			imports.set(file, specifiers);
			for (const specifier of specifiers) {
				if (specifier.startsWith(".")) {
					const target = options.extension === undefined ? specifier : specifier.replace(/\.js$/, options.extension);
					queue.push(resolve(dirname(file), target));
				} else packages.add(ModuleGraph.foldCoreModule(specifier));
			}
		}
		return { modules: [...imports.keys()].sort(), packages: [...packages].sort(), imports };
	};

	/**
	 * `effect` for a core Effect module's subpath (`effect/Schema`), and any other specifier as it is. A module loads
	 * the same whether it names the root or the subpath, so "reaches only effect" holds for both; a grouped subpath
	 * (`effect/http`) is a wider dependency and keeps its name.
	 */
	static readonly foldCoreModule = (specifier: string): string => (CORE_MODULE.test(specifier) ? "effect" : specifier);

	/**
	 * Every `node:` specifier a walk reached, as `<module>: <specifier>`, modules in sorted order and each one's
	 * specifiers in source order: `[]` is the proof a platform-free entry (a workerd one) loads no Node built-in, and
	 * a failure names the module the offender sits in. Walk with `typeImports: false` first when only what runs counts.
	 *
	 * @example
	 * ```ts
	 * const graph = ModuleGraph.walk(resolve(SRC, "schema.ts"), { extension: ".ts", typeImports: false });
	 * assert.deepStrictEqual(graph.packages, ["effect"]);
	 * assert.deepStrictEqual(ModuleGraph.nodeImports(graph), []);
	 * ```
	 */
	static readonly nodeImports = (graph: ModuleGraphResult): ReadonlyArray<string> =>
		graph.modules.flatMap((file) =>
			(graph.imports.get(file) ?? [])
				.filter((specifier) => specifier.startsWith("node:"))
				.map((specifier) => `${file}: ${specifier}`),
		);

	/** Every specifier one module's text loads, as written, in source order: the edges {@link ModuleGraph.walk} reads. */
	static readonly specifiers = (
		text: string,
		options: Pick<ModuleGraphOptions, "dynamic" | "typeImports"> = {},
	): ReadonlyArray<string> => specifiersIn(text, options);

	/**
	 * A reader over an in-memory graph keyed by absolute path, for a mutation control. A path it does not hold throws,
	 * as the disk does.
	 */
	static readonly files =
		(files: Readonly<Record<string, string>>): ModuleGraphRead =>
		(file) => {
			const text = files[file];
			if (text === undefined) throw new Error(`ModuleGraph.files holds no ${file}`);
			return text;
		};
}
