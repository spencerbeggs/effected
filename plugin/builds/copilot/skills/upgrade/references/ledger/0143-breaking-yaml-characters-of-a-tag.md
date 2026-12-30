---
id: "0143"
title: "yaml: a tag that holds a character no URI holds is refused, and so is a tag handle with no name behind it"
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

- A tag with a letter outside ASCII, a quote, a backslash or a `%` without two hex digits behind it fails with `UnexpectedCharacter`. It was read, and the characters were part of its name. The same holds for a space or such a character in a verbatim tag, `!<...>`.
- `!! a` and a named handle with nothing behind it fail with `UnexpectedCharacter`.
- A named handle holds letters of ASCII, digits and dashes. One with an underscore, `!e_f!g`, is refused, also where a `%TAG` line declares it.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` and `YamlLint` too, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. To find such tags, run `git grep -nP '(^|[[:space:]\[{,])![^[:space:],\[\]{}]*[^[:space:]\w\-#;/?:@&=+$,.!~*()%<>\[\]{}]' -- '*.yml' '*.yaml'` and write the UTF-8 bytes of the character as `%` and two hex digits.
