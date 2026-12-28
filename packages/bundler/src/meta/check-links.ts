// `readFileSync` rather than `FileSystem`: API Extractor's model reader reads the same files from the host disk
// synchronously, and this reads the one thing that reader loses.
import { readFileSync } from "node:fs";
import type { ApiItem, HeritageType } from "@microsoft/api-extractor-model";
import {
	ApiClass,
	ApiDeclaredItem,
	ApiDocumentedItem,
	ApiEntryPoint,
	ApiExportedMixin,
	ApiInterface,
	ApiItemContainerMixin,
	ApiItemKind,
	ApiPackage,
	ApiParameterListMixin,
	ApiPropertyItem,
	ApiReturnTypeMixin,
	ApiTypeAlias,
	ApiVariable,
} from "@microsoft/api-extractor-model";
import type { DocDeclarationReference, DocLinkTag, DocMemberReference, DocNode } from "@microsoft/tsdoc";
import { DocNodeKind, SelectorKind, TSDocParser } from "@microsoft/tsdoc";
import type { Node } from "typescript/ast";
import {
	isIdentifier,
	isMethodSignatureDeclaration,
	isParameterDeclaration,
	isPropertySignatureDeclaration,
} from "typescript/ast";
import { withParsedSource } from "../dts/parse.js";
import type { LocatedComment } from "./nested-comments.js";
import { declaredName, withoutMeaning } from "./shared-declarations.js";

/**
 * One `{@link}` whose code destination names nothing in the model.
 *
 * @internal
 */
export interface DeadLink {
	/** The item whose comment holds the link, by its dotted name in its entry. */
	readonly item: string;
	/** The destination as it is written in the comment. */
	readonly target: string;
	/** The file the model says declares the item, relative to the package. Absolute, for a comment the model lacks. */
	readonly file?: string;
	/** The 1-based position of the declaration commented on, for a comment the model lacks whose source is known. */
	readonly line?: number;
	readonly column?: number;
}

/**
 * One namespace an entry exports, as `export * as Vault` does.
 *
 * @internal
 */
export interface NamespaceHome {
	/** The entry's export path: `.` or `./sub`. */
	readonly exportPath: string;
	readonly name: string;
}

/** The export path of the entry point a model names `sub`, or by nothing for the root. */
const exportPathOf = (name: string): string => (name === "" ? "." : `./${name}`);

/** The item kind each TSDoc system selector names, as `class` does in `{@link (Git:class)}`. */
const SELECTED_KINDS: Readonly<Record<string, ApiItemKind>> = {
	class: ApiItemKind.Class,
	enum: ApiItemKind.Enum,
	function: ApiItemKind.Function,
	interface: ApiItemKind.Interface,
	namespace: ApiItemKind.Namespace,
	type: ApiItemKind.TypeAlias,
	variable: ApiItemKind.Variable,
};

const isSelected = (item: ApiItem, selector: DocMemberReference["selector"]): boolean => {
	if (selector === undefined) return true;
	if (selector.selectorKind === SelectorKind.System) return item.kind === SELECTED_KINDS[selector.selector];
	return ApiParameterListMixin.isBaseClassOf(item) && item.overloadIndex === Number(selector.selector);
};

/** The types a declaration is written with, for one that has no members of its own in the model. */
const typeTextsOf = (item: ApiItem): ReadonlyArray<string> => {
	if (item instanceof ApiVariable) return [item.variableTypeExcerpt.text];
	if (item instanceof ApiTypeAlias) return [item.typeExcerpt.text];
	if (item instanceof ApiPropertyItem) return [item.propertyTypeExcerpt.text];
	return [
		...(ApiParameterListMixin.isBaseClassOf(item) ? item.parameters.map((p) => p.parameterTypeExcerpt.text) : []),
		...(ApiReturnTypeMixin.isBaseClassOf(item) ? [item.returnTypeExcerpt.text] : []),
	];
};

/**
 * The members an object type written inside `node` declares, those of the members' own types left out. With
 * `skipParameters` so are those of a signature's parameters, as in `new (options: { path: string }) => Base`.
 */
const signaturesIn = (
	node: Node,
	skipParameters: boolean,
): ReadonlyArray<{ readonly name: string; readonly node: Node }> => {
	const found: Array<{ readonly name: string; readonly node: Node }> = [];
	node.forEachChild((child) => {
		if (skipParameters && isParameterDeclaration(child)) return;
		if (!isPropertySignatureDeclaration(child) && !isMethodSignatureDeclaration(child)) {
			found.push(...signaturesIn(child, skipParameters));
		} else if (isIdentifier(child.name)) found.push({ name: child.name.text, node: child });
	});
	return found;
};

