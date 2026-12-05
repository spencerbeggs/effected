---
id: "0044"
title: "Fmt.sanitize and every cli-kit renderer remove invisible, bidi and TAG characters by default"
kind: breaking
shows: behavioural
applies:
  "@effected/cli-kit": ">=0.39.0"
detect:
  - "Fmt\\.sanitize"
  - "\\\\u\\{?(202[a-eA-E]|206[6-9]|200[b-fB-F]|2028|2029|[fF][eE][fF][fF])"
  - "fromCodePoint\\(0x(202|206|200|[eE]00)"
changesets: ["cli-kit-invisible-text-multiselect"]
---

`Fmt.sanitize` used to remove escape sequences and control characters only. It now also treats every character a reader cannot see or that reorders the line, and so does everything the package draws through it: each `Doc` renderer, `CliMessage`, `CliLog`, the failure report, a shown path and the strings a widget draws. Text that carries none of these characters is unchanged.

What changed for a default call, old result first:

- **Now removed, kept before**: bidi embeddings, overrides and isolates (U+202A to U+202E, U+2066 to U+2069, a balanced pair included), TAG characters (U+E0000 to U+E007F), U+200B, U+FEFF, U+00AD and the other invisible format characters, a joiner (U+200D) between ASCII letters, and a direction mark (U+200F) on a line with no right-to-left letter.
- **Now one space each, kept before**: a carriage return that is not directly before a line feed, U+2028, U+2029 and the Hangul fillers (U+3164).
- **Now one space each, removed before**: vertical tab, form feed and U+0085.
- **Now U+FFFD, kept before**: a lone surrogate and a noncharacter.
- **Still kept**: a CR LF line end, private-use code points, U+2800, U+00A0, a joiner inside an emoji sequence and a direction mark on a line that has a right-to-left letter. A tab is still a space and an escape sequence is still removed.

Do this:

- **Fix the one typed break.** `Fmt.sanitize` takes a second, options parameter, so a point-free `.map(Fmt.sanitize)` no longer type-checks: write `.map((text) => Fmt.sanitize(text))`. The compiler finds this one; everything else here only a test or a run finds.
- **Read each search hit for output that must keep such a character.** Text the program wrote itself and that relies on isolates or a zero-width space keeps them with `Doc.invisible("keep", …)` around the inline content of one node, with `invisible: "keep"` on the render context or `Doc.print` for a whole run, or with `Fmt.sanitize(text, { invisible: "keep" })`.
- **Update exact-string assertions** over rendered or sanitised text that held one of these characters.
- **Remove a hand-written strip that ran before `Fmt.sanitize`** only after reading what it folds: a run of U+2028 or a lone carriage return becomes one space per character here, never one space for the run and never a line break. Collapse runs first where the text needs that.
- **Drop any note or test that says `Fmt.sanitize` keeps bidi and invisible characters.** For one line handed to an agent or a JSON consumer, `UntrustedText.line` from `@effected/kit` is still the choice.

Check the option names against the installed package's `.d.ts`.
