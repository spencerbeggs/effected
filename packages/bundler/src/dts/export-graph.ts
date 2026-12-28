import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import type { SourceFile } from "typescript/ast";
import {
	ModifierFlags,
	isClassDeclaration,
	isExportAssignment,
	isExportDeclaration,
	isExpressionWithTypeArguments,
	isIdentifier,
	isImportDeclaration,
	isNamedImports,
	isNamespaceExport,
	isStringLiteral,
} from "typescript/ast";
import { withParsedSource } from "./parse.js";
import { declaredNames, modifierFlagsOf } from "./reexport-stub.js";

/**
 * One name an entry exports: where it is declared and the dotted path a consumer reads it by.
 *
 * @internal
 */
export interface ExportedName {
	/** Absolute path of the `.d.ts` that declares it. */
	readonly file: string;
	/** The name declared there. */
	readonly local: string;
	/** `["AtomicFile", "write"]` for a member of a namespace, `["Git"]` for a name of the entry's own. */
	readonly path: ReadonlyArray<string>;
}

/**
 * Everything an entry exports from this package's own declaration files. A name it re-exports from another package is
 * left out, and so is one that leads nowhere.
 *
 * @internal
 */
export interface EntryExports {
	/** The file holding the entry's surface, which an import of the whole entry stands for. */
	readonly module: string;
	readonly names: ReadonlyArray<ExportedName>;
	/** Each namespace the entry itself exports, by name, with the declaration file it holds. */
	readonly namespaces: ReadonlyMap<string, string>;
	/**
	 * The name each export of the entry's own is declared under, by its exported name: `impl` for `one` of
	 * `export { impl as one }`. A namespace is declared by its import, `V` in `import * as V`.
	 */
	readonly locals: ReadonlyMap<string, string>;
}

/**
 * The `local` a namespace object stands under, as in `import * as X`: it holds a whole file, so no name declared there
 * is it, and no identifier reads `*`.
 *
 * @internal
 */
export const NAMESPACE_LOCAL = "*";

/**
 * What the declarations of one file can name: what the file declares, and what it imports from the package's own files.
 *
 * @internal
 */
export interface ModuleScope {
	/** Absolute path of the `.d.ts`. */
	readonly file: string;
	/** The files its declaration map leads back to. */
	readonly sources: ReadonlyArray<string>;
	/** Every name it declares at the top level, exported or not. */
	readonly declared: ReadonlySet<string>;
	/** Each `X_base` constant it declares that its own class `X` extends: what a class extending a call is declared with. */
	readonly bases: ReadonlySet<string>;
	/**
	 * Each declaration of another file it imports, by the name declared there. A namespace import is listed by its name
	 * here, with {@link NAMESPACE_LOCAL} as its `local`, and so is every name the namespace holds.
	 */
	readonly imported: ReadonlyArray<{ readonly name: string; readonly file: string; readonly local: string }>;
}

/** What one exported name of a module is bound to. */
type Binding =
	| { readonly _tag: "Local"; readonly name: string }
	| { readonly _tag: "Imported"; readonly specifier: string; readonly name: string }
	| { readonly _tag: "Namespace"; readonly specifier: string; readonly local: string };

/** One declaration file's exports, read without following anything. */
interface ModuleExports {
	readonly bindings: ReadonlyMap<string, Binding>;
	/** The modules it re-exports whole. */
	readonly stars: ReadonlyArray<string>;
	/** Every module it imports from or re-exports. */
	readonly specifiers: ReadonlySet<string>;
	/** What its imports bind, by the name used here. */
	readonly imported: ReadonlyMap<string, Binding>;
	readonly declared: ReadonlySet<string>;
	readonly bases: ReadonlySet<string>;
	/** Whether it holds anything besides imports and exports of other modules. */
	readonly declares: boolean;
}

/** Where a name leads once every re-export is followed. */
type Target =
	| { readonly _tag: "Declaration"; readonly file: string; readonly local: string }
	| { readonly _tag: "Namespace"; readonly file: string; readonly local: string };

/** The bindings a module's imports make. rolldown writes a re-export as an import and an `export { … }`. */
const importedBindings = (sf: SourceFile): ReadonlyMap<string, Binding> => {
	const imported = new Map<string, Binding>();
	for (const stmt of sf.statements) {
		if (!isImportDeclaration(stmt) || !isStringLiteral(stmt.moduleSpecifier)) continue;
		const specifier = stmt.moduleSpecifier.text;
		const clause = stmt.importClause;
		if (clause === undefined) continue;
		if (clause.name !== undefined) imported.set(clause.name.text, { _tag: "Imported", specifier, name: "default" });
		const named = clause.namedBindings;
		if (named === undefined) continue;
		if (isNamedImports(named)) {
			for (const el of named.elements) {
				imported.set(el.name.text, { _tag: "Imported", specifier, name: (el.propertyName ?? el.name).text });
			}
		} else {
			imported.set(named.name.text, { _tag: "Namespace", specifier, local: named.name.text });
		}
	}
	return imported;
};

