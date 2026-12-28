import * as Context from "effect/Context";
import type * as Duration from "effect/Duration";

/**
 * Per-scope options applied to every `git` spawn a {@link Git} member makes
 * while they are in force. Install them for one effect with `Git.withRunOptions`,
 * or for a whole program with the `Git.layerRunOptions` layer.
 *
 * @remarks
 * - `env` is merged UNDER the service's own pins: the locale, prompt and
 *   askpass pins always win, and a per-call `GIT_SSH_COMMAND` is still
 *   pinned to batch mode on a network member. A per-call `GIT_SSH` and
 *   `GIT_SSH_VARIANT` take the same rungs as their ambient counterparts: the
 *   first declines the pin when no command decides, the second overrides the
 *   variant check.
 * - `config` becomes `GIT_CONFIG_COUNT` / `GIT_CONFIG_KEY_n` /
 *   `GIT_CONFIG_VALUE_n` entries, in insertion order, appended after any
 *   `GIT_CONFIG_COUNT` entries already in force (the run options' own `env`,
 *   else the inherited environment), so those survive. A locating read that
 *   opts into `ignoreRepositoryEnv` unsets `GIT_CONFIG_COUNT` along with the
 *   rest of the repository environment, so `config` is dropped for those
 *   reads by design; the `untrusted` overrides still reach them.
 * - The members that may be handed a remote address from data (`clone`,
 *   `submoduleAdd`, `submoduleUpdate`, `remoteAdd`, `lsRemote`, `remoteHead`,
 *   `raw`, `fetch`, `fetchAny`, `fetchRefspecs`, `fetchUnshallow` and
 *   `commitsThatAdd`, when it deepens) pin `protocol.ext.allow=never` and
 *   `protocol.fd.allow=never` by default, mode or not, as `GIT_CONFIG_COUNT`
 *   entries placed BEFORE `config`'s. Opt back in by passing either key in
 *   `config` (`{ "protocol.ext.allow": "always" }`): a later entry wins.
 *   Untrusted mode's own `-c` pins win over that opt-in.
 * - `timeout` replaces the default per-run ceiling.
 * - `forceKillAfter` replaces the default grace (five seconds) between the
 *   `SIGTERM` a stopped spawn is sent and the `SIGKILL` that follows it.
 * - `unset` removes variables from the environment each spawn inherits (a
 *   hook's `GIT_DIR` or `GIT_INDEX_FILE`, say). A key the spawn sets itself
 *   (a pin, a run option's own `env` entry, a `config` entry) is never
 *   removed. Nested scopes take the union.
 *
 * @public
 */
