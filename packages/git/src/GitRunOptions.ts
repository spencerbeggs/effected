import type { Duration } from "effect";
import { Context } from "effect";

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
 * - `timeout` replaces the default per-run ceiling.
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
	/** Extra `-c`-style config entries, passed through the environment. */
	readonly config?: Readonly<Record<string, string>>;
	/** Replaces the per-run timeout. */
	readonly timeout?: Duration.Input;
	/** Variables removed from the inherited environment of each spawn; a pinned key is never removed. */
	readonly unset?: ReadonlyArray<string>;
	/**
	 * Untrusted-repository mode: neutralise the commands a repository's own
	 * configuration can make git run, for read-only members run inside a
	 * directory whose content (its `.git` included) is not trusted.
	 *
	 * @remarks
	 * **What it does.** Before each spawn, `Git` reads the merged configuration
	 * with its scopes (`git config --list --show-scope`) and the working tree's
	 * `.gitmodules`, then runs the command with these overrides, plus
	 * `GIT_OPTIONAL_LOCKS=0` (no index refresh written into the repository).
	 * Each is a `-c` pair placed in front of the command's argv, except a key
	 * whose name holds `=` (a filter driver or submodule named `a=b`): `-c`
	 * splits at the first `=`, so that key is written as a `GIT_CONFIG_COUNT`
	 * / `GIT_CONFIG_KEY_<n>` / `GIT_CONFIG_VALUE_<n>` entry instead, appended
	 * after the entries already in force (yours and `config`'s), so it wins
	 * and yours survive. Both routes reach the git processes git starts
	 * itself, a submodule's included:
	 *
	 * - always: `core.fsmonitor=false` (git runs the fsmonitor hook on every
	 *   index refresh, `git status` and the working-tree diffs included),
	 *   `core.hooksPath=/dev/null` (no hook runs, `.git/hooks` included),
	 *   `protocol.ext.allow=never` (the `ext::` transport runs its URL as a
	 *   command), `log.showSignature=false` (verification runs the gpg
	 *   program on every `git log`);
	 * - for each filter driver the repository's own config (`local` or
	 *   `worktree` scope, files it includes counted) defines: its `clean`,
	 *   `smudge` and `process` commands are put back to the value your own
	 *   (system, global or command-line) config gives, or emptied, and
	 *   `required` to yours or `false`. git runs the clean filter whenever it
	 *   hashes a working-tree file, which `git status` does for any file whose
	 *   stat data changed;
	 * - for `gpg.program` and `gpg.<format>.program`, set by the repository:
	 *   your value, or git's default (`gpg`, `gpgsm`, `ssh-keygen`), since
	 *   `%G?` in `Git.commitInfo` verifies a signed commit with it;
	 * - `diff.ignoreSubmodules=dirty` and `submodule.<name>.ignore=dirty` for
	 *   every submodule the config or `.gitmodules` names (`all` is kept), so
	 *   `git status` and the diffs never run git inside a submodule's
	 *   checkout, whose own configuration this read cannot see. A submodule
	 *   whose checkout moved is still reported; changes inside its working
	 *   tree are not.
	 *
	 * **What it covers.** The local read members: `status`, `workTreeState`,
	 * `unstagedChanges`, `stagedChanges`, `untrackedFiles`, `workingChanges`,
	 * `diffFile`, `changedFiles`, `nameStatus`, `show`, `lsTree`, `lsFiles`,
	 * `log`, `commitInfo`, `revParse`, `refExists`, `mergeBase`,
	 * `mergeBaseOption`, `aheadBehind`, `currentBranch`, `upstream`,
	 * `repoRoot`, `commonDir`, `treeIdentity`, `isShallow`, `submoduleStatus`,
	 * `submoduleState`, `configGet`, `configList`, `branchList`, `tagList`,
	 * `forEachRef`, `revList`, `stashList`, `worktreeList`, `checkIgnore`,
	 * `sparseCheckoutList`, `defaultBranch`, `remoteUrl`, `version`. Two
	 * vectors need no override for them: git starts a pager only when stdout
	 * is a terminal, and every spawn's stdout is a pipe; and the patch member
	 * `diffFile` already passes `--no-ext-diff --no-textconv`, while the other
	 * diff and log members print no patch, so `diff.external` and a diff
	 * driver's `textconv` or `command` never run.
	 *
	 * **What it does not cover.** It is not a sandbox: git still reads the
	 * repository, and a driver YOUR config defines (git-lfs, typically) still
	 * runs on files the repository's attributes assign to it. It does not make
	 * a mutating member safe (merge drivers, editors, the checkout-time smudge
	 * of a driver you define) or a network member safe: a repository-set
	 * `remote.<name>.uploadpack`, `core.sshCommand`, `core.gitProxy`,
	 * `credential.helper` or `url.<base>.insteadOf` still applies to `fetch`,
	 * `lsRemote`, `clone`, `push` and the rest; only `ext::` is closed for
	 * them. It reads the configuration just before the command, so a
	 * repository whose config changes between the two reads is not covered.
	 * It leaves `safe.directory` alone (git's own refusal of a repository
	 * another user owns still applies, as a `GitCommandError`) and keeps
	 * system config (`GIT_CONFIG_NOSYSTEM` is not set: system config is not
	 * the repository's).
	 *
	 * **Seeing it in a test.** The fixed overrides are `-c` pairs in every
	 * spawn's argv, so a test can show the mode is on for a member that never
	 * reaches a vector (`lsFiles`, `show`, `log`): `GitFixture.recordSpawns`
	 * from `@effected/git/testing` records each spawn's argv, and the config
	 * keys it is asked for with their effective values, the `=` keys'
	 * environment entries included.
	 *
	 * **Do not wrap `add`, `commit` or `checkout` in it in a repository whose
	 * clean or smudge filters you need** (git-lfs set up in the repository's
	 * own config, say). The mode empties every filter driver the repository
	 * defines, so `add` and `commit` would stage the raw working-tree content
	 * instead of the clean filter's output, and `checkout` would write blobs
	 * to the working tree unsmudged (an lfs pointer instead of the file). Run
	 * those members outside the mode, in a repository you trust.
	 *
	 * **Cost.** Each spawn is preceded by up to three local discovery reads:
	 * the configuration with its scopes, `rev-parse --show-toplevel`, and the
	 * work tree root's `.gitmodules`. They are re-read for every spawn on
	 * purpose, with no cache, so a configuration that changed since the last
	 * call is never trusted; a discovery read that fails fails the spawn it
	 * guards, closed. Measured on okfit's `sync --staged` over five files: 10
	 * git spawns became 40, and the median run went from 0.76 s to 0.86 s.
	 *
	 * Once on, a nested scope cannot switch it off.
	 */
	readonly untrusted?: boolean;
}

