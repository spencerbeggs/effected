// What `MarkdownFormat.modify` puts where: whether the replacement fits the target's slot, how it is spelled, and the
// one splice that leaves every other block alone (`blockFrame.ts`).

import * as Result from "effect/Result";
import * as MarkdownStringify from "../MarkdownStringify.js";
import type { Reach, Splice } from "./blockFrame.js";
import { placeBlock, placeInline } from "./blockFrame.js";
import { parseOptionsOfDocument } from "./documentDialect.js";
import type { FlowContent, MarkdownNode, PhrasingContent } from "./node.js";
import { BulletChar, Code, List, Paragraph, Root, Text, ThematicBreak, ThematicBreakChar } from "./node.js";
import { Dialect, ParseOptions } from "./parsePass.js";
import { escapeCellPipes } from "./stringify.js";

interface ParsedDocument {
	readonly source: string;
	readonly root: Root;
	readonly bom?: boolean;
}

/** Why a replacement was refused. */
export interface Refusal {
	readonly code: "NodeNotInDocument" | "UnsupportedTarget" | "FragmentCategoryMismatch" | "FragmentUnrenderable";
	readonly detail: string;
}

const refuse = (code: Refusal["code"], detail: string): Result.Result<never, Refusal> => Result.fail({ code, detail });

const FLOW_TYPES: ReadonlySet<string> = new Set([
	"blockquote",
	"code",
	"definition",
	"footnoteDefinition",
	"heading",
	"html",
	"list",
	"paragraph",
	"table",
	"thematicBreak",
]);

const PHRASING_TYPES: ReadonlySet<string> = new Set([
	"break",
	"delete",
	"emphasis",
	"footnoteReference",
	"html",
	"image",
	"imageReference",
	"inlineCode",
	"link",
	"linkReference",
	"strong",
	"text",
]);

/** Parent types whose child slot holds flow content. */
const FLOW_PARENTS: ReadonlySet<string> = new Set(["root", "blockquote", "listItem", "footnoteDefinition"]);

/** Parent types whose child slot holds phrasing content. */
const PHRASING_PARENTS: ReadonlySet<string> = new Set([
	"paragraph",
	"heading",
	"emphasis",
	"strong",
	"delete",
	"link",
	"linkReference",
	"tableCell",
]);

/** Ancestor types whose continuation lines carry a prefix (or forbid newlines outright). */
const NO_MULTILINE_ANCESTORS: ReadonlySet<string> = new Set([
	"blockquote",
	"list",
	"listItem",
	"footnoteDefinition",
	"table",
	"tableRow",
	"tableCell",
	"heading",
]);

/** Find `target` by identity; returns its ancestor chain (nearest first) or undefined. */
const findAncestry = (root: Root, target: MarkdownNode): ReadonlyArray<MarkdownNode> | undefined => {
	const search = (node: MarkdownNode, trail: Array<MarkdownNode>): ReadonlyArray<MarkdownNode> | undefined => {
		if (node === target) {
			return trail;
		}
		for (const child of "children" in node ? (node.children as ReadonlyArray<MarkdownNode>) : []) {
			const found = search(child, [node, ...trail]);
			if (found !== undefined) {
				return found;
			}
		}
		return undefined;
	};
	return search(root, []);
};

/** The ways `document` can have been read: as it was parsed, or both dialects for one that was built or decoded. */
const readingsOf = (document: ParsedDocument): ReadonlyArray<ParseOptions> => {
	const parsed = parseOptionsOfDocument(document);
	if (parsed !== undefined) return [parsed];
	const frontmatter = document.root.children[0]?.type === "frontmatter";
	const bom = document.bom === true ? "skip" : "keep";
	return Dialect.literals.map((dialect) => ParseOptions.make({ dialect, frontmatter, bom }));
};