/** The `X_base` constants the file's classes extend. The class `X` it goes with is `default` for one with no name. */
const baseConstants = (sf: SourceFile, declared: ReadonlySet<string>): ReadonlySet<string> => {
	const bases = new Set<string>();
	for (const stmt of sf.statements) {
		if (!isClassDeclaration(stmt)) continue;
		const base = `${stmt.name?.text ?? "default"}_base`;
		if (!declared.has(base)) continue;
		for (const type of stmt.heritageClauses?.flatMap((clause) => clause.types) ?? []) {
			if (!isExpressionWithTypeArguments(type) || !isIdentifier(type.expression)) continue;
			if (type.expression.text === base) bases.add(base);
		}
	}
	return bases;
};

const moduleExports = (source: string, fileName: string): ModuleExports =>
	withParsedSource(fileName, source, (sf) => {
		const imported = importedBindings(sf);
		const bindings = new Map<string, Binding>();
		const stars: string[] = [];
		const specifiers = new Set<string>();
		let declares = false;
		const local = (name: string): Binding => imported.get(name) ?? { _tag: "Local", name };
		for (const stmt of sf.statements) {
			if (isImportDeclaration(stmt)) {
				if (isStringLiteral(stmt.moduleSpecifier)) specifiers.add(stmt.moduleSpecifier.text);
			} else if (isExportDeclaration(stmt)) {
				const clause = stmt.exportClause;
				const specifier =
					stmt.moduleSpecifier !== undefined && isStringLiteral(stmt.moduleSpecifier)
						? stmt.moduleSpecifier.text
						: undefined;
				if (specifier !== undefined) specifiers.add(specifier);
				if (clause === undefined) {
					if (specifier !== undefined) stars.push(specifier);
				} else if (isNamespaceExport(clause)) {
					if (specifier !== undefined) {
						bindings.set(clause.name.text, { _tag: "Namespace", specifier, local: clause.name.text });
					}
				} else {
					for (const el of clause.elements) {
						const name = (el.propertyName ?? el.name).text;
						bindings.set(el.name.text, specifier === undefined ? local(name) : { _tag: "Imported", specifier, name });
					}
				}
			} else if (isExportAssignment(stmt)) {
				declares = true;
				if (!stmt.isExportEquals) {
					bindings.set("default", local(isIdentifier(stmt.expression) ? stmt.expression.text : "default"));
				}
			} else {
				declares = true;
				const flags = modifierFlagsOf(stmt);
				if ((flags & ModifierFlags.Export) === 0) continue;
				const names = declaredNames(stmt);
				if ((flags & ModifierFlags.Default) !== 0) bindings.set("default", local(names[0] ?? "default"));
				else for (const name of names) bindings.set(name, local(name));
			}
		}
		const declared = new Set(sf.statements.flatMap(declaredNames));
		return { bindings, stars, specifiers, declares, imported, declared, bases: baseConstants(sf, declared) };
	});

/** The declaration file a relative specifier names: `./a.js` is `./a.d.ts`, and `./a.cjs` is `./a.d.cts`. */
const declarationFileOf = (specifier: string): string => {
	if (/\.d\.[cm]?ts$/.test(specifier)) return specifier;
	const js = /\.([cm]?)js$/.exec(specifier);
	return js === null ? `${specifier}.d.ts` : `${specifier.slice(0, js.index)}.d.${js[1]}ts`;
};

type Read<A> = Effect.Effect<A, PlatformError.PlatformError>;

/**
 * The declaration file each of the package's own specifiers names, for a tree whose files import the package by its own
 * name (`dtsExternals` keeps such an import).
 *
 * @internal
 */
export type OwnSpecifiers = Readonly<Record<string, string>>;

/**
 * An entry's export path (`.`, `./sub`), which without one of its own is the path entries are named after.
 *
 * @internal
 */
export const exportPathOfEntry = (exportPaths: Readonly<Record<string, string>>, entry: string): string =>
	exportPaths[entry] ?? (entry === "index" ? "." : `./${entry}`);

/**
 * The {@link OwnSpecifiers} of a package.
 *
 * @param files - Each entry's declaration file, by entry name.
 *
 * @internal
 */
