---
"@effected/git": minor
---

## Breaking Changes

### `CommitMessage` reads trailers as git 2.56 does

A line whose first separator is the `:` of `://`, with no space or tab before it, is no longer a trailer. This changes what `CommitMessage` parses:

- A last paragraph that is a bare URL is body text, where it was read as an `https` footer
- A URL line directly under `BREAKING CHANGE: x` makes the whole paragraph body text, so `isBreaking` is `false` unless the header has `!`
- `BREAKING-CHANGE://x` is not a footer either

**Migration:** put a blank line between a URL and the footers that follow it.

### Footer values are trimmed of git's white space only

A footer's `value` keeps a vertical tab, a form feed or a no-break space at either end. Only space, tab, LF and CR are trimmed.

**Migration:** trim the value yourself where you relied on those characters being removed.
