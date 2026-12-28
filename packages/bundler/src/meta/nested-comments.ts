import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import type { Node, SourceFile } from "typescript/ast";
import { SyntaxKind, isIdentifier } from "typescript/ast";
import { withParsedSource } from "../dts/parse.js";
import type { DeclarationMap } from "./inferred-any.js";
import { originalPosition } from "./inferred-any.js";
import { sharedKey } from "./shared-declarations.js";

/**
 * A comment API Extractor checks and its model has no place for: one on a member written inside a type, or on a second
 * declaration merged into the first.
 *
 * @internal
 */
export interface NestedComment {
	/** The comment, delimiters included. */
	readonly text: string;
	/** The names leading from the top-level declaration to the innermost one the model has an item for. */
	readonly modelled: ReadonlyArray<string>;
	/** The names leading from there to the declaration commented on. */
	readonly path: ReadonlyArray<string>;
	/** The declaration's 0-based position in its declaration file. */
	readonly line: number;
	readonly column: number;
}

/**
 * A {@link NestedComment} of a file on disk.
 *
 * @internal
 */
export interface LocatedComment extends NestedComment {
	/** The declaration file holding it. */
	readonly file: string;
	/**
	 * Where a reader finds it, 1-based: the source its declaration was emitted from, or the declaration itself in a file
	 * with no map. Absent when the map says nothing about the declaration, as for the fields of a class's hoisted base.
	 */
	readonly origin?: { readonly file: string; readonly line: number; readonly column: number };
}

/** The declarations whose children API Extractor models as members. */
const CONTAINERS: ReadonlySet<SyntaxKind> = new Set([
	SyntaxKind.ClassDeclaration,
	SyntaxKind.EnumDeclaration,
	SyntaxKind.InterfaceDeclaration,
	SyntaxKind.ModuleDeclaration,
]);

/** Every kind of declaration API Extractor reads a comment of. */
const DECLARATIONS: ReadonlySet<SyntaxKind> = new Set([
	...CONTAINERS,
	SyntaxKind.CallSignature,
	SyntaxKind.ConstructSignature,
	SyntaxKind.Constructor,
	SyntaxKind.EnumMember,
	SyntaxKind.FunctionDeclaration,
	SyntaxKind.GetAccessor,
	SyntaxKind.IndexSignature,
	SyntaxKind.MethodDeclaration,
	SyntaxKind.MethodSignature,
	SyntaxKind.PropertyDeclaration,
	SyntaxKind.PropertySignature,
	SyntaxKind.SetAccessor,
	SyntaxKind.TypeAliasDeclaration,
	SyntaxKind.VariableDeclaration,
]);

/** What a second declaration of one name merges into, or undefined for a kind whose every declaration is an item. */
const mergesInto = (kind: SyntaxKind): string | undefined => {
	if (kind === SyntaxKind.GetAccessor || kind === SyntaxKind.SetAccessor) return "accessor";
	return kind !== SyntaxKind.ClassDeclaration && CONTAINERS.has(kind) ? String(kind) : undefined;
};

/** A declaration's name as a path of one, or of none when it has no plain one. */
const nameOf = (node: Node): ReadonlyArray<string> => {
	const { name } = node as { readonly name?: Node };
	return name !== undefined && isIdentifier(name) ? [name.text] : [];
};

/** Runs `use` on each declaration nearest under a node, past whatever types and lists lie between. */
const eachDeclaration = (node: Node, use: (declaration: Node) => void): void => {
	node.forEachChild((child) => {
		if (DECLARATIONS.has(child.kind)) use(child);
		else eachDeclaration(child, use);
	});
};

/** The doc comment closest before a node, which is the one API Extractor reads. */
const commentOf = (node: Node, sf: SourceFile): string | undefined =>
	sf.text
		.slice(node.getFullStart(), node.getStart(sf))
		.match(/\/\*\*(?!\/)[\s\S]*?\*\//g)
		?.at(-1);

/**
 * Every {@link NestedComment} of a declaration file that holds a `{@link}`, by the name of its top-level declaration.
 *
 * @internal
 */
export const nestedComments = (source: string, fileName: string): ReadonlyMap<string, ReadonlyArray<NestedComment>> =>
	withParsedSource(fileName, source, (sf) => {
		const found = new Map<string, NestedComment[]>();
		const record = (node: Node, modelled: ReadonlyArray<string>, path: ReadonlyArray<string>): void => {
			const text = commentOf(node, sf);
			if (text?.includes("{@link") !== true) return;
			const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
			const [top = "default", ...members] = modelled;
			const comments = found.get(top) ?? [];
			found.set(top, comments);
			comments.push({ text, modelled: members, path, line, column: character });
		};
		/** The declarations inside one the model has no item for, `path` leading to it from the last one it has. */
		const nested = (node: Node, modelled: ReadonlyArray<string>, path: ReadonlyArray<string>): void =>
			eachDeclaration(node, (child) => {
				const at = [...path, ...nameOf(child)];
				record(child, modelled, at);
				nested(child, modelled, at);
			});
		/** The declarations inside one the model has an item for, or at the top level of the file. */
		const visit = (node: Node, modelled: ReadonlyArray<string>): void => {
			if (node !== sf && !CONTAINERS.has(node.kind)) {
				nested(node, modelled, []);
				return;
			}
			const seen = new Set<string>();
			eachDeclaration(node, (child) => {
				const name = nameOf(child);
				const at = [...modelled, ...name];
				const group = mergesInto(child.kind);
				if (group !== undefined) {
					const key = [group, ...name].join(" ");
					if (seen.has(key)) record(child, at, []);
					seen.add(key);
				}
				visit(child, at);
			});
		};
		visit(sf, []);
		return found;
	});

/**
 * The {@link NestedComment}s of some declaration files, by the {@link sharedKey} of the top-level declaration.
 *
 * @internal
 */
export const readNestedComments: (
	files: Iterable<string>,
) => Effect.Effect<
	ReadonlyMap<string, ReadonlyArray<LocatedComment>>,
	PlatformError.PlatformError,
	FileSystem.FileSystem | Path.Path
> = Effect.fnUntraced(function* (files) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const found = new Map<string, ReadonlyArray<LocatedComment>>();
	for (const file of files) {
		const comments = nestedComments(yield* fs.readFileString(file), file);
		if (comments.size === 0) continue;
		const mapPath = `${file}.map`;
		const map = (yield* fs.exists(mapPath))
			? (JSON.parse(yield* fs.readFileString(mapPath)) as DeclarationMap)
			: undefined;
		for (const [name, nested] of comments) {
			found.set(
				sharedKey(file, name),
				nested.map((comment) => {
					const at =
						map === undefined
							? { source: file, line: comment.line, column: comment.column }
							: originalPosition(map, comment.line, comment.column);
					if (at === undefined) return { ...comment, file };
					const source = path.resolve(path.dirname(file), map?.sourceRoot ?? "", at.source);
					return { ...comment, file, origin: { file: source, line: at.line + 1, column: at.column + 1 } };
				}),
			);
		}
	}
	return found;
});
