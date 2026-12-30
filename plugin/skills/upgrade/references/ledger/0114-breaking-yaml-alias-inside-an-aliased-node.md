---
id: "0114"
title: "yaml: an alias of a node that holds an alias itself repeats the value the node has where it stands, where a redefined anchor changed it"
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

- When an anchor name is given twice, an alias stands for the last node of that name before it. That was not so for an alias inside a node that a second alias repeats: it took the last node before the second alias. In a list of `&a 1`, `&b [*a]`, `&a 2` and `*b`, the last item read as `[2]` and is `[1]` now, as the second one is.
- An alias of a node with an anchor inside gave that name back to the inner node, so a later alias of the name could stand for the wrong node. It stands for the last one before it now.
- A mapping or a sequence could become a key this way with no error, written as text such as `"1"`. The key is the right one now.
- Every entry point of `@effected/yaml` that gives a plain value is covered, the `toValue` method of a node and of a document too, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- Only a file that uses one anchor name twice reads differently. The search finds the code that reads YAML. To list the names a file uses twice, run `grep -oE '&[^][{}, ]+' <file> | sort | uniq -d`. Compare the new values with what you mean, and rename one anchor where a name is given twice by mistake.
