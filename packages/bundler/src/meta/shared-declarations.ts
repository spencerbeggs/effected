import type { EntryExports, ModuleScope } from "../dts/export-graph.js";
import { NAMESPACE_LOCAL } from "../dts/export-graph.js";

/**
 * Declarations the package exports from some entry, by file and local name. The root wins, then entry order. An entry
 * itself is there too, under an empty path, for a file that imports it whole.
 *
 * @internal
 */
export type SharedDeclarations = ReadonlyMap<
	string,
	{ readonly exportPath: string; readonly path: ReadonlyArray<string> }
>;

/**
 * One declaration's identity: the `.d.ts` file declaring it and the name it has there.
 *
 * @internal
 */
export const sharedKey = (file: string, local: string): string => `${file}#${local}`;

/** The names a name API Extractor prints can stand for: it adds `_2` to one that is already taken. */
const printedNames = (name: string): ReadonlyArray<string> => [...new Set([name, name.replace(/_\d+$/, "")])];

/**
 * The declarations the package exports from its entries, with the entry and the name to reach each one by. Within an
 * entry, its own name for a declaration wins over a namespace's member.
 *
 * @param entries - What each entry exports, in entry order.
 * @param exportPaths - Each entry's export path; `index` is the root and any other entry is `./name` when absent.
 *
 * @internal
 */
export const collectShared = (
	entries: ReadonlyMap<string, EntryExports>,
	exportPaths: Readonly<Record<string, string>>,
): SharedDeclarations => {
	const shared = new Map<string, { readonly exportPath: string; readonly path: ReadonlyArray<string> }>();
	const ordered = [...entries].map(([name, exports]) => ({
		exportPath: exportPaths[name] ?? (name === "index" ? "." : `./${name}`),
		exports,
	}));
	for (const { exportPath, exports } of [
		...ordered.filter((entry) => entry.exportPath === "."),
		...ordered.filter((entry) => entry.exportPath !== "."),
	]) {
		const names = [
			{ file: exports.module, local: NAMESPACE_LOCAL, path: [] },
			...exports.names,
			...[...exports.namespaces].map(([name, file]) => ({ file, local: NAMESPACE_LOCAL, path: [name] })),
		].sort((a, b) => a.path.length - b.path.length);
		for (const { file, local, path } of names) {
			const key = sharedKey(file, local);
			if (!shared.has(key)) shared.set(key, { exportPath, path });
		}
	}
	return shared;
};

/**
 * The one shared declaration of a name, for a message or an item that names no file, or undefined when several entries
 * mean different things by it.
 *
 * @internal
 */
export const sharedByName = (shared: SharedDeclarations, name: string): string | undefined => {
	for (const local of printedNames(name)) {
		const [key, ...others] = [...shared.keys()].filter((key) => key.slice(key.lastIndexOf("#") + 1) === local);
		if (key !== undefined) return others.length === 0 ? key : undefined;
	}
	return undefined;
};

/**
 * What the files one entry reaches say about a name API Extractor printed. Each `file` is a declaration file or a
 * source its map leads to, since API Extractor names either.
 *
 * @internal
 */
export interface EntryScope {
	/** Every declaration the file could mean by the name: its own, and those it imports. */
	readonly candidates: (file: string, name: string) => ReadonlyArray<string>;
	/** The declaration the file itself holds under the name, or the module it imports whole under it. */
	readonly declaration: (file: string, name: string) => string | undefined;
	/** The declaration file the file is, or was emitted to. */
	readonly module: (file: string) => string | undefined;
	/** Whether the name is an `X_base` constant the file's class `X` extends. No source can export one. */
	readonly isBase: (file: string, name: string) => boolean;
	/** Whether the file declares the name and the entry does not export it. */
	readonly isUnexported: (file: string, name: string) => boolean;
}

/**
 * The {@link EntryScope} of one entry.
 *
 * @param modules - The scope of every file the entry reaches.
 * @param exports - What the entry exports.
 *
 * @internal
 */