export interface GitRunOptions {
	/** Extra environment variables for each spawn. */
	readonly env?: Readonly<Record<string, string>>;
	/**
	 * Extra `-c`-style config entries, passed through the environment.
	 *
	 * @remarks
	 * **Pinning a signing program takes every key that names one.** git keeps whichever of `gpg.program` and
	 * `gpg.openpgp.program` it reads last for the openpgp format (gpg-interface.c treats the two as one setting), and
	 * reads `gpg.x509.program` and `gpg.ssh.program` for the other formats. An entry here is read after every config
	 * file, so outside untrusted mode it wins over the repository's. Under the mode it does not on its own: the mode
	 * pins, as `-c` pairs read after these entries, each signing key the repository's config sets to the value your
	 * config gives it, else git's default, so a repository that sets `gpg.openpgp.program` while you pass only
	 * `gpg.program` signs with git's default `gpg`, not yours (probed, git 2.56). Pass `gpg.program`,
	 * `gpg.openpgp.program`, `gpg.x509.program` and `gpg.ssh.program` together to pin signing whatever the
	 * repository sets.
	 */
	readonly config?: Readonly<Record<string, string>>;
	/** Replaces the per-run timeout. */
	readonly timeout?: Duration.Input;
	/**
	 * How long a stopped `git` gets to exit after `SIGTERM` before it is sent `SIGKILL`. Default five seconds.
	 *
	 * @remarks
	 * A spawn is stopped when its run times out or the calling fiber is interrupted: the spawner sends `SIGTERM`, then
	 * waits for the process to exit. Without a grace that wait has no limit, so a `git` (or a credential helper or
	 * hook it started) that ignores `SIGTERM` would hold the call open past its timeout. Cleanup can take this grace
	 * plus the platform spawner's own short wait after `SIGKILL`. The inner scope's value wins.
	 */
	readonly forceKillAfter?: Duration.Input;
	/** Variables removed from the inherited environment of each spawn; a pinned key is never removed. */
	readonly unset?: ReadonlyArray<string>;
	/**
	 * Untrusted-repository mode: neutralise the commands a repository's own
	 * configuration can make git run, and refuse a repository whose
	 * configuration moves its work tree away from the directory you named, for
	 * members run inside a directory whose content (its `.git` included) is not
	 * trusted. Read-only members get the full set; mutating members (the ones
	 * whose TSDoc opens `Mutating:`) get a write-safe subset that keeps what a
	 * write needs. `true` re-reads what the
	 * mode needs before every spawn; `{ reuse: "scope" }` reads it once per
	 * `Git.withRunOptions` scope and repository (see "Reuse within one scope"
	 * below); `false` or absent leaves it off.
	 *
	 * @remarks
	 * **What it does.** Before each spawn, `Git` reads the work tree's root
	 * (`git rev-parse --show-toplevel --absolute-git-dir --is-inside-work-tree`), the merged
	 * configuration with its scopes (`git config --list --show-scope`) and the
	 * working tree's submodule settings from where git takes them (its
	 * `.gitmodules` file, else that file's entry in the index, else in `HEAD`),
	 * then runs the command with overrides, plus
	 * `GIT_OPTIONAL_LOCKS=0` (no index refresh written into the repository).
	 * Each config override is a `-c` pair placed in front of the command's
	 * argv, except a key whose name holds `=` (a filter driver or submodule
	 * named `a=b`): `-c` splits at the first `=`, so that key is written as a
	 * `GIT_CONFIG_COUNT` / `GIT_CONFIG_KEY_<n>` / `GIT_CONFIG_VALUE_<n>` entry
	 * instead, appended after the entries already in force (yours and
	 * `config`'s), so it wins and yours survive. Both routes reach the git
	 * processes git starts itself, a submodule's included.
	 *
	 * **Every member, read or write, gets:**
	 *
	 * - `core.fsmonitor=false` (git runs the fsmonitor hook on every index
	 *   refresh: `git status`, the working-tree diffs, a fetch and a merge);
	 * - `core.hooksPath=/dev/null` (no hook runs, `.git/hooks` included:
	 *   `reference-transaction` on a fetch or a merge, `post-merge`,
	 *   `pre-commit` and the rest);
	 * - `protocol.ext.allow=never` and `protocol.fd.allow=never` (the `ext::`
	 *   transport runs its URL as a command; `fd::` speaks over inherited
	 *   descriptors); `log.showSignature=false` (verification runs the gpg
	 *   program on every `git log`);
	 * - `submodule.recurse=false` (a repository that sets it `true` makes
	 *   `checkout`, `reset`, `restore`, `pull` and `push` recurse into every
	 *   submodule, running git there under the submodule's own configuration,
	 *   `.git/modules/<name>/config`, which the mode does not read: its smudge
	 *   filter runs on the checkout). A recursion flag a member passes because
	 *   you asked for it (`recurseSubmodules`) still wins; a `true` in your own
	 *   config does not survive the pin;
	 * - for every submodule the config or `.gitmodules` names,
	 *   `submodule.<name>.update` pinned to a mode: the value git would use
	 *   when it is `checkout`, `rebase`, `merge` or `none`, else your own
	 *   (system, global or command-line) value when that is a mode, else
	 *   `checkout`. git refuses the `!command` form only from `.gitmodules`; set
	 *   in the repository's own config, `submoduleUpdate` runs the command
	 *   through the shell. A `!command` is never kept, your own included;
	 * - for each filter driver the repository's own config (`local` or
	 *   `worktree` scope, files it includes counted) defines: its `clean`,
	 *   `smudge` and `process` commands are put back to the value your own
	 *   (system, global or command-line) config gives, or emptied, and
	 *   `required` to yours or `false`. git runs the clean filter whenever it
	 *   hashes a working-tree file (`git status` for any file whose stat data
	 *   changed, `add`, `commit -a`) and the smudge filter whenever it writes
	 *   one (a checkout, a fast-forward, a reset), on the filters the
	 *   `.gitattributes` being checked out name. A driver your config defines
	 *   (git-lfs installed globally) keeps your commands, so writes still
	 *   filter;
	 * - for `gpg.program` and `gpg.<format>.program`, set by the repository:
	 *   your value, or git's default (`gpg`, `gpgsm`, `ssh-keygen`);
	 * - a `remote.<name>.uploadpack` or `remote.<name>.receivepack` the
	 *   repository sets and your config does not: git's default program, as
	 *   the subcommand's own `--upload-pack` (`fetch`, `pull`, `ls-remote`) or
	 *   `--receive-pack` (`push`) flag, because git keeps the first value it
	 *   reads and no `-c` can replace it. A local remote runs `uploadpack`
	 *   through the shell, on this machine;
	 * - `core.alternateRefsCommand`, on every spawn whether or not the
	 *   repository sets it: your value, or `true`. git runs it through the shell on a fetch whenever the
	 *   repository has an alternates file (`objects/info/alternates`, also
	 *   the repository's to write), to list the alternate's tips; `true` lists
	 *   none, so the fetch only stops using the alternate's objects as a
	 *   starting point;
	 * - `--no-recurse-submodules` on a `fetch` or `pull` spawn that carries no
	 *   recursion flag of its own (the deepen rounds of `commitsThatAdd`
	 *   included): a
	 *   recursing fetch runs git inside each submodule under that submodule's
	 *   own configuration, which the mode does not read. The members that take
	 *   `recurseSubmodules` (`fetch`, `fetchAny` and `pull`) let your choice
	 *   stand;
	 * - a `core.gitProxy` the repository sets: an empty `GIT_PROXY_COMMAND`,
	 *   which makes git skip the key altogether (first match wins, read before
	 *   the command line, so no `-c` can replace it). Yours is skipped too in
	 *   that repository; set `GIT_PROXY_COMMAND` (in `env`, or in the
	 *   environment `Git.layer` reads) and it is kept instead.
	 *
	 * **Read-only members also get** `diff.ignoreSubmodules=dirty` and
	 * `submodule.<name>.ignore=dirty` for every submodule the config or
	 * `.gitmodules` names (`all` is kept), so `git status` and the diffs never
	 * run git inside a submodule's checkout, whose own configuration this read
	 * cannot see. A submodule whose checkout moved is still reported; changes
	 * inside its working tree are not. Mutating members leave these alone: a
	 * commit or a stash must see a submodule's changes.
	 *
	 * **A moved work tree is refused.** A repository's `core.worktree` (in its
	 * own config, or a file that config includes) moves its work tree anywhere,
	 * and git reads it while it sets the repository up, before any `-c` pin
	 * applies, so a checkout, a reset or a restore would write into a directory
	 * you never named. Every member, read or write, fails with a
	 * `GitCommandError` of `kind: "refused"` and `reason: "work-tree-moved"`
	 * (its `workTree` names the work tree git found; its `message` and `detail` name no path), running nothing else, when that work tree is not the
	 * directory holding the `.git` git discovered: when the directory it was
	 * given does not lie inside the work tree, and when the work tree is an
	 * ancestor of that directory (`core.worktree = ../..`), which contains it
	 * but whose files a checkout would overwrite. The work tree is accepted
	 * only when its `.git` is the repository directory git reports
	 * (`--absolute-git-dir`), or a gitfile whose `gitdir:` line, resolved
	 * against the work tree, points at it; both are compared as physical
	 * paths, read through the `FileSystem` and `Path` `Git.layer` resolved. So
	 * a subdirectory of the checkout passes; so does a submodule's checkout,
	 * whose `.git` gitfile points at `.git/modules/<name>` (which sets
	 * `core.worktree` back at the checkout), and a linked worktree, whose
	 * gitfile points at `.git/worktrees/<name>`. A directory with no work tree
	 * (not a repository, a bare repository, a `.git` directory) is not
	 * refused: the member reports that itself. A `GIT_WORK_TREE` you pass in
	 * `env` names the work tree, since git prefers it to `core.worktree`: the
	 * member runs when it holds the directory it was given, and is refused
	 * otherwise. A `GIT_DIR` you pass in `env` alone also admits the member's
	 * own directory as the work tree, where git puts it when no `core.worktree`
	 * moved it. Either variable counts the same whether it is a run option or
	 * inherited from the process environment (read once by `Git.layer`; a run
	 * option wins), because both are yours, not the repository's: a bare
	 * dotfiles repository or a hook's exported pair runs with no `.git` on
	 * disk. A key the spawn unsets does not count. A member run inside
	 * a gitdir (`.git/modules/<name>`) rather than its checkout is refused.
	 *
	 * **What it covers.** Every member. The read set reaches the local read
	 * members (`status`, `workTreeState`, `operationInProgress`,
	 * `unstagedChanges`, `stagedChanges`, `untrackedFiles`, `ignoredFiles`, `workingChanges`, `diffFile`, `changedFiles`,
	 * `nameStatus`, `workTreePatch`, `workTreePatchEntries`, `wouldOverwrite`, `conflictMarkers`, `show`, `lsTree`,
	 * `lsFiles`, `objectInfo`, `readObject`, `log`, `commitInfo`,
	 * `revParse`, `refExists`, `mergeBase`, `mergeBaseOption`, `isAncestor`, `aheadBehind`,
	 * `followState`, `currentBranch`, `upstream`, `upstreamOf`, `repoRoot`, `commonDir`,
	 * `gitDir`, `stamp`, `treeIdentity`, `isShallow`, `submoduleStatus`, `submoduleState`, `submoduleUrlBase`,
	 * `configGet`, `configGetAll`, `configList`, `configListWithScope`, `branchList`, `tagList`, `forEachRef`,
	 * `revList`, `stashList`, `worktreeList`, `checkIgnore`, `infoExcludeList`,
	 * `sparseCheckoutList`, `defaultBranch`, `remoteUrl`, `version`) and the
	 * network reads (`lsRemote`, `remoteHead`); the write set every mutating
	 * member. Two vectors need no override for the reads: git starts a pager
	 * only when stdout is a terminal, and every spawn's stdout is a pipe; and
	 * the patch members, `diffFile`, `workTreePatch` and `workTreePatchEntries`, already pass `--no-ext-diff --no-textconv`,
	 * while the other diff and log members print no patch, so `diff.external`
	 * and a diff driver's `textconv` or `command` never run.
	 *
	 * **First layer: the repository's own config is held to an allow-list.**
	 * Before any spawn, the mode reads the configuration with scopes, and if
	 * the repository's own config (local or worktree scope) holds any key
	 * outside the list below, or an allowed key with a refused value, the
	 * member fails: a `GitCommandError` with `kind: "refused"`,
	 * `reason: "repository-config"` and the offending keys, sorted, in `keys`
	 * (never a value; a credential in a key's subsection, as in
	 * `url.https://user:token@host/.insteadOf`, is masked there and in the
	 * message). An include directive is outside the list, so an
	 * `[include]` or a conditional `[includeIf]` that would only match in a
	 * worktree or on another branch is refused while it is still inert. The
	 * list is what git writes for an ordinary checkout, matched case-insensitively
	 * on section and name, with any subsection:
	 *
	 * - `core.repositoryformatversion`, `core.filemode`, `core.bare`,
	 *   `core.logallrefupdates`, `core.ignorecase`, `core.precomposeunicode`,
	 *   `core.symlinks`: `git init` writes them.
	 * - `core.worktree`: git writes it into a submodule's gitdir; the
	 *   work-tree check above vets where it points.
	 * - `core.sparseCheckout`, `core.sparseCheckoutCone`: `clone --sparse` and
	 *   `sparse-checkout` write them.
	 * - `core.autocrlf`, `core.eol`, `core.safecrlf`: line-ending conversion and
	 *   its checks, values git interprets, never a program.
	 * - `index.sparse`, `index.version`: `sparse-checkout disable` writes the
	 *   first into `config.worktree`; the second is a format number.
	 * - `init.defaultBranch`, `pull.ff`, `commit.gpgSign`, `tag.gpgSign`: data
	 *   and switches (the signing program itself is pinned to yours).
	 * - `core.hooksPath`: the mode pins it to `/dev/null` on every spawn, so the
	 *   repository's value never applies (a hooks manager often sets one).
	 * - `extensions.objectFormat`, `extensions.refStorage`,
	 *   `extensions.worktreeConfig`: `init --object-format`,
	 *   `init --ref-format` and `sparse-checkout` write them. Never
	 *   `extensions.partialClone`, so a partial clone is refused.
	 * - `remote.<name>.url`, `pushurl` and `fetch`: `clone` and `remote add`
	 *   write them. An address must be a network one, an `https`, `http`,
	 *   `ssh` or `git` URL or an scp-like address: a local path, a `file://`
	 *   URL, a `<helper>::` address or any other scheme is refused (a push to a
	 *   local repository runs its hooks under its own config; a helper scheme
	 *   runs a program). An address you pass to a member is yours and is never
	 *   held to this.
	 * - `remote.<name>.tagOpt` (only `--no-tags` or `--tags`, the two values git
	 *   reads), `remote.<name>.prune` and `pruneTags`: `clone --no-tags` writes
	 *   the first, the others are booleans a fetch reads.
	 * - `branch.<name>.remote`, `merge` and `rebase`: `clone` and
	 *   `push --set-upstream` write the first two; `rebase` is refused when
	 *   interactive (`interactive` or `i`), which opens an editor.
	 * - `branch.<name>.vscode-merge-base` and `github-pr-owner-number`: VS Code
	 *   and its GitHub Pull Requests extension record the branch a feature
	 *   branch started from and the pull request it tracks, data only.
	 * - `pull.rebase`: a person's choice of how a pull integrates, refused when
	 *   interactive; `Git.pull` spells its own flag anyway.
	 * - `submodule.active`, `submodule.<name>.url`, `active`, `update` and
	 *   `branch`: `clone --recurse-submodules`, `submodule add` and `init`
	 *   write them; an address follows the remote rule, and `update` is
	 *   refused when it is `!command`.
	 * - `lfs.repositoryformatversion`, and `filter.lfs.clean`, `smudge`,
	 *   `process` and `required` with exactly git-lfs's own values
	 *   (`git-lfs clean -- %f`, `git-lfs smudge -- %f`, `git-lfs filter-process`,
	 *   `true`, as `git lfs install --local` writes them): any other value is
	 *   refused, and the second layer empties a filter only the repository
	 *   defines anyway (define git-lfs in your own config to keep it working
	 *   under the mode).
	 * - `user.name`, `user.email`.
	 *
	 * A checkout with anything else (a signing key, a hook, a driver, a
	 * partial clone, a local remote) is refused. A checkout cloned from a
	 * local path names a local `remote.origin.url` and is refused too: point
	 * it at a network address, or run without the mode where it is yours. Read the refused keys from the
	 * error's `keys`; if the checkout is yours and trusted, run the member
	 * without untrusted mode. The list grows only by a key git itself writes
	 * for a checkout a caller may meet, whose value can name no program, path
	 * git executes or helper transport (or with a value rule that refuses the
	 * values that can). Your own global and system config, and run-option
	 * `config`, are never held to it.
	 *
	 * **Pins alone, for a repository that is yours to read.** The allow-list
	 * refuses most real checkouts: a commit template, an editor extension's
	 * branch notes, a tool's own section. For the repository a tool runs in,
	 * `untrusted: { repositoryConfig: "pin" }` (with or without
	 * `reuse: "scope"`) drops the allow-list and keeps everything else: the
	 * work-tree check, the environment, every pin below, and the push
	 * refusal. An include directive in local or worktree scope
	 * (`include.path`, `includeIf.<condition>.path`) is followed rather than
	 * refused: every file it names is read whatever its condition says
	 * (`gitdir:`, `gitdir/i:`, `onbranch:`, `hasconfig:`), nested includes
	 * too, by git's path rules (relative to the including file's directory,
	 * `~/` expanded, a missing file ignored), and its keys are pinned exactly
	 * as if the repository's own config listed them. A `-c` pin outranks every
	 * file in every context, so a condition that matches only in a new
	 * worktree or after a branch switch cannot bring back a program the pins
	 * already blank. It refuses, with the same `GitCommandError`
	 * (`kind: "refused"`, `reason: "repository-config"`, `keys`), only what no
	 * pin reaches: `core.sshCommand`, in the repository's config or a file it
	 * includes; `core.worktree` in an included file; and an include it cannot
	 * follow (a cycle, a chain deeper than git's limit of ten files, a
	 * target that exists but is not a readable regular file, or a target in
	 * the repository's work tree, existing or not, whose content a checkout
	 * can change), naming the directive's key. A key the inventory below does not name is left
	 * alone rather than refused, so a program key git adds later is not
	 * covered until the inventory is: keep `"refuse"`, the default, for a
	 * checkout a tool fetched or mounted. A nested scope never relaxes the
	 * first layer: `"pin"` holds only while every scope that turns the mode
	 * on asks for it, and a nested `true` restores the allow-list.
	 *
	 * **Second layer: the overrides.** Everything below still applies, for
	 * what reaches git outside the listed config (a legacy `remotes/` file, a
	 * bare repository in the work tree, your own settings) and as defence in
	 * depth. Only `repositoryConfig: "pin"` relaxes the first layer: the package's own tests
	 * show the second layer on its own by replacing the allow-list module
	 * with a test-runner module mock, which ships nothing.
	 *
	 * **Pushing to a local repository the checkout names is refused.** A push
	 * runs the receiving repository's hooks, and over a local path git starts
	 * that repository's `receive-pack` with none of the mode's pins. So `push`
	 * first asks git whether its `remote` argument names a remote
	 * (`git remote get-url --push --all`, which reads the remote's config,
	 * legacy `remotes/` and `branches/` files and every rewrite, whatever the
	 * name holds, `host:repo.git` included), and fails before it spawns,
	 * `kind: "refused"`, `reason: "repository-local-remote"`, when any
	 * destination is a local path or a `file://` URL. When git knows no such
	 * remote, a bare name (no `/`, no `:`) is refused, since git would push to
	 * a path of that name in the work tree; anything else is an address you
	 * passed, and still pushes unless a rewrite the repository defines
	 * redirects it to a local repository. A
	 * fetch from a local remote runs nothing of the other repository's
	 * (probed: no hook or program of a hostile bare repository runs on
	 * `fetch`, `lsRemote` or `clone`).
	 *
	 * **The environment.** Every spawn carries `GIT_NO_LAZY_FETCH=1`, so a
	 * read of an object a partial clone lacks never fetches it, and
	 * `GIT_PROTOCOL_FROM_USER=0`, so every transport whose policy is `user`
	 * is refused: an unknown remote helper and, by git's default, `file`. To
	 * use a local remote under the mode, allow it in your own config
	 * (`protocol.file.allow=always`) or in run-option `config`, or name it in
	 * `GIT_ALLOW_PROTOCOL`.
	 *
	 * **The object store answers for itself.** Three things in a repository
	 * make git read another commit, tree or parent list than the object a name
	 * resolves to, with no program involved, so an ancestry check, a
	 * `write-tree` or a worktree would be answered from planted data. Every
	 * spawn carries `GIT_NO_REPLACE_OBJECTS=1` (a `refs/replace/*` ref swaps
	 * one object for another), a `GIT_GRAFT_FILE` naming a path that cannot
	 * exist (`.git/info/grafts` rewrites a commit's parents; git reads the
	 * variable in place of that file), and `-c core.commitGraph=false` (a
	 * planted `objects/info/commit-graph` answers a commit's parents and
	 * generation without the objects). All three are pins: a value of your own
	 * for either variable or for the key does not survive them under the mode.
	 *
	 * **Every key git runs as a program, and what the mode does with it.**
	 * From git-config(1), git 2.56 (the inventory a structural test holds to the
	 * overrides). Pinned keys go back to the value your own config gives the
	 * same key, else to the neutral value shown:
	 *
	 * - Pinned on every spawn: `core.fsmonitor` (false), `core.hooksPath`
	 *   (`/dev/null`), `core.editor` and `sequence.editor` (`:`, the shell's
	 *   no-op), `maintenance.auto` (false) and `gc.auto` (0), `log.showSignature`
	 *   (false), `protocol.ext.allow` and `protocol.fd.allow` (never),
	 *   `submodule.recurse` (false), `core.alternateRefsCommand` (yours, else
	 *   `true`); `GIT_ASKPASS` is empty, which also disables `core.askPass`.
	 *   `core.commitGraph` (false) is pinned beside them, though it names no
	 *   program (see "The object store answers for itself").
	 * - Pinned when the repository sets them: `hook.<name>.enabled=false` for
	 *   each hook the repository's config defines a `command` or `event` for (a
	 *   configured hook runs whatever `core.hooksPath` says, hook.c), and a
	 *   repository's `hook.<name>.enabled` or event-wide `hook.<event>.enabled`
	 *   back to yours; `filter.<d>.clean`, `smudge` and `process` (emptied,
	 *   `required` false); `merge.<d>.driver` (git's own text merge,
	 *   `git merge-file`, with the same conflict markers; a driver your own config
	 *   defines still runs, unless the call passes `builtinMergeDrivers` to
	 *   `Git.apply` or `Git.applyReport`); `gpg.program`,
	 *   `gpg.openpgp.program`, `gpg.x509.program`, `gpg.ssh.program` (git's
	 *   defaults) and `gpg.ssh.defaultKeyCommand` (`false`, which finds no key);
	 *   `submodule.<name>.update` (a mode,
	 *   never `!command`); `core.gitProxy` (skipped through an empty
	 *   `GIT_PROXY_COMMAND`); `remote.<name>.uploadpack` and `receivepack`
	 *   (git's own program, as a flag); `alias.<name>` (emptied, so a
	 *   `remote-<helper>` or `lfs` lookup finds no alias); `protocol.allow` and
	 *   `protocol.<name>.allow` (yours, else git's built-in defaults); and
	 *   `credential.helper` and `credential.<url>.helper` (reset with an empty
	 *   value, then your own helpers put back in order).
	 * - Pinned by the environment: `remote.<name>.vcs` and any unknown helper
	 *   scheme (`GIT_PROTOCOL_FROM_USER=0`), `extensions.partialClone` and
	 *   `remote.<name>.promisor` (`GIT_NO_LAZY_FETCH=1`).
	 * - Refused: `include.path` and `includeIf.<condition>.path` in local or
	 *   worktree scope under the allow-list (followed and pinned under
	 *   `repositoryConfig: "pin"`); and, for `push`, a repository-chosen `remote.<name>.url`,
	 *   `pushurl`, `url.<base>.insteadOf` or `pushInsteadOf` that lands on a
	 *   local repository.
	 * - Unreachable, because no member makes git read them: `gc.recentObjectsHook`
	 *   and `maintenance.*` (no maintenance runs under the pins),
	 *   `fetch.bundleURI` and `bundle.<id>.uri` (probed: a fetch with a helper
	 *   bundle URI in the repository's config runs nothing), `core.pager`
	 *   and `pager.<cmd>` (stdout is a pipe), `diff.external` and a diff driver's
	 *   `command` and `textconv` (the patch members named under "What it
	 *   covers" pass `--no-ext-diff --no-textconv`; the rest print no
	 *   patch), `alias.*`, `interactive.diffFilter`, `trailer.<key>.cmd`,
	 *   `difftool.*`, `mergetool.*`, `man.*`, `browser.*`, `guitool.*`, and
	 *   `uploadpack.packObjectsHook` (git honours it from protected config only).
	 * - Left, listed next with the members that reach them: `core.sshCommand`.
	 *
	 * **Members that can still run a program the repository names.** With the
	 * first layer in place, none from the repository's config: every program
	 * key is off the allow-list. Through the second layer alone, the network
	 * members can still run a `core.sshCommand` the repository sets (in batch
	 * mode; your `GIT_SSH_COMMAND` wins), and `add` of a gitlink path and the
	 * writes that recurse into a submodule because you asked them to
	 * (`submoduleUpdate`, `submoduleForeach`, a member passed a recursing
	 * `recurseSubmodules`) run the nested repository's own filters and programs, whose config the
	 * mode never reads.
	 *
	 * The list below says why each is left alone.
	 *
	 * **What it does not cover.** It is not a sandbox: git still reads the
	 * repository, and a driver YOUR config defines (git-lfs, typically) still
	 * runs on the files the repository's attributes assign to it. Left alone,
	 * because a write or a fetch needs them or no override reaches them:
	 *
	 * - by the second layer alone (the first refuses each of them in the
	 *   repository's config, except a network `remote.<name>.url`, which it
	 *   allows): `url.<base>.insteadOf` and `pushInsteadOf` on a
	 *   fetch, `remote.<name>.url` on a fetch, `http.*` (a proxy, a cookie file,
	 *   an extra header), `core.sshCommand` and `ssh.variant` (the service reads
	 *   both to build its `GIT_SSH_COMMAND` pin, so a repository-set ssh command
	 *   runs, in batch mode, on an ssh remote; a `GIT_SSH_COMMAND` you set wins
	 *   over it);
	 * - the configuration of a submodule a write recurses into because you
	 *   asked it to (`submoduleUpdate`, `submoduleForeach`, and a member passed
	 *   a recursing `recurseSubmodules`): the mode reads the
	 *   superproject's config only, so a submodule's own filters, programs and
	 *   remotes apply there (the fixed pins still reach it: they travel to every
	 *   child git). No member recurses on the repository's say-so: the
	 *   `submodule.recurse` pin and `--no-recurse-submodules` on a fetch close
	 *   that;
	 * - the programs of a submodule or nested repository a member descends
	 *   into: in a repository that holds submodules or nested repositories, a
	 *   read that asks git for the working tree's status or diff, and `add`,
	 *   run their programs (their `core.fsmonitor`, clean filters and
	 *   `post-index-change` hook, under their own configuration); the mode on
	 *   the superproject does not read that configuration. On the reads the
	 *   read-set pin `diff.ignoreSubmodules=dirty` keeps git out of the
	 *   checkout, and the members that take `ignoreSubmodules`
	 *   (`workTreeState` and `unstagedChanges`) raise it to `"dirty"` under the
	 *   mode, so a weaker choice cannot reopen it; on `add` of a gitlink path
	 *   the fixed pins travel to the nested git, but its own filters still run.
	 *   Outside the mode, `ignoreSubmodules: "all"` stops the descent, and
	 *   `operationInProgress` answers "is an operation in progress" with no
	 *   status at all;
	 * - the address `submoduleUpdate` with `init` clones a submodule from: git
	 *   reads `submodule.<name>.url` from the superproject's config, which
	 *   `submoduleInit` copies from `.gitmodules` and the repository can
	 *   rewrite afterwards, not from `.gitmodules` itself. The mode does not
	 *   vet that address beyond the `ext::` and `fd::` pins, so a repository
	 *   that planted one is cloned from it; compare it with `.gitmodules`
	 *   (`configGet` against `Gitmodules`) before an update you do not trust;
	 * - `submoduleForeach`'s command, which is yours, and the members named
	 *   `lfs*`, which run git-lfs, a program of their own;
	 * - an inherited `GIT_ALLOW_PROTOCOL`, which git consults before any
	 *   `protocol.<name>.allow`, and an inherited `GIT_CONFIG_PARAMETERS`,
	 *   which beats `GIT_CONFIG_COUNT` (the `=`-named keys' route).
	 *
	 * It reads the configuration just before the command, so a repository
	 * whose config changes between the two reads is not covered. It leaves
	 * `safe.directory` alone (git's own refusal of a repository another user
	 * owns still applies, as a `GitCommandError`) and keeps system config
	 * (`GIT_CONFIG_NOSYSTEM` is not set: system config is not the
	 * repository's). Once on, it also wins over a run-option `config` opt-in
	 * to `ext::` or `fd::`: its `-c` pins beat `GIT_CONFIG_COUNT` entries.
	 *
	 * **Seeing it in a test.** The fixed overrides are `-c` pairs in every
	 * spawn's argv, so a test can show the mode is on for a member that never
	 * reaches a vector (`lsFiles`, `show`, `log`): `GitFixture.recordSpawns`
	 * from `@effected/git/testing` records each spawn's argv, and the config
	 * keys it is asked for with their effective values, the `=` keys'
	 * environment entries included.
	 *
	 * **A filter only the repository defines is emptied on writes too.** In a
	 * repository whose clean or smudge filter you need and whose config is the
	 * only place it is defined (git-lfs set up with `git lfs install --local`
	 * and not globally, say), `add` and `commit` under the mode stage the raw
	 * working-tree content instead of the clean filter's output, and
	 * `checkout` or `mergeFastForward` write blobs unsmudged (an lfs pointer
	 * instead of the file). Define the driver in your own config, or run those
	 * members outside the mode, in a repository you trust.
	 *
	 * **Cost.** By default each spawn is preceded by up to three local
	 * discovery reads: the configuration with its scopes,
	 * `rev-parse --show-toplevel --absolute-git-dir --is-inside-work-tree`, and the work tree
	 * root's `.gitmodules` (with no such file, a lookup of the index and
	 * `HEAD` entries, and a read of the one found).
	 * They are re-read for every spawn, with no cache, so a configuration that
	 * changed since the last call is never trusted; a discovery read that
	 * fails fails the spawn it guards, closed. Measured on okfit's
	 * `sync --staged` over five files: 10 git spawns became 40, and the median
	 * run went from 0.76 s to 0.86 s. With `{ reuse: "scope" }` the same run
	 * costs about 13: the three reads once, then the 10 spawns.
	 *
	 * **Reuse within one scope.** `untrusted: { reuse: "scope" }` turns the
	 * mode on exactly as `true` does, and reads the discovery results once per
	 * `Git.withRunOptions` scope and repository root, reusing them for every
	 * later spawn in that scope. Each new working directory still costs one
	 * `rev-parse --show-toplevel --absolute-git-dir --is-inside-work-tree`, which finds its root;
	 * directories in one repository share an entry, and two repositories never
	 * do. It is opt-in because the cache trusts the configuration read at its
	 * first spawn for the rest of the scope: a repository whose config changes
	 * during the scope, through anything other than a `Git` member, is not
	 * covered. The work tree's `.gitmodules`, which a checkout rewrites, is the
	 * exception: every reused spawn checks it still holds what it held when the
	 * results were read, and reads them again when it does not; settings git
	 * took from the index or `HEAD`, with no file to check, are read again on
	 * every spawn. Keep the scope as short as one command.
	 *
	 * - Invalidation: every mutating member (the ones whose TSDoc opens
	 *   `Mutating:`, such as `submoduleAdd`, `checkout`, `clone`, `configSet`)
	 *   run in the scope clears the cache when it ends, whether it succeeded
	 *   or not, and after each of its own spawns. A mutating member run in a
	 *   nested scope clears every enclosing scope's cache too.
	 * - Failure: a discovery read that fails fails the spawn, as without
	 *   reuse, and caches nothing.
	 * - Concurrency: fibers in one scope share the cache; a fill or a clear
	 *   runs one at a time, so two fibers never both fill an entry or store
	 *   one a clear has already dropped. A first read for one repository waits
	 *   for a first read for another in the same scope to finish.
	 * - Nesting: a nested scope never widens reuse. A nested
	 *   `{ reuse: "scope" }` starts its own empty cache; a nested `true` reads
	 *   before every spawn again; a nested scope that leaves `untrusted` out,
	 *   or passes `false`, shares the enclosing cache.
	 * - `Git.layerRunOptions` refuses reuse: its type takes a boolean only, and
	 *   a cast reuse value dies when the layer is built. A program-wide cache
	 *   would trust a configuration read at startup for the whole life of a
	 *   long-lived process, such as a language server. Install `true` in the
	 *   layer and wrap each command in `withRunOptions` with reuse.
	 *
	 * Once on, a nested scope cannot switch the mode off.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * const sync = (repo: string) =>
	 *   Effect.gen(function* () {
	 *     const git = yield* Git;
	 *     const staged = yield* git.stagedChanges(repo);
	 *     const status = yield* git.status(repo);
	 *     return { staged, status };
	 *   }).pipe(Git.withRunOptions({ untrusted: { reuse: "scope" } }));
	 * ```
	 */
	readonly untrusted?: boolean | GitUntrustedOptions;
}

