---
id: "0133"
title: "github: CheckRunRef.reopened finds a run a late status write reopened, which updateIfOpen does not prevent"
kind: adopt
shows: none
applies:
  "@effected/github": ">=0.41.0"
detect: ["updateIfOpen", "updateRef"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["late-status-reopens-check-run"]
---

GitHub can reopen a check run. A PATCH that sets `"queued"` or `"in_progress"` and lands about a second after the run completed can leave it open with its conclusion still set, for good. On a run completed some time before, the status is ignored. `updateIfOpen` reads the run and then writes, so a completion landing between the two can still be reopened by its write.

- **Where you removed code that completes a run again after a late status write, because `updateIfOpen` was said to make it unneeded**, put it back. Test the answer of `updateIfOpen` or `updateRef` with `run.reopened`, and when it is `true`, complete the run again from the verdict you hold.
- **Where you test for the reopened shape yourself** (an open status with a conclusion set), use `run.reopened`. It is `false` for a run built without a `conclusion`, such as a test double.

Check the shapes against the installed `.d.ts`.
