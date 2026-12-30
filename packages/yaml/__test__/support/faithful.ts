// What the formatter owes to a text: the same nodes, each comment once and in the order they stand, and nothing left to
// change on a second pass.

import { assert } from "@effect/vitest";
import { Result } from "effect";
import * as Yaml from "../../src/Yaml.js";
import * as YamlDocument from "../../src/YamlDocument.js";
import * as YamlFormat from "../../src/YamlFormat.js";
import * as YamlNode from "../../src/YamlNode.js";
import * as YamlToken from "../../src/YamlToken.js";

const shape = (node: YamlNode.YamlNode | null): unknown => {
	if (node === null) return { value: null };
	if (node instanceof YamlNode.YamlAlias) return { alias: node.name };
	const props = {
		...(node.anchor === undefined ? {} : { anchor: node.anchor }),
		...(node.tag === undefined ? {} : { tag: node.tag }),
	};
	if (node instanceof YamlNode.YamlScalar) return { ...props, value: node.value ?? null };
	return {
		...props,
		items: node.items.map((item) =>
			item instanceof YamlNode.YamlPair ? { key: shape(item.key), value: shape(item.value) } : shape(item),
		),
	};
};

/** The nodes of every document of `text`: their values, anchors, tags and aliases, and the order of the entries. */
export const nodesOf = (text: string): ReadonlyArray<unknown> => {
	const read = Yaml.parseAllResult(text);
	if (Result.isFailure(read)) {
		const refused = read.failure.diagnostics.filter((d) => d.code !== "CollectionKey");
		assert.deepStrictEqual(
			refused.map((d) => d.code),
			[],
			`does not read: ${JSON.stringify(text)}`,
		);
	}
	return Result.getOrThrow(YamlDocument.parseAllResult(text)).map((document) => shape(document.contents));
};

/** The comments of `text`, in the order they are written. */
export const commentsOf = (text: string): ReadonlyArray<string> =>
	Result.getOrThrow(YamlToken.tokenizeResult(text)).flatMap((token) => {
		if (token.kind === "comment") return [token.text];
		// The comment on the header of a block scalar is a part of its token.
		const header = token.kind === "scalar" ? /^[|>][^\n]*?[ \t](#[^\r\n]*)/.exec(token.text) : null;
		return header === null ? [] : [header[1] as string];
	});

/** Holds `written` to what the formatter owes to `text`. Sorted keys take their comments along, so then the order is free. */
export const assertKept = (text: string, written: string, options?: YamlFormat.FormatOptions): void => {
	const label = `${JSON.stringify(text)} -> ${JSON.stringify(written)}`;
	assert.deepStrictEqual(nodesOf(written), nodesOf(text), label);
	const comments = (of: string) => (options?.sortKeys ? [...commentsOf(of)].sort() : commentsOf(of));
	assert.deepStrictEqual(comments(written), comments(text), label);
	assert.strictEqual(YamlFormat.formatToString(written, undefined, options), written, `a second pass over ${label}`);
};

/** Formats `text`, and holds the outcome to `expected` and to what the formatter owes to `text`. */
export const assertFormats = (text: string, expected: string, options?: YamlFormat.FormatOptions): void => {
	const written = YamlFormat.formatToString(text, undefined, options);
	assert.strictEqual(written, expected, JSON.stringify(text));
	assertKept(text, written, options);
};
