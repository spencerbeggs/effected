---
id: "0043"
title: "checkoutExpecting replaces a compare-then-forced-checkout with git's own check"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.42.0"
detect:
  - "checkout\\(.{0,60}force: ?true"
  - "checkout.{0,20}--force"
exclude:
  - "**/__test__/**"
  - "*.md"
closes: [1578]
changesets: ["git-objects-apply-untrusted"]
---

Consider `Git.checkoutExpecting` where the search finds a forced checkout that follows the project's own comparison of the working tree. Check it against the installed package's `.d.ts`.

- A project that reads some files, decides they may be replaced and then calls `checkout` with `force: true` loses anything written to those files after its last read. `Git.checkoutExpecting(cwd, ref, expected, { detach?, branch? })` takes each path with the blob id it held, which is what `Git.hashFile` answers (`Option.none()` for a path that held nothing), and git makes the check itself in the process that rewrites the files.
- A named path that changed fails `CheckoutExpectationError`, which lists the paths with `expected` and `found`. Nothing moved: the files, the index, the refs and `HEAD` are as they were.
- A path that was not named is not discarded, unlike under `force: true`. It is carried when the target does not change it, and fails `CheckoutWouldOverwriteError` when it is in the way. Name every path the forced checkout was relied on to discard, generated files included.
- A named untracked file the target does not hold is left in place, as a forced checkout leaves it.
- A forced checkout that has no comparison before it, such as one that resets a scratch worktree, needs no change.
- The member's TSDoc states the windows that remain. Keep any backup the project writes before the switch.
