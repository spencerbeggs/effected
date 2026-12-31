/**
 * The yaml frontmatter codec, over `@effected/yaml`.
 *
 * `@effected/yaml` is an optional peer, so the package root does not list this module: import it by this subpath, which
 * is what requires the peer.
 *
 * @packageDocumentation
 */

import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Yaml from "@effected/yaml/Yaml";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import type { Frontmatter } from "./internal/node.js";
import * as MarkdownFrontmatter from "./MarkdownFrontmatter.js";

// The primitives the exported codec's Effect forms are built from.
const decodeResult: MarkdownFrontmatter.Codec["decodeResult"] = (node) =>
	node.format !== "yaml"
		? Result.fail(new MarkdownFrontmatter.FrontmatterFormatMismatchError({ expected: "yaml", actual: node.format }))
		: Result.mapError(
				Yaml.parseResult(node.value),
				(cause) => new MarkdownFrontmatter.FrontmatterDecodeError({ format: "yaml", cause }),
			);
const encodeResult: MarkdownFrontmatter.Codec["encodeResult"] = (data) =>
	Result.mapError(
		Yaml.stringifyResult(data),
		(cause) => new MarkdownFrontmatter.FrontmatterEncodeError({ format: "yaml", cause }),
	);

/**
 * The yaml frontmatter codec, over `@effected/yaml`.
 *
 * @remarks
 * Decodes a `---`-fenced capture's raw value with `Yaml.parseResult`, so the yaml
 * engine's input hardening — the alias-expansion budget and the nesting depth
 * cap — fails through the typed channel: a hostile frontmatter block surfaces
 * as a `FrontmatterDecodeError` carrying the `YamlParseError`
 * structurally, never a defect. An empty capture decodes to `null`, yaml's
 * empty-document value.
 *
 * Encodes with `Yaml.stringifyResult`; an unserializable value fails as a
 * `FrontmatterEncodeError` carrying the `YamlStringifyError`
 * structurally. An empty object encodes to the flow mapping `{}` —
 * deliberately not an empty body, which would round-trip as `null` — so
 * `set`-then-decode recovers `{}` exactly.
 *
 * `decodeResult` and `encodeResult` are the synchronous primitives, for a
 * caller with no Effect runtime; `decode` and `encode` are built from them
 * and add only the `effected.markdown.YamlFrontmatter.decode` and `.encode` spans.
 *
 * A consumer who never touches yaml frontmatter neither installs nor loads the
 * yaml engine.
 *
 * @public
 */
export const YamlFrontmatter: MarkdownFrontmatter.Codec = {
	format: "yaml",
	decodeResult,
	encodeResult,
	decode: Effect.fn("effected.markdown.YamlFrontmatter.decode")(
		(node: Frontmatter) => Effect.fromResult(decodeResult(node)),
		SpanSeal.seal,
	),
	encode: Effect.fn("effected.markdown.YamlFrontmatter.encode")(
		(data: unknown) => Effect.fromResult(encodeResult(data)),
		SpanSeal.seal,
	),
};
