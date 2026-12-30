---
id: "0102"
title: "yaml: an entry of a flow mapping keeps its value where an entry with an empty key follows, where the value was paired with the wrong key"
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

- A value on the line below its key, followed by an entry with an empty key, went to that empty key: `{a:` and then an indented `1, : 3}` is `{ a: 1, "": 3 }` now. It was read as other pairs, with no error. The comma ends an entry, whatever the lines are.
- `{? , b}` is `{ "": null, b: null }`: the `?` with nothing after it took the next entry as its key. `{?, b: 1}` was refused and is read now.
- A comment on its own line after an entry with no value leads the next entry. In `{a,` and then `# c` and `b: 1}`, `# c` was the trailing `comment` of `a` in `YamlDocument.parse`, and is the `commentBefore` of `b` now. `YamlFormat` writes it there.
- Every entry point of `@effected/yaml` that reads YAML is covered, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. To find a file that reads differently, run `git grep -nE '[,{][[:space:]]*(\?[[:space:]]*,|:([[:space:]]|$))' -- '*.yml' '*.yaml'`: each hit in a flow mapping has an entry with an empty key, which is seldom meant. Write the key.
