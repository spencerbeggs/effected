import { ChildProcess } from "effect/process";
import * as Stream from "effect/Stream";
import { REDACTED, credentialSegments, maskSecrets, maskUserinfoAnywhere } from "./internal/redact.js";
import { redactRemoteText, remoteSecrets } from "./internal/redactRemote.js";

/** NUL, built at run time: a bundler may print a `\0` escape as a raw byte, which makes git read a bundle as binary. */
const NUL = String.fromCodePoint(0);

/**
 * A pure `git` invocation: the spawnable command plus the diagnostic argv the
 * error taxonomy is allowed to persist.
 *
 * @remarks
 * `command.args` holds the raw argv git actually receives; `redactedArgs` is
 * the same argv with every sensitive positional masked — a config value
 * replaced by `<redacted>` entirely, and a URL's embedded userinfo (an
 * `https://user:token@host/...` credential) replaced by `<redacted>@`. The
 * redaction mask lives here, on the pure constructor, because the
 * constructor is the one place that knows which positionals are sensitive;
 * the `Git` service's `classify` step persists ONLY `redactedArgs` into
 * `GitCommandError.args` and `GitCommandError.message`, so raw argv never
 * survives into an error value. For a constructor with no sensitive
 * positionals the two argvs are element-wise identical.
 *
 * @public
 */
export interface GitInvocation {
	/** The spawnable, cwd-less command carrying the raw argv. */
	readonly command: ChildProcess.StandardCommand;
	/** The argv with sensitive positionals masked — the only argv diagnostics may persist. */
	readonly redactedArgs: ReadonlyArray<string>;
	/**
	 * Masks, in any text, the exact secret strings the argv carries: each
	 * whole-value secret, and every part of a secret URL that `redactedArgs`
	 * masks — its credential segments, user, query and a masked scheme. The `Git`
	 * service applies it to git's stderr. A closure, so the raw secrets are not
	 * an enumerable field a log line or serializer could surface.
	 */
	readonly scrub: (text: string) => string;
}

/**
 * One argv segment: a plain string, or a sensitive positional tagged with the
 * mask to apply in `redactedArgs` — `"value"` replaces the whole segment,
 * `"url"` masks only an embedded `scheme://userinfo@` credential, `"key"` masks
 * the same credential inside a config key or section (`url.<base>.insteadOf`),
 * across the whole segment, so a userinfo holding a space is masked too.
 */
type GitArg = string | { readonly redact: "value" | "url" | "key"; readonly value: string };

// Tags a whole-value sensitive positional (a config value that may be a secret).
const secretValue = (value: string): GitArg => ({ redact: "value", value });

// Tags a config key or section that may embed a URL (`url.<base>.insteadOf`), so its userinfo is masked.
const configName = (value: string): GitArg => ({ redact: "key", value });

// Tags a URL positional whose embedded userinfo (if any) must be masked.
const secretUrl = (value: string): GitArg => ({ redact: "url", value });

/**
 * Builds a `git` {@link GitInvocation} with the argv this package classifies
 * against.
 *
 * @remarks
 * The returned command carries neither `cwd` NOR any environment pin — every
 * `GitCommand` constructor produces a pure, context-free value. The caller
 * (the `Git` service) applies both per invocation, via `ChildProcess.setCwd`
 * and `ChildProcess.setEnv`, each of which returns a new command and leaves
 * this one unchanged. The environment pins that make git's stderr
 * classifiable and keep it from blocking on a prompt live in `Git.ts`
 * alongside the classifier and the timeout they exist to serve; one of them
 * is conditional on the caller's own environment, which a pure constructor
 * must not read.
 *
 * `extendEnv: true` is the one spawn option set here, and it is deliberately
 * NOT one of those pins: it declares that a git invocation inherits the
 * parent environment at all (git needs `PATH`, `HOME`, `SSH_AUTH_SOCK` and
 * the rest to function), rather than forcing any particular value. It must
 * be set at construction because core exposes no run-time combinator for it
 * — only `setCwd` and `setEnv` — and its default is owned by whichever
 * platform backend implements `ChildProcessSpawner`, not by core, so a
 * command that needs the merge must request it explicitly rather than rely
 * on an implementation-specific default.
 *
 * A consumer running one of these values directly gets a plain inherited
 * environment and no pins. That is the honest shape: such a caller is
 * running a custom command, and `Git`'s classification guarantees do not
 * travel with the argv.
 */
const git = (args: ReadonlyArray<GitArg>, stdin?: string | Uint8Array): GitInvocation => {
	const raw = args.map((arg) => (typeof arg === "string" ? arg : arg.value));
	const redactedArgs = args.map((arg) =>
		typeof arg === "string"
			? arg
			: arg.redact === "value"
				? REDACTED
				: arg.redact === "key"
					? maskUserinfoAnywhere(arg.value)
					: redactRemoteText(arg.value),
	);
	const secrets = args.flatMap((arg) =>
		typeof arg === "string"
			? []
			: arg.redact === "value"
				? [arg.value]
				: arg.redact === "key"
					? credentialSegments(arg.value)
					: remoteSecrets(arg.value),
	);
	return {
		command: ChildProcess.make("git", raw, {
			extendEnv: true,
			// stdin is baked into the pure command value (check-ignore's --stdin
			// form, apply's patch): a single chunk, closed when done, UTF-8 for
			// text and passed through unchanged for bytes. Constructors without
			// stdin leave the option unset entirely.
			...(stdin !== undefined
				? { stdin: Stream.make(typeof stdin === "string" ? new TextEncoder().encode(stdin) : stdin) }
				: {}),
		}),
		redactedArgs,
		scrub: (text) => maskSecrets(text, secrets),
	};
};

/**
 * The `git log` record format: a `\x1e` record opener followed by the five
 * NUL-joined header fields the log listing decodes.
 *
 * `--name-only` output carries no other unambiguous record boundary — a
 * commit's path lines and the next commit's header are both just bytes — so
 * the separator is emitted by the format itself rather than inferred.
 */
const LOG_FORMAT = "--format=%x1e%H%x00%aI%x00%cI%x00%an%x00%ae";

/**
 * Which configuration file a read is scoped to.
 *
 * @remarks
 * Omitted, git reads the MERGED configuration — repository-local plus global
 * plus system — which is what a consumer wants for "what is the effective
 * value" and precisely wrong for "what does THIS checkout declare". A globally
 * set key otherwise shadows a decision that is really about one repository, and
 * an enumerate-then-remove flow reads at a different scope than
 * `configRemoveSection` writes at.
 *
 * @public
 */
export type GitConfigScope = "local" | "global" | "system" | "worktree";

/** The scope flag, or nothing for the merged read. */
const scopeArgs = (scope: GitConfigScope | undefined): ReadonlyArray<string> =>
	scope === undefined ? [] : [`--${scope}`];

/**
 * The untracked-files mode of `git status` — git's `--untracked-files` flag.
 *
 * @remarks
 * - `"all"` lists every untracked file individually, honouring `.gitignore`.
 *   The one `??` path that still ends in `/` under it is an untracked nested
 *   repository (`vendor/inner/`), which git never descends into.
 * - `"normal"` is git's own default: a directory holding only untracked files
 *   collapses to ONE `?? dir/` entry, so a `??` path ending in `/` is a
 *   directory, never a file.
 * - `"no"` reports no untracked files at all.
 *
 * Commit builders want `"all"`: a collapsed `dir/` entry read as a file fails
 * the read that follows it.
 *
 * @public
 */
export type GitUntrackedFilesMode = "normal" | "all" | "no";

/**
 * How far `git status` and the working-tree diff look into a submodule, as
 * git's `--ignore-submodules=<when>`: `"none"` reports a submodule whose
 * checkout moved or whose working tree holds changes or untracked files,
 * `"untracked"` leaves its untracked files out, `"dirty"` reports only a
 * moved checkout (a commit other than the one recorded), and `"all"` reports
 * nothing about submodules at all.
 *
 * @remarks
 * `"none"` and `"untracked"` run git inside every populated submodule (and
 * every nested repository the index records as a gitlink) to read its working
 * tree, under that repository's own configuration: its `core.fsmonitor`, its
 * clean filters and its `post-index-change` hook run (probed, git 2.56).
 * `"dirty"` and `"all"` start no process there. Leaving the option out passes
 * no flag, so `diff.ignoreSubmodules` and `submodule.<name>.ignore` decide,
 * and git's own default is `"none"`.
 *
 * @public
 */
export type GitIgnoreSubmodules = "none" | "untracked" | "dirty" | "all";

/** The `--ignore-submodules` flag for a choice; none when the choice is left to git's config. */
const ignoreSubmodulesArgs = (ignore: GitIgnoreSubmodules | undefined): ReadonlyArray<string> =>
	ignore === undefined ? [] : [`--ignore-submodules=${ignore}`];

/**
 * The rename-detection flag of a change read: `false` is `--no-renames`, `true` is `--find-renames`, and left out
 * passes neither, so `diff.renames` decides.
 */
const renamesArgs = (renames: boolean | undefined): ReadonlyArray<string> =>
	renames === undefined ? [] : [renames ? "--find-renames" : "--no-renames"];

/**
 * Whether a `fetch` or `pull` recurses into submodules: `true` is
 * `--recurse-submodules=yes` (every populated submodule), `"on-demand"` is
 * `--recurse-submodules=on-demand` (only a submodule whose recorded commit the
 * fetched history changes) and `false` is `--no-recurse-submodules`.
 *
 * @remarks
 * Leaving it out passes no flag, so git's own default applies
 * (`fetch.recurseSubmodules`, then `submodule.recurse`, then `on-demand`),
 * except under untrusted-repository mode, where a fetch or pull with no
 * recursion flag gets `--no-recurse-submodules`: a recursing fetch runs git
 * inside each submodule under that submodule's own configuration, which the
 * mode does not read. See `GitRunOptions.untrusted`.
 *
 * @public
 */
export type GitRecurseSubmodules = false | "on-demand" | true;

/** The `fetch`/`pull` flag for a recursion choice; none when the choice is left to git. */
const recurseSubmodulesArgs = (recurse: GitRecurseSubmodules | undefined): ReadonlyArray<string> =>
	recurse === undefined
		? []
		: recurse === false
			? ["--no-recurse-submodules"]
			: [`--recurse-submodules=${recurse === true ? "yes" : "on-demand"}`];

// Renders a stash index into git's reflog-style stash ref. The interpolation is
// injection-safe by construction: the service refuses a non-integer index
// before any spawn, and an integer cannot begin with `-`... a negative integer
// can, which is exactly why the service guard requires a NON-NEGATIVE integer.
const stashRef = (index: number): string => `stash@{${index}}`;

/**
 * Pure constructors for the `git` {@link GitInvocation} values this package
 * spawns.
 *
 * @remarks
 * Every constructor returns a cwd-less, argv-only {@link GitInvocation} — no
 * spawning, no working directory baked in. `Git` applies the working
 * directory per call with `ChildProcess.setCwd` on `invocation.command` and
 * owns the actual spawn, timeout, and error classification.
 *
 * **Redaction policy.** A constructor whose argv carries a sensitive
 * positional — a config value (`configSet`, `configAdd`), or an argument that
 * may be a URL embedding userinfo (the remote of `fetch`, `fetchRefspecs`,
 * `fetchUnshallow`, `fetchDeepen`, `lfsFetch`, `lsRemote`, `lsRemoteSymref`,
 * `remotePushUrls`, `push` and `pull`, the url of `clone`, `submoduleAdd`,
 * `submoduleSetUrl`, `remoteAdd` and `remoteSetUrl`, and every argument of
 * `raw` past the subcommand) —
 * masks it in {@link GitInvocation.redactedArgs}: a config value becomes
 * `<redacted>` wholesale, a URL keeps everything but its `userinfo@`
 * component. The `Git` service persists only the redacted argv in error
 * values, and its span annotations carry stable identifiers only (`cwd`,
 * paths, remote/ref names) and config keys and sections only after credential
 * masking, since a `url.<base>.insteadOf` key embeds a URL — never config
 * values, never URLs. A config key or section is masked the same way in
 * `redactedArgs` and in git's echoed stderr.
 *
 * @public
 */
export class GitCommand {
	private constructor() {}

	/**
	 * `git show <ref>:<path>` — the contents of `path` as it existed at `ref`,
	 * without checking anything out.
	 */
	static readonly show = (ref: string, path: string): GitInvocation => git(["show", `${ref}:${path}`]);

	/**
	 * `git diff` with the output-shaping flags pinned, `<ref> -- <path>` — the
	 * patch text for one file, the working tree against `ref`.
	 *
	 * @remarks
	 * Explicit flags override the config keys that change the bytes: color,
	 * external diff, textconv, the `a/` `b/` prefixes (`diff.noprefix`,
	 * `diff.mnemonicPrefix`), `diff.relative`, `diff.context` and
	 * `diff.algorithm`. A path that matches nothing exits 0 with empty output,
	 * like an unchanged one.
	 */
	static readonly diffFile = (ref: string, path: string): GitInvocation =>
		git([
			"diff",
			"--no-color",
			"--no-ext-diff",
			"--no-textconv",
			"--src-prefix=a/",
			"--dst-prefix=b/",
			"--no-relative",
			"-U3",
			"--inter-hunk-context=0",
			"--indent-heuristic",
			"--submodule=short",
			"--diff-algorithm=myers",
			ref,
			"--",
			path,
		]);

