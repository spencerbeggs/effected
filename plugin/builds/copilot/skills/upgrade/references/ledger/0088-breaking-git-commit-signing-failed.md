---
id: "0088"
title: "@effected/git: Git.commit fails SigningFailedError when a signature cannot be made, no longer GitCommandError"
kind: breaking
shows: behavioural
applies:
  "@effected/git": ">=0.38.0"
detect: ["git\\.commit[(]", "gpg failed to sign"]
closes: ["#1505"]
changesets: ["git-patch-apply-signing"]
---

`Git.commit`'s error union gains `SigningFailedError`. A commit git could not sign (a missing or failing `gpg.program`, no signing key, a refusing agent, an ssh signing setup that is missing or failing) used to fail as `GitCommandError` and now fails as `SigningFailedError` (one exception: an ssh-keygen failure whose message matches no signing pattern, left to `commit.gpgSign`, stays a `GitCommandError`, last bullet) (`cwd`, and `stderr` with the signer's own reason). No commit is written in either case.

- Find each `commit` call whose failure is handled. A `catchTag("GitCommandError", ...)` or a `catchTags` without a `SigningFailedError` arm no longer sees a signing failure: it passes through to the caller. Add the arm where signing can happen, which is any repository with `commit.gpgSign` set or any call passing `sign: true`.
- Delete code that read `GitCommandError.stderr` for `gpg failed to sign` to tell signing apart; route on the tag instead.
- An explicit error-type annotation over a `commit` call fails to compile until it names `SigningFailedError`. Without one, only a test that forces a signing failure finds the change, for example a run option `config: { "gpg.program": "/nonexistent" }` with `sign: true`.
- Left to `commit.gpgSign`, an ssh-keygen failure reads as `SigningFailedError` only when its message is one the kit's signing classification recognises (`ssh-keygen -Y sign is needed`, say). Any other ssh-keygen failure stays a `GitCommandError` there; under `sign: true` every one is a `SigningFailedError`.

Check the union against the installed `.d.ts`.
