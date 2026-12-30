// Tag-handle resolution and directive parsing/validation local to tags.
// `parseDirective` lives here (not in `document.ts`) because
// `validateTagHandlesInDocument` needs it and `document.ts` already imports
// this module — the reverse import would be a cycle.

import type { CstNode } from "../cst.js";
import type { RawDirective } from "../raw-document.js";
import { trimWhite } from "../white-space.js";
import type { ComposerState } from "./state.js";

/**
 * Resolve a tag shorthand using the document's %TAG directives.
 * For example, with `%TAG !! tag:example.com,2000:app/`, the tag `!!int`
 * resolves to `tag:example.com,2000:app/int`.
 *
 * Returns the resolved tag URI, or the original tag if no directive matches.
 */
export function resolveTagHandle(tag: string, state: ComposerState): string {
	// Verbatim tags: !<...> — return the content as-is
	if (tag.startsWith("!<") && tag.endsWith(">")) {
		return tag.slice(2, -1);
	}
	// Secondary tag handle: !!suffix
	if (tag.startsWith("!!")) {
		const prefix = state.tagMap.get("!!");
		if (prefix) {
			return prefix + tag.slice(2);
		}
		// Default secondary tag handle: tag:yaml.org,2002:
		return `tag:yaml.org,2002:${tag.slice(2)}`;
	}
	// Named tag handle: !name!suffix
	const namedMatch = tag.match(/^(![\w-]*!)(.*)$/);
	if (namedMatch) {
		const handle = namedMatch[1];
		const suffix = namedMatch[2];
		if (handle) {
			const prefix = state.tagMap.get(handle);
			if (prefix) {
				return prefix + (suffix ?? "");
			}
		}
	}
	// Primary tag handle: !suffix (non-empty suffix)
	if (tag.startsWith("!") && tag.length > 1 && !tag.startsWith("!!")) {
		const prefix = state.tagMap.get("!");
		if (prefix) {
			return prefix + tag.slice(1);
		}
		// Default primary: local tag
		return tag;
	}
	// Non-specific tag: ! alone
	return tag;
}

export function parseDirective(source: string): RawDirective | null {
	const trimmed = trimWhite(source);
	if (!trimmed.startsWith("%")) return null;
	const parts = trimmed.slice(1).split(/[ \t]+/);
	const name = parts[0];
	if (!name) return null;
	// Strip trailing comments from parameters (e.g. `%FOO bar # comment`).
	const parameters: string[] = [];
	for (const p of parts.slice(1)) {
		if (p.startsWith("#")) break;
		parameters.push(p);
	}
	return { name, parameters };
}

/** The part of a verbatim tag that is well formed, from its start (YAML 1.2.2 productions 39 and 98). */
const VERBATIM_TAG = /^!<(?:%[0-9A-Fa-f]{2}|[\w\-#;/?:@&=+$,.!~*'()[\]])*/;

/** The same of a tag shorthand: a handle, and a name behind it (productions 40 and 99). */
const TAG_SHORTHAND = /^!(?:[0-9A-Za-z-]*!)?(?:%[0-9A-Fa-f]{2}|[\w\-#;/?:@&=+$.~*'()])*/;

/** The offset in `tag` of the first character that it cannot hold; its length when only a name is missing. */
function tagFault(tag: string): number | undefined {
	if (tag === "!") return undefined;
	const verbatim = tag.startsWith("!<");
	const end = (tag.match(verbatim ? VERBATIM_TAG : TAG_SHORTHAND) as RegExpMatchArray)[0].length;
	if (verbatim) return end === tag.length - 1 && end > 2 ? undefined : end;
	return end < tag.length || tag.endsWith("!") ? end : undefined;
}

/**
 * QLJ7: validate that any `!handle!suffix` tag reference in this document
 * is declared by a `%TAG` directive in the SAME document. %TAG directives
 * are local to a single document and do not leak across `---` boundaries.
 * The `!!` shorthand and the primary `!` handle are always available.
 *
 * A tag holds the characters of a URI only. The lexer ends one at white
 * space, so any other character in it (a no-break space, a quote) is refused
 * here, with a handle that has no name behind it (`!!`).
 */
export function validateTagHandlesInDocument(docCst: CstNode, state: ComposerState): void {
	const children = docCst.children ?? [];
	// Build local tagMap from %TAG directives in this doc.
	const localHandles = new Set<string>();
	for (const child of children) {
		if (child.type !== "directive") continue;
		const directive = parseDirective(child.source);
		if (directive && directive.name === "TAG" && directive.parameters.length >= 2) {
			const handle = directive.parameters[0];
			if (handle) localHandles.add(handle);
		}
	}
	// Walk the doc's CST nodes for `tag` children and validate references.
	const stack: CstNode[] = [docCst];
	while (stack.length > 0) {
		const node = stack.pop();
		if (!node) continue;
		if (node.type === "tag") {
			const src = node.source;
			const fault = tagFault(src);
			if (fault !== undefined) {
				const named = fault < src.length;
				state.errors.push({
					code: "UnexpectedCharacter",
					message: named
						? `A tag cannot hold ${JSON.stringify(src[fault])} here`
						: "A tag handle needs a name behind it",
					offset: named ? node.offset + fault : node.offset,
					length: named ? 1 : node.length,
				});
				continue;
			}
			// Verbatim tags `!<...>` and `!!`-prefixed (default secondary handle)
			// and bare `!` are always valid.
			if (src.startsWith("!<") || src.startsWith("!!") || src === "!") continue;
			const m = src.match(/^(![\w-]*!)/);
			if (m) {
				const handle = m[1];
				if (handle && !localHandles.has(handle)) {
					state.errors.push({
						code: "UnresolvedTag",
						message: `Tag handle ${handle} is not declared in this document`,
						offset: node.offset,
						length: node.length,
					});
				}
			}
		}
		if (node.children) {
			for (const c of node.children) stack.push(c);
		}
	}
}
