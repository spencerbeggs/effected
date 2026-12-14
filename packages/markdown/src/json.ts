/**
 * The JSON frontmatter codec for `@effected/markdown`, backed by `@effected/jsonc`.
 *
 * @remarks
 * `@effected/jsonc` is an optional peer: install it beside `@effected/markdown` to use this entrypoint. The
 * package root never reaches it, so a consumer that parses markdown, or reads only other frontmatter formats,
 * installs and loads no JSONC engine.
 *
 * @packageDocumentation
 */
export { JsonFrontmatter } from "./JsonFrontmatter.js";