/**
 * Whether a path of names leads through the object types a type is written with. The model has no items for those. A
 * type that is a class's base (`asBase`) passes on what it constructs, and not what it is constructed with.
 */
const typeHolds = (typeText: string, names: ReadonlyArray<string | undefined>, asBase: boolean): boolean =>
	withParsedSource("type.d.ts", `type T = ${typeText};`, (sf) => {
		let nodes: ReadonlyArray<Node> = [sf];
		for (const [depth, name] of names.entries()) {
			nodes = nodes
				.flatMap((node) => signaturesIn(node, asBase && depth === 0))
				.flatMap((found) => (found.name === name ? [found.node] : []));
		}
		return nodes.length > 0;
	});

/** Whether an entry point holds an item that it does not export, because something it does export refers to it. */
const isCopy = (item: ApiItem): boolean => ApiExportedMixin.isBaseClassOf(item) && !item.isExported;

/** Whether an item is a module exported as a namespace, and not a declaration. */
const isModule = (item: ApiItem): boolean =>
	item.kind === ApiItemKind.Namespace && item instanceof ApiDeclaredItem && item.excerptTokens.length === 0;

/** The types a class or an interface extends. */
const heritageOf = (item: ApiItem): ReadonlyArray<HeritageType> => {
	if (item instanceof ApiInterface) return item.extendsTypes;
	return item instanceof ApiClass && item.extendsType !== undefined ? [item.extendsType] : [];
};

/** Everything declared under an entry point or a namespace, a class's own members left out. */
const declaredUnder = (item: ApiItem): ReadonlyArray<ApiItem> =>
	item.members.flatMap((member) => [member, ...(member.kind === ApiItemKind.Namespace ? declaredUnder(member) : [])]);

/** The items a type names first, as `Base` does in `Base<string>`, or undefined when that is outside the package. */
const basesNamed = ({ excerpt }: HeritageType, from: ApiItem): ReadonlyArray<ApiItem> | undefined => {
	const reference = excerpt.spannedTokens[0]?.canonicalReference?.toString();
	const root = from.getAssociatedPackage();
	if (reference === undefined || root === undefined) return undefined;
	if (![`${root.name}!`, `${root.name}/`].some((own) => reference.startsWith(own))) return undefined;
	const named = withoutMeaning(reference);
	return root.entryPoints
		.flatMap(declaredUnder)
		.filter((item) => withoutMeaning(item.canonicalReference.toString()) === named);
};

/**
 * Whether a member path leads from an item to a declaration.
 *
 * `ApiModel.resolveDeclarationReference` walks the same path, but calls a name with several declarations ambiguous, so
 * it finds no overloaded function, and stops at a constant or a function whose members are written in its types. Here
 * any declaration of a name will do, unless the link selects one.
 *
 * It stops at an inherited member too, which is looked up here in the bases of its class or interface. A base outside
 * the package has no members to look through, so any name counts as one of them.
 *
 * @param below - The items the walk came up from, each of which a cycle of bases would lead back to.
 */
const reaches = (
	item: ApiItem,
	path: ReadonlyArray<DocMemberReference>,
	below: ReadonlyArray<ApiItem> = [],
): boolean => {
	const [next, ...rest] = path;
	if (next === undefined) return true;
	const name = next.memberIdentifier?.identifier;
	if (name === undefined) return false;
	if (ApiItemContainerMixin.isBaseClassOf(item)) {
		const members = item.findMembersByName(name);
		if (members.length > 0) {
			return members.some((member) => isSelected(member, next.selector) && reaches(member, rest));
		}
		const walked = [...below, item];
		return heritageOf(item).some((type) => {
			const bases = basesNamed(type, item);
			return bases === undefined || bases.some((base) => !walked.includes(base) && reaches(base, path, walked));
		});
	}
	const names = path.map((member) => member.memberIdentifier?.identifier);
	return typeTextsOf(item).some((typeText) => typeHolds(typeText, names, below.length > 0));
};

/** Every code destination a `{@link}` in a comment has. */
const linksIn = (node: DocNode): ReadonlyArray<DocDeclarationReference> => {
	const destination = node.kind === DocNodeKind.LinkTag ? (node as DocLinkTag).codeDestination : undefined;
	return [...(destination === undefined ? [] : [destination]), ...node.getChildNodes().flatMap(linksIn)];
};

const itemsUnder = (item: ApiItem): ReadonlyArray<ApiItem> => [item, ...item.members.flatMap(itemsUnder)];

/** The file declaring an item. The model leaves out a member's when it is its parent's. */
const fileOf = (item: ApiItem | undefined): string | undefined => {
	if (item === undefined) return undefined;
	return (item instanceof ApiDeclaredItem ? item.fileUrlPath : undefined) ?? fileOf(item.parent);
};