export const makeEntryScope = (modules: ReadonlyArray<ModuleScope>, exports: EntryExports): EntryScope => {
	const byFile = new Map<string, ModuleScope>();
	for (const module of modules) for (const file of [module.file, ...module.sources]) byFile.set(file, module);
	const exported = new Set(exports.names.map(({ file, local }) => sharedKey(file, local)));

	const keysIn = (module: ModuleScope, name: string): ReadonlyArray<string> => [
		...new Set([
			...(module.declared.has(name) ? [sharedKey(module.file, name)] : []),
			...module.imported.filter((item) => item.name === name).map(({ file, local }) => sharedKey(file, local)),
		]),
	];
	return {
		candidates: (file, name) => {
			const module = byFile.get(file);
			if (module === undefined) return [];
			return (
				printedNames(name)
					.map((local) => keysIn(module, local))
					.find((keys) => keys.length > 0) ?? []
			);
		},
		declaration: (file, name) => {
			const module = byFile.get(file);
			if (module === undefined) return undefined;
			if (module.declared.has(name)) return sharedKey(module.file, name);
			const whole = module.imported.find(
				(item) => item.local === NAMESPACE_LOCAL && printedNames(name).includes(item.name),
			);
			return whole === undefined ? undefined : sharedKey(whole.file, whole.local);
		},
		module: (file) => byFile.get(file)?.file,
		isBase: (file, name) => printedNames(name).some((local) => byFile.get(file)?.bases.has(local) === true),
		isUnexported: (file, name) => {
			const module = byFile.get(file);
			return module?.declared.has(name) === true && !exported.has(sharedKey(module.file, name));
		},
	};
};

/** The slice of an API model item the rehoming reads and writes. */
interface ApiItem {
	readonly kind: string;
	readonly name: string;
	readonly canonicalReference: string;
	readonly fileUrlPath?: string;
	readonly excerptTokens?: ReadonlyArray<{ readonly text: string; canonicalReference?: string }>;
	members?: ReadonlyArray<ApiItem>;
}

/** The name an item is declared under, which its excerpt opens with. The model's own name for it can be an alias. */
export const declaredName = (item: {
	readonly name: string;
	readonly excerptTokens?: ReadonlyArray<{ readonly text: string }>;
}): string => {
	const excerpt = (item.excerptTokens ?? []).map((token) => token.text).join("");
	const declaration =
		/^(?:(?:export|default|declare|abstract|const)\s+)*(?:class|interface|enum|type|namespace|module|function|let|var)\s+([\p{ID_Continue}$]+)/u;
	return (declaration.exec(excerpt) ?? /^([\p{ID_Continue}$]+)\s*[:=]/u.exec(excerpt))?.[1] ?? item.name;
};

/**
 * A reference without what follows its name: `pkg!Git.open:member(1)` is `pkg!Git.open`.
 *
 * @internal
 */
