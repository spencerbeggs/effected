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

/** What evaluating `node` evaluates in turn: nothing of a function's body, a method's or an instance field's value. */
const evaluated = (node: AstNode): ReadonlyArray<unknown> => {
	switch (node.type) {
		case "FunctionDeclaration":
		case "FunctionExpression":
		case "ArrowFunctionExpression":
			return [];
		case "MethodDefinition":
		case "PropertyDefinition":
		case "AccessorProperty":
			return [
				...(node.computed === true ? [node.key] : []),
				...(node.static === true && node.type !== "MethodDefinition" ? [node.value] : []),
			];
		default:
			return Object.values(node).flat();
	}
};

/** Whether evaluating `node` evaluates a node `test` accepts. */
const holds = (node: unknown, test: (node: AstNode) => boolean): boolean =>
	isNode(node) && (test(node) || evaluated(node).some((child) => holds(child, test)));

/** `require("x")` is how a `.cjs` spells an import, and the module it loads may be wanted for that alone. */
const isRequire = (node: AstNode): boolean =>
	node.type === "CallExpression" && isNode(node.callee) && node.callee.name === "require";

const isCall = (node: AstNode): boolean =>
	node.type === "CallExpression" || node.type === "NewExpression" || node.type === "TaggedTemplateExpression";

/** The operands of a comma or a `void` whose value nothing takes. */
const discarded = (node: AstNode): ReadonlyArray<unknown> => {
	if (node.type === "SequenceExpression") return (node.expressions as ReadonlyArray<unknown>).slice(0, -1);
	return node.type === "UnaryExpression" && node.operator === "void" ? [node.argument] : [];
};

/**
 * Whether `node` itself, and not a call whose value something takes, does what must happen even when no one uses the
 * call around it.
 */
const isEffect = (node: AstNode): boolean =>
	node.type === "AwaitExpression" ||
	node.type === "ImportExpression" ||
	node.type === "AssignmentExpression" ||
	node.type === "UpdateExpression" ||
	node.type === "StaticBlock" ||
	(node.type === "UnaryExpression" && node.operator === "delete") ||
	isRequire(node) ||
	discarded(node).some((operand) => holds(operand, isCall));

/**
 * The calls and `new`s a module evaluates while it loads whose result is bound, in order: those in a variable
 * initializer, a default export, a class's `extends` or a static field, their arguments' included.
 *
 * @remarks
 * A call whose value nothing takes is there for its effect and is left alone: a bare statement, every operand of a comma
 * but the last, an awaited call, a `static` block. So is an assignment's right side, which another binding holds, and a
 * call inside a function, which does not run at load; an immediately invoked function is marked as the call it is, and
 * its body is not read.
 *
 * A bundler that drops a marked call keeps its arguments' effects and drops its callee whole. So a call whose callee
 * holds an effect, as in `(await init()).db()`, is left alone too. A call in the callee, as in `a().b()`, is no such
 * effect: its value is taken, and one mark covers the chain.
 *
 * @param ast - The program rolldown's parser makes of `code`.
 */
export const pureMarks = (code: string, ast: unknown): ReadonlyArray<PureMark> => {
	const marks: Array<PureMark> = [];
	// The calls of `a().b()` start at one place, and a mark there is the outermost one's. That one is met first and
	// decides for all of them.
	const decided = new Set<number>();
	const visit = (node: unknown, bound: boolean): void => {
		if (!isNode(node)) return;
		const children = (inherited: boolean): void => {
			for (const child of evaluated(node)) visit(child, inherited);
		};
		switch (node.type) {
			case "StaticBlock":
				return;
			case "PropertyDefinition":
			case "AccessorProperty":
			case "MethodDefinition":
			case "ExportDefaultDeclaration":
				children(true);
				return;
			case "ClassDeclaration":
			case "ClassExpression":
				visit(node.superClass, true);
				visit(node.body, false);
				return;
			case "VariableDeclarator":
				visit(node.init, true);
				return;
			case "AwaitExpression":
			case "AssignmentExpression":
				children(false);
				return;
			case "CallExpression":
			case "NewExpression":
				if (bound && !decided.has(node.start)) {
					decided.add(node.start);
					const before = code.slice(Math.max(0, node.start - MARKED_REACH), node.start);
					if (!MARKED.test(before) && !isRequire(node) && !holds(node.callee, isEffect)) {
						const callee = node.callee as AstNode;
						marks.push({ at: node.start, callee: code.slice(callee.start, callee.end) });
					}
				}
				children(bound);
				return;
			default: {
				const dropped = discarded(node);
				for (const child of evaluated(node)) visit(child, bound && !dropped.includes(child));
			}
		}
	};
	visit(ast, false);
	return marks.sort((a, b) => a.at - b.at);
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
