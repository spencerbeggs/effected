import type { FrontmatterCodec, Frontmatter as FrontmatterNode } from "@effected/markdown";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Toml from "@effected/toml/Toml";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { FrontmatterDecodeError, FrontmatterEncodeError, FrontmatterFormatMismatchError } from "./Frontmatter.js";

// The primitives the exported codec's Effect forms are built from.
const decodeResult: FrontmatterCodec["decodeResult"] = (node) =>
	node.format !== "toml"
		? Result.fail(new FrontmatterFormatMismatchError({ expected: "toml", actual: node.format }))
		: Result.mapError(Toml.parseResult(node.value), (cause) => new FrontmatterDecodeError({ format: "toml", cause }));
const encodeResult: FrontmatterCodec["encodeResult"] = (data) =>
	Result.mapError(Toml.stringifyResult(data), (cause) => new FrontmatterEncodeError({ format: "toml", cause }));

/**
 * The toml frontmatter codec, over `@effected/toml`.
 *
 * @remarks
 * Decodes a `+++`-fenced capture's raw value with `Toml.parseResult`, so the toml
 * engine's nesting depth cap fails through the typed channel: a hostile
 * frontmatter block surfaces as a `FrontmatterDecodeError` carrying the
 * `TomlParseError` structurally, never a defect. An empty capture decodes to
 * an empty table (`{}`), toml's empty-document value.
 *
 * Encodes with `Toml.stringifyResult`; a value toml cannot represent fails as a
 * `FrontmatterEncodeError` carrying the `TomlStringifyError`
 * structurally. An empty object encodes to the **empty body** — the mirror
 * of an empty capture decoding to `{}` — rendering as adjacent `+++` fences,
 * so `set`-then-decode recovers `{}` exactly.
 *
 * `decodeResult` and `encodeResult` are the synchronous primitives, for a
 * caller with no Effect runtime; `decode` and `encode` are built from them
 * and add only the `effected.markdown.TomlFrontmatter.decode` and `.encode` spans.
 *
 * `@effected/toml` is an optional peer, so this codec ships from the
 * `@effected/markdown/toml` entry point and never from the package root:
 * importing that entry point is what requires the peer, and a consumer who
 * never touches toml frontmatter neither installs nor loads the toml engine.
 *
 * @public
 */
export const TomlFrontmatter: FrontmatterCodec = {
	format: "toml",
	decodeResult,
	encodeResult,
	decode: Effect.fn("effected.markdown.TomlFrontmatter.decode")(
		(node: FrontmatterNode) => Effect.fromResult(decodeResult(node)),
		SpanSeal.seal,
	),
	encode: Effect.fn("effected.markdown.TomlFrontmatter.encode")(
		(data: unknown) => Effect.fromResult(encodeResult(data)),
		SpanSeal.seal,
	),
};
