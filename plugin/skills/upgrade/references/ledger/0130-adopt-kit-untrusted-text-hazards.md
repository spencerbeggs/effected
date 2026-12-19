---
id: "0130"
title: "kit: UntrustedText.hazards locates hidden characters, so no hand-written code point table is needed"
kind: adopt
shows: none
applies:
  "@effected/kit": ">=0.25.0"
detect: ["200[b-fB-F]", "202[a-eA-E]", "206[6-9]", "[fF][eE]0[eEfF]", "UntrustedText\\.(isInvisible|isJoiner|isBidiControl|isTag)"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["kit-untrusted-text-hazards"]
---

- **Where you keep a table of bidi, zero-width, TAG or variation-selector ranges to refuse text**, use `UntrustedText.hazards`, which gives each hidden character's place and kind. To let prose through, leave out `bidi-mark`, `joiner` and `variation-selector`, and `private-use` too where icon-font glyphs are welcome.
- **Where you build a marked copy of a refused value**, use `UntrustedText.marked`. With `(hazard) => hazard.verbatim` it marks exactly what `verbatim` removes.
- **Compare the two rules over every code point before you delete the table.** `hazards` also reports lone surrogates and U+180E, which a hand-written table often misses.

The search lists every such number, test data included, so its hits are candidates: look for a range used as a rule.