/** Other spellings of one block, for where a neighbour of the same kind would take its usual one over. */
const otherSpellings = (node: MarkdownNode): ReadonlyArray<string> => {
	const variants =
		node.type === "list"
			? node.ordered === true
				? ([".", ")"] as const).map((delimiter) => List.make({ ...node, delimiter }))
				: BulletChar.literals.map((bulletChar) => List.make({ ...node, bulletChar }))
			: node.type === "code" && node.fenceChar === undefined
				? [Code.make({ ...node, fenceChar: "`" })]
				: node.type === "thematicBreak"
					? ThematicBreakChar.literals.map((markerChar) => ThematicBreak.make({ ...node, markerChar }))
					: [];
	return variants.flatMap((variant) => {
		const rendered = MarkdownStringify.stringifyResult(variant);
		return Result.isSuccess(rendered) ? [rendered.success.replace(/\n+$/, "")] : [];
	});
};

/**
 * The splice that replaces `target` in `document` with `replacement`. `reach` says how much of the document judges it:
 * the answer is the same for both, and `near` costs less.
 */
export const planReplacement = (
	document: ParsedDocument,
	target: MarkdownNode,
	replacement: MarkdownNode | string,
	reach: Reach,
): Result.Result<Splice, Refusal> => {
	const ancestry = findAncestry(document.root, target);
	if (ancestry === undefined) {
		return refuse("NodeNotInDocument", "the target node is not part of the document's tree");
	}
	const parent = ancestry[0];
	if (parent === undefined || target.type === "frontmatter") {
		return refuse("UnsupportedTarget", `a ${target.type} node cannot be replaced`);
	}
	let slot: "flow" | "phrasing" | "cell";
	if (target.type === "tableCell" && parent.type === "tableRow") {
		slot = "cell";
	} else if (FLOW_PARENTS.has(parent.type)) {
		slot = "flow";
	} else if (PHRASING_PARENTS.has(parent.type)) {
		slot = "phrasing";
	} else {
		return refuse("UnsupportedTarget", `a ${target.type} node inside a ${parent.type} cannot be replaced`);
	}
	let renderRoot: Root;
	if (typeof replacement === "string") {
		// Synthesized render scaffolding: `make` fills the zero-width
		// sentinel position, and the stringifier never reads it.
		const textNode = Text.make({ value: replacement });
		const paragraph = Paragraph.make({ children: [textNode] });
		renderRoot = Root.make({ children: [paragraph] });
	} else if (slot === "flow") {
		if (!FLOW_TYPES.has(replacement.type)) {
			return refuse(
				"FragmentCategoryMismatch",
				`a ${replacement.type} fragment does not fit a flow slot — pass flow content or a plain string`,
			);
		}
		renderRoot = Root.make({ children: [replacement as FlowContent] });
	} else {
		if (!PHRASING_TYPES.has(replacement.type)) {
			return refuse(
				"FragmentCategoryMismatch",
				`a ${replacement.type} fragment does not fit a phrasing slot — pass phrasing content or a plain string`,
			);
		}
		const paragraph = Paragraph.make({ children: [replacement as PhrasingContent] });
		renderRoot = Root.make({ children: [paragraph] });
	}
	const rendered = MarkdownStringify.stringifyResult(renderRoot);
	if (Result.isFailure(rendered)) {
		return refuse("FragmentUnrenderable", rendered.failure.message);
	}
	const content = rendered.success.replace(/\n+$/, "");
	const isInContainer = ancestry.some((ancestor) => NO_MULTILINE_ANCESTORS.has(ancestor.type));
	if (content.includes("\n") && isInContainer) {
		return refuse(
			"UnsupportedTarget",
			"a multi-line replacement cannot be spliced inside a container whose continuation lines carry a prefix",
		);
	}
	const site = {
		source: document.source,
		root: document.root,
		readings: readingsOf(document),
		target,
		ancestry,
		reach,
	};
	const placement =
		slot === "flow"
			? placeBlock(
					site,
					[
						content,
						...(typeof replacement === "string" ? [] : otherSpellings(replacement)).filter(
							(spelling) => !(isInContainer && spelling.includes("\n")),
						),
					],
					typeof replacement !== "string" && replacement.type === "list" && !content.includes("\n"),
				)
			: placeInline(site, [
					content,
					...(ancestry.concat(target).some(({ type }) => type === "tableCell") ? [escapeCellPipes(content)] : []),
				]);
	if ("refusal" in placement) {
		return refuse("UnsupportedTarget", `the replacement cannot be written there: ${placement.refusal}`);
	}
	return Result.succeed(placement.splice);
};
