import type { FrontmatterCodec } from "@effected/markdown";
import { Toml } from "@effected/toml";
import { Effect } from "effect";
import { FrontmatterDecodeError, FrontmatterEncodeError, FrontmatterFormatMismatchError } from "./Frontmatter.js";

/**
 * The toml frontmatter codec, over `@effected/toml`.
 *
 * @remarks
 * Decodes a `+++`-fenced capture's raw value with `Toml.parse`, so the toml
 * engine's nesting depth cap fails through the typed channel: a hostile
 * frontmatter block surfaces as a `FrontmatterDecodeError` carrying the
 * `TomlParseError` structurally, never a defect. An empty capture decodes to
 * an empty table (`{}`), toml's empty-document value.
 *
 * Encodes with `Toml.stringify`; a value toml cannot represent fails as a
 * `FrontmatterEncodeError` carrying the `TomlStringifyError`
 * structurally. An empty object encodes to the **empty body** — the mirror
 * of an empty capture decoding to `{}` — rendering as adjacent `+++` fences,
 * so `set`-then-decode recovers `{}` exactly.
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
	decode: (node) =>
		node.format !== "toml"
			? Effect.fail(new FrontmatterFormatMismatchError({ expected: "toml", actual: node.format }))
			: Toml.parse(node.value).pipe(Effect.mapError((cause) => new FrontmatterDecodeError({ format: "toml", cause }))),
	encode: (data) =>
		Toml.stringify(data).pipe(Effect.mapError((cause) => new FrontmatterEncodeError({ format: "toml", cause }))),
};
