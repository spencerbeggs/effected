---
id: "0234"
title: "markdown: the ./yaml, ./toml, ./json and ./stringify subpaths are the modules YamlFrontmatter, TomlFrontmatter, JsonFrontmatter and MarkdownStringify"
kind: breaking
shows: typed
applies:
  "@effected/markdown": ">=0.47.0"
detect: ["[\"'`]@effected/markdown/(yaml|toml|json|stringify)[\"'`]"]
exclude: ["*.md"]
---

- The four lowercase subpaths of `@effected/markdown` are gone. Each frontmatter codec and the parser-free serializer is a module, imported by its own subpath.
- Rename the specifier of a codec. The name in the braces stays, and so does everything that uses it: `import { YamlFrontmatter } from "@effected/markdown/yaml"` becomes `import { YamlFrontmatter } from "@effected/markdown/YamlFrontmatter"`. As a namespace the codec is `YamlFrontmatter.YamlFrontmatter`.
- The root still leaves the three codecs out, and each still needs its own optional peer: `@effected/yaml`, `@effected/toml` or `@effected/jsonc`.
- `./stringify` held names of three modules. Import each from its own:

| Was, from `@effected/markdown/stringify` | Is |
| --- | --- |
| `stringify`, `stringifyResult`, `MarkdownStringifyError` | the same name in `@effected/markdown/MarkdownStringify` |
| `MarkdownStringifyOptions` | `Options` in `@effected/markdown/MarkdownStringify` |
| `Root`, `Heading`, `Text` and every other node class, union and vocabulary | the same name in `@effected/markdown/MarkdownNode` |
| `MarkdownDiagnostic` | the same name in `@effected/markdown/MarkdownDiagnostic` |
| `MarkdownParseErrorCode` | `ParseErrorCode` in `@effected/markdown/MarkdownDiagnostic` |

- A bundle that imports `MarkdownStringify` and `MarkdownNode` by their subpaths still holds no parser. The output bytes and the span name are unchanged.
- The search matches the specifier in an import, a dynamic `import()`, a `vi.mock` and a bundler's or a test's list of externals. All of them need the new one. A call in a build script or a string in a config file is not typechecked, so read those hits.
