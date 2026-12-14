import type { FrontmatterCodec } from "@effected/markdown";
import { Yaml } from "@effected/yaml";
import { Effect } from "effect";
import { FrontmatterDecodeError, FrontmatterEncodeError, FrontmatterFormatMismatchError } from "./Frontmatter.js";

/**
 * The yaml frontmatter codec, over `@effected/yaml`.
 *
 * @remarks
 * Decodes a `---`-fenced capture's raw value with `Yaml.parse`, so the yaml
 * engine's input hardening — the alias-expansion budget and the nesting depth
 * cap — fails through the typed channel: a hostile frontmatter block surfaces
 * as a `FrontmatterDecodeError` carrying the `YamlParseError`
 * structurally, never a defect. An empty capture decodes to `null`, yaml's
 * empty-document value.
 *
 * Encodes with `Yaml.stringify`; an unserializable value fails as a
 * `FrontmatterEncodeError` carrying the `YamlStringifyError`
 * structurally. An empty object encodes to the flow mapping `{}` —
 * deliberately not an empty body, which would round-trip as `null` — so
 * `set`-then-decode recovers `{}` exactly.
 *
 * `@effected/yaml` is an optional peer, so this codec ships from the
 * `@effected/markdown/yaml` entry point and never from the package root:
 * importing that entry point is what requires the peer, and a consumer who
 * never touches yaml frontmatter neither installs nor loads the yaml engine.
 *
 * @public
 */
export const YamlFrontmatter: FrontmatterCodec = {
	format: "yaml",
	decode: (node) =>
		node.format !== "yaml"
			? Effect.fail(new FrontmatterFormatMismatchError({ expected: "yaml", actual: node.format }))
			: Yaml.parse(node.value).pipe(Effect.mapError((cause) => new FrontmatterDecodeError({ format: "yaml", cause }))),
	encode: (data) =>
		Yaml.stringify(data).pipe(Effect.mapError((cause) => new FrontmatterEncodeError({ format: "yaml", cause }))),
};