	/**
	 * `git ls-tree -r -z <ref> [-- <pathspec>...]` — every path in the tree at
	 * `ref`, recursively, NUL-terminated, optionally scoped to `pathspec`.
	 *
	 * @remarks
	 * `-z` is load-bearing: git paths may themselves contain newlines, so the
	 * caller must split on `"\0"`, never on `"\n"`. When `pathspec` is provided,
	 * a literal `--` separator is inserted before the pathspec entries to prevent
	 * git from interpreting pathspec values as options.
	 */
	static readonly lsTree = (ref: string, pathspec: ReadonlyArray<string> = []): GitInvocation =>
		git(["ls-tree", "-r", "-z", ref, ...(pathspec.length > 0 ? ["--", ...pathspec] : [])]);

	/**
	 * `git cat-file -e <ref>` — checks whether `ref` resolves to an existing
	 * object, without printing it. A non-zero exit means the ref does not exist.
	 */
	static readonly refExists = (ref: string): GitInvocation => git(["cat-file", "-e", ref]);

	/**
	 * `git merge-base <a> <b>` — the best common ancestor commit of `a` and `b`.
	 *
	 * @remarks
	 * Two refs with NO common ancestor (disjoint histories) exit 1 with
	 * silent stderr. One builder backs both service members: `Git.mergeBase`
	 * surfaces that shape as a loud `GitCommandError` (absence is
	 * exceptional), while `Git.mergeBaseOption` degrades it to `Option.none`
	 * (a probe answer). The argv is identical either way.
	 */
	// One builder backs BOTH Git.mergeBase (loud on no ancestor) and
	// Git.mergeBaseOption (silent exit 1 → Option.none) — the argv is identical;
	// only the service's classify kind differs.
	static readonly mergeBase = (a: string, b: string): GitInvocation => git(["merge-base", a, b]);

	/**
	 * `git merge-base --is-ancestor <a> <b>` — no output: exit 0 when commit
	 * `a` is reachable from `b`, 1 when it is not, any other code for an error.
	 *
	 * @example
	 * ```ts
	 * import { GitCommand } from "@effected/git";
	 *
	 * console.log(GitCommand.isAncestor("main", "origin/main").redactedArgs.join(" "));
	 * // => merge-base --is-ancestor main origin/main
	 * ```
	 */
	static readonly isAncestor = (a: string, b: string): GitInvocation => git(["merge-base", "--is-ancestor", a, b]);

	/**
	 * `git diff --name-only -z [--relative] <base>...<head>` — the paths that
	 * differ between the merge base of `base` and `head`, and `head` itself,
	 * NUL-terminated.
	 *
	 * @remarks
	 * `-z` is load-bearing here too, for the same reason as {@link GitCommand.lsTree}: split
	 * the output on `"\0"`, never on `"\n"`.
	 *
	 * The relative flag is **explicit in both branches** — `--relative` when
	 * `relative` is true, `--no-relative` when false — never omitted. git honors a
	 * configured `diff.relative=true` when no flag is passed, so an omitted flag
	 * would silently yield cwd-relative paths on such a machine even for
	 * `relative: false`, misaligning with {@link GitCommand.untrackedFiles}'s
	 * repo-root base and breaking `Git.workingChanges`' dedup in a nested workspace.
	 * `--relative` scopes the report to `cwd` (a workspace nested inside a larger
	 * repository); `--no-relative` overrides any `diff.relative` config and reports
	 * paths from the repository top-level.
	 *
	 * `renames` sets rename detection: `false` adds `--no-renames`, so a rename
	 * lists BOTH paths (a `--name-only` rename otherwise names only its new
	 * path); `true` adds `--find-renames`; left out, neither is passed and
	 * `diff.renames` decides.
	 */
	static readonly changedFiles = (base: string, head: string, relative = false, renames?: boolean): GitInvocation =>
		git([
			"diff",
			"--name-only",
			"-z",
			relative ? "--relative" : "--no-relative",
			...renamesArgs(renames),
			`${base}...${head}`,
		]);

	/**
	 * `git diff --name-only -z (--relative | --no-relative)` — the paths with
	 * unstaged working-tree changes (the working tree against the index),
	 * NUL-terminated.
	 *
	 * @remarks
	 * `relative` behaves as it does for {@link GitCommand.changedFiles}, including the
	 * explicit-flag-in-both-branches rule: `--no-relative` is passed for
	 * `relative: false` so a configured `diff.relative=true` cannot silently make the
	 * output cwd-relative. `ignoreSubmodules` adds `--ignore-submodules=<when>`
	 * ({@link GitIgnoreSubmodules}); left out, no flag is passed. `renames`
	 * behaves as it does for {@link GitCommand.changedFiles}.
	 */
	static readonly unstagedChanges = (
		relative = false,
		ignoreSubmodules?: GitIgnoreSubmodules,
		renames?: boolean,
	): GitInvocation =>
		git([
			"diff",
			"--name-only",
			"-z",
			relative ? "--relative" : "--no-relative",
			...ignoreSubmodulesArgs(ignoreSubmodules),
			...renamesArgs(renames),
		]);

	/**
	 * `git diff --name-only -z (--relative | --no-relative) --cached` — the paths
	 * staged for the next commit (the index against `HEAD`), NUL-terminated.
	 *
	 * @remarks
	 * `relative` behaves as it does for {@link GitCommand.changedFiles}, including the
	 * explicit `--no-relative` on the `relative: false` branch, and so does
	 * `renames`.
	 */
	static readonly stagedChanges = (relative = false, renames?: boolean): GitInvocation =>
		git(["diff", "--name-only", "-z", relative ? "--relative" : "--no-relative", ...renamesArgs(renames), "--cached"]);

	/**
	 * `git ls-files --others --exclude-standard -z [--full-name]` — the untracked
	 * paths git is not ignoring, NUL-terminated.
	 *
	 * @remarks
	 * `ls-files` reports paths relative to `cwd` by default, matching the
	 * `--relative` diffs. When `relative` is `false`, `--full-name` makes it emit
	 * repo-root-relative paths instead, so the untracked half shares a base with the
	 * un-`--relative` diffs — otherwise `Git.workingChanges`'s union would dedup two
	 * spellings of one file from a nested `cwd`.
	 */
	static readonly untrackedFiles = (relative = false): GitInvocation =>
		git(["ls-files", "--others", "--exclude-standard", "-z", ...(relative ? [] : ["--full-name"])]);

	/**
	 * `git ls-files --others --ignored --exclude-standard -z [--directory] [--full-name]`
	 * — the untracked paths git IS ignoring (`.gitignore`, `info/exclude`,
	 * `core.excludesFile`), NUL-terminated.
	 *
	 * @remarks
	 * The ignored twin of {@link GitCommand.untrackedFiles}, with the same
	 * `relative` rule. Without `directory` every ignored file is listed, a
	 * whole ignored tree (`node_modules/`) file by file; `directory` lists a
	 * directory that is ignored as a whole once, as `<dir>/`.
	 */
	static readonly ignoredFiles = (relative = false, directory = false): GitInvocation =>
		git([
			"ls-files",
			"--others",
			"--ignored",
			"--exclude-standard",
			"-z",
			...(directory ? ["--directory"] : []),
			...(relative ? [] : ["--full-name"]),
		]);

	/**
	 * `git rev-parse --verify <ref>` — resolves `ref` to its full object id, or
	 * fails if `ref` does not resolve.
	 */
	static readonly revParse = (ref: string): GitInvocation => git(["rev-parse", "--verify", ref]);

	/**
	 * Mutating: `git checkout [--force] [--detach] [-B <branch>] <ref>` — moves
	 * the working tree (and, for a branch ref, `HEAD`) to `ref`. When `detach`
	 * is true, checks out the ref in detached-HEAD state.
	 *
	 * @remarks
	 * `options.force` discards local changes. `options.branch` creates or
	 * resets that branch at `ref`, which becomes the start point; git rejects
	 * it alongside `detach`, so the {@link Git} service refuses the pair.
	 */
	static readonly checkout = (
		ref: string,
		detach = false,
		options: { readonly force?: boolean; readonly branch?: string } = {},
	): GitInvocation =>
		git([
			"checkout",
			...(options.force ? ["--force"] : []),
			...(detach ? ["--detach"] : []),
			...(options.branch !== undefined ? ["-B", options.branch] : []),
			ref,
		]);

	/**
	 * Mutating:
	 * `git [-c protocol.version=2] fetch [--no-tags] [--prune] [--no-recurse-submodules] [--filter=<f>] [--depth=<n> | --unshallow] <remote> <refspec>...`
	 * — fetches several refspecs in one invocation, in the argv order
	 * `actions/checkout` uses.
	 *
	 * @remarks
	 * Refspecs pass through verbatim. `unshallow` and `depth` are exclusive
	 * modes; when both are given `unshallow` wins. `remote` may be a URL; an
	 * embedded `userinfo@` credential is masked in
	 * {@link GitInvocation.redactedArgs}.
	 */
	static readonly fetchRefspecs = (
		remote: string,
		refspecs: ReadonlyArray<string>,
		options: {
			readonly depth?: number;
			readonly unshallow?: boolean;
			readonly filter?: string;
			readonly noTags?: boolean;
			readonly prune?: boolean;
			readonly noRecurseSubmodules?: boolean;
			readonly protocolVersion?: 2;
		} = {},
	): GitInvocation =>
		git([
			...(options.protocolVersion === 2 ? ["-c", "protocol.version=2"] : []),
			"fetch",
			...(options.noTags ? ["--no-tags"] : []),
			...(options.prune ? ["--prune"] : []),
			...(options.noRecurseSubmodules ? ["--no-recurse-submodules"] : []),
			...(options.filter !== undefined ? [`--filter=${options.filter}`] : []),
			...(options.unshallow ? ["--unshallow"] : options.depth !== undefined ? [`--depth=${options.depth}`] : []),
			secretUrl(remote),
			...refspecs,
		]);

	/**
	 * Mutating: `git fetch [--depth <n>] [--unshallow] [--[no-]recurse-submodules[=<mode>]] <remote> [tag] <ref>` —
	 * fetches the given ref from a remote, optionally with a depth limit, the
	 * `--unshallow` mode, a submodule recursion choice
	 * ({@link GitRecurseSubmodules}) and the `tag` keyword.
	 *
	 * @remarks
	 * `ref` may also be a full refspec (`src:dst`, optionally `+`-prefixed) —
	 * it is passed through VERBATIM, never transformed. That matters under a
	 * single-branch clone (`actions/checkout`'s default): a bare-ref fetch
	 * there updates `FETCH_HEAD` only and never creates the remote-tracking
	 * ref, so `+refs/heads/<b>:refs/remotes/origin/<b>` is the only spelling
	 * that materializes `origin/<b>`.
	 *
	 * `unshallow` is a distinct MODE like {@link GitCommand.fetchUnshallow}'s:
	 * git rejects it in a non-shallow repository and rejects it alongside
	 * `--depth`. `remote` may be a URL as well as a remote name; an embedded
	 * `userinfo@` credential is masked in {@link GitInvocation.redactedArgs}.
	 */
	static readonly fetch = (
		remote: string,
		ref: string,
		depth?: number,
		tag = false,
		unshallow = false,
		recurseSubmodules?: GitRecurseSubmodules,
	): GitInvocation =>
		git([
			"fetch",
			...(depth !== undefined ? ["--depth", String(depth)] : []),
			...(unshallow ? ["--unshallow"] : []),
			...recurseSubmodulesArgs(recurseSubmodules),
			secretUrl(remote),
			...(tag ? ["tag"] : []),
			ref,
		]);

	/**
	 * Mutating: `git fetch --unshallow <remote>` — converts a shallow clone
	 * into a complete one by fetching the missing history.
	 *
	 * @remarks
	 * `--unshallow` is a distinct MODE, not a depth value: git rejects it
	 * outright in a repository that is not shallow, with
	 * `--unshallow on a complete repository does not make sense`, so it
	 * cannot be expressed as `fetch`'s `depth` option. The caller decides
	 * whether to run it — probe with `Git.isShallow` first.
	 *
	 * `remote` may be a URL as well as a remote name; an embedded `userinfo@`
	 * credential is masked in {@link GitInvocation.redactedArgs}.
	 */
	static readonly fetchUnshallow = (remote = "origin"): GitInvocation =>
		git(["fetch", "--unshallow", secretUrl(remote)]);

	/**
	 * Mutating: `git clone [--depth <n>] [--branch <b>] [--no-checkout] [--sparse] [--filter=<spec>] -- <url> <directory>`
	 * — creates `directory` as a clone of `url`.
	 *
	 * @remarks
	 * The literal `--` makes `url` and `directory` positional by construction, so
	 * neither can be read as a flag. An embedded `userinfo@` credential in `url`
	 * is masked in {@link GitInvocation.redactedArgs}. `filter` is fused into one
	 * `--filter=<spec>` token for the same reason.
	 *
	 * @example
	 * ```ts
	 * import { GitCommand } from "@effected/git";
	 *
	 * const invocation = GitCommand.clone("https://example.com/o/n.git", "vendor/n", { depth: 1, sparse: true });
	 * console.log(invocation.redactedArgs.join(" "));
	 * // => clone --depth 1 --sparse -- https://example.com/o/n.git vendor/n
	 * ```
	 */
	static readonly clone = (
		url: string,
		directory: string,
		options: {
			readonly depth?: number;
			readonly branch?: string;
			readonly noCheckout?: boolean;
			readonly sparse?: boolean;
			readonly filter?: string;
		} = {},
	): GitInvocation =>
		git([
			"clone",
			...(options.depth !== undefined ? ["--depth", String(options.depth)] : []),
			...(options.branch !== undefined ? ["--branch", options.branch] : []),
			...(options.noCheckout ? ["--no-checkout"] : []),
			...(options.sparse ? ["--sparse"] : []),
			...(options.filter !== undefined ? [`--filter=${options.filter}`] : []),
			"--",
			secretUrl(url),
			directory,
		]);

