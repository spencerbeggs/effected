---
id: "0041"
title: "UntrustedText and ToolFailure.line replace hand-rolled bidi, control and TAG stripping"
kind: adopt
shows: none
applies:
  "@effected/kit": ">=0.19.0"
  "@effected/mcp-kit": ">=0.20.0"
detect:
  - "\\\\p\\{C[cf]\\}"
  - "202[aA]-.{0,3}202[eE]"
exclude:
  - "**/__test__/**"
  - "*.md"
closes: [1566]
changesets: ["kit-untrusted-text", "mcp-kit-envelope-ok-line"]
---

Consider these where the search finds a hand-written character class that strips control, format or bidi characters from text another party wrote (another repository's config, front matter, a description) before it reaches a model, a log or a tool result. Check each against the installed package's `.d.ts`.

- `UntrustedText.line(text, { limit })` from `@effected/kit` answers one plain line: invisible, bidi and TAG characters removed, controls and line breaks turned into a space, white space collapsed and trimmed, and the result cut to `limit` code units (500 by default) with a last character of `…`.
- `UntrustedText.verbatim(text)` is for a name, a path or an id the reader passes back: it removes line breaks, controls, bidi controls and TAG characters and changes nothing else, so the result still names the file. It does not cap; cap separately.
- The predicates (`isBidiControl`, `isTag`, `isInvisible` and the rest) classify a code point for code that needs its own rule.
- `ToolFailure.line(value, limit)` from `@effected/mcp-kit` is `UntrustedText.line` at the tool-failure echo limit, for third-party text quoted in a refusal or an outcome field. `ToolFailure.truncate` still only caps length and removes nothing; keep it for a value the calling agent typed.
- Nothing is applied for you: `ToolRefusal.refuse` and `ToolFailure.message` send the reason as its author built it.
- The kit's rules differ in detail from a hand-written class (which joiners and variation selectors are kept, what becomes a space). Run the project's hostile-text tests after swapping, and expect to adjust exact-string assertions.
- `Fmt.sanitize` from `@effected/cli-kit` is unchanged and stays the choice for terminal output.