export const ownSpecifiersOf = (
	packageName: string,
	files: Readonly<Record<string, string>>,
	exportPaths: Readonly<Record<string, string>>,
): OwnSpecifiers =>
	Object.fromEntries(
		Object.entries(files).map(([entry, file]) => [
			`${packageName}${exportPathOfEntry(exportPaths, entry).slice(1)}`,
			file,
		]),
	);

/** The declaration files reachable from one entry, each parsed once. */
const makeGraph = Effect.fnUntraced(function* (own: OwnSpecifiers) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const modules = new Map<string, ModuleExports>();

	const read = (file: string): Read<ModuleExports> =>
		Effect.gen(function* () {
			const known = modules.get(file);
			if (known !== undefined) return known;
			const parsed = moduleExports(yield* fs.readFileString(file), file);
			modules.set(file, parsed);
			return parsed;
		});

	/** The file a specifier names, or undefined for another package's module and for one that is not there. */
	const locate = (from: string, specifier: string): Read<string | undefined> =>
		Effect.gen(function* () {
			const relative = specifier.startsWith("./") || specifier.startsWith("../");
			if (!relative && !Object.hasOwn(own, specifier)) return undefined;
			const file = relative
				? path.resolve(path.dirname(from), declarationFileOf(specifier))
				: path.resolve(own[specifier] as string);
			return (yield* fs.exists(file)) ? file : undefined;
		});

	/** Every name a module exports, its own first. A star passes on no default. */
	const namesOf = (file: string, seen = new Set<string>()): Read<ReadonlySet<string>> =>
		Effect.gen(function* () {
			seen.add(file);
			const { bindings, stars } = yield* read(file);
			const names = new Set(bindings.keys());
			for (const star of stars) {
				const target = yield* locate(file, star);
				if (target === undefined || seen.has(target)) continue;
				for (const name of yield* namesOf(target, seen)) if (name !== "default") names.add(name);
			}
			return names;
		});

	/** Where a module's exported name leads. `seen` ends a cycle of re-exports. */
	const lookup = (file: string, name: string, seen = new Set<string>()): Read<Target | undefined> =>
		Effect.gen(function* () {
			const key = JSON.stringify([file, name]);
			if (seen.has(key)) return undefined;
			seen.add(key);
			const { bindings, stars } = yield* read(file);
			const binding = bindings.get(name);
			if (binding !== undefined) return yield* follow(file, binding, seen);
			if (name === "default") return undefined;
			for (const star of stars) {
				const target = yield* locate(file, star);
				const found = target === undefined ? undefined : yield* lookup(target, name, seen);
				if (found !== undefined) return found;
			}
			return undefined;
		});

	/** Where a binding of `file` leads. */
	const follow = (file: string, binding: Binding, seen?: Set<string>): Read<Target | undefined> =>
		Effect.gen(function* () {
			if (binding._tag === "Local") return { _tag: "Declaration", file, local: binding.name };
			const target = yield* locate(file, binding.specifier);
			if (target === undefined) return undefined;
			return binding._tag === "Namespace"
				? { _tag: "Namespace", file: yield* moduleOf(target), local: binding.local }
				: yield* lookup(target, binding.name, seen);
		});

	/** The module a file is only a re-export of, or the file itself: every name, each under its own name. */
	const moduleOf = (file: string, seen = new Set<string>()): Read<string> =>
		Effect.gen(function* () {
			seen.add(file);
			const { bindings, declares, specifiers } = yield* read(file);
			const [specifier, ...others] = specifiers;
			if (declares || specifier === undefined || others.length > 0) return file;
			const target = yield* locate(file, specifier);
			if (target === undefined || seen.has(target)) return file;
			for (const [name, binding] of bindings) {
				if (binding._tag !== "Imported" || binding.name !== name) return file;
			}
			const own = yield* namesOf(file);
			for (const name of yield* namesOf(target)) if (!own.has(name)) return file;
			return yield* moduleOf(target, seen);
		});

	const entryExports = (entryDts: string): Read<EntryExports> =>
		Effect.gen(function* () {
			const names: ExportedName[] = [];
			const namespaces = new Map<string, string>();
			const locals = new Map<string, string>();
			/** `open` holds the namespaces being read, which is what ends one that contains itself. */
			const collect = (file: string, prefix: ReadonlyArray<string>, open: ReadonlySet<string>): Read<void> =>
				Effect.gen(function* () {
					for (const name of yield* namesOf(file)) {
						const target = yield* lookup(file, name);
						if (target === undefined) continue;
						const at = [...prefix, name];
						if (prefix.length === 0) locals.set(name, target.local);
						if (target._tag === "Declaration") {
							names.push({ file: target.file, local: target.local, path: at });
							continue;
						}
						if (prefix.length === 0) namespaces.set(name, target.file);
						if (!open.has(target.file)) yield* collect(target.file, at, new Set([...open, target.file]));
					}
				});
			const entry = yield* moduleOf(path.resolve(entryDts));
			yield* collect(entry, [], new Set([entry]));
			return { module: entry, names, namespaces, locals };
		});

	/** The sources a file's declaration map names, or none when no map lies beside it. */
	const sourcesOf = (file: string): Read<ReadonlyArray<string>> =>
		Effect.gen(function* () {
			const map = `${file}.map`;
			if (!(yield* fs.exists(map))) return [];
			const { sources, sourceRoot } = JSON.parse(yield* fs.readFileString(map)) as {
				readonly sources: ReadonlyArray<string>;
				readonly sourceRoot?: string;
			};
			return sources.map((source) => path.resolve(path.dirname(file), sourceRoot ?? "", source));
		});

	const scopes = (entryDts: string): Read<ReadonlyArray<ModuleScope>> =>
		Effect.gen(function* () {
			const files = new Set([path.resolve(entryDts)]);
			const found: ModuleScope[] = [];
			// A Set visits what is added to it while it is walked, so this reaches every file.
			for (const file of files) {
				const module = yield* read(file);
				for (const specifier of module.specifiers) {
					const target = yield* locate(file, specifier);
					if (target !== undefined) files.add(target);
				}
				const imported: Array<ModuleScope["imported"][number]> = [];
				for (const [name, binding] of module.imported) {
					const target = yield* follow(file, binding);
					if (target?._tag === "Declaration") {
						imported.push({ name: target.local, file: target.file, local: target.local });
					} else if (target !== undefined) {
						imported.push({ name, file: target.file, local: NAMESPACE_LOCAL });
						for (const member of yield* namesOf(target.file)) {
							const held = yield* lookup(target.file, member);
							if (held?._tag !== "Declaration") continue;
							imported.push({ name: held.local, file: held.file, local: held.local });
						}
					}
				}
				found.push({
					file,
					sources: yield* sourcesOf(file),
					declared: module.declared,
					bases: module.bases,
					imported,
				});
			}
			return found;
		});

	const entryModule = (entryDts: string): Read<string> =>
		Effect.gen(function* () {
			const file = path.resolve(entryDts);
			return (yield* fs.exists(file)) ? yield* moduleOf(file) : file;
		});

	return { entryExports, entryModule, scopes };
});

