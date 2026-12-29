import * as Jsonc from "@effected/jsonc/Jsonc";
import type { FrontmatterCodec, Frontmatter as FrontmatterNode } from "@effected/markdown";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { FrontmatterDecodeError, FrontmatterEncodeError, FrontmatterFormatMismatchError } from "./Frontmatter.js";

// The primitives the exported codec's Effect forms are built from.
const decodeResult: FrontmatterCodec["decodeResult"] = (node) =>
	node.format !== "json"
		? Result.fail(new FrontmatterFormatMismatchError({ expected: "json", actual: node.format }))
		: Result.mapError(Jsonc.parseResult(node.value), (cause) => new FrontmatterDecodeError({ format: "json", cause }));
const encodeResult: FrontmatterCodec["encodeResult"] = (data) =>
	Result.mapError(Jsonc.stringifyResult(data), (cause) => new FrontmatterEncodeError({ format: "json", cause }));

/**
 * The json frontmatter codec, over `@effected/jsonc`.
 *
 * @remarks
 * Decodes a `---json`-fenced capture's raw value with `Jsonc.parseResult`, so the
 * jsonc engine's nesting depth cap fails through the typed channel: a hostile
 * frontmatter block surfaces as a `FrontmatterDecodeError` carrying the
 * `JsoncParseError` structurally, never a defect. JSONC being a JSON
 * superset, comments and trailing commas in a json capture decode rather than
 * fail — deliberate leniency, matching the kit's one JSON-family engine. An
 * empty capture fails typed: unlike yaml and toml, JSON has no
 * empty-document value.
 *
 * Encodes with `Jsonc.stringifyResult` — plain 2-space JSON emission, never
 * comments; a circular reference, a `bigint` or a top-level unrepresentable
 * value fails as a `FrontmatterEncodeError` carrying the
 * `JsoncStringifyError` structurally. An empty object encodes to `{}`.
 *
 * `decodeResult` and `encodeResult` are the synchronous primitives, for a
 * caller with no Effect runtime; `decode` and `encode` are built from them
 * and add only the `effected.markdown.JsonFrontmatter.decode` and `.encode` spans.
 *
 * `@effected/jsonc` is an optional peer, so this codec ships from the
 * `@effected/markdown/json` entry point and never from the package root:
 * importing that entry point is what requires the peer, and a consumer who
 * never touches json frontmatter neither installs nor loads the jsonc engine.
 *
 * @public
 */
export const JsonFrontmatter: FrontmatterCodec = {
	format: "json",
	decodeResult,
	encodeResult,
	decode: Effect.fn("effected.markdown.JsonFrontmatter.decode")(
		(node: FrontmatterNode) => Effect.fromResult(decodeResult(node)),
		SpanSeal.seal,
	),
	encode: Effect.fn("effected.markdown.JsonFrontmatter.encode")(
		(data: unknown) => Effect.fromResult(encodeResult(data)),
		SpanSeal.seal,
	),
};
