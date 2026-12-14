/**
 * The TOML frontmatter codec for `@effected/markdown`, backed by `@effected/toml`.
 *
 * @remarks
 * `@effected/toml` is an optional peer: install it beside `@effected/markdown` to use this entrypoint. The
 * package root never reaches it, so a consumer that parses markdown, or reads only other frontmatter formats,
 * installs and loads no TOML engine.
 *
 * @packageDocumentation
 */
export { TomlFrontmatter } from "./TomlFrontmatter.js";
