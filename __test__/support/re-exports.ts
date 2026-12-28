/**
 * What a module of a converted package may re-export: named parts of its package's `src/internal/`, and nothing else.
 *
 * @remarks
 * Statements are read from tokens, so one a comment or a string quotes is none. A type-only re-export counts as one,
 * which is why the edges of `reach.ts`, erased with their types, do not serve here.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { SyntaxKind } from "typescript/ast";
import type { KitPackage } from "./packages.js";
import { MODULE_NAME } from "./packages.js";
import { isModule } from "./reach.js";
import { ENTRIES } from "./special-entries.js";
import type { Token } from "./tokenize.js";
import { tokenize } from "./tokenize.js";

/** One name of a `{ … }` list: what it is called where it comes from, and what it is called here. */
interface Name {
	readonly local: string;
	readonly exported: string;
}

/** What an import binds: where from, and the name that file exports it under, `*` for the whole namespace. */
interface Binding {
	readonly specifier: string;
	readonly name: string;
}

/** A statement that passes on what another file declares, its names as that file exports them. */
type ReExport =
	{ readonly star: true } | { readonly star: false; readonly specifier: string; readonly names: ReadonlyArray<string> };

/** Reads the `{ … }` list opening at `open`, and answers where it closes. */
const readList = (
	tokens: ReadonlyArray<Token>,
	open: number,
): { readonly names: ReadonlyArray<Name>; readonly close: number } => {
	const names: Array<Name> = [];
	let words: Array<Token> = [];
	let at = open + 1;
	for (; at < tokens.length; at++) {
		const token = tokens[at] as Token;
		if (token.kind !== SyntaxKind.CommaToken && token.kind !== SyntaxKind.CloseBraceToken) {
			words.push(token);
			continue;
		}
		// Two words or four open with the `type` modifier: `type A` and `type A as B`, against `A` and `A as B`.
		const [local, , exported] = words.length === 2 || words.length === 4 ? words.slice(1) : words;
		if (local !== undefined) names.push({ local: local.value, exported: (exported ?? local).value });
		words = [];
		if (token.kind === SyntaxKind.CloseBraceToken) break;
	}
	return { names, close: at };
};

/** The specifier of a `from "x"` at `at`. */
const fromSpecifier = (tokens: ReadonlyArray<Token>, at: number): string | undefined => {
	const [from, literal] = tokens.slice(at, at + 2);
	return from?.kind === SyntaxKind.FromKeyword && literal?.kind === SyntaxKind.StringLiteral
		? literal.value
		: undefined;
};

/** Each name an import binds in this file, with where it comes from. */
const importedBindings = (tokens: ReadonlyArray<Token>): ReadonlyMap<string, Binding> => {
	const bindings = new Map<string, Binding>();
	tokens.forEach((token, start) => {
		if (token.kind !== SyntaxKind.ImportKeyword) return;
		let at = start + 1;
		// `import type from "x"` and `import type, { a } from "x"` bind a value named `type`.
		const after = tokens[at + 1]?.kind;
		if (tokens[at]?.kind === SyntaxKind.TypeKeyword && after !== SyntaxKind.CommaToken) {
			if (after !== SyntaxKind.FromKeyword && after !== SyntaxKind.EqualsToken) at++;
		}
		/** Each local name, with the name the other file exports. */
		const locals: Array<Name> = [];
		const first = tokens[at];
		// A default name, or the name of `import x = require("y")`. `import(` and `import.meta` bind nothing.
		if (first !== undefined && /^[\p{ID_Start}$_]/u.test(first.value)) {
			locals.push({ local: "default", exported: first.value });
			at++;
			if (tokens[at]?.kind === SyntaxKind.EqualsToken) {
				const [call, , literal] = tokens.slice(at + 1, at + 4);
				if (call?.kind === SyntaxKind.RequireKeyword && literal?.kind === SyntaxKind.StringLiteral) {
					bindings.set(first.value, { specifier: literal.value, name: "*" });
				}
				return;
			}
			if (tokens[at]?.kind === SyntaxKind.CommaToken) at++;
		}
		if (tokens[at]?.kind === SyntaxKind.AsteriskToken) {
			locals.push({ local: "*", exported: tokens[at + 2]?.value ?? "" });
			at += 3;
		} else if (tokens[at]?.kind === SyntaxKind.OpenBraceToken) {
			const { names, close } = readList(tokens, at);
			locals.push(...names);
			at = close + 1;
		}
		const specifier = fromSpecifier(tokens, at);
		if (specifier === undefined) return;
		for (const { local, exported } of locals) bindings.set(exported, { specifier, name: local });
	});
	return bindings;
};

