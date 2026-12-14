/**
 * The YAML frontmatter codec for `@effected/markdown`, backed by `@effected/yaml`.
 *
 * @remarks
 * `@effected/yaml` is an optional peer: install it beside `@effected/markdown` to use this entrypoint. The
 * package root never reaches it, so a consumer that parses markdown, or reads only other frontmatter formats,
 * installs and loads no YAML engine.
 *
 * @packageDocumentation
 */
export { YamlFrontmatter } from "./YamlFrontmatter.js";
