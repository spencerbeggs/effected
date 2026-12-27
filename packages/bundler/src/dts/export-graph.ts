import type { PlatformError } from "effect";
import { Effect, FileSystem, Path } from "effect";
import type { SourceFile } from "typescript/ast";
import {
	ModifierFlags,
	isExportAssignment,
	isExportDeclaration,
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
	readonly names: ReadonlyArray<ExportedName>;
	/** Each namespace the entry itself exports, by name, with the declaration file it holds. */
	readonly namespaces: ReadonlyMap<string, string>;
}

/** What one exported name of a module is bound to. */
type Binding =
	| { readonly _tag: "Local"; readonly name: string }
	| { readonly _tag: "Imported"; readonly specifier: string; readonly name: string }
	| { readonly _tag: "Namespace"; readonly specifier: string };

/** One declaration file's exports, read without following anything. */
interface ModuleExports {
	readonly bindings: ReadonlyMap<string, Binding>;
	/** The modules it re-exports whole. */
	readonly stars: ReadonlyArray<string>;
	/** Every module it imports from or re-exports. */
	readonly specifiers: ReadonlySet<string>;
	/** Whether it holds anything besides imports and exports of other modules. */
	readonly declares: boolean;
}

/** Where a name leads once every re-export is followed. */
type Target =
	| { readonly _tag: "Declaration"; readonly file: string; readonly local: string }
	| { readonly _tag: "Namespace"; readonly file: string };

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
			imported.set(named.name.text, { _tag: "Namespace", specifier });
		}
	}
	return imported;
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
					if (specifier !== undefined) bindings.set(clause.name.text, { _tag: "Namespace", specifier });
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
		return { bindings, stars, specifiers, declares };
	});

/** The declaration file a relative specifier names: `./a.js` is `./a.d.ts`, and `./a.cjs` is `./a.d.cts`. */
const declarationFileOf = (specifier: string): string => {
	if (/\.d\.[cm]?ts$/.test(specifier)) return specifier;
	const js = /\.([cm]?)js$/.exec(specifier);
	return js === null ? `${specifier}.d.ts` : `${specifier.slice(0, js.index)}.d.${js[1]}ts`;
};

type Read<A> = Effect.Effect<A, PlatformError.PlatformError>;

/** The declaration files reachable from one entry, each parsed once. */
const makeGraph = Effect.gen(function* () {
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
			if (!specifier.startsWith("./") && !specifier.startsWith("../")) return undefined;
			const file = path.resolve(path.dirname(from), declarationFileOf(specifier));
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
			if (binding?._tag === "Local") return { _tag: "Declaration", file, local: binding.name };
			if (binding !== undefined) {
				const target = yield* locate(file, binding.specifier);
				if (target === undefined) return undefined;
				return binding._tag === "Namespace"
					? { _tag: "Namespace", file: yield* moduleOf(target) }
					: yield* lookup(target, binding.name, seen);
			}
			if (name === "default") return undefined;
			for (const star of stars) {
				const target = yield* locate(file, star);
				const found = target === undefined ? undefined : yield* lookup(target, name, seen);
				if (found !== undefined) return found;
			}
			return undefined;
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

	return { lookup, moduleOf, namesOf };
});

/**
 * Reads what an entry's declaration file exports, following relative re-exports to the files that declare them.
 *
 * @remarks
 * A namespace is entered, so its members carry a dotted path, but a namespace that leads back into itself is entered
 * once. The entry's own file may be a facade: the names then lead to the module's file.
 *
 * @param entryDts - The entry's `.d.ts` file. Fails when there is none.
 *
 * @internal
 */
export const readEntryExports: (
	entryDts: string,
) => Effect.Effect<EntryExports, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> = Effect.fnUntraced(
	function* (entryDts: string) {
		const path = yield* Path.Path;
		const { lookup, moduleOf, namesOf } = yield* makeGraph;
		const names: ExportedName[] = [];
		const namespaces = new Map<string, string>();
		/** `open` holds the namespaces being read, which is what ends one that contains itself. */
		const collect = (file: string, prefix: ReadonlyArray<string>, open: ReadonlySet<string>): Read<void> =>
			Effect.gen(function* () {
				for (const name of yield* namesOf(file)) {
					const target = yield* lookup(file, name);
					if (target === undefined) continue;
					const at = [...prefix, name];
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
		return { names, namespaces };
	},
);

/**
 * The declaration file holding an entry's surface: the module a facade re-exports whole, or the entry's own file, which
 * is also the answer for a file that does not exist.
 *
 * @internal
 */
export const resolveEntryModule: (
	entryDts: string,
) => Effect.Effect<string, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> = Effect.fnUntraced(
	function* (entryDts: string) {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const file = path.resolve(entryDts);
		if (!(yield* fs.exists(file))) return file;
		const { moduleOf } = yield* makeGraph;
		return yield* moduleOf(file);
	},
);

/**
 * The entries to run the API model over: the index first, then every entry whose module the index does not re-export
 * as a namespace, since the index's own run models those.
 *
 * @param index - What the index exports, or undefined for a package with none.
 * @param entries - Each entry's name and the declaration file {@link resolveEntryModule} answers for it.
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
