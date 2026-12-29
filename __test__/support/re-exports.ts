/**
 * What a module of a converted package may re-export: named parts of its package's `src/internal/`, and nothing else.
 *
 * @remarks
 * Statements are read from tokens, so one a comment or a string quotes is none. A type-only re-export counts as one,
 * which is why the edges of `reach.ts`, erased with their types, do not serve here.
 */
import { readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { SyntaxKind } from "typescript/ast";
import type { KitPackage } from "./packages.js";
import { exportTargets } from "./packages.js";
import { moduleFiles, sourceFiles } from "./reach.js";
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

/** What exporting an imported binding passes on. A namespace passes on the whole file, however it is spelled. */
const passOn = ({ specifier, name }: Binding): ReExport =>
	name === "*" ? { star: true } : { star: false, specifier, names: [name] };

/** Whether `token` is a name, a keyword used as one included, and not a literal that reads like it. */
const isWord = (token: Token | undefined): token is Token =>
	token !== undefined && token.kind !== SyntaxKind.StringLiteral && /^[\p{ID_Start}$_]/u.test(token.value);

/**
 * Whether the expression that ends with the token before `at` is all there is: no member, call or operator follows. A
 * name on a later line starts the next statement.
 */
const isWhole = (text: string, tokens: ReadonlyArray<Token>, at: number): boolean => {
	const [last, next] = [tokens[at - 1] as Token, tokens[at]];
	if (next === undefined) return true;
	switch (next.kind) {
		case SyntaxKind.SemicolonToken:
		case SyntaxKind.CommaToken:
		case SyntaxKind.ExclamationToken:
		case SyntaxKind.AsKeyword:
		case SyntaxKind.SatisfiesKeyword:
			return true;
		default:
			return isWord(next) && text.slice(last.start, next.start).includes("\n");
	}
};

/** What `export import X = …`, its `import` at `start`, passes on: an imported name, a member of one, or a `require`. */
const aliased = (
	tokens: ReadonlyArray<Token>,
	start: number,
	bindings: ReadonlyMap<string, Binding>,
): ReExport | undefined => {
	const equals = tokens.findIndex((token, at) => at > start && token.kind === SyntaxKind.EqualsToken);
	const [head, dot, member] = tokens.slice(equals + 1, equals + 4);
	if (equals < 0 || head === undefined) return undefined;
	if (head.kind === SyntaxKind.RequireKeyword) return { star: true };
	const binding = bindings.get(head.value);
	if (binding === undefined) return undefined;
	// A member of a namespace is that name of its file.
	return dot?.kind === SyntaxKind.DotToken && binding.name === "*" && member !== undefined
		? passOn({ specifier: binding.specifier, name: member.value })
		: passOn(binding);
};

const OPENERS: ReadonlySet<SyntaxKind> = new Set([
	SyntaxKind.OpenBraceToken,
	SyntaxKind.OpenBracketToken,
	SyntaxKind.OpenParenToken,
]);

const CLOSERS: ReadonlySet<SyntaxKind> = new Set([
	SyntaxKind.CloseBraceToken,
	SyntaxKind.CloseBracketToken,
	SyntaxKind.CloseParenToken,
]);

/**
 * What `export const { … } = <namespace import>`, its `{` at `open`, passes on: the properties it takes, which are the
 * names of that file, and with a rest or a computed one, the whole of it.
 */
const destructured = (
	text: string,
	tokens: ReadonlyArray<Token>,
	open: number,
	bindings: ReadonlyMap<string, Binding>,
): ReExport | undefined => {
	const names: Array<string> = [];
	let whole = false;
	let depth = 0;
	let at = open;
	for (; at < tokens.length; at++) {
		const { kind } = tokens[at] as Token;
		if (OPENERS.has(kind)) depth++;
		else if (CLOSERS.has(kind)) depth--;
		if (depth === 0) break;
		if (depth !== 1 || (at !== open && kind !== SyntaxKind.CommaToken)) continue;
		const property = tokens[at + 1];
		if (property === undefined || property.kind === SyntaxKind.CloseBraceToken) continue;
		if (property.kind === SyntaxKind.DotDotDotToken || property.kind === SyntaxKind.OpenBracketToken) whole = true;
		else names.push(property.value);
	}
	// A type annotation may sit between the pattern and its `=`.
	while (at < tokens.length && tokens[at]?.kind !== SyntaxKind.EqualsToken) at++;
	const head = tokens[at + 1];
	if (!isWord(head) || !isWhole(text, tokens, at + 2)) return undefined;
	const binding = bindings.get(head.value);
	if (binding?.name !== "*") return undefined;
	return whole ? { star: true } : { star: false, specifier: binding.specifier, names };
};

const DECLARATIONS: ReadonlySet<SyntaxKind> = new Set([
	SyntaxKind.ConstKeyword,
	SyntaxKind.LetKeyword,
	SyntaxKind.VarKeyword,
]);

/**
 * Every re-export of `text`: each `export … from` statement, and each way of exporting what an import bound, which is
 * the same thing in two statements: a name of an `export { … }` list, an `export default` of the name, an
 * `export import` alias of it, or a namespace taken apart by an `export const { … }`.
 */
const reExports = (text: string): ReadonlyArray<ReExport> => {
	const tokens = tokenize(text);
	const bindings = importedBindings(tokens);
	const found: Array<ReExport> = [];
	tokens.forEach((token, start) => {
		if (token.kind !== SyntaxKind.ExportKeyword) return;
		const keep = (each: ReExport | undefined): void => {
			if (each !== undefined) found.push(each);
		};
		const [next, after] = tokens.slice(start + 1, start + 3);
		if (next?.kind === SyntaxKind.ImportKeyword) {
			keep(aliased(tokens, start + 1, bindings));
			return;
		}
		if (next?.kind === SyntaxKind.DefaultKeyword) {
			const binding = isWord(after) && isWhole(text, tokens, start + 3) ? bindings.get(after.value) : undefined;
			keep(binding && passOn(binding));
			return;
		}
		if (next !== undefined && DECLARATIONS.has(next.kind)) {
			if (after?.kind === SyntaxKind.OpenBraceToken) keep(destructured(text, tokens, start + 2, bindings));
			return;
		}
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
			if (imported !== undefined) found.push(passOn(imported));
		}
	});
	return found;
};