	/**
	 * `git rev-list --left-right --count <left>...<right> --` — two tab-separated
	 * counts: the commits reachable from `left` but not `right`, then the reverse.
	 *
	 * @remarks
	 * The trailing `--` ends the revision list, so a file named like the range
	 * cannot turn it into a pathspec; an unknown ref then fails as git's
	 * `bad revision`.
	 *
	 * @example
	 * ```ts
	 * import { GitCommand } from "@effected/git";
	 *
	 * console.log(GitCommand.aheadBehind("HEAD", "origin/main").redactedArgs.join(" "));
	 * // => rev-list --left-right --count HEAD...origin/main --
	 * ```
	 */
	static readonly aheadBehind = (left: string, right: string): GitInvocation =>
		git(["rev-list", "--left-right", "--count", `${left}...${right}`, "--"]);

	/**
	 * `git status --porcelain=v2 --branch -z --untracked-files=normal --ahead-behind --no-renames`
	 * — the branch headers and one record per changed path, NUL-terminated.
	 *
	 * @remarks
	 * Every output-shaping flag is explicit, so no config key changes the
	 * bytes: `--ahead-behind` against `status.aheadBehind`, `--no-renames`
	 * against `status.renames` (a rename record carries a second path field,
	 * so dropping renames also keeps every record one field long),
	 * `--untracked-files=normal` against `status.showUntrackedFiles`. `-z`
	 * keeps a path holding a newline from reading as a header line. It is a
	 * separate constructor from {@link GitCommand.status}, whose porcelain v1
	 * argv it does not change. `ignoreSubmodules` appends
	 * `--ignore-submodules=<when>` ({@link GitIgnoreSubmodules}); left out, no
	 * flag is passed and git's config decides.
	 *
	 * @example
	 * ```ts
	 * import { GitCommand } from "@effected/git";
	 *
	 * console.log(GitCommand.workTreeState().redactedArgs.join(" "));
	 * // => status --porcelain=v2 --branch -z --untracked-files=normal --ahead-behind --no-renames
	 * ```
	 */
	static readonly workTreeState = (ignoreSubmodules?: GitIgnoreSubmodules): GitInvocation =>
		git([
			"status",
			"--porcelain=v2",
			"--branch",
			"-z",
			"--untracked-files=normal",
			"--ahead-behind",
			"--no-renames",
			...ignoreSubmodulesArgs(ignoreSubmodules),
		]);

	/**
	 * Mutating: `git merge --ff-only --no-edit <ref> --` — fast-forwards the
	 * current branch to `ref`, or refuses. No fetch: `ref` must already be
	 * in the repository.
	 *
	 * @remarks
	 * The trailing `--` ends the revision list, so a `ref` that names a file
	 * too is still read as a revision. `--ff-only` on the command line wins
	 * over `merge.ff`, and `--no-edit` keeps a misconfigured `merge.ff=false`
	 * from ever opening an editor.
	 *
	 * @example
	 * ```ts
	 * import { GitCommand } from "@effected/git";
	 *
	 * console.log(GitCommand.mergeFastForward("origin/main").redactedArgs.join(" "));
	 * // => merge --ff-only --no-edit origin/main --
	 * ```
	 */
	static readonly mergeFastForward = (ref: string): GitInvocation =>
		git(["merge", "--ff-only", "--no-edit", ref, "--"]);

	/**
	 * `git config --list --includes --show-scope -z` — every entry of the merged
	 * configuration with the scope it came from (`system`, `global`,
	 * `local`, `worktree`, `command`), as `<scope>\0<key>\n<value>\0` records.
	 * Included files report the scope of the file that included them.
	 *
	 * @remarks
	 * `--includes` is git's default for a merged read and is spelled anyway, so
	 * the answer never depends on it: a scope flag (`--global`) turns includes
	 * off, which is why a scoped read misses a key kept in an `[include]` or
	 * `[includeIf]` file. `command` is a `-c` pair or a `GIT_CONFIG_COUNT`
	 * entry. No origin (the file each entry came from) is printed.
	 *
	 * The read `Git.configListWithScope` answers, and the one `Git`'s
	 * untrusted-repository mode takes before each spawn, to tell what the
	 * repository's own configuration set from what the caller's did. Every value
	 * is printed, so its output must never be logged.
	 */
	static readonly configListWithScope = (): GitInvocation =>
		git(["config", "--list", "--includes", "--show-scope", "-z"]);

	/**
	 * `git config --file <file> --null --get-regexp ^submodule\.` — the
	 * `submodule.*` entries of one file (a working-tree `.gitmodules`), as
	 * `<key>\n<value>\0` records. A missing file, like a file with no match,
	 * is a silent exit 1.
	 */
	static readonly submoduleEntriesIn = (file: string): GitInvocation =>
		git(["config", "--file", file, "--null", "--get-regexp", "^submodule\\."]);

	/**
	 * `git config --blob <blob> --null --get-regexp ^submodule\.` — the
	 * `submodule.*` entries of one blob (a `.gitmodules` in the index or a
	 * commit), as `<key>\n<value>\0` records. A blob with no match is a silent
	 * exit 1.
	 *
	 * @example
	 * ```ts
	 * import { GitCommand } from "@effected/git";
	 *
	 * console.log(GitCommand.submoduleEntriesInBlob(":.gitmodules").redactedArgs.join(" "));
	 * // => config --blob :.gitmodules --null --get-regexp ^submodule\.
	 * ```
	 */
	static readonly submoduleEntriesInBlob = (blob: string): GitInvocation =>
		git(["config", "--blob", blob, "--null", "--get-regexp", "^submodule\\."]);

	/**
	 * `git cat-file --batch-check` fed `:.gitmodules` then `HEAD:.gitmodules`
	 * on stdin — one line for each, `<oid> <type> <size>` or
	 * `<name> missing`: where git reads submodule settings when the work tree
	 * has no `.gitmodules` file (submodule-config.c `config_from_gitmodules`
	 * takes the index entry, else the one in `HEAD`).
	 *
	 * @example
	 * ```ts
	 * import { GitCommand } from "@effected/git";
	 *
	 * console.log(GitCommand.gitmodulesObjects().redactedArgs.join(" "));
	 * // => cat-file --batch-check
	 * ```
	 */
	static readonly gitmodulesObjects = (): GitInvocation =>
		git(["cat-file", "--batch-check"], ":.gitmodules\nHEAD:.gitmodules\n");

	/**
	 * `git config --file <file> --no-includes --list -z` — every entry of one
	 * config file as `<key>\n<value>\0` records, its include directives listed
	 * but not followed.
	 *
	 * @remarks
	 * git only parses the file: no condition is evaluated and no include is
	 * read. Untrusted mode's `repositoryConfig: "pin"` reads each file the
	 * repository's config includes through it, whatever the include's
	 * condition. Every value is printed, so its output must never be logged.
	 *
	 * @example
	 * ```ts
	 * import { GitCommand } from "@effected/git";
	 *
	 * console.log(GitCommand.configEntriesIn("/work/.git/extra.cfg").redactedArgs.join(" "));
	 * // => config --file /work/.git/extra.cfg --no-includes --list -z
	 * ```
	 */
	static readonly configEntriesIn = (file: string): GitInvocation =>
		git(["config", "--file", file, "--no-includes", "--list", "-z"]);

	/**
	 * `git config --file <file> --no-includes --type=path -z --get-regexp ^include(if\..+)?\.path$`
	 * — the include directives of one config file, each path expanded as git
	 * expands a path value (`~/`, `~<user>/`, `%(prefix)/`), as
	 * `<key>\n<value>\0` records. A file with no include directive is a silent
	 * exit 1; a `~<user>/` git cannot expand fails.
	 *
	 * @remarks
	 * The expansion is git's own, against the environment the spawn's git sees.
	 * A relative path is printed as written: git resolves it against the
	 * directory of the file that holds it.
	 *
	 * @example
	 * ```ts
	 * import { GitCommand } from "@effected/git";
	 *
	 * console.log(GitCommand.includePathsIn("/work/.git/config").redactedArgs.slice(-2).join(" "));
	 * // => --get-regexp ^include(if\..+)?\.path$
	 * ```
	 */
	static readonly includePathsIn = (file: string): GitInvocation =>
		git(["config", "--file", file, "--no-includes", "--type=path", "-z", "--get-regexp", "^include(if\\..+)?\\.path$"]);

	/**
	 * `git rev-parse --is-shallow-repository` — prints `true` when the
	 * repository is a shallow clone, `false` otherwise.
	 *
	 * @remarks
	 * A dedicated probe constructor, deliberately separate from
	 * {@link GitCommand.revParse}: `revParse` takes a REF and resolves it,
	 * while this takes nothing and answers a repository-shape question.
	 * Folding the flag into `revParse` would make that constructor
	 * sometimes-takes-a-ref, sometimes-takes-a-flag.
	 */
	static readonly isShallow = (): GitInvocation => git(["rev-parse", "--is-shallow-repository"]);

	/**
	 * Mutating: `git fetch --deepen=<by> <remote>` — extends a shallow clone's
	 * history by `by` more commits behind its current boundary.
	 *
	 * @remarks
	 * `--deepen` counts from the existing shallow boundary, not from the tip:
	 * `--depth` would cut the history back to `by` commits, which is the opposite
	 * of what a caller walking backwards past the boundary needs.
	 *
	 * `remote` may be a URL as well as a remote name; an embedded `userinfo@`
	 * credential is masked in {@link GitInvocation.redactedArgs}.
	 */
	static readonly fetchDeepen = (by: number, remote = "origin"): GitInvocation =>
		git(["fetch", `--deepen=${by}`, secretUrl(remote)]);

	/**
	 * `git log --diff-filter=AC --follow --max-count=1 --format=%H%x00%P -- <path>`
	 * — the newest commit that added (or copied in) `path`, followed back across
	 * renames, printed as `<sha>\0<parent shas>`.
	 *
	 * @remarks
	 * The same argv as `@changesets/git`'s `getCommitsThatAddFiles`, except for
	 * the literal `--` before the path. Without it, git treats a path absent from
	 * the working tree as an ambiguous revision and fails, and a path beginning
	 * with `-` is parsed as an option. `--follow` takes exactly one path, so this
	 * runs once per path.
	 *
	 * The parent list is what tells a real add apart from a shallow clone's
	 * boundary commit. Git reports the boundary commit as adding every file it
	 * contains, and it prints no parents for it, because the clone has none.
	 */
	static readonly addingCommit = (path: string): GitInvocation =>
		git(["log", "--diff-filter=AC", "--follow", "--max-count=1", "--format=%H%x00%P", "--", path]);

	/**
	 * Mutating: `git reset --soft|--mixed|--hard [<ref>]` — moves `HEAD` (and,
	 * per mode, the index and working tree) to `ref`.
	 *
	 * @remarks
	 * The mode flag is always explicit — `--mixed` is emitted for the default
	 * rather than omitted — so the argv states what runs. `ref` may be any
	 * commit-ish, including a gitlink sha.
	 */
	static readonly reset = (mode: "soft" | "mixed" | "hard" = "mixed", ref?: string): GitInvocation =>
		git(["reset", `--${mode}`, ...(ref !== undefined ? [ref] : [])]);

	/**
	 * Mutating: `git clean --force [-d] [-x] [-- <paths>...]` — deletes
	 * untracked files from the working tree.
	 *
	 * @remarks
	 * `--force` is unconditional: this constructor exists so a consumer can
	 * restore a tree to a known state (e.g. before retrying a non-idempotent
	 * operation), and without `--force` git refuses to clean at all under the
	 * default `clean.requireForce` config — a clean that silently did nothing
	 * would hand the retry the same dirty tree. `-d` removes untracked
	 * directories too; `-x` removes ignored files as well. The literal `--`
	 * separator makes the optional pathspec injection-safe by construction.
	 * `nested` repeats `--force`, which is what lets git remove untracked
	 * nested repositories (`-ffdx`).
	 */
	static readonly clean = (
		directories = false,
		ignored = false,
		paths: ReadonlyArray<string> = [],
		nested = false,
	): GitInvocation =>
		git([
			"clean",
			"--force",
			...(nested ? ["--force"] : []),
			...(directories ? ["-d"] : []),
			...(ignored ? ["-x"] : []),
			...(paths.length > 0 ? ["--", ...paths] : []),
		]);