/**
 * Every re-export of `text`: each `export … from` statement, and each name of an `export { … }` list that an import
 * bound, which is the same thing in two statements.
 */
const reExports = (text: string): ReadonlyArray<ReExport> => {
	const tokens = tokenize(text);
	const bindings = importedBindings(tokens);
	const found: Array<ReExport> = [];
	tokens.forEach((token, start) => {
		if (token.kind !== SyntaxKind.ExportKeyword) return;
		const at = tokens[start + 1]?.kind === SyntaxKind.TypeKeyword ? start + 2 : start + 1;
		if (tokens[at]?.kind === SyntaxKind.AsteriskToken) {
			const named = tokens[at + 1]?.kind === SyntaxKind.AsKeyword;
			if (fromSpecifier(tokens, named ? at + 3 : at + 1) !== undefined) found.push({ star: true });
			return;
		}
		if (tokens[at]?.kind !== SyntaxKind.OpenBraceToken) return;
		const { names, close } = readList(tokens, at);
		const specifier = fromSpecifier(tokens, close + 1);
		if (specifier !== undefined) {
			found.push({ star: false, specifier, names: names.map((name) => name.local) });
			return;
		}
		for (const { local } of names) {
			const imported = bindings.get(local);
			if (imported === undefined) continue;
			// A namespace passes on the whole file, however it is spelled.
			found.push(
				imported.name === "*" ? { star: true } : { star: false, specifier: imported.specifier, names: [imported.name] },
			);
		}
	});
	return found;
};

/** The module files directly in `dir`, none when there is no such folder. */
const moduleFiles = (dir: string): ReadonlyArray<string> => {
	if (!existsSync(dir)) return [];
	return readdirSync(dir, { withFileTypes: true })
		.filter((entry) => !entry.isDirectory())
		.map((entry) => entry.name)
		.filter((file) => MODULE_NAME.test(/^(.+)\.tsx?$/.exec(file)?.[1] ?? ""))
		.sort()
		.map((file) => join(dir, file));
};

/** Every source file under `dir`, however deep, none when there is no such folder. */
const sourceFiles = (dir: string): ReadonlyArray<string> => {
	if (!existsSync(dir)) return [];
	return readdirSync(dir, { withFileTypes: true, recursive: true })
		.filter((entry) => !entry.isDirectory())
		.map((entry) => join(entry.parentPath, entry.name))
		.filter(isModule)
		.sort();
};

/**
 * What is wrong with the re-exports of `pkg`, one message each. Only a converted package is read, and of it the module
 * files, those of `src/` and of the special entries' folders, and `src/internal/`. An entry file is not read.
 */
export const reExportProblems = (pkg: KitPackage): ReadonlyArray<string> => {
	if (!pkg.converted) return [];
	const src = join(pkg.dir, "src");
	const internal = `${join(src, "internal")}${sep}`;
	const shown = (file: string): string => relative(pkg.dir, file).split(sep).join("/");
	const problems: Array<string> = [];
	/** The module file that first re-exports each declaration of `internal/`, by its file and its name there. */
	const homes = new Map<string, string>();

	for (const file of [src, ...ENTRIES.map((entry) => join(src, entry))].flatMap(moduleFiles)) {
		/** What this file re-exports from `internal/`: each name there, by its key in `homes`. */
		const own = new Map<string, string>();
		for (const each of reExports(readFileSync(file, "utf8"))) {
			if (each.star) {
				problems.push(`${pkg.name}: ${shown(file)} has a star re-export; only an entry file may`);
				continue;
			}
			const target = resolve(dirname(file), each.specifier);
			if (each.specifier.startsWith(".") && target.startsWith(internal)) {
				for (const name of each.names) own.set(JSON.stringify([target, name]), name);
			} else {
				problems.push(
					`${pkg.name}: ${shown(file)} re-exports from ${each.specifier}; a module re-exports only named parts from ./internal/`,
				);
			}
		}
		for (const [key, name] of own) {
			const home = homes.get(key);
			if (home === undefined) homes.set(key, shown(file));
			else {
				problems.push(`${pkg.name}: ${name} is re-exported by ${home} and ${shown(file)}; a name has one home`);
			}
		}
	}

	for (const file of sourceFiles(join(src, "internal"))) {
		if (reExports(readFileSync(file, "utf8")).length > 0) {
			problems.push(`${pkg.name}: ${shown(file)} re-exports; internal files only declare`);
		}
	}
	return problems;
};