/**
 * What is wrong with the re-exports of `pkg`, one message each. Only a converted package is read, and of it every source
 * file but the entry files: the one the `"."` key names, and each special entry's file that its own key names. A file
 * that another explicit key names is read, and a module file is judged as one even when a key names it. A file that is
 * neither, wherever it sits, re-exports nothing, as no file of `src/internal/` does.
 */
export const reExportProblems = (pkg: KitPackage): ReadonlyArray<string> => {
	if (!pkg.converted) return [];
	const src = join(pkg.dir, "src");
	const internal = `${join(src, "internal")}${sep}`;
	const shown = (file: string): string => relative(pkg.dir, file).split(sep).join("/");
	const problems: Array<string> = [];
	/** The module file that first re-exports each declaration of `internal/`, by its file and its name there. */
	const homes = new Map<string, string>();

	const modules = [src, ...ENTRIES.map((entry) => join(src, entry))].flatMap(moduleFiles).map(({ file }) => file);
	for (const file of modules) {
		/** What this file re-exports from `internal/`: each name there, by its key in `homes`. */
		const own = new Map<string, string>();
		for (const each of reExports(readFileSync(file, "utf8"))) {
			if (each.star) {
				problems.push(`${pkg.name}: ${shown(file)} has a star re-export; only an entry file may`);
				continue;
			}
			const target = resolve(dirname(file), each.specifier);
			if (each.specifier.startsWith(".") && target.startsWith(internal)) {
				// `./parts`, `./parts.js` and `./parts.ts` are one file.
				const source = target.replace(/\.[cm]?[jt]sx?$/, "");
				for (const name of each.names) own.set(JSON.stringify([source, name]), name);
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

	const entryKeys: ReadonlySet<string> = new Set([".", ...ENTRIES.map((entry) => `./${entry}`)]);
	const entryFiles = new Set(
		Object.entries(pkg.manifest.exports as Readonly<Record<string, unknown>>).flatMap(([key, value]) =>
			entryKeys.has(key) ? exportTargets(value).map((target) => join(pkg.dir, target)) : [],
		),
	);
	for (const file of sourceFiles(src)) {
		const isInternal = file.startsWith(internal);
		if (modules.includes(file) || (entryFiles.has(file) && !isInternal)) continue;
		if (reExports(readFileSync(file, "utf8")).length === 0) continue;
		problems.push(
			isInternal
				? `${pkg.name}: ${shown(file)} re-exports; internal files only declare`
				: `${pkg.name}: ${shown(file)} re-exports; it is neither a module nor an entry file`,
		);
	}
	return problems;
};
