/**
 * The codemod that imports Effect modules by subpath (`pnpm imports:effect`), and the scan its root gate runs.
 *
 * @remarks
 * `import { Schema } from "effect"` becomes `import * as Schema from "effect/Schema"` in every package's `src` and
 * `lib`. A root import makes esbuild keep the modules the root re-exports, so a consumer's bundle is more than
 * three times as large (okf/measurements/effect-import-form-bundle-size.md); the rule and where it does not apply are in
 * okf/conventions/effect-modules-by-subpath.md.
 *
 * Statements are read from tokens, so an import inside a comment, a string or a template is never touched. A dynamic
 * `import("effect")` is not a statement and is neither rewritten nor reported.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SyntaxKind } from "typescript/ast";
import type { Token } from "../../__test__/support/tokenize.js";
import { tokenize } from "../../__test__/support/tokenize.js";
import { workingFiles } from "../../__test__/support/tracked-files.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** The root's exports are its modules, all in PascalCase, and a few functions, all in lowercase. */
const MODULE_NAME = /^[A-Z]/;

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

/** One name of an import list. */
interface Binding {
	readonly name: string;
	readonly local: string;
	readonly isType: boolean;
}

/** One `import` or `export` statement whose specifier is `"effect"`. */
interface RootStatement {
	readonly start: number;
	/** The offset after the specifier and its semicolon, if it has one. */
	readonly end: number;
	readonly isImport: boolean;
	/** The names of its `{ … }` list, or `undefined` for any other shape (`* as E`, a default, no clause at all). */
	readonly bindings: ReadonlyArray<Binding> | undefined;
}

/** The names of a `{ … }` clause, or `undefined` for any other clause. */
const bindingsOf = (clause: ReadonlyArray<Token>): ReadonlyArray<Binding> | undefined => {
	const isErased = clause[0]?.kind === SyntaxKind.TypeKeyword;
	const list = isErased ? clause.slice(1) : clause;
	if (list[0]?.kind !== SyntaxKind.OpenBraceToken || list[list.length - 1]?.kind !== SyntaxKind.CloseBraceToken) {
		return undefined;
	}
	const bindings: Array<Binding> = [];
	let words: Array<string> = [];
	for (const token of list.slice(1)) {
		if (token.kind !== SyntaxKind.CommaToken && token.kind !== SyntaxKind.CloseBraceToken) {
			words.push(token.value);
			continue;
		}
		if (words.length > 0) {
			const isType = words.length > 1 && words[0] === "type" && words[1] !== "as";
			const [name = "", , local = name] = isType ? words.slice(1) : words;
			bindings.push({ name, local, isType: isErased || isType });
		}
		words = [];
	}
	return bindings;
};

/** Every `import … from "effect"`, `export … from "effect"` and `import "effect"` statement of `source`, in order. */
const rootStatements = (source: string): ReadonlyArray<RootStatement> => {
	const tokens = tokenize(source);
	const statements: Array<RootStatement> = [];
	tokens.forEach((token, first) => {
		const isImport = token.kind === SyntaxKind.ImportKeyword;
		if (!isImport && token.kind !== SyntaxKind.ExportKeyword) return;
		// A line of a doc comment cut from its `/**` reads as code: no statement follows its `*`.
		if (tokens[first - 1]?.kind === SyntaxKind.AsteriskToken) return;
		const statement = (specifier: number, bindings: ReadonlyArray<Binding> | undefined): void => {
			const { start, value } = tokens[specifier] as Token;
			const after = tokens[specifier + 1];
			statements.push({
				start: token.start,
				end: after?.kind === SyntaxKind.SemicolonToken ? after.start + 1 : start + value.length + '""'.length,
				isImport,
				bindings,
			});
		};
		// A side-effect import has no clause: the specifier follows the keyword.
		if (isImport && tokens[first + 1]?.kind === SyntaxKind.StringLiteral) {
			if (tokens[first + 1]?.value === "effect") statement(first + 1, undefined);
			return;
		}
		for (let at = first + 1; at < tokens.length; at++) {
			const next = tokens[at];
			if (next === undefined || ENDS_CLAUSE.has(next.kind)) return;
			// A quoted name in the list (`{ a as "b-c" }`) is no specifier: `from` comes before that one.
			if (next.kind !== SyntaxKind.StringLiteral || tokens[at - 1]?.kind !== SyntaxKind.FromKeyword) continue;
			if (next.value !== "effect") return;
			statement(at, bindingsOf(tokens.slice(first + 1, at - 1)));
			return;
		}
	});
	return statements;
};