/** The ambient run options. Internal: read inside the spawn choke point. */
export const CurrentRunOptions = Context.Reference<GitRunOptions>("@effected/git/GitRunOptions", {
	defaultValue: () => ({}),
});

/** Merges `inner` over `outer`: `env` and `config` key by key, `timeout` inner wins, `unset` the union, `untrusted` sticky. */
export const mergeRunOptions = (outer: GitRunOptions, inner: GitRunOptions): GitRunOptions => {
	const env = outer.env === undefined && inner.env === undefined ? undefined : { ...outer.env, ...inner.env };
	const config =
		outer.config === undefined && inner.config === undefined ? undefined : { ...outer.config, ...inner.config };
	const timeout = inner.timeout ?? outer.timeout;
	const unset =
		outer.unset === undefined && inner.unset === undefined
			? undefined
			: [...new Set([...(outer.unset ?? []), ...(inner.unset ?? [])])];
	// Sticky: a nested `untrusted: false` cannot undo an outer `true`.
	const untrusted = outer.untrusted === true || inner.untrusted === true;
	return {
		...(env === undefined ? {} : { env }),
		...(config === undefined ? {} : { config }),
		...(timeout === undefined ? {} : { timeout }),
		...(unset === undefined ? {} : { unset }),
		...(untrusted ? { untrusted } : {}),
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
