import * as GlobPattern from "@effected/glob/GlobPattern";
import type { DescendError } from "@effected/walker";
import { descend } from "@effected/walker";
import { decode } from "@jridgewell/sourcemap-codec";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Result from "effect/Result";
import type { Expression, Node, SourceFile, TypeNode } from "typescript/ast";
import {
	ModifierFlags,
	SyntaxKind,
	isAsExpression,
	isExportAssignment,
	isExportDeclaration,
	isFunctionDeclaration,
	isIdentifier,
	isNamedExports,
	isParenthesizedExpression,
	isTypeAssertion,
	isVariableStatement,
} from "typescript/ast";
import { withParsedSource } from "../dts/parse.js";

/**
 * The `issues.json` code of an exported declaration the declaration pass typed `any` where the source wrote none.
 *
 * @internal
 */
export const INFERRED_ANY_EXPORT = "inferred-any-export";

/** One top-level export a declaration file types `any`, at the 0-based position of its name in that file. */
export interface AnyTypedExport {
	/** The name the module exports it under. */
	readonly name: string;
	/** The module-local name its declaration carries (differs from `name` under `export { local as name }`). */
	readonly localName: string;
	readonly line: number;
	readonly column: number;
}

/** One export the declaration pass typed `any` with no `any` in its source, located at its source when mapped. */
export interface InferredAnyExport {
	readonly name: string;
	/** The source file, or the declaration file when no declaration map leads back to one. */
	readonly file: string;
	/** 1-based. */
	readonly line: number;
	/** 1-based. */
	readonly column: number;
}

const isAny = (type: TypeNode | undefined): boolean => type?.kind === SyntaxKind.AnyKeyword;

const isExported = (node: Node): boolean =>
	(((node as { readonly modifierFlags?: ModifierFlags }).modifierFlags ?? 0) & ModifierFlags.Export) !== 0;

const position = (sf: SourceFile, node: Node): { readonly line: number; readonly column: number } => {
	const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
	return { line, column: character };
};

/**
 * Every top-level export a declaration source types `any`: an exported `const`/`let`/`var` declared `: any`, an
 * exported function returning `any`, and a module-local declared either way that an `export { … }` clause or an
 * `export default` names. Pure parsing — no I/O.
 *
 * @internal
 */
export function anyTypedExports(source: string, fileName: string): ReadonlyArray<AnyTypedExport> {
	return withParsedSource(fileName, source, (sf) => {
		const found: AnyTypedExport[] = [];
		const locals = new Map<string, { readonly line: number; readonly column: number }>();
		const record = (name: string, node: Node, exported: boolean): void => {
			const at = position(sf, node);
			if (exported) found.push({ name, localName: name, ...at });
			else if (!locals.has(name)) locals.set(name, at);
		};
		for (const stmt of sf.statements) {
			if (isVariableStatement(stmt)) {
				for (const decl of stmt.declarationList.declarations) {
					if (isIdentifier(decl.name) && isAny(decl.type)) record(decl.name.text, decl.name, isExported(stmt));
				}
			} else if (isFunctionDeclaration(stmt) && stmt.name !== undefined && isAny(stmt.type)) {
				if (!found.some((f) => f.localName === stmt.name?.text)) record(stmt.name.text, stmt.name, isExported(stmt));
			}
		}
		for (const stmt of sf.statements) {
			if (isExportDeclaration(stmt) && stmt.moduleSpecifier === undefined && !stmt.isTypeOnly) {
				const clause = stmt.exportClause;
				if (clause === undefined || !isNamedExports(clause)) continue;
				for (const spec of clause.elements) {
					if (spec.isTypeOnly) continue;
					const localName = (spec.propertyName ?? spec.name).text;
					const at = locals.get(localName);
					if (at !== undefined) found.push({ name: spec.name.text, localName, ...at });
				}
			} else if (isExportAssignment(stmt) && !stmt.isExportEquals && isIdentifier(stmt.expression)) {
				const at = locals.get(stmt.expression.text);
				if (at !== undefined) found.push({ name: "default", localName: stmt.expression.text, ...at });
			}
		}
		return found;
	});
}

/** An expression that is, past parentheses, an `as any` or `<any>` assertion. */
const assertsAny = (expression: Expression | undefined): boolean => {
	let current = expression;
	while (current !== undefined && isParenthesizedExpression(current)) current = current.expression;
	if (current === undefined) return false;
	return (isAsExpression(current) || isTypeAssertion(current)) && isAny(current.type);
};

/**
 * Whether the source writes the `any` itself for the top-level declaration named `localName`: a variable annotated
 * `: any` or initialized with an `as any` assertion, or a function whose return type is annotated `any`. For a name the
 * source does not declare (the `_default` local the declaration pass invents for `export default <expression>`), the
 * source's `export default` decides, by the same assertion rule. Pure parsing — no I/O.
 *
 * @internal
 */
export function sourceWritesAny(source: string, fileName: string, localName: string, exportedName: string): boolean {
	return withParsedSource(fileName, source, (sf) => {
		let declared = false;
		for (const stmt of sf.statements) {
			if (isVariableStatement(stmt)) {
				for (const decl of stmt.declarationList.declarations) {
					if (!isIdentifier(decl.name) || decl.name.text !== localName) continue;
					declared = true;
					if (isAny(decl.type) || (decl.type === undefined && assertsAny(decl.initializer))) return true;
				}
			} else if (isFunctionDeclaration(stmt) && stmt.name?.text === localName) {
				declared = true;
				if (isAny(stmt.type)) return true;
			}
		}
		if (declared || exportedName !== "default") return false;
		return sf.statements.some((stmt) => isExportAssignment(stmt) && assertsAny(stmt.expression));
	});
}

