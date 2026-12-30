// The anchors and tags that wait for the node they stand before, shared by the
// block and document composers.

import type { CstNode } from "../cst.js";
import { getAnchorName } from "./anchors.js";
import type { ComposerState, NodeMeta } from "./state.js";
import { hasMeta, setAnchor, setTag } from "./state.js";

/**
 * Properties read ahead of their node. Where a block mapping follows, a line
 * break divides them: the ones above it are the mapping's, and the ones on the
 * line of the first key are the key's (7BMT, U3XV). Any other node takes all.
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
		if (property.type === "tag") setTag(this.inner, property);
		else setAnchor(this.inner, getAnchorName(property, this.state.text), property);
	}

	/** Every property, for one node. None waits after it. */
	take(): NodeMeta {
		this.divide();
		const all = { ...this.outer, ...this.inner };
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

	private divide(): void {
		if (this.sawLineBreak) {
			this.outer = { ...this.outer, ...this.inner };
			this.inner = {};
		}
		this.sawLineBreak = false;
	}

	private clear(): void {
		this.outer = {};
		this.inner = {};
		this.sawLineBreak = false;
	}
}
