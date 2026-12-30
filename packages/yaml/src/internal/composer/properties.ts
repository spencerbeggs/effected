// The anchors and tags that wait for the node they stand before, shared by the
// block, flow and document composers.

import type { CstNode } from "../cst.js";
import { getAnchorName } from "./anchors.js";
import type { ComposerState, NodeMeta } from "./state.js";
import { hasMeta, setAnchor, setTag } from "./state.js";

interface Span {
	readonly offset: number;
	readonly length: number;
}

/**
 * Properties read ahead of their node. Where a block mapping follows, a line
 * break divides them: the ones above it are the mapping's, and the ones on the
 * line of the first key are the key's (7BMT, U3XV). Any other node takes all.
 * A node has at most one of each (YAML 1.2.2, production 96).
 */
export class PendingProperties {
	private outer: NodeMeta = {};
	private inner: NodeMeta = {};
	private sawLineBreak = false;
	private readonly state: ComposerState;

	constructor(state: ComposerState) {
		this.state = state;
	}

	/** Whether any property waits. */
	get waiting(): boolean {
		return hasMeta(this.inner) || hasMeta(this.outer);
	}

	lineBreak(): void {
		if (hasMeta(this.inner)) this.sawLineBreak = true;
	}

	add(property: CstNode): void {
		this.divide();
		// It ends at white space, or where an entry of a flow collection does.
		const next = this.state.text[property.offset + property.length];
		if (next !== undefined && !" \t\r\n,]}".includes(next)) {
			this.report("An anchor or a tag needs white space behind it", property);
		}
		if (property.type === "tag") {
			if (this.inner.tag !== undefined) this.refuse("tag", property);
			setTag(this.inner, property);
		} else {
			if (this.inner.anchor !== undefined) this.refuse("anchor", property);
			setAnchor(this.inner, getAnchorName(property, this.state.text), property);
		}
	}

	/** Every property, for one node. None waits after it. */
	take(): NodeMeta {
		this.divide();
		const all = this.joined();
		this.clear();
		return all;
	}

	/** The properties of a block mapping and those of its first key. None waits after it. */
	takeForMapping(): { readonly map: NodeMeta; readonly key: NodeMeta } {
		this.divide();
		const divided = { map: this.outer, key: this.inner };
		this.clear();
		return divided;
	}

	/** Report the last property that waits: no node follows it. None waits after it. */
	refuseWaiting(message: string): void {
		const { tagRange, anchorRange } = this.take();
		const at = (tagRange?.offset ?? -1) > (anchorRange?.offset ?? -1) ? tagRange : anchorRange;
		if (at !== undefined) this.report(message, at);
	}

	private divide(): void {
		if (this.sawLineBreak) {
			this.outer = this.joined();
			this.inner = {};
		}
		this.sawLineBreak = false;
	}

	/** Both groups, for one node. */
	private joined(): NodeMeta {
		const { outer, inner } = this;
		if (outer.tag !== undefined && inner.tagRange !== undefined) this.refuse("tag", inner.tagRange);
		if (outer.anchor !== undefined && inner.anchorRange !== undefined) this.refuse("anchor", inner.anchorRange);
		return { ...outer, ...inner };
	}

	private refuse(kind: "tag" | "anchor", at: Span): void {
		this.report(`A node cannot have two ${kind}s`, at);
	}

	private report(message: string, { offset, length }: Span): void {
		this.state.errors.push({ code: "UnexpectedToken", message, offset, length });
	}

	private clear(): void {
		this.outer = {};
		this.inner = {};
		this.sawLineBreak = false;
	}
}