	/**
	 * Mutating: `git restore [--source <ref>] [--staged] [--worktree] -- <paths...>`
	 * — restores the given paths from the index (or from `source`), the
	 * `checkout -- <paths>`-shaped operation.
	 *
	 * @remarks
	 * This is a separate constructor precisely because {@link GitCommand.checkout}'s
	 * service guard refuses `--` and option-like refs by design — `restore` is
	 * git's own verb for pathspec restoration, and its paths always sit behind
	 * a literal `--`, so they are injection-safe by construction. With neither
	 * `staged` nor `worktree` set, git defaults to restoring the working tree.
	 */
	static readonly restore = (
		paths: ReadonlyArray<string>,
		source?: string,
		staged = false,
		worktree = false,
	): GitInvocation =>
		git([
			"restore",
			...(source !== undefined ? ["--source", source] : []),
			...(staged ? ["--staged"] : []),
			...(worktree ? ["--worktree"] : []),
			"--",
			...paths,
		]);

	/**
	 * Mutating: `git branch [-f] <name> [<start-point>]`, or
	 * `git checkout (-b | -B) <name> [<start-point>]` when `checkout` is true —
	 * creates a branch, optionally from an explicit start point, optionally
	 * switching to it, optionally force-resetting an existing branch.
	 *
	 * @remarks
	 * Branch creation is a branch-member concern, NOT a widening of
	 * {@link GitCommand.checkout}: `checkout`'s contract stays "move to an
	 * existing ref" and its option-like-ref refusal stays intact. The `-b` /
	 * `-B` here is this constructor's own literal, never caller data.
	 *
	 * `force` with `checkout` exists because the delete-then-create longhand
	 * (`branch -D` swallowed, then `checkout -b`) papers over a real edge:
	 * `git branch -D` refuses to delete the currently checked-out branch,
	 * while `checkout -B` resets it fine — one invocation handles both
	 * states.
	 */
	static readonly branchCreate = (name: string, startPoint?: string, checkout = false, force = false): GitInvocation =>
		checkout
			? git(["checkout", force ? "-B" : "-b", name, ...(startPoint !== undefined ? [startPoint] : [])])
			: git(["branch", ...(force ? ["-f"] : []), name, ...(startPoint !== undefined ? [startPoint] : [])]);

	/**
	 * Mutating: `git branch -d <name>` (or `-D` when `force` is true) —
	 * deletes a local branch.
	 *
	 * @remarks
	 * The default `-d` refuses to delete a branch not fully merged — a typed
	 * failure, which is usually the honest answer. `force: true` emits `-D`
	 * and deletes regardless. `remote` adds `-r` to delete a remote-tracking
	 * branch (`origin/feat/x`) instead.
	 */
	static readonly branchDelete = (name: string, force = false, remote = false): GitInvocation =>
		git(["branch", force ? "-D" : "-d", ...(remote ? ["-r"] : []), name]);

	/**
	 * Mutating:
	 * `git submodule update [--init] [--checkout] [--remote] [--no-fetch] [--recursive] [--force] [--depth <n>] [-- <paths>...]`
	 * — updates registered submodules, optionally initializing them, with an
	 * optional depth limit, and scoped to specific paths. The literal `--`
	 * separator makes the pathspec injection-safe by construction.
	 *
	 * @remarks
	 * `options.checkout` is the documented override for a
	 * `submodule.<name>.update = none` configuration — without it, an update of
	 * such a submodule silently skips it (git reports success and checks out
	 * nothing). `options.fetch` accepts only the literal `false` (emitting
	 * `--no-fetch`): git's default already fetches and offers no positive
	 * `--fetch` spelling, so `true` would be an unrepresentable no-op.
	 * `options.remote` tracks the remote branch's tip instead of the
	 * superproject's recorded sha; `options.recursive` descends into nested
	 * submodules; `options.force` discards local changes in the submodule
	 * working tree (and re-checks-out even when the recorded sha is current).
	 */
	static readonly submoduleUpdate = (
		init = false,
		depth?: number,
		paths: ReadonlyArray<string> = [],
		options: {
			readonly checkout?: boolean;
			readonly remote?: boolean;
			readonly fetch?: false;
			readonly recursive?: boolean;
			readonly force?: boolean;
			readonly protocolVersion?: 2;
		} = {},
	): GitInvocation =>
		git([
			...(options.protocolVersion === 2 ? ["-c", "protocol.version=2"] : []),
			"submodule",
			"update",
			...(init ? ["--init"] : []),
			...(options.checkout ? ["--checkout"] : []),
			...(options.remote ? ["--remote"] : []),
			...(options.fetch === false ? ["--no-fetch"] : []),
			...(options.recursive ? ["--recursive"] : []),
			...(options.force ? ["--force"] : []),
			...(depth !== undefined ? ["--depth", String(depth)] : []),
			...(paths.length > 0 ? ["--", ...paths] : []),
		]);

	/**
	 * Mutating: `git submodule add [-b <branch>] [--name <name>] [--depth <n>] -- <url> <path>`
	 * — registers and initializes a new submodule. The literal `--` separator makes
	 * the url and path injection-safe by construction.
	 *
	 * @remarks
	 * An embedded `userinfo@` credential in `url` is masked in
	 * {@link GitInvocation.redactedArgs}. `options.branch` records the branch the
	 * submodule tracks (`-b`); `options.name` names the submodule's
	 * `.gitmodules` section and its `.git/modules/<name>` directory, which
	 * otherwise default to `path`.
	 */
	static readonly submoduleAdd = (
		url: string,
		path: string,
		depth?: number,
		options: { readonly branch?: string; readonly name?: string } = {},
	): GitInvocation =>
		git([
			"submodule",
			"add",
			...(options.branch !== undefined ? ["-b", options.branch] : []),
			...(options.name !== undefined ? ["--name", options.name] : []),
			...(depth !== undefined ? ["--depth", String(depth)] : []),
			"--",
			secretUrl(url),
			path,
		]);

	/**
	 * Mutating: `git sparse-checkout set (--cone | --no-cone) <patterns...>` — configures
	 * which paths are checked out in a sparse repository. The cone flag is explicit in both
	 * branches — `--cone` when `cone` is true, `--no-cone` when false — to prevent git's
	 * default from silently changing the behavior.
	 */
	static readonly sparseCheckoutSet = (patterns: ReadonlyArray<string>, cone: boolean): GitInvocation =>
		git(["sparse-checkout", "set", cone ? "--cone" : "--no-cone", ...patterns]);

	/**
	 * Mutating: `git sparse-checkout disable` — restores every path to the working
	 * tree and turns sparse checkout off.
	 */
	static readonly sparseCheckoutDisable = (): GitInvocation => git(["sparse-checkout", "disable"]);

	/**
	 * `git sparse-checkout list` — the sparse-checkout patterns in force, one per
	 * line: directories in cone mode, the raw patterns otherwise. git exits 128
	 * with `this worktree is not sparse` when sparse checkout is off.
	 */
	static readonly sparseCheckoutList = (): GitInvocation => git(["sparse-checkout", "list"]);

	/**
	 * `git rev-parse --git-path <path>` — where `$GIT_DIR/<path>` really lives
	 * for this checkout, relative to the working directory unless git answers
	 * an absolute path.
	 *
	 * @remarks
	 * The answer differs from `.git/<path>` exactly where it matters: a linked
	 * worktree resolves shared files such as `info/exclude` into the common
	 * directory, and a submodule into the superproject's `.git/modules/<name>`.
	 */
	static readonly gitPath = (path: string): GitInvocation => git(["rev-parse", "--git-path", path]);

	/**
	 * `git rev-parse --git-path <a> --git-path <b> ...` — {@link GitCommand.gitPath}
	 * for several paths in one process, one answer line per path in order.
	 *
	 * @example
	 * ```ts
	 * import { GitCommand } from "@effected/git";
	 *
	 * console.log(GitCommand.gitPaths(["MERGE_HEAD", "rebase-merge"]).redactedArgs.join(" "));
	 * // => rev-parse --git-path MERGE_HEAD --git-path rebase-merge
	 * ```
	 */
	static readonly gitPaths = (paths: ReadonlyArray<string>): GitInvocation =>
		git(["rev-parse", ...paths.flatMap((path) => ["--git-path", path])]);

	/**
	 * `git rev-parse --git-path <a> ... --show-ref-format` — {@link GitCommand.gitPaths}
	 * with the repository's ref storage format (`files` or `reftable`) as the last
	 * answer line, in the same process.
	 *
	 * @remarks
	 * A git older than 2.45 has no `--show-ref-format` and no reftable: `rev-parse`
	 * passes an option it does not know through to its output, so the last line
	 * reads `--show-ref-format` there, which means the `files` format.
	 *
	 * @example
	 * ```ts
	 * import { GitCommand } from "@effected/git";
	 *
	 * console.log(GitCommand.statePaths(["MERGE_HEAD"]).redactedArgs.join(" "));
	 * // => rev-parse --git-path MERGE_HEAD --show-ref-format
	 * ```
	 */
	static readonly statePaths = (paths: ReadonlyArray<string>): GitInvocation =>
		git(["rev-parse", ...paths.flatMap((path) => ["--git-path", path]), "--show-ref-format"]);

	/**
	 * `git for-each-ref --include-root-refs --format=%(refname) <names...>` — which
	 * of the root refs `names` (`CHERRY_PICK_HEAD`, `REVERT_HEAD`) exist, one per
	 * line, whatever the ref backend stores them in.
	 *
	 * @remarks
	 * Under the `reftable` format git keeps a pseudoref such as `CHERRY_PICK_HEAD`
	 * in the ref backend, not as a file under the git directory, so only a ref
	 * read finds it. A name matches exactly (a pattern matches whole `/`
	 * segments), and a linked worktree answers for its own pseudorefs. Needs git
	 * 2.46 or newer (`--include-root-refs`).
	 *
	 * @example
	 * ```ts
	 * import { GitCommand } from "@effected/git";
	 *
	 * console.log(GitCommand.rootRefs(["CHERRY_PICK_HEAD", "REVERT_HEAD"]).redactedArgs.join(" "));
	 * // => for-each-ref --include-root-refs --format=%(refname) CHERRY_PICK_HEAD REVERT_HEAD
	 * ```
	 */
	static readonly rootRefs = (names: ReadonlyArray<string>): GitInvocation =>
		git(["for-each-ref", "--include-root-refs", "--format=%(refname)", ...names]);

	/**
	 * Mutating: `git lfs install [--local]` — installs the LFS filter and hooks,
	 * into the repository's own config when `local` is true.
	 */
	static readonly lfsInstall = (local: boolean): GitInvocation =>
		git(["lfs", "install", ...(local ? ["--local"] : [])]);

	/**
	 * Mutating: `git lfs fetch <remote> <ref>` — downloads the LFS objects `ref`
	 * references into the local store. Network-touching.
	 *
	 * @remarks
	 * An embedded `userinfo@` credential in `remote` is masked in
	 * {@link GitInvocation.redactedArgs}.
	 */
	static readonly lfsFetch = (remote: string, ref: string): GitInvocation =>
		git(["lfs", "fetch", secretUrl(remote), ref]);

	/**
	 * `git ls-remote --quiet --exit-code --symref <remote> <ref>` — reads where a
	 * remote ref points. With `--exit-code`, git exits 2 when nothing matches.
	 * Network-touching.
	 *
	 * @remarks
	 * An embedded `userinfo@` credential in `remote` is masked in
	 * {@link GitInvocation.redactedArgs}.
	 */
	static readonly lsRemoteSymref = (remote: string, ref: string): GitInvocation =>
		git(["ls-remote", "--quiet", "--exit-code", "--symref", secretUrl(remote), ref]);

	/**
	 * Mutating: `git config [-f <file>] <key> <value>` — writes a configuration value,
	 * optionally into an explicit configuration file (e.g., `.gitmodules`).
	 *
	 * @remarks
	 * `value` may be a secret (a token, a credential-bearing URL), so it is
	 * masked wholesale — as `<redacted>` — in
	 * {@link GitInvocation.redactedArgs}. The key and file stay visible, with
	 * any `scheme://userinfo@` credential inside a `url.<base>.insteadOf` key
	 * masked: they are what a caller debugging a failed write actually needs.
	 */
	static readonly configSet = (key: string, value: string, file?: string): GitInvocation =>
		git(["config", ...(file !== undefined ? ["-f", file] : []), configName(key), secretValue(value)]);

	/**
	 * Mutating: `git config [-f <file>] --add <key> <value>` — appends a value for a
	 * multi-valued key without replacing the existing ones.
	 *
	 * @remarks
	 * `value` is masked wholesale — as `<redacted>` — in
	 * {@link GitInvocation.redactedArgs}, exactly as `configSet` does.
	 */
	static readonly configAdd = (key: string, value: string, file?: string): GitInvocation =>
		git(["config", ...(file !== undefined ? ["-f", file] : []), "--add", configName(key), secretValue(value)]);

	/**
	 * Mutating: `git init [--object-format=<f>] [--initial-branch=<b>] -- <path>` —
	 * creates an empty repository at `path`. An `objectFormat` emits the flag
	 * whenever it is set, `sha1` included: `GIT_DEFAULT_HASH` or
	 * `init.defaultObjectFormat` can make git's own default `sha256`.
	 */
	static readonly init = (
		path: string,
		options?: { readonly objectFormat?: "sha1" | "sha256"; readonly initialBranch?: string },
	): GitInvocation =>
		git([
			"init",
			...(options?.objectFormat !== undefined ? [`--object-format=${options.objectFormat}`] : []),
			...(options?.initialBranch !== undefined ? [`--initial-branch=${options.initialBranch}`] : []),
			"--",
			path,
		]);

