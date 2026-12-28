/**
 * The import edges the root structural tests share, and the walk that follows them from an entry.
 *
 * @remarks
 * Edges are read from tokens, so a specifier a comment or a string quotes is none. A type-only statement is erased, so
 * it is none either, as is a type query (`typeof import("x")`, `import("x").T`). A `type` written on each name
 * (`import { type A }`) erases the names and keeps the load under `verbatimModuleSyntax`.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { SyntaxKind } from "typescript/ast";
import { ROOT } from "./package-counts.js";
import { kitPackages } from "./packages.js";
import type { Token } from "./tokenize.js";
import { tokenize } from "./tokenize.js";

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

/** What may follow `import("x").` when the call runs: any other name makes it a type query. */
const PROMISE_MEMBERS: ReadonlySet<string> = new Set(["then", "catch", "finally"]);

/** Whether the tokens between `import` or `export` and its specifier open with `type`, so the statement is erased. */
const isErased = (clause: ReadonlyArray<Token>): boolean => {
	const [first, second] = clause;
	// `import type from "x"` and `import type, { a } from "x"` bind a value named `type`.
	return first?.kind === SyntaxKind.TypeKeyword && clause.length > 2 && second?.kind !== SyntaxKind.CommaToken;
};

/** The specifier of the `import("x")` call whose `import` keyword is at `start`, unless it is a type query. */
const dynamicSpecifier = (tokens: ReadonlyArray<Token>, start: number): string | undefined => {
	const [open, literal, close, dot, member] = tokens.slice(start + 1, start + 6);
	if (open?.kind !== SyntaxKind.OpenParenToken) return undefined;
	if (literal?.kind !== SyntaxKind.StringLiteral && literal?.kind !== SyntaxKind.NoSubstitutionTemplateLiteral) {
		return undefined;
	}
	// A comma starts the import options; anything else builds the specifier from the literal.
	if (close?.kind !== SyntaxKind.CloseParenToken && close?.kind !== SyntaxKind.CommaToken) return undefined;
	if (tokens[start - 1]?.kind === SyntaxKind.TypeOfKeyword) return undefined;
	if (dot?.kind === SyntaxKind.DotToken && !PROMISE_MEMBERS.has(member?.value ?? "")) return undefined;
	return literal.value;
};

/**
 * The specifiers `text` loads at run time, as written, in source order: each import and re-export it loads as it
 * starts, and with `dynamic`, each `import()` of a string literal.
 */
export const loadedSpecifiers = (text: string, options: { readonly dynamic: boolean }): ReadonlyArray<string> => {
	const tokens = tokenize(text);
	const specifiers: Array<string> = [];
	tokens.forEach((token, start) => {
		if (token.kind !== SyntaxKind.ImportKeyword && token.kind !== SyntaxKind.ExportKeyword) return;
		if (options.dynamic && token.kind === SyntaxKind.ImportKeyword) {
			const specifier = dynamicSpecifier(tokens, start);
			if (specifier !== undefined) specifiers.push(specifier);
		}
		for (let at = start + 1; at < tokens.length; at++) {
			const next = tokens[at];
			if (next === undefined || ENDS_CLAUSE.has(next.kind)) return;
			if (next.kind !== SyntaxKind.StringLiteral) continue;
			const sideEffect = token.kind === SyntaxKind.ImportKeyword && at === start + 1;
			// A quoted name in the list (`{ a as "b-c" }`) is no specifier: `from` comes before that one.
			if (!sideEffect && tokens[at - 1]?.kind !== SyntaxKind.FromKeyword) continue;
			if (!isErased(tokens.slice(start + 1, at))) specifiers.push(next.value);
			return;
		}
	});
	return specifiers;
};

/** Whether `file` is a source module, which has edges of its own. */
export const isModule = (file: string): boolean => /\.(?:[cm]?[jt]s|[jt]sx)$/.test(file) && !/\.d\.[cm]?ts$/.test(file);

/** The paths a relative specifier written as `path` may name, a `.js` or `.jsx` one standing for its source. */
export const sourceCandidates = (path: string): ReadonlyArray<string> => [
	path,
	path.replace(/js$/, "ts"),
	path.replace(/js$/, "tsx"),
	path.replace(/jsx$/, "tsx"),
];

/** A bare specifier an entry reaches, with the files that lead to it: the entry first, the importing file last. */
export interface Reached {
	readonly specifier: string;
	readonly via: ReadonlyArray<string>;
}

export interface ReachOptions {
	/** Whether an `@effected/<pkg>` import continues into that package's `src/index.ts`. */
	readonly followKitRoots: boolean;
	/** The tree whose `packages/` holds the kit packages to follow: the repository unless a fixture tree is named. */
	readonly root?: string;
}

/**
 * Every bare specifier the runtime import graph of `entry` reaches, each once, with a shortest chain of files to it.
 * Relative imports are followed, and one that names no file throws.
 */
export const reach = (entry: string, options: ReachOptions): ReadonlyArray<Reached> => {
	const kitRoots = new Map(
		options.followKitRoots
			? kitPackages(options.root ?? ROOT).map((pkg) => [pkg.name, join(pkg.dir, "src", "index.ts")])
			: [],
	);
	const found = new Map<string, ReadonlyArray<string>>();
	const start = resolve(entry);
	const chains = new Map<string, ReadonlyArray<string>>([[start, [start]]]);
	// Breadth first, so the first chain to a file or a specifier is a shortest one. A Map yields what is added to it
	// while it is read, so it is the queue.
	for (const [file, via] of chains) {
		const follow = (target: string): void => {
			if (!chains.has(target)) chains.set(target, [...via, target]);
		};
		for (const specifier of loadedSpecifiers(readFileSync(file, "utf8"), { dynamic: true })) {
			if (specifier.startsWith(".")) {
				const target = sourceCandidates(resolve(dirname(file), specifier)).find((path) => existsSync(path));
				if (target === undefined) throw new Error(`${file} imports ${specifier}, which names no file`);
				if (isModule(target)) follow(target);
				continue;
			}
			if (!found.has(specifier)) found.set(specifier, via);
			const kitRoot = kitRoots.get(specifier);
			if (kitRoot !== undefined) follow(kitRoot);
		}
	}
	return [...found].map(([specifier, via]) => ({ specifier, via }));
};