/** Every per-module declaration file, at any depth. */
const DECLARATIONS = Result.getOrThrow(
	GlobPattern.compileResult("**/*.d.{ts,mts,cts}", GlobPattern.GlobPatternOptions.make({ dot: true })),
);

/** The parts of a `.d.ts.map` a position is traced through. */
export interface DeclarationMap {
	readonly sources: ReadonlyArray<string>;
	readonly sourceRoot?: string;
	readonly mappings: string;
}

/**
 * The original position a declaration map gives a 0-based generated position: the last segment on the line that starts
 * at or before the column, or else the line's first segment. Undefined when the line has no sourced segment.
 */
export const originalPosition = (
	map: DeclarationMap,
	line: number,
	column: number,
): { readonly source: string; readonly line: number; readonly column: number } | undefined => {
	const segments = (decode(map.mappings)[line] ?? []).flatMap((s) => {
		const [generated, source, sourceLine, sourceColumn] = s;
		return source === undefined || sourceLine === undefined || sourceColumn === undefined
			? []
			: [{ generated, source, line: sourceLine, column: sourceColumn }];
	});
	const before = segments.filter((s) => s.generated <= column);
	const segment = before[before.length - 1] ?? segments[0];
	if (segment === undefined) return undefined;
	const source = map.sources[segment.source];
	if (source === undefined) return undefined;
	return { source, line: segment.line, column: segment.column };
};

/**
 * Every export under a per-module declarations directory that the declaration pass typed `any` where the source wrote
 * no `any`: what tsgo emits, silently, for an inferred type it cannot name (TS2883 in a typecheck with `declaration`
 * on). Each declaration file is read with its `.d.ts.map`, which leads to the source file and line that decide whether
 * the `any` was written there; an export with no map back to a source is reported at its declaration, since nothing
 * shows the `any` was meant. A missing directory has none.
 *
 * @param declarationsDir - The directory to scan, at any depth.
 * @param options - `mappedOnly` skips what the declaration pass did not type, for a scan of a published directory: a
 * declaration file with no map beside it, which was written by hand or only re-exports, and an export whose map names a
 * source that does not exist, which was vendored with its map.
 *
 * @internal
 */
export const findInferredAnyExports: (
	declarationsDir: string,
	options?: { readonly mappedOnly?: boolean | undefined },
) => Effect.Effect<
	ReadonlyArray<InferredAnyExport>,
	DescendError | PlatformError.PlatformError,
	FileSystem.FileSystem | Path.Path
> = Effect.fnUntraced(function* (declarationsDir, options) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const root = path.resolve(declarationsDir);
	if (!(yield* fs.exists(root))) return [];
	const files = yield* descend(DECLARATIONS, { cwd: root, prune: [], followSymlinks: true, onUnreadable: "skip" });
	// Partitions that share a module each hold a declaration of it, and one source position is one finding.
	const found = new Map<string, InferredAnyExport>();
	for (const rel of [...files].sort()) {
		const dtsPath = path.join(root, rel);
		const exports = anyTypedExports(yield* fs.readFileString(dtsPath), dtsPath);
		if (exports.length === 0) continue;
		const mapPath = `${dtsPath}.map`;
		const mapped = yield* fs.exists(mapPath);
		if (!mapped && options?.mappedOnly === true) continue;
		const map = mapped ? (JSON.parse(yield* fs.readFileString(mapPath)) as DeclarationMap) : undefined;
		const sources = new Map<string, string | undefined>();
		const readSource = (file: string) =>
			Effect.gen(function* () {
				if (!sources.has(file)) {
					sources.set(file, (yield* fs.exists(file)) ? yield* fs.readFileString(file) : undefined);
				}
				return sources.get(file);
			});
		for (const entry of exports) {
			const original = map === undefined ? undefined : originalPosition(map, entry.line, entry.column);
			const sourceFile =
				original === undefined || map === undefined
					? undefined
					: path.resolve(path.dirname(mapPath), map.sourceRoot ?? "", original.source);
			const sourceText = sourceFile === undefined ? undefined : yield* readSource(sourceFile);
			// A map that came with a vendored file: the pass's own lead to a source that is there.
			if (options?.mappedOnly === true && sourceFile !== undefined && sourceText === undefined) continue;
			if (
				sourceFile !== undefined &&
				sourceText !== undefined &&
				sourceWritesAny(sourceText, sourceFile, entry.localName, entry.name)
			) {
				continue;
			}
			const at: InferredAnyExport =
				sourceFile !== undefined && sourceText !== undefined && original !== undefined
					? { name: entry.name, file: sourceFile, line: original.line + 1, column: original.column + 1 }
					: { name: entry.name, file: dtsPath, line: entry.line + 1, column: entry.column + 1 };
			found.set(JSON.stringify([at.name, at.file, at.line, at.column]), at);
		}
	}
	return [...found.values()];
});

/**
 * The diagnostic text for one export the declaration pass typed `any`.
 *
 * @internal
 */
export const inferredAnyText = (name: string): string =>
	`The declaration pass typed the export "${name}" as any: its inferred type cannot be named from this package. Annotate its type in the source.`;