/**
 * The object form of {@link GitRunOptions.untrusted}: the mode on, with reuse, a relaxed first layer, or both.
 *
 * @public
 */
export interface GitUntrustedOptions {
	/** `"scope"`: read the discovery results once per `Git.withRunOptions` scope (see `GitRunOptions.untrusted`). */
	readonly reuse?: "scope";
	/**
	 * What the first layer does with the repository's own config (local and worktree scope). `"refuse"`, the
	 * default, holds it to the allow-list. `"pin"` drops the allow-list and follows every include directive
	 * (`include.path`, `includeIf.<condition>.path`) whatever its condition says, so the keys of every file the
	 * repository's config can include are pinned as if it listed them, wherever a later command runs. It refuses only
	 * what the second layer cannot neutralise: `core.sshCommand`, which the service reads to build its own ssh pin,
	 * in that config or a file it includes; `core.worktree` in an included file; and an include it cannot follow (a
	 * cycle, a chain deeper than git's limit of ten, a target that exists but cannot be read, or a target in the work
	 * tree, which a checkout can change), named by its key.
	 * Every other key is left to the second layer's pins. For a repository
	 * that is yours to read but not yours to trust, such as the one a tool runs in; a checkout a tool fetched or
	 * mounted keeps `"refuse"`.
	 */
	readonly repositoryConfig?: "refuse" | "pin";
}

