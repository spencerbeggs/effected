---
id: "0048"
title: "YAML: properties ahead of a root block mapping attach by line, and `a: ? b` is a parse error"
kind: breaking
shows: behavioural
applies:
  "@effected/yaml": ">=0.34.0"
  "@effected/app": ">=0.44.0"
  "@effected/config-file": ">=0.39.0"
  "@effected/markdown": ">=0.38.0"
  "@effected/xdg": ">=0.32.0"
  "@effected/changesets": ">=0.16.0"
detect:
  - "Yaml\\.(parse|parseAll|parseResult|parseAllResult|fromString|allFromString)|YamlDocument\\.parse|YamlFromString"
  - "YamlCodec"
  - "YamlDocument|YamlMap|YamlScalar"
exclude:
  - "*.md"
changesets: ["yaml-composer-lint-fix", "breaking-floor-effected-app", "breaking-floor-effected-config-file", "breaking-floor-effected-markdown", "breaking-floor-effected-xdg", "breaking-floor-effected-changesets"]
---

Two parser changes. Both depend on the YAML text, so the search finds the places that parse; what matters is the documents that reach them.

**An anchor or tag ahead of a root block mapping's first key now belongs to the mapping when a line break separates it from the key, and to the key when it shares the key's line.** A `---` marker no longer decides. Old result first:

- `&x` on its own line, then `a: *x`: parsed, with the anchor on the key. Now fails with `UndefinedAlias`, because the anchor is the mapping's and an alias inside the mapping cannot point at the mapping.
- `---`, then `&x a: *x` on one line: failed with `UndefinedAlias`. Now parses.
- `---`, then `&x a: 1` or `!!str a: 1`: the AST carried the anchor or tag on the mapping. It is now on the key.
- `&x` on its own line, then `a: 1`: the AST carried the anchor on the key. It is now on the mapping.
- A property on the `---` line itself (`--- &x`, `--- !!map`) is the mapping's, as before, and a property on the key's line with no `---` is the key's, as before.

**An explicit key after an implicit key's value indicator on the same line is an error.** `a: ? b` parsed as `a` mapped to `b`; it now fails with `UnexpectedToken`. The compact form after an explicit entry's own `:` still parses.

Do this:

- Run the project's YAML fixtures and any corpus it parses through the new version. A document that newly fails needs its anchor moved onto the key's line, or its `?` quoted or moved to a line of its own.
- Where the code reads `anchor` or `tag` from a `YamlDocument`'s root mapping or its first key, re-check which node it expects.
- Loaders built on the kit (`@effected/config-file`'s YAML codec, `@effected/app`, `@effected/xdg`, front matter in `@effected/markdown`) parse with the same engine, so the same documents change there.
- `@effected/app`, `@effected/config-file`, `@effected/markdown` and `@effected/xdg` require `@effected/yaml` 0.34.0 as a peer, and `@effected/changesets` requires `@effected/markdown` 0.38.0. Move each with `@effected/yaml` in the same install.
