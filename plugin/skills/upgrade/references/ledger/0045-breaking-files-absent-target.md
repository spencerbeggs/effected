---
id: "0045"
title: "@effected/files: checkReadable answers Absent for a missing target, and readText refuses a missing target that leads out of the root"
kind: breaking
shows: typed
applies:
  "@effected/files": ">=0.7.0"
detect: ["checkReadable", "links: \"resolve\"", "AtomicFileConfinement"]
closes: ["#1479"]
changesets: ["absent-files-answer"]
---

Under `links: "resolve"`, `AtomicFile.checkReadable` no longer fails `NotFound` for a target that does not exist and would resolve inside the root. It succeeds with a third answer, `AtomicFileAbsent` (`{ _tag: "Absent", wouldResolve, root }`), so its return type is now the confinement union or `AtomicFileAbsent`.

- An exhaustive `switch` or `Match` over `Confined` and `Refused` fails to compile until it handles `Absent`. Move any `NotFound` recovery around `checkReadable` for a missing target into that case.
- A missing target that would land outside the root (a dangling link out, or a missing file under a directory that links out) is now the `"resolves-outside"` refusal, with `target` and `wouldResolve` both the landing and no `resolved`.
- `AtomicFile.readText(target, { confineTo, links: "resolve" })` now fails `PermissionDenied` (with `module: "AtomicFile"`), not `NotFound`, for that same outward case. A test or a recovery that matched `NotFound` there sees the refusal instead; only a missing target that lands inside the root still fails `NotFound`. The compiler does not find this half: run the tests.
- `Confined` and `Refused` answers of `checkConfined` and `checkReadable` gain an optional `wouldResolve`: on `Confined` it is present (equal to `path`) when nothing exists at the target yet; on `Refused` it says where a target that does not resolve would land. Delete code that walked ancestors with its own `realPath` to learn whether a missing target sits behind a link out, and compare `wouldResolve` with `root` instead.

Check the shapes against the installed `.d.ts`.
