---
id: "0092"
title: "@effected/git: untrusted mode refuses local include directives and local push targets the checkout chose, disables its config hooks and maintenance, and pull always spells --rebase or --no-rebase"
kind: breaking
shows: behavioural
applies:
  "@effected/git": ">=0.38.0"
detect: ["untrusted: true", "untrusted: \\{", "repository-includes", "repository-local-remote", "\\.pull[(]"]
changesets: ["git-patch-apply-signing"]
---

Under `untrusted: true`, every `Git` member now fails before it spawns when the repository's own config (local or worktree scope) holds an `include.*` or `includeIf.*` key. The failure is a `GitCommandError` with `kind: "refused"`, `reason: "repository-includes"` and the directives in `includes`. No error union changes, so the compiler finds nothing: only a run against such a checkout shows it.

- Find each call under untrusted run options (`Git.withRunOptions(..., { untrusted: true })`, `Git.layerRunOptions({ untrusted: true })`, `{ untrusted: { reuse: "scope" } }`). Where a checkout may carry local include directives, handle the refusal by routing on `error.reason === "repository-includes"`, for example to report the checkout as unsupported. Do not route on `detail` text.
- Includes in the user's global or system config, and a `-c include.path` you pass in run-option `config`, are not refused.
- Under the mode, a `merge.<name>.driver` the repository defines no longer runs. It is pinned to the user's own value for that driver, else to git's text merge, which writes the same conflict markers, in `apply` with `threeWay`, `pull`, `stashPop` and `stashApply`. A test that expected a repository driver's output under the mode now sees git's text merge. `gpg.ssh.defaultKeyCommand` set by a repository no longer runs either.

- Under the mode, `push` also fails before it spawns, with `reason: "repository-local-remote"`, when a destination the repository's own config chose (a remote's `url` or `pushurl`, or an `insteadOf` / `pushInsteadOf` rewrite) is a local path or `file://` URL. Pass the destination as `remote` yourself, or push outside the mode. Fetches are unaffected.
- Under the mode, hooks the repository's config defines (`hook.<name>.command` with `hook.<name>.event`) no longer run, automatic maintenance no longer runs, and `core.editor` / `sequence.editor` are a no-op. Hooks in the user's own config still run. A test that expected a repository hook or a post-commit `gc --auto` under the mode now sees neither.
- Mode or not, `Git.pull` now passes `--no-rebase` when `rebase` is false or left out, so `pull.rebase` no longer decides: divergent histories merge instead of failing, and a repository set to rebase merges. Pass `rebase: true` where a pull relied on `pull.rebase`. The compiler finds nothing: only a pull over a repository with `pull.rebase` set shows it.

Check `GitCommandError.reason` and `includes` against the installed `.d.ts`.