/** The items some items declare at the top level of a module, those of a module exported as a namespace included. */
const declarationsAmong = (items: ReadonlyArray<ApiItem>): ReadonlyArray<ApiDeclaredItem> =>
	items.flatMap((item) => {
		if (!(item instanceof ApiDeclaredItem)) return [];
		return isModule(item) ? declarationsAmong(item.members) : [item];
	});

/** Whether the model holds an item for each name leading from an item to a member. It has none for a trimmed one. */
const holds = (item: ApiItem, [name, ...rest]: ReadonlyArray<string>): boolean =>
	name === undefined ||
	(ApiItemContainerMixin.isBaseClassOf(item) && item.findMembersByName(name).some((member) => holds(member, rest)));

/**
 * Every `{@link}` of a package's finished API model that leads nowhere.
 *
 * @remarks
 * A link is looked up in what the root entry exports, in what its own entry exports, and in the module, exported as a
 * namespace, that its item lies in: there a name means what it means inside that module. An item its entry holds in no
 * namespace, such as the unexported base of a namespace's class, lies in those that export something else of its file.
 * One that names an entry's path is looked up in that entry alone, which is the namespace holding it for an entry the
 * model has no entry point for. One into another package is not checked.
 *
 * An entry's model also holds items it does not export, because an exported one refers to them. Nobody can name those,
 * so a link to one is dead, and a bare name that only some other namespace exports is dead too. So is the name an item
 * is declared under when the entry exports it only under others, each of which is live.
 *
 * A member a class or an interface inherits is one of its own: when it declares none of that name, its bases are looked
 * through, up the chain. The unexported constant that a class extending a call is declared from counts as a base, whose
 * members are the ones written in its type. A base outside the package has no members in the model, so no link to a
 * member of what extends it can be proven dead: none is reported, a misspelt one included.
 *
 * What the model leaves out, a private member or an `@internal` item, has no documentation for a reader to land on. So a
 * link to one is dead, and a link in the comment of an `@internal` item is not checked, since that is not published.
 *
 * A dead link in a comment of the model's own comes without a line, which the model does not hold.
 *
 * @param options - `modelPath` is the merged model, once each entry's copies of what another one exports are out of it.
 * `namespaceOfEntry` answers the namespace, exported by another entry, that holds the module of the entry at an export
 * path. `namespacesOf` answers the namespaces, each by its entry and name, that export something `file` declares.
 * `exportedNames` answers the names the entry at an export path exports, each with the name it is declared under. A
 * link to any other name of that entry is dead. Without it a link is looked up by the model's own names alone.
 * `nestedComments` answers the comments the model has no item for: those under the top-level declaration `name` of
 * `file`. In those with a `file`, `exportPath` is the entry that reaches the file and `file` is the model's own path.
 *
 * Throws when the model cannot be read.
 *
 * @internal
 */
