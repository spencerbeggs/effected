---
id: "0092"
title: "@effected/git: untrusted mode holds the repository's own config to an allow-list, refuses local push targets the checkout names, and pull always spells --rebase or --no-rebase"
kind: breaking
shows: behavioural
applies:
  "@effected/git": ">=0.38.0"
detect: ["untrusted: true", "untrusted: \\{", "repository-config", "GIT_PROTOCOL_FROM_USER", "repository-local-remote", "\\.pull[(]"]
changesets: ["git-patch-apply-signing"]
---

Under `untrusted: true`, every `Git` member now fails before it spawns when the repository's own config (local or worktree scope) holds a key outside a short allow-list: the keys `git init`, `clone`, sparse checkout, submodules and a branch's upstream write, plus `user.name` and `user.email`. An allowed key is refused too for a value that names a program or helper (a `<helper>::` or unknown-scheme remote address, `submodule.<name>.update = !cmd`, an interactive `branch.<name>.rebase`). The failure is a `GitCommandError` with `kind: "refused"`, `reason: "repository-config"` and the keys in `keys`, never a value. No error union changes, so the compiler finds nothing: only a run against such a checkout shows it.

- Find each call under untrusted run options (`Git.withRunOptions(..., { untrusted: true })`, `Git.layerRunOptions({ untrusted: true })`, `{ untrusted: { reuse: "scope" } }`). Handle the refusal by routing on `error.reason === "repository-config"` and reporting `error.keys`, so the user sees which settings stopped it. Do not route on `detail` text.
- Where the checkout is yours and trusted, run the member without untrusted mode instead of widening anything.
- Keys in the user's global or system config, and run-option `config`, are never refused.
- The mode now sets `GIT_PROTOCOL_FROM_USER=0`, which refuses the `file` transport by git's default policy: a local remote under the mode needs `protocol.file.allow=always` in the user's config or run-option `config`, or `GIT_ALLOW_PROTOCOL`. An unknown remote helper is refused the same way. A read in a partial clone never lazy-fetches (`GIT_NO_LAZY_FETCH=1`).
- Under the mode, a `push` to a remote name also fails before it spawns, with `reason: "repository-local-remote"`, when git resolves it to a local path or `file://` URL, or knows no remote by that name. Pass the destination as `remote` yourself, or push outside the mode. Fetches are unaffected.
- Under the mode, hooks the repository's config defines (`hook.<name>.command` with `hook.<name>.event`) no longer run, automatic maintenance no longer runs, and `core.editor` / `sequence.editor` are a no-op. Hooks in the user's own config still run. A test that expected a repository hook or a post-commit `gc --auto` under the mode now sees neither.
- Mode or not, `Git.pull` now passes `--no-rebase` when `rebase` is false or left out, so `pull.rebase` no longer decides: divergent histories merge instead of failing, and a repository set to rebase merges. Pass `rebase: true` where a pull relied on `pull.rebase`. The compiler finds nothing: only a pull over a repository with `pull.rebase` set shows it.

Check `GitCommandError.reason` and `keys` against the installed `.d.ts`.
