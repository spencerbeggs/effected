---
id: "0092"
title: "@effected/git: untrusted mode holds the repository's own config to an allow-list, refuses local push targets the checkout names, and pull always spells how it integrates"
kind: breaking
shows: behavioural
applies:
  "@effected/git": ">=0.38.0"
detect: ["untrusted: true", "untrusted: \\{", "repositoryConfig", "repository-config", "GIT_PROTOCOL_FROM_USER", "repository-local-remote", "\\.pull[(]"]
changesets: ["git-patch-apply-signing"]
---

Under `untrusted: true`, every `Git` member now fails before it spawns when the repository's own config (local or worktree scope) holds a key outside a short allow-list: the keys `git init`, `clone`, sparse checkout, submodules and a branch's upstream write, `user.name` and `user.email`, and a few common settings (`core.autocrlf`, `core.hooksPath`, `pull.rebase`, `remote.<name>.tagOpt`, `prune`, `pruneTags`, `branch.<name>.vscode-merge-base`, git-lfs's own format version and its standard filter commands). An allowed key is refused too for a value that names a program, a helper or a local repository: a repository remote or submodule address must be a network URL or scp-like address, so a clone of a local path is refused, and `submodule.<name>.update = !cmd`, an interactive `pull.rebase` or `branch.<name>.rebase`, an unknown `tagOpt` and any non-standard lfs filter value are refused. The failure is a `GitCommandError` with `kind: "refused"`, `reason: "repository-config"` and the keys in `keys`, never a value. No error union changes, so the compiler finds nothing: only a run against such a checkout shows it.

- Find each call under untrusted run options (`Git.withRunOptions(..., { untrusted: true })`, `Git.layerRunOptions({ untrusted: true })`, `{ untrusted: { reuse: "scope" } }`). Handle the refusal by routing on `error.reason === "repository-config"` and reporting `error.keys`, so the user sees which settings stopped it. Do not route on `detail` text.
- For a repository that is the program's own to read but not to trust (the checkout a tool runs in), pass `untrusted: { repositoryConfig: "pin" }` (or `{ reuse: "scope", repositoryConfig: "pin" }`): it keeps every pin and refuses only `include.path`, `includeIf.<condition>.path` and `core.sshCommand`. Keep the default for a checkout the program fetched or mounted.
- Where the checkout is yours and trusted, run the member without untrusted mode instead of widening anything. In a test fixture cloned from a local path, set `remote.origin.url` to a network address before a call under the mode.
- Keys in the user's global or system config, and run-option `config`, are never refused.
- The mode now sets `GIT_PROTOCOL_FROM_USER=0`, which refuses the `file` transport by git's default policy: a local remote under the mode needs `protocol.file.allow=always` in the user's config or run-option `config`, or `GIT_ALLOW_PROTOCOL`. An unknown remote helper is refused the same way. A read in a partial clone never lazy-fetches (`GIT_NO_LAZY_FETCH=1`).
- Under the mode, a `push` also fails before it spawns, with `reason: "repository-local-remote"`, when git resolves its `remote` to a local path or `file://` URL (a remote whose name looks like an scp address included), or knows no remote by a bare name. A local address the caller passes is refused when it names the checkout itself (`.`, its own path or its `.git`), and an address with a drive-letter prefix (`C:/r.git`) counts as local everywhere. Pass the destination as `remote` yourself, or push outside the mode. Fetches are unaffected.
- Under the mode, hooks the repository's config defines (`hook.<name>.command` with `hook.<name>.event`) no longer run, automatic maintenance no longer runs, and `core.editor` / `sequence.editor` are a no-op. Hooks in the user's own config still run. A test that expected a repository hook or a post-commit `gc --auto` under the mode now sees neither.
- Mode or not, `Git.pull` now sets `pull.rebase=false` on the command line when `rebase` is false or left out, so `pull.rebase` no longer decides (a `pull.ff=only` still refuses a divergent pull): divergent histories merge instead of failing, and a repository set to rebase merges. Pass `rebase: true` where a pull relied on `pull.rebase`. The compiler finds nothing: only a pull over a repository with `pull.rebase` set shows it.

Check `GitCommandError.reason` and `keys` against the installed `.d.ts`.