	/** `git version` — prints the installed git's version line. */
	static readonly version = (): GitInvocation => git(["version"]);

	/**
	 * Mutating: `git add -- <paths...>` — stages the given paths for commit. The literal
	 * `--` separator makes the pathspec injection-safe by construction.
	 */
	static readonly add = (paths: ReadonlyArray<string>): GitInvocation => git(["add", "--", ...paths]);

	/**
	 * `git diff --name-status -z (--relative | --no-relative) [<base> | <base>...<head>]`
	 * — the changed paths WITH their one-letter status codes, NUL-terminated.
	 *
	 * @remarks
	 * With `head` omitted this is the single-argument diff form: the working tree
	 * (staged + unstaged) against `base` — NOT a two-ref range. With `head`
	 * present it is the familiar `base...head` merge-base form, matching
	 * {@link GitCommand.changedFiles}. `-z` and the explicit relative flag follow
	 * the same rules as {@link GitCommand.changedFiles}. In `-z` mode a rename or
	 * copy entry is THREE NUL tokens: `R<score>`, the old path, the new path.
	 * `renames: false` adds `--no-renames`, so a rename reads as a `D` of the old
	 * path and an `A` of the new one; `true` adds `--find-renames`; left out,
	 * `diff.renames` decides ({@link GitCommand.changedFiles}).
	 */
	static readonly nameStatus = (
		base: string,
		head: string | undefined,
		relative = false,
		renames?: boolean,
	): GitInvocation =>
		git([
			"diff",
			"--name-status",
			"-z",
			relative ? "--relative" : "--no-relative",
			...renamesArgs(renames),
			head === undefined ? base : `${base}...${head}`,
		]);

	/**
	 * `git symbolic-ref --quiet --short refs/remotes/<remote>/HEAD` — the name of
	 * the default branch on the given remote, or empty string / exit 1 if unset.
	 *
	 * @remarks
	 * `--quiet` suppresses error messages; the exit code alone signals success
	 * (0) or "symbolic-ref does not exist" (1). The contract is "does the remote
	 * have a HEAD?" — an unset symbolic ref exits 1 silently, which `Git.defaultBranch`
	 * degrades to `Option.none()` rather than a typed error. `symbolic-ref` is a
	 * purely local ref lookup; it never touches the network.
	 */
	static readonly defaultBranch = (remote = "origin"): GitInvocation =>
		git(["symbolic-ref", "--quiet", "--short", `refs/remotes/${remote}/HEAD`]);

	/**
	 * `git rev-parse --abbrev-ref HEAD` — the name of the branch `HEAD` is
	 * pointing to.
	 *
	 * @remarks
	 * Returns `"HEAD"` (detached state), `"<branch>"` (an attached branch), or
	 * fails if the repository has no commits.
	 */
	static readonly currentBranch = (): GitInvocation => git(["rev-parse", "--abbrev-ref", "HEAD"]);

	/**
	 * `git rev-parse --show-toplevel` — the filesystem path to the root of the
	 * enclosing git repository.
	 */
	static readonly repoRoot = (): GitInvocation => git(["rev-parse", "--show-toplevel"]);

	/**
	 * `git rev-parse --show-toplevel --absolute-git-dir --is-inside-work-tree` —
	 * the work tree's root, the absolute, symlink-resolved repository
	 * directory, then `true` or `false`, one per line: whether the working
	 * directory lies inside that work tree.
	 *
	 * @remarks
	 * The root read `Git`'s untrusted-repository mode takes before each spawn.
	 * A repository's `core.worktree` moves its work tree anywhere, so the root
	 * can lie outside the directory the caller named; git answers `false` there,
	 * and compares physical paths itself, so a symlinked spelling of the
	 * directory (every macOS temporary directory) never reads as outside. The
	 * root can also be an ancestor of that directory (`core.worktree = ../..`),
	 * which reads `true`; the repository directory is what tells the two apart:
	 * the mode accepts the root only when its `.git` is that directory, or a
	 * gitfile pointing at it.
	 */
	static readonly workTreeRoot = (): GitInvocation =>
		git(["rev-parse", "--show-toplevel", "--absolute-git-dir", "--is-inside-work-tree"]);

	/**
	 * `git rev-parse --path-format=absolute --git-common-dir` — the absolute,
	 * symlink-resolved path of the directory a repository and all of its linked
	 * worktrees share.
	 *
	 * @remarks
	 * Without `--path-format=absolute` git prints this relative to the working
	 * directory in a plain checkout (`.git`) but absolute from inside a linked
	 * worktree, so two answers cannot be compared as strings. The flag needs
	 * git 2.31 or later.
	 */
	static readonly commonDir = (): GitInvocation => git(["rev-parse", "--path-format=absolute", "--git-common-dir"]);

	/**
	 * `git rev-parse --absolute-git-dir` — the absolute, symlink-resolved path
	 * of the repository directory this checkout uses: `.git` in a main
	 * worktree, `.git/worktrees/<name>` of the common directory in a linked
	 * one, and `.git/modules/<name>` of the superproject in a submodule.
	 */
	static readonly gitDir = (): GitInvocation => git(["rev-parse", "--absolute-git-dir"]);

	/**
	 * `git rev-parse --show-toplevel --path-format=absolute --git-common-dir` —
	 * a working tree's physical toplevel and its repository's common
	 * directory, one per line, in one spawn.
	 *
	 * @remarks
	 * `--path-format` applies only to the options after it, so the toplevel
	 * (always absolute) comes first. Both answers are symlink-resolved by git.
	 * Outside a working tree — a bare repository, or a directory inside
	 * `.git` — git exits 128 with `this operation must be run in a work tree`.
	 * The flag needs git 2.31 or later; an older git echoes it as a third line.
	 */
	static readonly treeIdentity = (): GitInvocation =>
		git(["rev-parse", "--show-toplevel", "--path-format=absolute", "--git-common-dir"]);

	/**
	 * `git rev-parse --path-format=absolute --git-path index --revs-only HEAD --symbolic-full-name HEAD` — the three
	 * answers `Git.stamp` reads, in one process: the absolute path of this checkout's index file, then the commit
	 * `HEAD` resolves to and the full refname `HEAD` points at (`HEAD` itself when detached).
	 *
	 * @remarks
	 * On an unborn branch `--revs-only` drops the unresolvable `HEAD` silently, so the answer is the index path
	 * alone and the exit is 0. `--git-path index` honours `GIT_INDEX_FILE` and a linked worktree's own index.
	 * `--path-format` needs git 2.31 or later; an older git echoes the flag back.
	 *
	 * @example
	 * ```ts
	 * import { GitCommand } from "@effected/git";
	 *
	 * console.log(GitCommand.stamp().redactedArgs.join(" "));
	 * // => rev-parse --path-format=absolute --git-path index --revs-only HEAD --symbolic-full-name HEAD
	 * ```
	 */
	static readonly stamp = (): GitInvocation =>
		git([
			"rev-parse",
			"--path-format=absolute",
			"--git-path",
			"index",
			"--revs-only",
			"HEAD",
			"--symbolic-full-name",
			"HEAD",
		]);

	/**
	 * `git symbolic-ref --quiet HEAD` — the full refname `HEAD` points at
	 * (`refs/heads/<branch>`), or a silent exit 1 when `HEAD` is detached.
	 *
	 * @remarks
	 * An unborn branch still answers its refname: `HEAD` names the branch
	 * before the branch has a commit.
	 */
	static readonly headRef = (): GitInvocation => git(["symbolic-ref", "--quiet", "HEAD"]);

	/**
	 * `git for-each-ref --format=%(refname)%00%(upstream)%00%(upstream:short)%00%(upstream:track,nobracket) <branchRef>`
	 * — a local branch's upstream as a NUL-separated record: the branch
	 * refname, the upstream's full refname, its short name, and the tracking
	 * state (`gone`, `ahead N`, `behind N`, `ahead N, behind M`, or empty).
	 *
	 * @remarks
	 * Unlike `rev-parse @{upstream}`, this still reports an upstream whose
	 * remote-tracking ref was deleted (`gone`), and its short name is the same
	 * string `rev-parse --abbrev-ref @{upstream}` answers. `branchRef` is a full
	 * refname (`refs/heads/main`); a pattern also matches refs below it, so the
	 * caller keeps only the exact record. The tracking state walks history, as
	 * `git status` does.
	 */
	static readonly upstream = (branchRef: string): GitInvocation =>
		git([
			"for-each-ref",
			"--format=%(refname)%00%(upstream)%00%(upstream:short)%00%(upstream:track,nobracket)",
			branchRef,
		]);

	/**
	 * {@link GitCommand.upstream} with two more fields on the end of the
	 * record, `%(upstream:remotename)` and `%(upstream:remoteref)`: the
	 * remote the branch tracks, and the ref on that remote.
	 *
	 * @remarks
	 * Every field but the refname is empty for a branch with no upstream. git
	 * computes them from `branch.<name>.remote`, `branch.<name>.merge` and the
	 * remote's fetch refspec.
	 */
	static readonly upstreamOf = (branchRef: string): GitInvocation =>
		git([
			"for-each-ref",
			"--format=%(refname)%00%(upstream)%00%(upstream:short)%00%(upstream:track,nobracket)%00%(upstream:remotename)%00%(upstream:remoteref)",
			branchRef,
		]);

	/**
	 * `git log -1 --format=%H%x00%G?%x00%B <ref>` — a NUL-separated triple: the
	 * full commit hash, the GPG trust level, and the full commit body (message),
	 * all untrimmed.
	 *
	 * @remarks
	 * `%H` is the full object id (40-char sha1, or sha256 if configured).
	 * `%x00` is a literal NUL byte (the separator). `%G?` is the GPG trust level
	 * (`G` = good signature, `B` = bad, `U` = untrusted, `X` = expired, `Y` =
	 * expired key, `R` = revoked key, `E` = error, or `N` = not signed).
	 * `%B` is the full body, **untrimmed** — it includes leading/trailing
	 * whitespace — so the caller must decide whether to trim it. Splits on the
	 * two `\x00` bytes to extract all three values.
	 */
	static readonly commitInfo = (ref = "HEAD"): GitInvocation => git(["log", "-1", "--format=%H%x00%G?%x00%B", ref]);

	/**
	 * `git log -z --format=%x1e%H%x00%aI%x00%cI%x00%an%x00%ae --name-only` —
	 * a commit listing carrying each commit's sha, both ISO dates, its author
	 * identity and the paths it touched. Five optional flags follow, in this
	 * order: `--follow`, `--diff-merges=first-parent`, `--max-count=N`,
	 * `--no-renames` or `--find-renames` (`renames`, as for
	 * {@link GitCommand.changedFiles}), then the `--` separator and the
	 * pathspec.
	 *
	 * @remarks
	 * `-z` is unconditional and does two things at once: it terminates the
	 * `--format` output with a NUL instead of a newline, and it makes
	 * `--name-only` emit paths RAW — no C-style quoting — so a path containing
	 * a space, a quote or a newline comes back verbatim and `core.quotePath`
	 * never enters the picture.
	 *
	 * `%x1e` opens every record because `--name-only` output has no other
	 * unambiguous record boundary. Each record is then
	 * `<sha>\0<authoredAt>\0<committedAt>\0<authorName>\0<authorEmail>\0`
	 * followed, when the commit touched anything, by `\n` and one
	 * NUL-terminated path per changed file.
	 *
	 * `--follow` requires exactly one path — git's own restriction, enforced
	 * pre-spawn by `Git.log`. Without `--diff-merges=first-parent` a merge
	 * commit contributes a record with NO path lines, which is git's default
	 * and not an anomaly.
	 */
	static readonly log = (
		paths: ReadonlyArray<string> = [],
		follow = false,
		limit?: number,
		firstParentDiffMerges = false,
		renames?: boolean,
	): GitInvocation =>
		git([
			"log",
			"-z",
			LOG_FORMAT,
			"--name-only",
			...(follow ? ["--follow"] : []),
			...(firstParentDiffMerges ? ["--diff-merges=first-parent"] : []),
			...(limit !== undefined ? [`--max-count=${limit}`] : []),
			...renamesArgs(renames),
			...(paths.length > 0 ? ["--", ...paths] : []),
		]);

	/**
	 * `git config --get <key>` — the value of the given git config key, or empty
	 * string / exit 1 if unset.
	 */
	static readonly configGet = (key: string, scope?: GitConfigScope): GitInvocation =>
		git(["config", ...scopeArgs(scope), "--get", configName(key)]);

	/**
	 * `git config --type=bool --get <key>` — a boolean key as git itself reads it: `true` or `false`, or a silent
	 * exit 1 when unset.
	 *
	 * @remarks
	 * git canonicalizes every spelling (`yes`, `on`, a non-zero integer, any case), and a bare key with no `=` is
	 * `true` while `key =` is `false`. A plain {@link GitCommand.configGet} prints both of those last two as an empty
	 * line, so only this read tells them apart. A value that is no boolean exits 128 with git's
	 * `bad boolean config value`, the same refusal git makes when it reads the key for itself.
	 */
	static readonly configGetBool = (key: string): GitInvocation =>
		git(["config", "--type=bool", "--get", configName(key)]);

