// `readFileSync` rather than `FileSystem`: API Extractor's model reader reads the same files from the host disk
// synchronously, and this reads the one thing that reader loses.
import { readFileSync } from "node:fs";
import type { ApiEntryPoint, ApiItem } from "@microsoft/api-extractor-model";
import {
	ApiDeclaredItem,
	ApiDocumentedItem,
	ApiItemContainerMixin,
	ApiItemKind,
	ApiPackage,
	ApiParameterListMixin,
	ApiPropertyItem,
	ApiTypeAlias,
	ApiVariable,
} from "@microsoft/api-extractor-model";
import type { DocDeclarationReference, DocLinkTag, DocMemberReference, DocNode } from "@microsoft/tsdoc";
import { DocNodeKind, SelectorKind } from "@microsoft/tsdoc";
import type { Node } from "typescript/ast";
import { isIdentifier, isMethodSignatureDeclaration, isPropertySignatureDeclaration } from "typescript/ast";
import { withParsedSource } from "../dts/parse.js";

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
	/** The file the model says declares the item, relative to the package. */
	readonly file?: string;
}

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

/** The type a variable, a type alias or a property is written with, or undefined for any other item. */
const typeTextOf = (item: ApiItem): string | undefined => {
	if (item instanceof ApiVariable) return item.variableTypeExcerpt.text;
	if (item instanceof ApiTypeAlias) return item.typeExcerpt.text;
	return item instanceof ApiPropertyItem ? item.propertyTypeExcerpt.text : undefined;
};

/** The members an object type written inside `node` declares, those of the members' own types left out. */
const signaturesIn = (node: Node): ReadonlyArray<{ readonly name: string; readonly node: Node }> => {
	const found: Array<{ readonly name: string; readonly node: Node }> = [];
	node.forEachChild((child) => {
		if (!isPropertySignatureDeclaration(child) && !isMethodSignatureDeclaration(child)) {
			found.push(...signaturesIn(child));
		} else if (isIdentifier(child.name)) found.push({ name: child.name.text, node: child });
	});
	return found;
};

/** Whether a path of names leads through the object types a type is written with. The model has no items for those. */
const typeHolds = (typeText: string, names: ReadonlyArray<string | undefined>): boolean =>
	withParsedSource("type.d.ts", `type T = ${typeText};`, (sf) => {
		let nodes: ReadonlyArray<Node> = [sf];
		for (const name of names) {
			nodes = nodes.flatMap(signaturesIn).flatMap((found) => (found.name === name ? [found.node] : []));
		}
		return nodes.length > 0;
	});

/**
 * Whether a member path leads from an item to a declaration.
 *
 * `ApiModel.resolveDeclarationReference` walks the same path, but calls a name with several declarations ambiguous, so
 * it finds no overloaded function, and stops at a constant whose members are written in its type. Here any declaration
 * of a name will do, unless the link selects one.
 */
const reaches = (item: ApiItem, path: ReadonlyArray<DocMemberReference>): boolean => {
	const [next, ...rest] = path;
	if (next === undefined) return true;
	const name = next.memberIdentifier?.identifier;
	if (name === undefined) return false;
	if (ApiItemContainerMixin.isBaseClassOf(item)) {
		return item.findMembersByName(name).some((member) => isSelected(member, next.selector) && reaches(member, rest));
	}
	const typeText = typeTextOf(item);
	const names = path.map((member) => member.memberIdentifier?.identifier);
	return typeText !== undefined && typeHolds(typeText, names);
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

/**
 * Every `{@link}` of a package's finished API model that leads nowhere.
 *
 * @remarks
 * A link is looked up in the root entry, in the model its own entry had before the merge, and in each module, exported
 * as a namespace, that its item lies in: there a name means what it means inside that module. One that names an entry's
 * path is looked up in that entry alone, and one into another package is not checked.
 *
 * @param options - `modelPath` is the merged model, and `entryModelPaths` the unmerged ones, in the order the merged
 * model lists its entry points.
 *
 * @internal
 */
export const checkLinks = (options: {
	readonly modelPath: string;
	readonly entryModelPaths: ReadonlyArray<string>;
	readonly packageName: string;
}): ReadonlyArray<DeadLink> => {
	const model = ApiPackage.loadFromJsonFile(options.modelPath);
	const entryAt = (importPath: string) => model.entryPoints.find((entry) => entry.importPath === importPath);
	// The model reader sorts the entry points, so their order comes from the file.
	const { members: written } = JSON.parse(readFileSync(options.modelPath, "utf-8")) as {
		readonly members: ReadonlyArray<{ readonly name: string }>;
	};
	// Two entries can hold the same declaration, whose link is then one finding.
	const dead = new Map<string, DeadLink>();
	for (const [index, { name }] of written.entries()) {
		const own = ApiPackage.loadFromJsonFile(options.entryModelPaths[index] as string).entryPoints[0];
		// The package's own comment is the first entry's `@packageDocumentation`.
		for (const item of [...(index === 0 ? [model] : []), ...itemsUnder(entryAt(name) as ApiEntryPoint)]) {
			if (!(item instanceof ApiDocumentedItem) || item.tsdocComment === undefined) continue;
			const modules = item.getHierarchy().filter((parent) => parent.kind === ApiItemKind.Namespace);
			for (const link of linksIn(item.tsdocComment)) {
				if (link.packageName !== undefined && link.packageName !== options.packageName) continue;
				const starts =
					link.importPath === undefined
						? [entryAt(""), own, ...(link.packageName === undefined ? modules : [])]
						: // TSDoc reads `pkg/sub#X` as the path `/sub`.
							[entryAt(link.importPath.replace(/^\.?\//, ""))];
				if (starts.some((start) => start !== undefined && reaches(start, link.memberReferences))) continue;
				const file = fileOf(item);
				const found: DeadLink = {
					item: item.getScopedNameWithinPackage() || item.displayName,
					target: link.emitAsTsdoc(),
					...(file === undefined ? {} : { file }),
				};
				dead.set(JSON.stringify(found), found);
			}
		}
	}
	return [...dead.values()];
};