export const withoutMeaning = (reference: string): string => reference.replace(/[:(].*$/, "");

/** Every item under some, themselves included. */
const itemsUnder = (items: ReadonlyArray<ApiItem>): ReadonlyArray<ApiItem> =>
	items.flatMap((item) => [item, ...itemsUnder(item.members ?? [])]);

/**
 * Some items and those the modules among them hold. A module exported as a namespace has no excerpt; a namespace
 * declared in source has one, and what it holds is part of that one declaration.
 */
const exportedItems = (items: ReadonlyArray<ApiItem>): ReadonlyArray<ApiItem> =>
	items.flatMap((item) => [
		item,
		...(item.kind === "Namespace" && (item.excerptTokens ?? []).length === 0 ? exportedItems(item.members ?? []) : []),
	]);

/**
 * Removes each entry's forgotten copy of a shared declaration and points references at the exported one.
 *
 * @remarks
 * API Extractor writes a copy, marked `!~`, of everything an entry reaches and does not export, whatever another entry
 * exports, and so beside a namespace it writes one of every member. A copy goes when its exported declaration is in the
 * model, and with it the forgotten items nothing else in the entry reaches. A forgotten item no entry exports stays.
 *
 * API Extractor models one entry at a time and calls each one `pkg!`, so in an entry other than the root, a reference
 * to an item of its own is rewritten to that entry's `pkg/sub!`. Without that, two declarations of one name in two
 * entries would be one reference.
 *
 * @param model - The merged package model. It is not changed.
 * @param declarationOf - Which declaration, as a {@link sharedKey}, an item of the entry at `exportPath` is, from its
 * `fileUrlPath` and the name it is declared under. Defaults to those two as they are.
 *
 * @internal
 */
export const rehomeShared = (
	model: Record<string, unknown>,
	shared: SharedDeclarations,
	packageName: string,
	declarationOf: (exportPath: string, file: string, name: string) => string | undefined = (_, file, name) =>
		sharedKey(file, name),
): Record<string, unknown> => {
	const next = structuredClone(model);
	const root = `${packageName}!`;
	const entries = ((next.members ?? []) as ReadonlyArray<ApiItem>).map((entry) => {
		const own = entry.canonicalReference;
		const members = entry.members ?? [];
		return {
			entry,
			own,
			exportPath: own === root ? "." : `.${own.slice(packageName.length, -1)}`,
			copies: members.filter((item) => item.canonicalReference.startsWith(`${own}~`)),
			exported: exportedItems(members.filter((item) => !item.canonicalReference.startsWith(`${own}~`))),
		};
	});
	const keyOf = (exportPath: string, item: ApiItem): string | undefined =>
		item.fileUrlPath === undefined
			? sharedByName(shared, declaredName(item))
			: declarationOf(exportPath, item.fileUrlPath, declaredName(item));

	/** Each entry's exported items: every reference, and the first item of each declaration, its own names first. */
	const homes = new Map(
		entries.map(({ exportPath, exported }) => {
			const references = new Set<string>();
			const byKey = new Map<string, string>();
			for (const item of exported) {
				const reference = withoutMeaning(item.canonicalReference);
				references.add(reference);
				const key = keyOf(exportPath, item);
				if (key !== undefined && !byKey.has(key)) byKey.set(key, reference);
			}
			return [exportPath, { references, byKey }] as const;
		}),
	);
	const targetOf = (key: string | undefined): string | undefined => {
		const at = key === undefined ? undefined : shared.get(key);
		const home = at === undefined ? undefined : homes.get(at.exportPath);
		if (key === undefined || at === undefined || home === undefined) return undefined;
		const named = `${packageName}${at.exportPath.slice(1)}!${at.path.join(".")}`;
		if (at.path.length === 0) return named;
		// API Extractor models a default export, and one named as a global, under another name.
		return home.references.has(named) ? named : home.byKey.get(key);
	};

	for (const { entry, own, exportPath, copies, exported } of entries) {
		/** Where a dotted name this entry's references use now leads. */
		const moved = new Map<string, string>();
		const removed = new Set<ApiItem>();
		const printed = new Map<string, string>();
		for (const copy of copies) {
			const key = keyOf(exportPath, copy);
			if (key !== undefined) printed.set(key, copy.name);
			const target = targetOf(key);
			if (target === undefined) continue;
			removed.add(copy);
			moved.set(`~${copy.name}`, target);
		}
		// A reference to a namespace's member uses the name API Extractor printed for its copy, not the member's.
		for (const item of exported) {
			const reference = withoutMeaning(item.canonicalReference);
			const dot = reference.lastIndexOf(".");
			const name = dot < own.length ? undefined : printed.get(keyOf(exportPath, item) ?? "");
			if (name !== undefined) moved.set(`${reference.slice(own.length, dot)}.${name}`, reference);
		}

		/** A reference's part after this entry's prefix, or undefined for another package's. */
		const local = (reference: string): string | undefined =>
			[own, root].flatMap((prefix) => (reference.startsWith(prefix) ? [reference.slice(prefix.length)] : []))[0];
		const references = (items: ReadonlyArray<ApiItem>) =>
			itemsUnder(items).flatMap((item) => (item.excerptTokens ?? []).filter((t) => t.canonicalReference !== undefined));
		const copiesNamed = Map.groupBy(copies, (copy) => copy.name);
		/** Some items and the copies they reach, through copies, past none that `through` refuses. */
		const reachedFrom = (from: Iterable<ApiItem>, through: (copy: ApiItem) => boolean): ReadonlySet<ApiItem> => {
			const reached = new Set(from);
			for (const item of reached) {
				for (const token of references([item])) {
					const name = /^~([^:(.#~]+)/.exec(local(token.canonicalReference ?? "") ?? "")?.[1] ?? "";
					for (const copy of copiesNamed.get(name) ?? []) if (through(copy)) reached.add(copy);
				}
			}
			return reached;
		};
		const orphans = reachedFrom(removed, () => true);
		const members = entry.members ?? [];
		const kept = reachedFrom(
			members.filter((item) => !orphans.has(item)),
			(copy) => !removed.has(copy),
		);
		entry.members = members.filter((item) => kept.has(item));

		for (const token of references(entry.members)) {
			const rest = local(token.canonicalReference ?? "");
			if (rest === undefined) continue;
			const head = /^~?[^:(#~]*/.exec(rest)?.[0] ?? "";
			const segments = head.split(".");
			token.canonicalReference = `${own}${rest}`;
			for (let length = segments.length; length > 0; length -= 1) {
				const name = segments.slice(0, length).join(".");
				const target = moved.get(name);
				if (target === undefined) continue;
				const tail = rest.slice(name.length);
				// A member of an entry imported whole is the entry's own name, and the import itself is the entry.
				token.canonicalReference = `${target}${target.endsWith("!") ? tail.replace(/^(?:\.|:.*$)/, "") : tail}`;
				break;
			}
		}
	}
	return next;
};