export const checkLinks = (options: {
	readonly modelPath: string;
	readonly packageName: string;
	readonly namespaceOfEntry?: (exportPath: string) => NamespaceHome | undefined;
	readonly namespacesOf?: (exportPath: string, file: string) => ReadonlyArray<NamespaceHome>;
	readonly exportedNames?: (exportPath: string) => ReadonlyMap<string, string> | undefined;
	readonly nestedComments?: (exportPath: string, file: string, name: string) => ReadonlyArray<LocatedComment>;
}): ReadonlyArray<DeadLink> => {
	const model = ApiPackage.loadFromJsonFile(options.modelPath);
	const entryAt = (importPath: string) => model.entryPoints.find((entry) => entry.importPath === importPath);
	// The model reader sorts the entry points, so their order comes from the file.
	const { members: written } = JSON.parse(readFileSync(options.modelPath, "utf-8")) as {
		readonly members: ReadonlyArray<{ readonly name: string }>;
	};
	const parser = new TSDocParser(model.tsdocConfiguration);
	/**
	 * What an entry point exports as `name`. API Extractor models an item exported once by the name it is exported as, and
	 * any other, a default export included, by the name it is declared under. It adds a number to a name that is a
	 * global's, such as `File_2`, or that another export has. The model cannot tell those apart from what an entry really
	 * exports as `File_2`: a module's item has no text to read, and a declaration's holds only the name it is declared
	 * under. The declarations can.
	 */
	const exportsNamed = (entry: ApiEntryPoint, name: string): ReadonlyArray<ApiItem> => {
		const members = entry.members.filter((member) => !isCopy(member));
		const exact = members.filter((member) => member.displayName === name);
		const exported = options.exportedNames?.(exportPathOf(entry.name));
		if (exported === undefined) return exact;
		const local = exported.get(name);
		if (local === undefined) return [];
		if (exact.length > 0) return exact;
		return members.filter(({ displayName }) => {
			const taken = exported.get(displayName);
			// The entry exports something as the item's name, which is the one meant only when it is declared as that too.
			if (taken !== undefined) return displayName === local && taken === local;
			return [displayName, displayName.replace(/_\d+$/, "")].some((each) => each === name || each === local);
		});
	};
	/** Whether a member path leads from an entry point or a namespace to a declaration. */
	const leads = (start: ApiItem, path: ReadonlyArray<DocMemberReference>): boolean => {
		const [first, ...rest] = path;
		if (!(start instanceof ApiEntryPoint) || first === undefined) return reaches(start, path);
		const name = first.memberIdentifier?.identifier;
		return (
			name !== undefined &&
			exportsNamed(start, name).some((item) => isSelected(item, first.selector) && reaches(item, rest))
		);
	};
	/** The item of a namespace an entry exports a module as. */
	const modulesAt = ({ exportPath, name }: NamespaceHome): ReadonlyArray<ApiItem> => {
		const entry = model.entryPoints.find(({ name }) => exportPathOf(name) === exportPath);
		return entry === undefined ? [] : exportsNamed(entry, name).filter(isModule);
	};
	/** Where the names of the entry at an import path are looked up. */
	const startsAt = (importPath: string): ReadonlyArray<ApiItem> => {
		const entry = entryAt(importPath);
		if (entry !== undefined) return [entry];
		const home = options.namespaceOfEntry?.(exportPathOf(importPath));
		return home === undefined ? [] : modulesAt(home);
	};
	/** The namespaces in whose module an item is written. */
	const modulesAround = (item: ApiItem, own: ApiEntryPoint): ReadonlyArray<ApiItem> => {
		const around = item.getHierarchy();
		const inside = around.filter((parent) => parent.kind === ApiItemKind.Namespace);
		const file = fileOf(item);
		if (file === undefined || around.some(isModule)) return inside;
		const homes = (options.namespacesOf?.(exportPathOf(own.name), file) ?? []).flatMap(modulesAt);
		return [...inside, ...homes];
	};
	/** The links of a comment, written on an item or under it, that lead nowhere. */
	const deadIn = (comment: DocNode, item: ApiItem, own: ApiEntryPoint): ReadonlyArray<string> => {
		const modules = modulesAround(item, own);
		return linksIn(comment).flatMap((link) => {
			if (link.packageName !== undefined && link.packageName !== options.packageName) return [];
			const starts =
				link.importPath === undefined
					? [entryAt(""), own, ...(link.packageName === undefined ? modules : [])]
					: // TSDoc reads `pkg/sub#X` as the path `/sub`.
						startsAt(link.importPath.replace(/^\.?\//, ""));
			return starts.some((start) => start !== undefined && leads(start, link.memberReferences))
				? []
				: [link.emitAsTsdoc()];
		});
	};
	// Two entries can hold the same declaration, whose link is then one finding: the root's, which is the first.
	const dead = new Map<string, DeadLink>();
	const record = (key: string, found: DeadLink): void => {
		if (!dead.has(key)) dead.set(key, found);
	};
	for (const [index, { name }] of written.entries()) {
		const entry = entryAt(name) as ApiEntryPoint;
		// The package's own comment is the first entry's `@packageDocumentation`.
		for (const item of [...(index === 0 ? [model] : []), ...itemsUnder(entry)]) {
			if (!(item instanceof ApiDocumentedItem) || item.tsdocComment === undefined) continue;
			const file = fileOf(item);
			for (const target of deadIn(item.tsdocComment, item, entry)) {
				const found: DeadLink = {
					item: item.getScopedNameWithinPackage() || item.displayName,
					target,
					...(file === undefined ? {} : { file }),
				};
				record(JSON.stringify(found), found);
			}
		}
		if (options.nestedComments === undefined) continue;
		for (const item of declarationsAmong(entry.members)) {
			if (item.fileUrlPath === undefined) continue;
			const local = declaredName({ name: item.displayName, excerptTokens: item.excerptTokens });
			for (const { text, modelled, path, file, line, column, origin } of options.nestedComments(
				exportPathOf(name),
				item.fileUrlPath,
				local,
			)) {
				if (!holds(item, modelled)) continue;
				const { docComment } = parser.parseString(text);
				// API Extractor drops this block before it reads the links.
				docComment.privateRemarks = undefined;
				for (const target of deadIn(docComment, item, entry)) {
					const found = { item: [item.getScopedNameWithinPackage(), ...modelled, ...path].join("."), target };
					record(JSON.stringify([file, line, column, target]), { ...found, file, ...origin });
				}
			}
		}
	}
	return [...dead.values()];
};
