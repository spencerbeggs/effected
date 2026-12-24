---
id: "0027"
title: "git: a URL line is not a trailer, and footer values keep odd white space"
kind: breaking
shows: behavioural
applies:
  "@effected/git": ">=0.51.0"
detect: ["CommitMessage", "CommitRules", "isBreaking"]
exclude: ["*.md"]
closes: ["#1809"]
changesets: ["git-url-lines-are-not-trailers"]
---

`CommitMessage` reads trailers as git 2.56 does. Only tests show the difference.

- A line whose first separator begins `://`, with no space or tab before it, is body text. A last paragraph that is a bare URL was a footer named `https`; it has no footers now, and a long one is measured by the body line-length rule, not the footer rule.
- A URL line sharing a paragraph with trailers makes that paragraph prose unless a `Signed-off-by` or cherry-pick line is in it. Check messages that put a link directly under `BREAKING CHANGE:`: without `!` in the header they no longer read as breaking. Indent the link as a continuation line, or move it to the body.
- Footer values keep a vertical tab, form feed or no-break space at either end. Trim them yourself where a comparison needs it.