	/**
	 * `git remote get-url <remote>` — the fetch URL of the given remote. A
	 * missing remote exits non-zero with a "No such remote" stderr shape, which
	 * the `Git` service degrades to `Option.none`, never a typed error.
	 *
	 * @remarks
	 * git applies `url.<base>.insteadOf` rewrites to this URL; the value as
	 * configured is {@link GitCommand.configGet} of `remote.<remote>.url`.
	 */
	static readonly remoteUrl = (remote = "origin"): GitInvocation => git(["remote", "get-url", remote]);

	/**
	 * `git remote get-url --push --all <remote>` — every address a push to the named remote goes to, one per line,
	 * as git resolves them: its `pushurl` values, else its `url` values, each with `pushInsteadOf` and `insteadOf`
	 * applied, read from the remote's config or from a legacy `remotes/` or `branches/` file. A name git knows no
	 * remote for exits 2 with `No such remote`.
	 */
	static readonly remotePushUrls = (remote: string): GitInvocation =>
		git(["remote", "get-url", "--push", "--all", secretUrl(remote)]);

	/**
	 * `git status --porcelain -z --untracked-files=<mode>` — the porcelain
	 * (stable, machine-readable) short status of every modified file in the
	 * working tree, NUL-terminated. `untrackedFiles` defaults to `"all"`.
	 *
	 * @remarks
	 * `-z` is load-bearing here too, for the same reason as
	 * {@link GitCommand.lsTree}: split the output on `"\0"`, never on `"\n"`.
	 * Each entry is a pair of status codes followed by a space and the path.
	 *
	 * The untracked-files flag is always explicit, `"all"` included, so the
	 * argv states what runs: omitted, git falls back to the caller's
	 * `status.showUntrackedFiles` config, and a `no` there silently drops every
	 * untracked file from the listing. Only the untracked axis is pinned —
	 * other config, such as `status.renames`, still shapes the output. See
	 * {@link GitUntrackedFilesMode} for what each mode lists.
	 */
	static readonly status = (untrackedFiles: GitUntrackedFilesMode = "all"): GitInvocation =>
		git(["status", "--porcelain", "-z", `--untracked-files=${untrackedFiles}`]);

	/**
	 * `git submodule status [--recursive] [-- <paths>...]` — one line per
	 * registered submodule: a state prefix, the checked-out (or gitlink) sha,
	 * the path, and — when the submodule is initialized — a `git describe`
	 * suffix in parentheses.
	 *
	 * @remarks
	 * `git submodule status` has no `-z` mode, so its output is line-based —
	 * the one path-emitting constructor in this package that cannot follow
	 * the `-z` rule. A submodule path containing a newline would corrupt the
	 * parse; accepted as a git-imposed limitation.
	 */
	static readonly submoduleStatus = (paths: ReadonlyArray<string> = [], recursive = false): GitInvocation =>
		git(["submodule", "status", ...(recursive ? ["--recursive"] : []), ...(paths.length > 0 ? ["--", ...paths] : [])]);

	/**
	 * Mutating: `git submodule init [-- <paths>...]` — registers the
	 * submodules from `.gitmodules` into `.git/config` (all of them, or only
	 * `paths`), without cloning or checking anything out.
	 */
	static readonly submoduleInit = (paths: ReadonlyArray<string> = []): GitInvocation =>
		git(["submodule", "init", ...(paths.length > 0 ? ["--", ...paths] : [])]);

	/**
	 * Mutating: `git submodule deinit [--force] (--all | -- <paths>...)` —
	 * unregisters submodules: clears their working trees and removes their
	 * `.git/config` registration. The literal `--` separator makes the
	 * pathspec injection-safe by construction.
	 */
	static readonly submoduleDeinit = (paths: ReadonlyArray<string>, all = false, force = false): GitInvocation =>
		git(["submodule", "deinit", ...(force ? ["--force"] : []), ...(all ? ["--all"] : ["--", ...paths])]);

	/**
	 * Mutating: `git submodule sync [--recursive] [-- <paths>...]` —
	 * re-copies each submodule's URL from `.gitmodules` into `.git/config`
	 * (and into the submodule's own `remote.origin.url`), so a `.gitmodules`
	 * URL change actually reaches git's live configuration.
	 */
	static readonly submoduleSync = (paths: ReadonlyArray<string> = [], recursive = false): GitInvocation =>
		git(["submodule", "sync", ...(recursive ? ["--recursive"] : []), ...(paths.length > 0 ? ["--", ...paths] : [])]);

	/**
	 * Mutating: `git submodule set-url -- <path> <url>` — rewrites the
	 * submodule's URL in `.gitmodules` and synchronizes it into
	 * `.git/config`. The literal `--` separator makes the path and url
	 * injection-safe by construction.
	 *
	 * @remarks
	 * An embedded `userinfo@` credential in `url` is masked in
	 * {@link GitInvocation.redactedArgs}.
	 */
	static readonly submoduleSetUrl = (path: string, url: string): GitInvocation =>
		git(["submodule", "set-url", "--", path, secretUrl(url)]);

	/**
	 * Mutating: `git submodule set-branch (--branch <branch> | --default) -- <path>`
	 * — records (or clears, when `branch` is omitted) the branch a submodule
	 * tracks in `.gitmodules`. The literal `--` separator makes the path
	 * injection-safe by construction.
	 */
	static readonly submoduleSetBranch = (path: string, branch?: string): GitInvocation =>
		git(["submodule", "set-branch", ...(branch === undefined ? ["--default"] : ["--branch", branch]), "--", path]);

	/**
	 * Mutating: `git submodule absorbgitdirs [-- <paths>...]` — moves each
	 * submodule's embedded `.git` directory into the superproject's
	 * `.git/modules/` and leaves a gitfile pointer behind.
	 */
	static readonly submoduleAbsorbgitdirs = (paths: ReadonlyArray<string> = []): GitInvocation =>
		git(["submodule", "absorbgitdirs", ...(paths.length > 0 ? ["--", ...paths] : [])]);

	/**
	 * Mutating: `git submodule foreach [--recursive] <command>` — runs a shell
	 * command in every checked-out submodule. `command` is a single shell
	 * string, evaluated by git in each submodule's directory; it can mutate
	 * anything, which is why the constructor is marked mutating regardless of
	 * what the command does.
	 *
	 * @remarks
	 * This is the ONE constructor whose argument cannot be made injection-safe
	 * by construction: git evaluates `command` with `sh -c`, so every character
	 * of it is shell code — a `--` separator or quoting cannot help. Callers
	 * must treat `command` as a trusted literal and never interpolate untrusted
	 * data into it.
	 */
	static readonly submoduleForeach = (command: string, recursive = false): GitInvocation =>
		git(["submodule", "foreach", ...(recursive ? ["--recursive"] : []), command]);

	/**
	 * `git ls-remote [--heads] [--tags] [--symref] <remote> [<patterns>...]` — the
	 * refs a remote advertises (sha + refname), optionally filtered to branch
	 * heads, tags, and/or shell-glob patterns.
	 *
	 * @remarks
	 * A read that talks to the NETWORK, not to the local repository — the one
	 * non-mutating constructor in this package that does. An embedded
	 * `userinfo@` credential in `remote` is masked in
	 * {@link GitInvocation.redactedArgs}. An annotated tag advertises two
	 * entries: `refs/tags/<name>` (the tag object) and `refs/tags/<name>^{}`
	 * (the peeled commit). A pattern matches the end of a refname at a `/`,
	 * so a bare tag name also matches a scoped tag ending in it; qualify it as
	 * `refs/tags/<tag>` to match that tag alone. With `symref`, git also prints
	 * a `ref: <target>\t<name>` line for each symbolic ref it lists, such as
	 * `HEAD`.
	 */
	static readonly lsRemote = (
		remote: string,
		heads = false,
		tags = false,
		patterns: ReadonlyArray<string> = [],
		symref = false,
	): GitInvocation =>
		git([
			"ls-remote",
			...(heads ? ["--heads"] : []),
			...(tags ? ["--tags"] : []),
			...(symref ? ["--symref"] : []),
			secretUrl(remote),
			...patterns,
		]);

	/**
	 * Mutating: `git remote add <name> <url>` — registers a new remote.
	 *
	 * @remarks
	 * An embedded `userinfo@` credential in `url` is masked in
	 * {@link GitInvocation.redactedArgs}.
	 */
	static readonly remoteAdd = (name: string, url: string): GitInvocation =>
		git(["remote", "add", name, secretUrl(url)]);

	/**
	 * Mutating: `git remote remove <name>` — deletes a remote and its
	 * remote-tracking refs and configuration.
	 */
	static readonly remoteRemove = (name: string): GitInvocation => git(["remote", "remove", name]);

	/**
	 * Mutating: `git remote set-url <name> <url>` — rewrites a remote's fetch
	 * URL.
	 *
	 * @remarks
	 * An embedded `userinfo@` credential in `url` is masked in
	 * {@link GitInvocation.redactedArgs}.
	 */
	static readonly remoteSetUrl = (name: string, url: string): GitInvocation =>
		git(["remote", "set-url", name, secretUrl(url)]);

	/**
	 * Mutating: `git stash push [--include-untracked] [-m <message>] [-- <paths>...]`
	 * — saves the working tree (and index) state onto the stash stack. The
	 * literal `--` separator makes the optional pathspec injection-safe by
	 * construction; the message rides behind `-m`, which git consumes as a
	 * value even when it begins with `-`.
	 */
	static readonly stashPush = (
		message?: string,
		includeUntracked = false,
		paths: ReadonlyArray<string> = [],
	): GitInvocation =>
		git([
			"stash",
			"push",
			...(includeUntracked ? ["--include-untracked"] : []),
			...(message !== undefined ? ["-m", message] : []),
			...(paths.length > 0 ? ["--", ...paths] : []),
		]);

	/**
	 * Mutating: `git stash pop [stash@{n}]` — applies a stash entry and drops
	 * it on success. The stash ref is rendered from an INTEGER index by this
	 * package, never caller text.
	 */
	static readonly stashPop = (index?: number): GitInvocation =>
		git(["stash", "pop", ...(index !== undefined ? [stashRef(index)] : [])]);

	/**
	 * Mutating: `git stash apply [stash@{n}]` — applies a stash entry and
	 * keeps it on the stack. The stash ref is rendered from an INTEGER index
	 * by this package, never caller text.
	 */
	static readonly stashApply = (index?: number): GitInvocation =>
		git(["stash", "apply", ...(index !== undefined ? [stashRef(index)] : [])]);

	/**
	 * Mutating: `git stash drop [stash@{n}]` — deletes a stash entry without
	 * applying it. The stash ref is rendered from an INTEGER index by this
	 * package, never caller text.
	 */
	static readonly stashDrop = (index?: number): GitInvocation =>
		git(["stash", "drop", ...(index !== undefined ? [stashRef(index)] : [])]);

	/**
	 * `git stash list -z --format=%gd%x1f%H%x1f%gs` — every stash entry as a
	 * NUL-terminated record of unit-separated fields: the reflog selector
	 * (`stash@{0}`), the stash commit sha, and the reflog subject.
	 *
	 * @remarks
	 * The `%x1f` (ASCII unit separator) field separator plus `-z` record
	 * terminator keeps the parse split-safe: a stash message cannot contain
	 * either byte (reflog subjects are single-line).
	 */
	static readonly stashList = (): GitInvocation => git(["stash", "list", "-z", "--format=%gd%x1f%H%x1f%gs"]);

	/**
	 * `git branch --list [--remotes | --all] --format=%(HEAD)%00%(refname:short)%00%(objectname)`
	 * — every branch as a NUL-separated triple: the current-branch marker, the
	 * short name, and the tip sha.
	 *
	 * @remarks
	 * Records are newline-separated, which is split-safe here: git refnames
	 * cannot contain a newline (or a space), so the only NUL bytes are the
	 * format's own field separators. `all` wins over `remotes` when both are
	 * set.
	 */
	static readonly branchList = (remotes = false, all = false): GitInvocation =>
		git([
			"branch",
			"--list",
			...(all ? ["--all"] : remotes ? ["--remotes"] : []),
			"--format=%(HEAD)%00%(refname:short)%00%(objectname)",
		]);

	/**
	 * Mutating: `git tag [--force] [-m <message>] <name> [<ref>]` — creates a
	 * lightweight tag, or an annotated one when `message` is given (`-m`
	 * implies `-a`).
	 */
	static readonly tagCreate = (name: string, ref?: string, message?: string, force = false): GitInvocation =>
		git([
			"tag",
			...(force ? ["--force"] : []),
			...(message !== undefined ? ["-m", message] : []),
			name,
			...(ref !== undefined ? [ref] : []),
		]);

	/** Mutating: `git tag --delete <name>` — deletes a local tag. */
	static readonly tagDelete = (name: string): GitInvocation => git(["tag", "--delete", name]);

	/**
	 * `git tag --list [<pattern>]` — tag names, optionally filtered by a
	 * shell-glob pattern, one per line (refnames cannot contain newlines).
	 */
	static readonly tagList = (pattern?: string): GitInvocation =>
		git(["tag", "--list", ...(pattern !== undefined ? [pattern] : [])]);

	/**
	 * `git for-each-ref --format=%(refname)%00%(objectname)%00%(objecttype) [<patterns>...]`
	 * — every matching ref as a NUL-separated triple: full refname, sha, and
	 * object type.
	 *
	 * @remarks
	 * The format is this package's own fixed triple — the parse contract and
	 * the argv are decided together, so the format string is a constructor
	 * literal, never caller data. An annotated tag's `objecttype` is `tag`
	 * (the tag object), not `commit`.
	 */
	static readonly forEachRef = (patterns: ReadonlyArray<string> = []): GitInvocation =>
		git(["for-each-ref", "--format=%(refname)%00%(objectname)%00%(objecttype)", ...patterns]);