/** The import lines that replace a statement: one per name with a subpath, then the rest on the root. */
const importLines = (bindings: ReadonlyArray<Binding>, subpaths: ReadonlySet<string>): string => {
	const lines = bindings
		.filter(({ name }) => subpaths.has(name))
		.map(({ name, local, isType }) => `import ${isType ? "type " : ""}* as ${local} from "effect/${name}";`);
	const rest = bindings.filter(({ name }) => !subpaths.has(name));
	if (rest.length > 0) {
		const isErased = rest.every(({ isType }) => isType);
		const names = rest.map(({ name, local, isType }) => {
			const renamed = name === local ? name : `${name} as ${local}`;
			return isType && !isErased ? `type ${renamed}` : renamed;
		});
		lines.push(`import ${isErased ? "type " : ""}{ ${names.join(", ")} } from "effect";`);
	}
	return lines.join("\n");
};

/**
 * `source` with each named root import of a module in `subpaths` rewritten to a namespace import of its subpath, the
 * local name kept. A name with no subpath stays on the root. A statement that holds a comment is left as it is, since
 * a rewrite would drop the comment; {@link rootImportLines} still reports it.
 */
export const rewriteEffectImports = (source: string, subpaths: ReadonlySet<string>): string => {
	let rewritten = "";
	let copied = 0;
	for (const { start, end, isImport, bindings } of rootStatements(source)) {
		if (!isImport || bindings === undefined || !bindings.some(({ name }) => subpaths.has(name))) continue;
		if (/\/[/*]/.test(source.slice(start, end))) continue;
		rewritten += source.slice(copied, start) + importLines(bindings, subpaths);
		copied = end;
	}
	return rewritten + source.slice(copied);
};

/**
 * The 1-based line of every static import or re-export of the `"effect"` root that names a module, or that takes the
 * root whole (`import * as E from "effect"`, `import "effect"`).
 */
export const rootImportLines = (source: string): ReadonlyArray<number> =>
	rootStatements(source)
		.filter(({ bindings }) => bindings === undefined || bindings.some(({ name }) => MODULE_NAME.test(name)))
		.map(({ start }) => source.slice(0, start).split("\n").length);

/** The TypeScript files the rule governs, repo-relative: every package's `src` and `lib`. */
export const kitSourceFiles = (root: string): ReadonlyArray<string> =>
	workingFiles(root, [":(glob)packages/*/src/**", ":(glob)packages/*/lib/**"]).filter((file) =>
		/\.[cm]?tsx?$/.test(file),
	);

/** The names `effect/<name>` resolves for, read from the `exports` of the effect that `packages/semver` installs. */
const effectSubpaths = (root: string): ReadonlySet<string> => {
	const manifest = createRequire(join(root, "packages/semver/package.json")).resolve("effect/package.json");
	const { exports } = JSON.parse(readFileSync(manifest, "utf8")) as { exports: Record<string, unknown> };
	const names = new Set<string>();
	for (const [key, target] of Object.entries(exports)) {
		if (key === "./*" && typeof target === "string") {
			// The pattern serves every file of its directory: `"./*": "./dist/*.js"`.
			const [directory = "", extension = ""] = target.split("*");
			for (const file of readdirSync(join(dirname(manifest), directory))) {
				if (file.endsWith(extension)) names.add(file.slice(0, -extension.length));
			}
		} else if (/^\.\/[^/*]+$/.test(key)) {
			names.add(key.slice(2));
		}
	}
	for (const [key, target] of Object.entries(exports)) {
		if (target === null) names.delete(key.slice(2));
	}
	return names;
};

const main = (): void => {
	const subpaths = effectSubpaths(ROOT);
	const files = kitSourceFiles(ROOT);
	const left = new Map<string, number>();
	let changed = 0;
	for (const file of files) {
		const path = join(ROOT, file);
		const source = readFileSync(path, "utf8");
		const rewritten = rewriteEffectImports(source, subpaths);
		if (rewritten !== source) {
			writeFileSync(path, rewritten);
			changed += 1;
		}
		for (const { bindings } of rootStatements(rewritten)) {
			for (const name of bindings?.map((binding) => binding.name) ?? ["(whole root)"]) {
				left.set(name, (left.get(name) ?? 0) + 1);
			}
		}
	}
	console.log(`${changed} of ${files.length} files changed.`);
	console.log(
		left.size === 0
			? "No name is left on the root import."
			: `Left on the root import: ${[...left].map(([name, count]) => `${name} (${count})`).join(", ")}.`,
	);
};

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
