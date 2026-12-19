---
"@effected/plugin": patch
---

## Bug Fixes

* `@effected/plugin/tsconfig/effect.json` applies its `src` and test overrides when the checkout sits inside a directory whose name starts with a dot, such as a git worktree under `.claude/worktrees`. Test files there no longer fail on rules the preset relaxes for tests.