/**
 * A reader over one published tree that parses each file once, for a caller that reads several entries.
 *
 * @internal
 */
export interface ExportGraph {
	/**
	 * What an entry's declaration file exports, following re-exports to the files that declare them. Fails when the entry
	 * has no file.
	 *
	 * A namespace is entered, so its members carry a dotted path, but a namespace that leads back into itself is entered
	 * once. The entry's own file may be a facade: the names then lead to the module's file.
	 */
	readonly entryExports: (entryDts: string) => Effect.Effect<EntryExports, PlatformError.PlatformError>;
	/**
	 * The declaration file holding an entry's surface: the module a facade re-exports whole, or the entry's own file,
	 * which is also the answer for a file that does not exist.
	 */
	readonly entryModule: (entryDts: string) => Effect.Effect<string, PlatformError.PlatformError>;
	/** The scope of the entry's file and of every file of the package it reaches. Fails when the entry has no file. */
	readonly scopes: (entryDts: string) => Effect.Effect<ReadonlyArray<ModuleScope>, PlatformError.PlatformError>;
}

/**
 * Makes an {@link ExportGraph}.
 *
 * @param own - The declaration file each of the package's own specifiers names; an import of any other is not followed.
 *
 * @internal
 */
export const makeExportGraph: (
	own: OwnSpecifiers,
) => Effect.Effect<ExportGraph, never, FileSystem.FileSystem | Path.Path> = makeGraph;

/**
 * The entries to run the API model over: the index first, then every entry whose module the index does not re-export
 * as a namespace, since the index's own run models those.
 *
 * @param index - What the index exports, or undefined for a package with none.
 * @param entries - Each entry's name and the declaration file {@link ExportGraph.entryModule} answers for it.
 *
 * @internal
 */
export const entriesToModel = (
	index: EntryExports | undefined,
	entries: Readonly<Record<string, string>>,
): ReadonlyArray<string> => {
	const namespaced = new Set(index?.namespaces.values());
	const names = Object.keys(entries);
	return [
		...names.filter((name) => name === "index"),
		...names.filter((name) => name !== "index" && !namespaced.has(entries[name] as string)),
	];
};
