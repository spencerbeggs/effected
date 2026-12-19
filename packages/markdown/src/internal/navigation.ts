// Tree walks shared by the document accessors and the outline. Type-only
// imports of public modules keep the cycle firewall intact.

import type { Frontmatter, MarkdownNode, PhrasingContent } from "../MarkdownNode.js";
import { MAX_NESTING_DEPTH } from "./limits.js";

export type NavigationNode = Frontmatter | MarkdownNode;

// The walk recurses over the tree, so it shares the engine's depth cap. A
// getter has no typed error channel, so — like `applyAll`'s overlap guard — an
// over-deep tree (reachable only via a hand-built or foreign decoded tree; the
// parser refuses deeper input) is a thrown defect.
export const walkTree = (node: NavigationNode, depth: number, visit: (node: NavigationNode) => void): void => {
	if (depth > MAX_NESTING_DEPTH) {
		throw new Error(`NestingDepthExceeded: limit ${MAX_NESTING_DEPTH} exceeded while walking the document tree`);
	}
	visit(node);
	if ("children" in node) {
		for (const child of node.children) {
			walkTree(child, depth + 1, visit);
		}
	}
};

// The plain-text projection of phrasing content, for DocumentHeading.text,
// DocumentSection.text and MarkdownDocument.plainText. MDX policy: a JSX text
// wrapper is transparent — its children's text comes through, so
// `<span>Title</span>` reads "Title" — while a text EXPRESSION contributes
// nothing: its value is code, not prose, and no rendering of it is faithful
// plain text.
export const phrasingText = (nodes: ReadonlyArray<PhrasingContent>): string => {
	let out = "";
	for (const node of nodes) {
		switch (node.type) {
			case "text":
			case "inlineCode":
				out += node.value;
				break;
			case "break":
				out += " ";
				break;
			case "image":
			case "imageReference":
				out += node.alt ?? "";
				break;
			case "emphasis":
			case "strong":
			case "delete":
			case "link":
			case "linkReference":
			case "mdxJsxTextElement":
				out += phrasingText(node.children);
				break;
			case "mdxTextExpression":
				// Deliberately no text — see the policy note above.
				break;
			default:
				break;
		}
	}
	return out;
};
