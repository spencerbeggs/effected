---
id: "0072"
title: "@effected/git: GitCommandError.refusal names the line access was read from, access matches within one line, and GitFixture allows only the file transport"
kind: behaviour
shows: behavioural
applies:
  "@effected/git": ">=0.36.0"
detect: ["\\.refusal", "\\.access", "GitFixture\\.(layer|runOptions|env)", "GitSpawn", "recordSpawns"]
changesets: ["plain-remotes-parse"]
---

Code that adopted `GitCommandError.refusal`, `access` or `@effected/git/testing` from an earlier build of this release sees four refinements. The compiler sees only the last.

- `GitCommandError.access` matches each pattern within one stderr line, never across lines, so a `repository '` on one line and a `' not found` on another no longer combine into `"not-found"`. The precedence is unchanged: `"authentication"` beats `"unreachable"`, which beats `"not-found"`. A test that built a multi-line stderr relying on the cross-line match needs both halves on one line.
- `GitCommandError.refusal` with `access` set is the line that reading came from, whatever its prefix: OpenSSH's unprefixed `git@host: Permission denied (publickey).`, GitHub's `ERROR: Repository not found.`, a `remote:` line. Otherwise it is the last `fatal:`, `error:` or `ssh:` line, now passing over a submodule clone's closing `fatal: clone of '<url>' into submodule path '<path>' failed` as well as the transport trailers. Update a test that pinned the old line.
- `GitFixture.env`, `runOptions` and `layer` set `GIT_ALLOW_PROTOCOL=file`, so only local paths and `file://` remotes work under the fixture. A test that cloned over `https`, `ssh` or `git` (a loopback server, or by accident a real host) now fails `transport '<name>' not allowed`. For a deliberate loopback suite, run it under `GitFixture.runOptionsWith({ allowProtocol: ["file", "http"] })`, or `"any"` for git's own rules; for an accidental one, fix the remote the code derived.
- `GitSpawn` from `recordSpawns` gains required `cwd` and `command`. A hand-built `GitSpawn` in a test fails to compile until it supplies both; assert on `cwd` instead of inferring a child's directory from its argv.

Check the getter's TSDoc and `GitFixtureOptions` against the installed `.d.ts`.
