# Proving a cached tool on real runners

A unit test with `TestActionCacheService` proves the action calls the cache correctly. It cannot prove that a tool
saved on one runner restores and runs on another. That needs a workflow on hosted runners, and three things make the
proof harder than it looks.

## Prove "nothing was rebuilt" from the restored tree

**Write a marker into the tree the build produces, and assert on the marker after the restore.** The cache service is
reachable only from a step run through `uses:`, so the step that restores is the action itself. A step cannot read
its own log. So the workflow cannot check that the log shows no rebuild. Have the build write a file into the tree it
caches. The file holds the run id and the attempt that built the tree. After the restore, a later step reads the file
and fails unless it names the saving run. A tree rebuilt after a miss names the restoring run instead, and fails the
check.

## Save and restore on two runners

**Save in one job and restore in a second job that `needs:` the first.** One job cannot prove a restore: the tree is
already on its disk. Two jobs run on two fresh runners, so the second one has only what the cache gave it.

- **Put the run id and the attempt in the cache key's namespace**, such as `${{ github.run_id }}-${{ github.run_attempt }}`.
  Without them, the restore can match an entry an earlier run saved. The test then passes on a tree it never built.
- **Re-run all jobs, never only the failed ones.** A re-run of the restore job alone gets a new attempt number, so it
  finds no entry under it. If the key leaves out the attempt, it restores the earlier attempt's tree instead, which
  proves nothing about this one.

## A restored tree runs on a runner that never built it

**Build a tree that needs only what the runner image has, or carry the rest inside it.** The restoring runner has the
image's libraries and nothing the saving job installed. On macOS, a restored binary failed at load with a `dyld`
error. It linked a Homebrew library that the build installed and the restoring runner did not have. Check what a
binary links before you cache it, with `otool -L` on macOS or `ldd` on Linux. Then link statically, or copy each
library the image lacks into the tree. Run the restored binary in the second job, not only a presence check: a file
that is there but cannot load passes `test -x`.