	/**
	 * `git rev-list [--max-count=<n>] [--first-parent] <ref-or-range>` — commit
	 * shas reachable from the ref (or range, e.g. `main..feat`), newest first.
	 */
	static readonly revList = (ref: string, limit?: number, firstParent = false): GitInvocation =>
		git([
			"rev-list",
			...(limit !== undefined ? [`--max-count=${limit}`] : []),
			...(firstParent ? ["--first-parent"] : []),
			ref,
		]);

	/**
	 * Mutating: `git commit [--all] [--allow-empty] [--amend] [--author=<author>] [--gpg-sign | --no-gpg-sign] -m <message>`
	 * — records a commit. The message always rides argv behind `-m` (git
	 * consumes it as a value even when it begins with `-`); committer identity
	 * comes from the caller's environment — this constructor sets no
	 * `GIT_AUTHOR_*`/`GIT_COMMITTER_*` variables, and the optional `author`
	 * override is the fused `--author=` form. `sign` `true` is `--gpg-sign`
	 * (`-S`, the configured `user.signingKey`), `false` is `--no-gpg-sign`,
	 * and `undefined` passes neither, so `commit.gpgSign` decides.
	 */
	static readonly commit = (
		message: string,
		all = false,
		allowEmpty = false,
		amend = false,
		author?: string,
		sign?: boolean,
	): GitInvocation =>
		git([
			"commit",
			...(all ? ["--all"] : []),
			...(allowEmpty ? ["--allow-empty"] : []),
			...(amend ? ["--amend"] : []),
			...(author !== undefined ? [`--author=${author}`] : []),
			...(sign === true ? ["--gpg-sign"] : sign === false ? ["--no-gpg-sign"] : []),
			"-m",
			message,
		]);

	/**
	 * Mutating: `git push [--force | --force-with-lease] [--tags] [--set-upstream] <remote> [<refspec>]`
	 * — updates remote refs.
	 *
	 * @remarks
	 * `remote` may be a URL as well as a remote name; an embedded `userinfo@`
	 * credential is masked in {@link GitInvocation.redactedArgs}.
	 *
	 * `expect` spells the lease out as `--force-with-lease=<ref>:<sha>`, in place of the bare flag: the remote ref
	 * `ref` must hold `sha`, or must not exist when `sha` is left out (`--force-with-lease=<ref>:`). The bare flag
	 * compares against a remote-tracking ref, which a URL remote has none of; the explicit form needs none.
	 */
	static readonly push = (
		remote: string,
		refspec?: string,
		force = false,
		forceWithLease = false,
		tags = false,
		setUpstream = false,
		expect?: { readonly ref: string; readonly sha?: string },
	): GitInvocation =>
		git([
			"push",
			...(force ? ["--force"] : []),
			...(expect !== undefined
				? [`--force-with-lease=${expect.ref}:${expect.sha ?? ""}`]
				: forceWithLease
					? ["--force-with-lease"]
					: []),
			...(tags ? ["--tags"] : []),
			...(setUpstream ? ["--set-upstream"] : []),
			secretUrl(remote),
			...(refspec !== undefined ? [refspec] : []),
		]);

	/**
	 * Mutating: `git [-c pull.rebase=false] pull [--rebase] [--ff-only] [--[no-]recurse-submodules[=<mode>]] <remote> [<ref>]` —
	 * fetches and integrates, with an optional submodule recursion choice
	 * ({@link GitRecurseSubmodules}). The integration is always spelled, so
	 * `pull.rebase` (`interactive` included) never chooses it. A merge is
	 * spelled as command-line config rather than `--no-rebase`: git downgrades a
	 * configured `pull.ff=only` to `--ff` when either flag is on the command
	 * line (builtin/pull.c), and the config form keeps it. git reads
	 * `branch.<branch>.rebase` before `pull.rebase`, so given the current
	 * `branch` the merge pins that key too (`-c` splits at the first `=`, so a
	 * branch name holding one cannot be spelled and is left out).
	 *
	 * @remarks
	 * `remote` may be a URL as well as a remote name; an embedded `userinfo@`
	 * credential is masked in {@link GitInvocation.redactedArgs}.
	 */
	static readonly pull = (
		remote: string,
		ref?: string,
		rebase = false,
		ffOnly = false,
		recurseSubmodules?: GitRecurseSubmodules,
		branch?: string,
	): GitInvocation =>
		git([
			...(rebase ? [] : ["-c", "pull.rebase=false"]),
			...(!rebase && branch !== undefined && !branch.includes("=") ? ["-c", `branch.${branch}.rebase=false`] : []),
			"pull",
			...(rebase ? ["--rebase"] : []),
			...(ffOnly ? ["--ff-only"] : []),
			...recurseSubmodulesArgs(recurseSubmodules),
			secretUrl(remote),
			...(ref !== undefined ? [ref] : []),
		]);

	/**
	 * `git config [-f <file>] --list -z` — every configuration entry in scope
	 * (or in the given file only), NUL-terminated, the key separated from the
	 * value by a newline within each record.
	 *
	 * @remarks
	 * `-z` is load-bearing: a config VALUE may contain newlines; only the NUL
	 * record terminator plus first-newline field split parses it losslessly.
	 * A valueless key (git's boolean-true shorthand) emits no newline at all.
	 */
	static readonly configList = (file?: string, scope?: GitConfigScope): GitInvocation =>
		git(["config", ...(file !== undefined ? ["-f", file] : []), ...scopeArgs(scope), "--list", "-z"]);

	/**
	 * `git config [-f <file>] --get-all -z <key>` — every value of a
	 * (possibly multi-valued) key, NUL-terminated. An unset key exits 1 with
	 * silent stderr.
	 */
	static readonly configGetAll = (key: string, file?: string): GitInvocation =>
		git(["config", ...(file !== undefined ? ["-f", file] : []), "--get-all", "-z", configName(key)]);

	/**
	 * Mutating: `git config [-f <file>] (--unset | --unset-all) <key>` —
	 * removes a key (or, with `all`, every value of a multi-valued key).
	 *
	 * @remarks
	 * git exits 5, silently, when the key was not set — a loud failure by
	 * this package's classification, deliberately: an unset that silently did
	 * nothing is indistinguishable from one that worked.
	 */
	static readonly configUnset = (key: string, file?: string, all = false): GitInvocation =>
		git(["config", ...(file !== undefined ? ["-f", file] : []), all ? "--unset-all" : "--unset", configName(key)]);

	/**
	 * Mutating: `git config [-f <file>] --remove-section <section>` — removes
	 * a whole configuration section (every key under it, and the section
	 * header itself).
	 *
	 * @remarks
	 * git exits 128 (`fatal: no such section`) when the section does not
	 * exist — a loud failure by this package's classification, matching
	 * {@link GitCommand.configUnset}'s posture: a removal that silently did
	 * nothing is indistinguishable from one that worked.
	 */
	static readonly configRemoveSection = (section: string, file?: string): GitInvocation =>
		git(["config", ...(file !== undefined ? ["-f", file] : []), "--remove-section", configName(section)]);

	/**
	 * Mutating: `git config [-f <file>] --rename-section <old> <new>` —
	 * renames a configuration section, carrying every key under it across.
	 *
	 * @remarks
	 * git exits 128 (`fatal: no such section`) when the old section does not
	 * exist — the same loud posture as {@link GitCommand.configRemoveSection}.
	 */
	static readonly configRenameSection = (oldName: string, newName: string, file?: string): GitInvocation =>
		git([
			"config",
			...(file !== undefined ? ["-f", file] : []),
			"--rename-section",
			configName(oldName),
			configName(newName),
		]);

	/**
	 * Mutating: `git rm [--cached] [-r] [--force] -- <paths...>` — removes
	 * paths from the index (and, without `cached`, the working tree). The
	 * literal `--` separator makes the pathspec injection-safe by
	 * construction.
	 */
	static readonly rm = (
		paths: ReadonlyArray<string>,
		cached = false,
		recursive = false,
		force = false,
	): GitInvocation =>
		git([
			"rm",
			...(cached ? ["--cached"] : []),
			...(recursive ? ["-r"] : []),
			...(force ? ["--force"] : []),
			"--",
			...paths,
		]);

	/**
	 * Mutating: `git mv [--force] -- <source> <destination>` — moves or
	 * renames a tracked path. The literal `--` separator makes both positionals
	 * injection-safe by construction.
	 */
	static readonly mv = (source: string, destination: string, force = false): GitInvocation =>
		git(["mv", ...(force ? ["--force"] : []), "--", source, destination]);

	/**
	 * `git check-ignore -z --stdin` — which of the given paths git would
	 * ignore, paths fed NUL-separated via stdin and answers returned
	 * NUL-separated.
	 *
	 * @remarks
	 * The `--stdin -z` form is the only fully robust one: `-z` without
	 * `--stdin` is rejected by git outright, and the non-`-z` output C-quotes
	 * special-character paths. Feeding paths via stdin also makes them
	 * injection-safe by construction — nothing caller-controlled enters the
	 * argv. When NO path is ignored, git exits 1 with silent stderr.
	 */
	static readonly checkIgnore = (paths: ReadonlyArray<string>): GitInvocation =>
		git(["check-ignore", "-z", "--stdin"], paths.map((path) => `${path}${NUL}`).join(""));

	/**
	 * Mutating: `git worktree add [--force] [--detach] <path> [<ref>]` —
	 * creates a linked working tree at `path`, checked out at `ref` (or the
	 * branch named after `path`'s basename).
	 */
	static readonly worktreeAdd = (path: string, ref?: string, detach = false, force = false): GitInvocation =>
		git([
			"worktree",
			"add",
			...(force ? ["--force"] : []),
			...(detach ? ["--detach"] : []),
			path,
			...(ref !== undefined ? [ref] : []),
		]);

	/**
	 * `git worktree list --porcelain -z` — every working tree as a block of
	 * NUL-terminated attributes (`worktree <path>`, `HEAD <sha>`,
	 * `branch <ref>` / `detached`, `bare`, `locked [<reason>]`,
	 * `prunable [<reason>]`), blocks separated by an empty attribute.
	 */
	static readonly worktreeList = (): GitInvocation => git(["worktree", "list", "--porcelain", "-z"]);

	/** Mutating: `git worktree remove [--force] <path>` — removes a linked working tree. */
	static readonly worktreeRemove = (path: string, force = false): GitInvocation =>
		git(["worktree", "remove", ...(force ? ["--force"] : []), path]);

	/**
	 * `git ls-files --stage -v -z [-- <pathspec>...]` — every INDEX entry (a
	 * one-letter tag, mode, oid, stage number, path), NUL-terminated,
	 * optionally scoped to `pathspec`.
	 *
	 * @remarks
	 * `-v` prefixes each entry with git's status tag and a space: `S` for a
	 * skip-worktree entry, `M` for an unmerged one, `H` otherwise, in lower
	 * case when the entry is marked assume-unchanged.
	 *
	 * The index-side sibling of {@link GitCommand.lsTree}: `lsTree` reads a
	 * COMMITTED tree at a ref, while this reads the staging area — the only
	 * place a staged-but-uncommitted gitlink (`160000 <oid> 0 <path>`) is
	 * visible. `-z` is load-bearing twice over: paths may contain newlines,
	 * and the non-`-z` output C-quotes special-character paths.
	 */
	static readonly lsFiles = (pathspec: ReadonlyArray<string> = []): GitInvocation =>
		git(["ls-files", "--stage", "-v", "-z", ...(pathspec.length > 0 ? ["--", ...pathspec] : [])]);

	/**
	 * `git ls-files --unmerged -z --full-name -- :/` — every unmerged index entry of the whole work tree, whatever the
	 * working directory (mode, oid, stage, then a tab and the
	 * root-relative path), NUL-terminated: up to three entries per conflicted path, one per stage.
	 */
	static readonly unmergedFiles = (): GitInvocation => git(["ls-files", "--unmerged", "-z", "--full-name", "--", ":/"]);

	/**
	 * Mutating: writes the index git selects. `git -c core.splitIndex=false add --intent-to-add -- :/ [:(exclude,top,glob)<pattern>...]` — records
	 * every untracked, non-ignored file of the whole work tree as an intent-to-add entry, outside the excluded
	 * patterns.
	 *
	 * @remarks
	 * The first step of `Git.workTreePatch`, which runs it with `GIT_INDEX_FILE` naming a temporary copy of the
	 * index, so the index it writes is that copy. `core.splitIndex=false` keeps the write whole: with a split index,
	 * git would otherwise write a new `sharedindex.<oid>` file into the repository's own directory (probed, git
	 * 2.56). An intent-to-add entry names the empty blob, which git writes into the object database once if it is
	 * not there (`e69de29b…`, the same object in every repository); no file's content is written. Each
	 * `exclude` pattern is a root-relative glob ({@link GitCommand.workTreePatch}). It takes no include roots, even
	 * when the diff does: `git add` fails on a pathspec element that matches nothing, and the copy it writes is
	 * discarded, so recording the whole work tree there carries nothing the diff's pathspec leaves out.
	 */
	static readonly intentToAdd = (exclude: ReadonlyArray<string> = []): GitInvocation =>
		git(["-c", "core.splitIndex=false", "add", "--intent-to-add", "--", ...workTreePathspec(exclude)]);

