import { readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { SyntaxKind } from "typescript/ast";
import { assert, describe, it } from "vitest";
import type { Token } from "./support/tokenize.js";
import { tokenize } from "./support/tokenize.js";
import { workingFiles } from "./support/tracked-files.js";

/**
 * No package's modules import each other in a cycle at run time (#1830).
 *
 * @remarks
 * Whichever module of a cycle loads first reads the others before they have run, so a top-level use of an import (an
 * `extends`, a schema built from another) throws or not by load order. The cure is to move what both sides need into
 * a module neither one's importers sit in, usually an `internal/` one.
 *
 * An edge is a relative import or re-export the module loads as it starts. A type-only statement is erased, and an
 * `import()` runs when it is called, so neither is an edge.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * The import edges, `<importer> -> <imported>`, allowed to close a cycle, each with what it is for. Empty: every cycle
 * the gate found when it was added is gone. Never add one.
 */
const KNOWN: ReadonlyMap<string, string> = new Map();

/** Each module's edges, by repo-relative path. */
type Graph = ReadonlyMap<string, ReadonlyArray<string>>;

/** Tokens no `import … from` or `export … from` clause holds: reaching one means the statement is something else. */
const ENDS_CLAUSE: ReadonlySet<SyntaxKind> = new Set([
	SyntaxKind.OpenParenToken,
	SyntaxKind.DotToken,
	SyntaxKind.EqualsToken,
	SyntaxKind.ColonToken,
	SyntaxKind.SemicolonToken,
	SyntaxKind.ImportKeyword,
	SyntaxKind.ExportKeyword,
]);

/** Whether the tokens between `import` or `export` and its specifier name types alone, so the statement is erased. */
const isErased = (clause: ReadonlyArray<Token>): boolean => {
	const [first, second] = clause;
	// `import type from "x"` and `import type, { a } from "x"` bind a value named `type`.
	if (first?.kind === SyntaxKind.TypeKeyword) return clause.length > 2 && second?.kind !== SyntaxKind.CommaToken;
	if (first?.kind !== SyntaxKind.OpenBraceToken) return false;
	const names = clause.slice(
		1,
		clause.findIndex((token) => token.kind === SyntaxKind.CloseBraceToken),
	);
	const lengths = [0];
	for (const token of names) {
		if (token.kind === SyntaxKind.CommaToken) lengths.push(0);
		else lengths[lengths.length - 1] = (lengths.at(-1) ?? 0) + 1;
	}
	// `A` and `A as B` are one and three tokens; `type A` and `type A as B` are two and four.
	const written = lengths.filter((length) => length > 0);
	return written.length > 0 && written.every((length) => length % 2 === 0);
};

/** The relative specifiers `text` loads as it starts. */
const loadedSpecifiers = (text: string): ReadonlyArray<string> => {
	const tokens = tokenize(text);
	const specifiers: Array<string> = [];
	tokens.forEach((token, start) => {
		if (token.kind !== SyntaxKind.ImportKeyword && token.kind !== SyntaxKind.ExportKeyword) return;
		for (let at = start + 1; at < tokens.length; at++) {
			const next = tokens[at];
			if (next === undefined || ENDS_CLAUSE.has(next.kind)) return;
			if (next.kind !== SyntaxKind.StringLiteral) continue;
			const sideEffect = token.kind === SyntaxKind.ImportKeyword && at === start + 1;
			// A quoted name in the list (`{ a as "b-c" }`) is no specifier: `from` comes before that one.
			if (!sideEffect && tokens[at - 1]?.kind !== SyntaxKind.FromKeyword) continue;
			if (next.value.startsWith(".") && !isErased(tokens.slice(start + 1, at))) specifiers.push(next.value);
			return;
		}
	});
	return specifiers;
};

const isModule = (file: string): boolean => /\.(?:[cm]?[jt]s|[jt]sx)$/.test(file) && !/\.d\.[cm]?ts$/.test(file);

/** The import graph of the modules among `files`, and every relative specifier that names none of `files`. */
const graphOf = (
	files: ReadonlyArray<string>,
	read: (file: string) => string,
): { readonly graph: Graph; readonly unresolved: ReadonlyArray<string> } => {
	const present = new Set(files);
	const unresolved: Array<string> = [];
	const graph = new Map<string, ReadonlyArray<string>>();
	for (const file of files.filter(isModule)) {
		const edges = new Set<string>();
		for (const specifier of loadedSpecifiers(read(file))) {
			const written = posix.join(posix.dirname(file), specifier);
			const target = [written, written.replace(/js$/, "ts"), written.replace(/js$/, "tsx")].find((path) =>
				present.has(path),
			);
			if (target === undefined) unresolved.push(`${file}: ${specifier}`);
			else if (isModule(target)) edges.add(target);
		}
		graph.set(file, [...edges]);
	}
	return { graph, unresolved };
};

/**
 * The cycles a depth-first walk of `graph` closes, each as `a -> b -> a`: none exactly when the graph has none. Edges
 * in `known` are not followed.
 */
const cyclesIn = (graph: Graph, known: ReadonlySet<string> = new Set()): ReadonlyArray<string> => {
	const cycles: Array<string> = [];
	const done = new Set<string>();
	const path: Array<string> = [];
	const visit = (file: string): void => {
		path.push(file);
		for (const target of graph.get(file) ?? []) {
			if (known.has(`${file} -> ${target}`)) continue;
			const at = path.indexOf(target);
			if (at !== -1) cycles.push([...path.slice(at), target].join(" -> "));
			else if (!done.has(target)) visit(target);
		}
		path.pop();
		done.add(file);
	};
	for (const file of graph.keys()) if (!done.has(file)) visit(file);
	return cycles;
};

/** Whether `graph` holds the edge `<from> -> <to>` and a path back from `to` to `from`. */
const closesCycle = (graph: Graph, edge: string): boolean => {
	const [from = "", to = ""] = edge.split(" -> ");
	if (!graph.get(from)?.includes(to)) return false;
	const reached = new Set([to]);
	for (const file of reached) for (const target of graph.get(file) ?? []) reached.add(target);
	return reached.has(from);
};

describe("the import-cycle scan", () => {
	const scan = (sources: Readonly<Record<string, string>>) =>
		graphOf(Object.keys(sources), (file) => sources[file] ?? "");

	it("names a cycle through imports, re-exports and side-effect imports (positive control)", () => {
		const { graph } = scan({
			"p/src/a.ts": 'import { b } from "./b.js";',
			"p/src/b.ts": 'export * from "./internal/c.js";',
			"p/src/internal/c.tsx": 'import "../a.js";',
		});
		assert.deepEqual(cyclesIn(graph), ["p/src/a.ts -> p/src/b.ts -> p/src/internal/c.tsx -> p/src/a.ts"]);
	});

	it("names a module that imports itself, and a cycle no entry reaches first", () => {
		assert.deepEqual(cyclesIn(scan({ "a.ts": 'import "./a.js";' }).graph), ["a.ts -> a.ts"]);
		const { graph } = scan({
			"a.ts": 'import "./b.js";',
			"b.ts": 'import "./c.js";',
			"c.ts": 'import "./b.js";',
		});
		assert.deepEqual(cyclesIn(graph), ["b.ts -> c.ts -> b.ts"]);
	});

	it("counts every statement that binds a value", () => {
		for (const source of [
			'import { type A, a } from "./a.js";',
			'import a, { type A } from "./a.js";',
			'import * as a from "./a.js";',
			'import type from "./a.js";',
			'import type, { type A } from "./a.js";',
			'import { type as a } from "./a.js";',
			'export { a as "a-b" } from "./a.js";',
			'export * as a from "./a.js";',
			'const x = 1;\nexport { x };\nexport { a } from "./a.js";',
		]) {
			const { graph } = scan({ "a.ts": 'import { b } from "./b.js";', "b.ts": source });
			assert.deepEqual(cyclesIn(graph), ["a.ts -> b.ts -> a.ts"], source);
		}
	});

	it("does not count an erased import, a dynamic one, or one a comment quotes", () => {
		for (const source of [
			'import type { A } from "./a.js";',
			'export type { A } from "./a.js";',
			'import { type A } from "./a.js";',
			'import {\n\ttype A,\n\ttype B as C,\n} from "./a.js";',
			'export { type A } from "./a.js";',
			'import type * as A from "./a.js";',
			'const load = () => import("./a.js");',
			"const text = \"import { a } from './a.js';\";",
			'// import { a } from "./a.js";',
		]) {
			const { graph } = scan({ "a.ts": 'import { b } from "./b.js";', "b.ts": source });
			assert.deepEqual(cyclesIn(graph), [], source);
		}
	});

	it("accepts two paths to one module", () => {
		const { graph } = scan({
			"a.ts": 'import "./b.js";\nimport "./c.js";',
			"b.ts": 'import "./c.js";',
			"c.ts": "",
		});
		assert.deepEqual(cyclesIn(graph), []);
	});

	it("reports a specifier that names no file, and leaves a data file out of the graph", () => {
		const { graph, unresolved } = scan({ "a.ts": 'import "./gone.js";\nimport "./data.json";', "data.json": "{}" });
		assert.deepEqual(unresolved, ["a.ts: ./gone.js"]);
		assert.deepEqual(graph.get("a.ts"), []);
	});

	it("skips a known edge and still names a new cycle beside it", () => {
		const { graph } = scan({
			"a.ts": 'import "./b.js";\nimport "./c.js";',
			"b.ts": 'import "./a.js";',
			"c.ts": 'import "./a.js";',
		});
		assert.deepEqual(cyclesIn(graph, new Set(["b.ts -> a.ts"])), ["a.ts -> c.ts -> a.ts"]);
		assert.isTrue(closesCycle(graph, "b.ts -> a.ts"));
		assert.isFalse(closesCycle(graph, "b.ts -> c.ts"));
	});
});

describe("the kit's packages", () => {
	const { graph, unresolved } = graphOf(workingFiles(ROOT, [":(glob)packages/*/src/**"]), (file) =>
		readFileSync(join(ROOT, file), "utf8"),
	);

	it("resolve every relative import, so the graph has no missing edge", () => {
		assert.isAbove(graph.size, 1000, "the source listing found too few modules to judge");
		assert.deepEqual(unresolved, []);
	});

	it("have no runtime import cycle but the known ones", () => {
		assert.deepEqual(
			cyclesIn(graph, new Set(KNOWN.keys())),
			[],
			"move what both modules need into a module neither one's importers sit in, or import it as a type",
		);
	});

	it("still have every known cycle, so a fixed one leaves the list", () => {
		assert.deepEqual(
			[...KNOWN.keys()].filter((edge) => !closesCycle(graph, edge)),
			[],
		);
	});
});
