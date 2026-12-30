---
id: "0109"
title: "yaml: a value under !!int, !!float, !!bool or !!null whose text has another form is refused, and a tag cannot hold a no-break space"
kind: breaking
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/config-file": ">=0.48.0"
  "@effected/markdown": ">=0.47.0"
  "@effected/markdown-lint": ">=0.7.0"
  "@effected/pnpm": ">=0.12.0"
  "@effected/lockfiles": ">=0.40.0"
  "@effected/workspaces": ">=0.55.0"
  "@effected/changesets": ">=0.28.0"
  "@effected/github-actions": ">=0.48.0"
  "@effected/bundler": ">=0.17.0"
  "@effected/plugin": ">=0.21.0"
detect: ["(from|import\\()[[:space:]]*[\"']@effected/(yaml|config-file/yaml|markdown/yaml|markdown-lint|pnpm|lockfiles|workspaces|changesets|github-actions|bundler)(/[A-Za-z0-9]+)?[\"']"]
exclude: ["*.md"]
---

- `!!int` and `!!float` read the digits at the start of the text and dropped the rest: `!!int 7x` was `7`, `!!int 7.5` was `7` and `!!int 1e3` was `1`. White space around the digits, a no-break space too, was skipped. `Yaml.parse` fails on such a value now, with a `YamlParseError` whose diagnostic is `InvalidTagValue` at the text. A decimal, `0o` or `0x` integer under `!!int` and a decimal number under `!!float` read as before, quoted or not.
- `!!null` made every text `null`. It does so now for `null`, `Null`, `NULL`, `~` and nothing at all, and any other text fails in the same way.
- Text with no number at its start under `!!int` or `!!float` (`!!int x`, `!!int` with nothing behind it) and text under `!!bool` that is not `true` or `false` in lower case, capitalized or upper case (`!!bool yes`) were strings. They fail in the same way.
- `YamlDocument.parse` still reads all of these. The document keeps the text as a string, where it had the shortened number or `null`, and lists the diagnostic in `errors`. `YamlFormat` keeps the text, and the lint rule `parse-validity` reports it.
- A no-break space, U+3000, U+2028, a byte order mark and any other white space but the space and the tab do not end a tag, and a tag cannot hold one. `!!str` with a no-break space and `x` read as `""`, with no error. It fails now with a `YamlParseError` whose diagnostic is `UnexpectedCharacter` at the space.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` too, which wrote the shortened number back. Each kit package that reads through it is covered as well: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. To find the values, run `git grep -nE '!!(int|float|bool|null)' -- '*.yml' '*.yaml'` and compare each text with its tag. Correct the text or the tag.
