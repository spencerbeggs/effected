---
id: "0099"
title: "markdown: YamlFrontmatter, TomlFrontmatter and JsonFrontmatter left the root entry for @effected/markdown/yaml, /toml and /json"
kind: breaking
shows: typed
applies:
  "@effected/markdown": ">=0.40.0"
detect: ["(Toml|Yaml|Json)Frontmatter[^;]*from[[:space:]]*[\"']@effected/markdown[\"']", "^[[:space:]]*(type[[:space:]]+)?(Toml|Yaml|Json)Frontmatter,?[[:space:]]*$"]
exclude: ["*.md", "*.mdx", "**/dist/**", "dist/**"]
changesets: ["lean-markdown-root-peers", "breaking-floor-effected-changesets"]
---

`@effected/markdown`'s root entry no longer exports the three frontmatter codecs. Each now ships from its own entry point, so that importing the root no longer loads an optional format package: before, `import "@effected/markdown"` failed with `ERR_MODULE_NOT_FOUND` wherever `@effected/yaml` or `@effected/toml` was not installed.

- **`YamlFrontmatter`** moves to `@effected/markdown/yaml` (needs `@effected/yaml`).
- **`TomlFrontmatter`** moves to `@effected/markdown/toml` (needs `@effected/toml`).
- **`JsonFrontmatter`** moves to `@effected/markdown/json` (needs `@effected/jsonc`).

Check each match. The first pattern finds a one-line import from the root. The second finds a codec named alone on a line, the shape of a multi-line import, so confirm that the block it sits in imports from `"@effected/markdown"` and not already from a subpath. Move the codec into its own import from the entry point above and leave everything else (`MarkdownFrontmatter`, `FrontmatterCodec`, the frontmatter errors) on the root. The codec values are unchanged, so nothing else in the call site moves. A repository that imports none of the three can drop the format packages it installed only to make the root load.

`@effected/changesets` peers on `@effected/markdown` and is released on a new minor line with it, but it uses none of the codecs. Check each shape against the installed `.d.ts`.