/** The mode an `untrusted` value selects: off, the allow-list (`refuse`), or pins alone (`pin`). */
export const untrustedMode = (value: GitRunOptions["untrusted"]): "off" | "refuse" | "pin" => {
	if (value === true) return "refuse";
	if (typeof value !== "object" || value === null) return "off";
	return value.repositoryConfig === "pin" ? "pin" : "refuse";
};

/** The ambient run options. Internal: read inside the spawn choke point. */
export const CurrentRunOptions = Context.Reference<GitRunOptions>("@effected/git/GitRunOptions", {
	defaultValue: () => ({}),
});

/** Whether an `untrusted` value turns the mode on: `true` or an options object. */
export const isUntrusted = (value: GitRunOptions["untrusted"]): boolean => untrustedMode(value) !== "off";

/**
 * Merges `inner` over `outer`: `env` and `config` key by key, the inner `timeout` and `forceKillAfter` winning, `unset`
 * the union, `untrusted` sticky and normalised to `true`, or to `{ repositoryConfig: "pin" }` when every scope that
 * turns it on asks for pins alone (the reuse object's cache lives beside the run options, not in them).
 */
export const mergeRunOptions = (outer: GitRunOptions, inner: GitRunOptions): GitRunOptions => {
	const env = outer.env === undefined && inner.env === undefined ? undefined : { ...outer.env, ...inner.env };
	const config =
		outer.config === undefined && inner.config === undefined ? undefined : { ...outer.config, ...inner.config };
	const timeout = inner.timeout ?? outer.timeout;
	const forceKillAfter = inner.forceKillAfter ?? outer.forceKillAfter;
	const unset =
		outer.unset === undefined && inner.unset === undefined
			? undefined
			: [...new Set([...(outer.unset ?? []), ...(inner.unset ?? [])])];
	// Sticky: a nested `untrusted: false` cannot undo an outer `true`. Reuse is
	// not merged here: `Git.withRunOptions` carries it as a per-scope cache. A nested scope never relaxes the first
	// layer either: `pin` holds only when every scope that turns the mode on asks for it.
	const modes = [untrustedMode(outer.untrusted), untrustedMode(inner.untrusted)];
	const untrusted: GitRunOptions["untrusted"] = modes.includes("refuse")
		? true
		: modes.includes("pin")
			? { repositoryConfig: "pin" }
			: undefined;
	return {
		...(env === undefined ? {} : { env }),
		...(config === undefined ? {} : { config }),
		...(timeout === undefined ? {} : { timeout }),
		...(forceKillAfter === undefined ? {} : { forceKillAfter }),
		...(unset === undefined ? {} : { unset }),
		...(untrusted === undefined ? {} : { untrusted }),
	};
};

/** A `GIT_CONFIG_COUNT` value as git reads it: a non-negative integer, anything else none. */
export const configCount = (value: string | undefined): number => {
	const count = value === undefined ? Number.NaN : Number(value.trim());
	return Number.isSafeInteger(count) && count > 0 ? count : 0;
};

/**
 * The `GIT_CONFIG_COUNT` environment spelling of a config record, appended after the `inherited` entries already in
 * force (an inherited `GIT_CONFIG_COUNT`), so an inherited runtime config such as an auth header survives. Later
 * entries win in git, so the scoped values still take precedence.
 */
export const configEnv = (
	config: Readonly<Record<string, string>> | undefined,
	inherited = 0,
): Record<string, string> => {
	const entries = Object.entries(config ?? {});
	if (entries.length === 0) return {};
	const out: Record<string, string> = { GIT_CONFIG_COUNT: String(inherited + entries.length) };
	entries.forEach(([key, value], index) => {
		out[`GIT_CONFIG_KEY_${inherited + index}`] = key;
		out[`GIT_CONFIG_VALUE_${inherited + index}`] = value;
	});
	return out;
};