	/**
	 * `git -c core.splitIndex=false diff --binary --full-index <fixed format flags> <ref> -- (:/ | :(top,literal)<root>...) [:(exclude,top,glob)<pattern>...]`
	 * — the working tree's changes against `ref`, as a patch `git apply` takes back, binary files included.
	 *
	 * @remarks
	 * Every flag that pins the patch format is spelled, so no configuration changes it: `-U3` (`diff.context=0`
	 * would write hunks plain `git apply` refuses away from the end of a file), `--no-color`,
	 * `--no-ext-diff` and `--no-textconv` (an external diff, a textconv or colour would make the output unappliable),
	 * `--src-prefix=a/ --dst-prefix=b/` (`diff.noprefix` and `diff.mnemonicPrefix` would move the paths `apply -p1`
	 * strips), `--no-relative` (`diff.relative` would drop paths outside the working directory), `--find-renames`
	 * (`diff.renames` decides otherwise; a rename lets a three-way apply carry an edit across one), and
	 * `--submodule=short` (`diff.submodule=log` writes a log no apply reads). `--full-index` names each blob
	 * by its full object id, which `apply --3way` needs to find the preimage.
	 *
	 * Each `exclude` pattern becomes `:(exclude,top,glob)<pattern>`: relative to the work tree's root whatever the
	 * working directory, and matched as a glob, where `*` stops at `/` and `**` crosses it (`**\/index.md` is every
	 * `index.md`, `docs` is the directory and everything under it).
	 *
	 * With `include`, the positive pathspec is one `:(top,literal)<root>` per root in place of `:/`: a root is a path
	 * relative to the work tree's root, matched literally (no glob character is special), naming one file or a
	 * directory and everything under it. Include narrows first and exclude subtracts from what it kept: a path
	 * travels when it is under some root and matches no exclude pattern. An empty `include` would leave only exclude
	 * elements, which git reads as the whole tree less them, so the service refuses one before it builds the command.
	 */
	static readonly workTreePatch = (
		ref: string,
		exclude: ReadonlyArray<string> = [],
		include?: ReadonlyArray<string>,
	): GitInvocation =>
		git([
			"-c",
			"core.splitIndex=false",
			"diff",
			"--binary",
			"--full-index",
			"-U3",
			"--no-color",
			"--no-ext-diff",
			"--no-textconv",
			"--src-prefix=a/",
			"--dst-prefix=b/",
			"--no-relative",
			"--find-renames",
			"--submodule=short",
			ref,
			"--",
			...workTreePathspec(exclude, include),
		]);

	/**
	 * Mutating: `git apply --whitespace=nowarn [--3way] [--index] [--check] [-R]` — applies the patch fed on stdin to
	 * the working tree, and with `index` to the index as well. `threeWay` falls back to a three-way merge where the
	 * patch does not apply as it stands, which implies `--index` (git's rule). `check` writes nothing: git only says
	 * whether the patch would apply. `reverse` applies the patch backwards (`-R`), undoing it.
	 *
	 * @remarks
	 * `--whitespace=nowarn` is pinned so `apply.whitespace` (`error`, `fix`) neither refuses nor rewrites a patch:
	 * the patch is replayed exactly. The patch rides stdin as bytes, never argv, so its text cannot become an
	 * option.
	 */
	static readonly apply = (
		patch: string | Uint8Array,
		threeWay = false,
		index = false,
		check = false,
		reverse = false,
	): GitInvocation =>
		git(
			[
				"apply",
				"--whitespace=nowarn",
				...(threeWay ? ["--3way"] : []),
				...(index ? ["--index"] : []),
				...(check ? ["--check"] : []),
				...(reverse ? ["-R"] : []),
			],
			patch,
		);

	/**
	 * Mutating: `git <args>` — an argv the caller wrote whole, for a subcommand no other constructor builds, with
	 * `stdin` fed to it when given. `args[0]` is the subcommand. Nothing is validated here, as on every constructor;
	 * `Git.raw` refuses an argv whose first argument is not a subcommand name.
	 *
	 * @remarks
	 * Every argument past the subcommand is masked in `redactedArgs` the way a remote address is (a URL's userinfo
	 * reads `<redacted>@`), since any of them may be one; an argument that holds no credential is stored as written.
	 */
	static readonly raw = (args: ReadonlyArray<string>, stdin?: string | Uint8Array): GitInvocation =>
		git(
			args.map((arg, index) => (index === 0 ? arg : secretUrl(arg))),
			stdin,
		);

	/**
	 * `git apply --numstat -z [-R]` — the paths the patch fed on stdin covers, one NUL-terminated
	 * `<added>\t<deleted>\t<path>` record each (`-\t-` for a binary file), applying nothing.
	 *
	 * @remarks
	 * The path is the one the patch leaves behind (a rename's new name, a deletion's own name), or with `reverse`
	 * the one its reversal does. `-z` prints each path verbatim, so one holding a newline or a quote survives.
	 */
	static readonly applyNumstat = (patch: string | Uint8Array, reverse = false): GitInvocation =>
		git(["apply", "--numstat", "-z", ...(reverse ? ["-R"] : [])], patch);

	/**
	 * `git --no-replace-objects cat-file --batch-check` fed `object` on stdin — whether `object` names an object,
	 * and its id, type and size (`<oid> <type> <size>`), or `<object> missing`.
	 *
	 * @remarks
	 * The name rides stdin, never argv, so it cannot become an option, and a name that resolves to nothing is an
	 * answer rather than a failure. `--no-replace-objects` reads the object itself, never a `refs/replace/` stand-in.
	 */
	static readonly objectInfo = (object: string): GitInvocation =>
		git(["--no-replace-objects", "cat-file", "--batch-check"], `${object}\n`);

	/**
	 * `git --no-replace-objects cat-file --batch` fed `object` on stdin — the object's `<oid> <type> <size>` line,
	 * then its raw content and a newline, or `<object> missing`.
	 *
	 * @remarks
	 * The content is the object's bytes as stored, undecoded. git does not check them against the id here; the
	 * `Git.readObject` member does. `--no-replace-objects` reads the object itself, never a `refs/replace/` stand-in.
	 */
	static readonly readObject = (object: string): GitInvocation =>
		git(["--no-replace-objects", "cat-file", "--batch"], `${object}\n`);

	/**
	 * Mutating: only with `write`. `git hash-object -t <type> [-w] [--path=<path>] --stdin` — the id git gives the
	 * content fed on stdin as an object of `type`, written to the object database only with `write`.
	 *
	 * @remarks
	 * Content from stdin is hashed as it is, with no filter and no end-of-line conversion, unless `path` is given:
	 * git then converts it as it would a file at that path (`.gitattributes`, `core.autocrlf`), so the id is the one
	 * `git add` would record. git refuses a commit, tree or tag whose format is malformed.
	 */
	static readonly hashObject = (
		content: string | Uint8Array,
		type: "blob" | "commit" | "tree" | "tag" = "blob",
		write = false,
		path?: string,
	): GitInvocation =>
		git(
			[
				"hash-object",
				"-t",
				type,
				...(write ? ["-w"] : []),
				...(path !== undefined ? [`--path=${path}`] : []),
				"--stdin",
			],
			content,
		);

	/**
	 * Mutating: only with `write`. `git hash-object -t blob [-w] -- <path>` — the blob id of the file at `path`,
	 * converted as `git add` would convert it, written to the object database only with `write`.
	 *
	 * @remarks
	 * git opens `path` through a symbolic link; `Git.hashFile` hashes a link's target text instead, as the index
	 * records a link.
	 */
	static readonly hashFile = (path: string, write = false): GitInvocation =>
		git(["hash-object", "-t", "blob", ...(write ? ["-w"] : []), "--", path]);

	/**
	 * Mutating: writes the index git selects. `git update-index -z --index-info` fed one
	 * `<mode> <oid>\t<path>` record per entry on stdin, NUL-terminated — sets each path's index entry to that mode
	 * and object id, or removes it when `mode` is `0` (git then ignores the id, which must still be a full one).
	 *
	 * @remarks
	 * git checks neither that the object exists nor that the working file holds it: the entry carries no stat data
	 * until {@link GitCommand.refreshIndex} compares the file. Paths are relative to the work tree's root and ride
	 * stdin, never argv. `Git.checkoutExpecting` runs it against a private copy of the index.
	 */
	static readonly indexInfo = (
		entries: ReadonlyArray<{ readonly path: string; readonly mode: string; readonly oid: string }>,
	): GitInvocation =>
		git(
			["update-index", "-z", "--index-info"],
			entries.map(({ path, mode, oid }) => `${mode} ${oid}\t${path}${NUL}`).join(""),
		);

	/**
	 * Mutating: writes the index git selects. `git update-index -q --really-refresh` — compares every index entry
	 * with its working file and records the file's stat data on each entry whose content, mode and kind match.
	 *
	 * @remarks
	 * An entry with no stat data is compared by content: git hashes the file as `git add` would (a symbolic link
	 * is compared with the stored blob of its target, which must exist). `--really-refresh` also reads entries
	 * marked assume-unchanged; `-q` keeps a differing entry from being an error, so the answer is read with
	 * {@link GitCommand.modifiedFiles}.
	 */
	static readonly refreshIndex = (): GitInvocation => git(["update-index", "-q", "--really-refresh"]);

	/**
	 * `git ls-files --modified --deleted -t -z --full-name -- :/` — every index entry whose working file differs
	 * from it (`C <path>`) or is missing (`R <path>`, which git lists as `C` too), NUL-terminated, root-relative.
	 */
	static readonly modifiedFiles = (): GitInvocation =>
		git(["ls-files", "--modified", "--deleted", "-t", "-z", "--full-name", "--", ":/"]);

	/**
	 * Mutating: writes the index git selects, never the work tree. `git read-tree <tree-ish>` — replaces the
	 * index's entries with the tree's.
	 */
	static readonly readTree = (tree: string): GitInvocation => git(["read-tree", tree]);

	/**
	 * Mutating: writes tree objects into the object database. `git write-tree --missing-ok` — the id of the tree
	 * the index git selects describes, without requiring that each entry's blob exists.
	 */
	static readonly writeTree = (): GitInvocation => git(["write-tree", "--missing-ok"]);

	/**
	 * Mutating: `git read-tree -m -u --index-output=<indexOutput> <from> <to>` — a two-way merge of the index git
	 * selects from the tree `from` to the tree-ish `to`, updating the working tree, with the resulting index
	 * written to `indexOutput`.
	 *
	 * @remarks
	 * git's own switch between two trees, with no `HEAD` move: every path that differs between `from` and `to` is
	 * rewritten only when its index entry is `from`'s and its working file still matches that entry's stat data
	 * (unpack-trees.c `verify_uptodate`), and an untracked file in the way of a path `to` adds refuses the whole
	 * move before anything is written. git reports the first such path and stops.
	 */
	static readonly readTreeSwitch = (from: string, to: string, indexOutput: string): GitInvocation =>
		git(["read-tree", "-m", "-u", `--index-output=${indexOutput}`, from, to]);

	/**
	 * `git -c grep.fallbackToNoIndex=false grep -n -z -I --no-color --no-column --full-name --no-recurse-submodules [--untracked] -E -e <marker pattern> -- (:/ | :(top,literal)<path>...)`
	 * — every line of a tracked file's working copy that opens with a conflict marker: seven `<`, `=`, `>` or `|`,
	 * then whitespace or the end of the line. One `<path>\0<line>\0<text>\n` record each.
	 *
	 * @remarks
	 * `untracked` also reads the untracked files git does not ignore. `-I` skips binary files. Every flag a `grep.*`
	 * setting could change is spelled (`--no-column`, `--full-name`, `-E`), and `grep.fallbackToNoIndex` is pinned off
	 * so a directory outside any repository is refused, not searched. With `paths`, each is a path relative to the
	 * work tree's root, matched literally: one file, or a directory and everything under it.
	 */
	static readonly conflictMarkers = (paths?: ReadonlyArray<string>, untracked = false): GitInvocation =>
		git([
			"-c",
			"grep.fallbackToNoIndex=false",
			"grep",
			"-n",
			"-z",
			"-I",
			"--no-color",
			"--no-column",
			"--full-name",
			"--no-recurse-submodules",
			...(untracked ? ["--untracked"] : []),
			"-E",
			"-e",
			CONFLICT_MARKER_PATTERN,
			"--",
			...workTreePathspec([], paths),
		]);
}

/** git's own conflict-marker rule as a POSIX extended regexp: the marker character seven times, then whitespace or the line's end. */
const CONFLICT_MARKER_PATTERN = "^(<<<<<<<|=======|>>>>>>>|\\|\\|\\|\\|\\|\\|\\|)([[:space:]]|$)";

/**
 * The whole work tree as a pathspec, or with `include` only each root matched literally from the work tree's root,
 * less each exclude pattern, root-relative and matched as a glob.
 */
const workTreePathspec = (exclude: ReadonlyArray<string>, include?: ReadonlyArray<string>): ReadonlyArray<string> => [
	...(include === undefined ? [":/"] : include.map((root) => `:(top,literal)${root}`)),
	...exclude.map((pattern) => `:(exclude,top,glob)${pattern}`),
];
