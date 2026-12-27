// `node:path` rather than `Path`: pure string operations in a synchronous plugin factory.
import { isAbsolute, relative, resolve, sep } from "node:path";
import type { Plugin } from "rolldown";
import { applyEdits, parserOptionsFor } from "./escape-controls-plugin.js";

interface AstNode {
	readonly type: string;
	readonly start: number;
	readonly end: number;
	readonly [key: string]: unknown;
}

const isNode = (value: unknown): value is AstNode =>
	typeof value === "object" && value !== null && typeof (value as { readonly type?: unknown }).type === "string";

/** As rolldown prints its own. */
const MARK = "/* @__PURE__ */ ";
/** A mark, then nothing but space and opening parentheses up to the call. */
const MARKED = /[#@]__PURE__\s*\*\/[\s(]*$/;
/** How far before a call {@link MARKED} looks, past any mark a printer writes. */
const MARKED_REACH = 40;

/** The module of rolldown's own helpers, which it adds to a chunk that needs one. */
const ROLLDOWN_RUNTIME = `${String.fromCodePoint(0)}rolldown/runtime.js`;

/** One call to mark: its offset, and the source text of its callee. */
export interface PureMark {
	readonly at: number;
	readonly callee: string;
}

/** `require("x")` is how a `.cjs` spells an import, and the module it loads may be wanted for that alone. */
const isRequire = (call: AstNode): boolean => isNode(call.callee) && call.callee.name === "require";

/**
 * The calls and `new`s a module evaluates while it loads whose result is bound, in order: those in a variable
 * initializer, a default export, a class's `extends` or a static field, their arguments' included.
 *
 * @remarks
 * A call whose value nothing takes is there for its effect and is left alone: a bare statement, every operand of a comma
 * but the last, an awaited call, a `static` block. So is one inside a function, which does not run at load; an
 * immediately invoked function is marked as the call it is, and its body is not read.
 *
 * @param ast - The program rolldown's parser makes of `code`.
 */
export const pureMarks = (code: string, ast: unknown): ReadonlyArray<PureMark> => {
	// By offset: the two calls of `a()()` start at one place, and one mark there covers both.
	const marks = new Map<number, PureMark>();
	const children = (node: AstNode, bound: boolean): void => {
		for (const value of Object.values(node)) {
			if (Array.isArray(value)) for (const item of value) visit(item, bound);
			else visit(value, bound);
		}
	};
	const visit = (node: unknown, bound: boolean): void => {
		if (!isNode(node)) return;
		switch (node.type) {
			case "FunctionDeclaration":
			case "FunctionExpression":
			case "ArrowFunctionExpression":
			case "StaticBlock":
				return;
			case "MethodDefinition":
			case "PropertyDefinition":
			case "AccessorProperty":
				if (node.computed === true) visit(node.key, true);
				if (node.static === true && node.type !== "MethodDefinition") visit(node.value, true);
				return;
			case "ClassDeclaration":
			case "ClassExpression":
				visit(node.superClass, true);
				visit(node.body, false);
				return;
			case "VariableDeclarator":
				visit(node.init, true);
				return;
			case "ExportDefaultDeclaration":
				visit(node.declaration, true);
				return;
			case "AwaitExpression":
				visit(node.argument, false);
				return;
			case "SequenceExpression": {
				const expressions = node.expressions as ReadonlyArray<unknown>;
				for (const [index, expression] of expressions.entries()) {
					visit(expression, bound && index === expressions.length - 1);
				}
				return;
			}
			case "CallExpression":
			case "NewExpression": {
				const before = code.slice(Math.max(0, node.start - MARKED_REACH), node.start);
				if (bound && !marks.has(node.start) && !MARKED.test(before) && !isRequire(node)) {
					const callee = node.callee as AstNode;
					marks.set(node.start, { at: node.start, callee: code.slice(callee.start, callee.end) });
				}
				children(node, bound);
				return;
			}
			default:
				children(node, bound);
		}
	};
	visit(ast, false);
	return [...marks.values()].sort((a, b) => a.at - b.at);
};

/** Whether a module is a file of the package and not one of its dependencies'. A plugin's virtual module is no file. */
const isOwn = (packageDir: string, file: string): boolean => {
	if (!isAbsolute(file)) return false;
	const path = relative(packageDir, file);
	return !isAbsolute(path) && !path.split(sep).some((segment) => segment === ".." || segment === "node_modules");
};

/**
 * Marks the calls a chunk binds while it loads ({@link pureMarks}) as pure, so a consumer's bundler can drop the ones
 * whose binding it never uses.
 *
 * @remarks
 * It marks a chunk whole or not at all, and only one made of the package's own modules, none of them excluded: what
 * another package's calls do is not this one's to say. A chunk with a source map keeps its text, since a mark would move
 * what the map points at, and so does one the parser refuses, such as preserved JSX. `generateBundle` sees each chunk as
 * it is written: as minified, and as the hooks before it left it.
 */
export const pureCallsPlugin = (options: {
	/** The package's directory, canonical, as rolldown's module ids are. */
	readonly packageDir: string;
	/** The modules whose calls stay unmarked, as paths relative to `packageDir`. */
	readonly exclude: ReadonlyArray<string>;
	/** Told each path of `exclude` that is a module of a chunk, for a caller that reports the others. */
	readonly onExcluded?: (path: string) => void;
}): Plugin => {
	const excludes = options.exclude.map((path) => ({ path, file: resolve(options.packageDir, path) }));
	return {
		name: "effected:pure-calls",
		async generateBundle(output, bundle) {
			const { parseAstAsync } = await import("rolldown/parseAst");
			for (const chunk of Object.values(bundle)) {
				if (chunk.type !== "chunk" || /\.d\.[cm]?ts$/.test(chunk.fileName)) continue;
				const modules = chunk.moduleIds.filter((id) => id !== ROLLDOWN_RUNTIME).map((id) => id.split("?")[0] ?? id);
				const excluded = excludes.filter(({ file }) => modules.includes(file));
				for (const { path } of excluded) options.onExcluded?.(path);
				if (excluded.length > 0 || modules.length === 0) continue;
				if (!modules.every((file) => isOwn(options.packageDir, file))) continue;
				if (chunk.map != null || chunk.sourcemapFileName != null) continue;
				const { code } = chunk;
				const ast = await parseAstAsync(code, parserOptionsFor(chunk.fileName, output.format)).catch(() => undefined);
				chunk.code = applyEdits(
					code,
					pureMarks(code, ast).map(({ at }) => ({
						start: at,
						end: at,
						// A minified `a/b()` would otherwise read as a line comment.
						text: code[at - 1] === "/" ? ` ${MARK}` : MARK,
					})),
				);
			}
		},
	};
};
