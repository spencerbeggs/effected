import { Jsonc } from "@effected/jsonc";
import type { FrontmatterCodec } from "@effected/markdown";
import { Effect } from "effect";
import { FrontmatterDecodeError, FrontmatterEncodeError, FrontmatterFormatMismatchError } from "./Frontmatter.js";

/**
 * The json frontmatter codec, over `@effected/jsonc`.
 *
 * @remarks
 * Decodes a `---json`-fenced capture's raw value with `Jsonc.parse`, so the
 * jsonc engine's nesting depth cap fails through the typed channel: a hostile
 * frontmatter block surfaces as a `FrontmatterDecodeError` carrying the
 * `JsoncParseError` structurally, never a defect. JSONC being a JSON
 * superset, comments and trailing commas in a json capture decode rather than
 * fail — deliberate leniency, matching the kit's one JSON-family engine. An
 * empty capture fails typed: unlike yaml and toml, JSON has no
 * empty-document value.
 *
 * Encodes with `Jsonc.stringify` — plain 2-space JSON emission, never
 * comments; a circular reference, a `bigint` or a top-level unrepresentable
 * value fails as a `FrontmatterEncodeError` carrying the
 * `JsoncStringifyError` structurally. An empty object encodes to `{}`.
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
	decode: (node) =>
		node.format !== "json"
			? Effect.fail(new FrontmatterFormatMismatchError({ expected: "json", actual: node.format }))
			: Jsonc.parse(node.value).pipe(Effect.mapError((cause) => new FrontmatterDecodeError({ format: "json", cause }))),
	encode: (data) =>
		Jsonc.stringify(data).pipe(Effect.mapError((cause) => new FrontmatterEncodeError({ format: "json", cause }))),
};
