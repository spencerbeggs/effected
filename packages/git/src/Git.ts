import * as AtomicFile from "@effected/files/AtomicFile";
import * as ByteOrderMark from "@effected/source/ByteOrderMark";
import * as SpanVeil from "@effected/telemetry/SpanVeil";
import * as ByteSize from "effect/ByteSize";
import * as Clock from "effect/Clock";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { dual } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as SynchronizedRef from "effect/SynchronizedRef";
import { ConflictMarker } from "./ConflictMarker.js";
import { conflictMarkerKind } from "./conflict-marker.js";
import type {
	GitConfigScope,
	GitIgnoreSubmodules,
	GitInvocation,
	GitRecurseSubmodules,
	GitUntrackedFilesMode,
} from "./GitCommand.js";
import { GitCommand } from "./GitCommand.js";
import { GitFile } from "./GitFile.js";
import { Gitmodules, GitmodulesEntry } from "./Gitmodules.js";
import { GitPatch, GitPatchEntry } from "./GitPatch.js";
import { GitRemote } from "./GitRemote.js";
import type { GitRunOptions, GitUntrustedOptions } from "./GitRunOptions.js";
import {
	CurrentRunOptions,
	configCount,
	configEnv,
	isUntrusted,
	mergeRunOptions,
	untrustedMode,
} from "./GitRunOptions.js";
import { GitVersion } from "./GitVersion.js";
import {
	hasDosDrivePrefix,
	isIncludeKey,
	pinRefusedRepositoryKeys,
	refusedRepositoryKeys,
} from "./internal/allowList.js";
import { maskCredentialsInText, maskUserinfoAnywhere } from "./internal/redact.js";
import { REPOSITORY_ENV_VARS } from "./internal/repositoryEnv.js";
import type { Collected } from "./internal/run.js";
import { runCollected } from "./internal/run.js";
import { CurrentBeforeSpawn, CurrentSpawnTrace, SPAWN_CWD_VAR } from "./internal/spawnTrace.js";
import { tail } from "./internal/tail.js";
import { Attr, isRelativePath } from "./internal/telemetry.js";

/** DEL, built at run time: a bundler may print a control-character escape into a bundle as a raw byte. */
const DEL = String.fromCodePoint(0x7f);

/** NUL, built at run time: a bundler may print a `\0` escape as a raw byte, which makes git read a bundle as binary. */
const NUL = String.fromCodePoint(0);

/** git's own ceiling: a run that has not answered in 30s is not going to. */
const GIT_TIMEOUT = Duration.seconds(30);

/**
 * The environment EVERY `Git` invocation is spawned with. A network-touching
 * member adds one more key on top, resolved per call — see {@link sshEnv}.
 *
 * @remarks
 * These live here, next to `classify` and `GIT_TIMEOUT`, because they exist
 * to serve them — not on the pure `GitCommand` constructors, which carry no
 * run-time context at all.
 *
 * - `LC_ALL=C` — `classify` matches untranslated stderr text (`"not a git
 *   repository"`, `"unknown revision"`). A localized message silently
 *   misclassifies into `GitCommandError` instead of the typed domain error.
 * - `GIT_TERMINAL_PROMPT=0` — git's own credential prompt. Without it a
 *   network-touching member against a credential-requiring remote blocks
 *   until `GIT_TIMEOUT` fires.
 * - `GIT_ASKPASS=""` — the askpass chain, which `GIT_TERMINAL_PROMPT=0` does
 *   NOT close. Probed against git 2.55: an empty `GIT_ASKPASS` is a hard
 *   stop, not a fall-through — it suppresses a configured `core.askPass` and
 *   `SSH_ASKPASS` too, so this single key closes all three routes to a
 *   blocking credential dialog.
 * - `SSH_ASKPASS_REQUIRE="never"` — defense in depth for the ssh path. With
 *   `BatchMode=yes` below, `ssh` never asks and never reaches an askpass
 *   helper; this still matters for an ssh command {@link withBatchMode}
 *   declines to touch.
 */
const BASE_ENV = {
	LC_ALL: "C",
	GIT_TERMINAL_PROMPT: "0",
	GIT_ASKPASS: "",
	SSH_ASKPASS_REQUIRE: "never",
} as const;

/**
 * `ssh` reads a key passphrase and a host-key confirmation from `/dev/tty`
 * DIRECTLY, so neither `GIT_TERMINAL_PROMPT` nor any askpass pin reaches
 * them; `-o BatchMode=yes` is the only lever that makes `ssh` fail instead of
 * block. Probed against OpenSSH under a real pty: with the askpass chain
 * closed but no `BatchMode`, a first-contact host key hangs indefinitely;
 * with `BatchMode=yes` the same call fails immediately with `"Host key
 * verification failed."`.
 */
const BATCH_MODE = "-o BatchMode=yes";

/**
 * Matches an ssh command this package is willing to append an option to: the
 * program's basename is `ssh`, mirroring git's own basename-driven variant
 * detection.
 */
const OPENSSH_PROGRAM = /(?:^|[\\/])ssh(?:\.exe)?$/i;

/**
 * `ssh.variant` / `GIT_SSH_VARIANT` values under which this package is willing
 * to treat the command as OpenSSH. `auto` means "infer from the basename",
 * which is the inference {@link OPENSSH_PROGRAM} performs.
 *
 * @remarks
 * This exists because the basename inference is OVERRIDABLE, and the override
 * silently changes the argument grammar. Verified against git 2.55: a program
 * literally named `ssh` with `ssh.variant=plink` set is invoked with plink's
 * `-P` rather than OpenSSH's `-p`, and without `-o SendEnv=...`. Appending
 * `-o BatchMode=yes` to that would break an invocation that worked before.
 *
 * It is an allow-list, and so **deliberately narrower than git**, which
 * resolves any UNRECOGNIZED value to OpenSSH rather than rejecting it — also
 * verified against git 2.55, where `ssh.variant=openssh` and an outright typo
 * both produce the OpenSSH grammar. Two divergences follow, and both forgo
 * the pin rather than corrupt a command, which is the direction to err in:
 * a misspelled variant declines here where git would have accepted it, and a
 * set-but-empty `GIT_SSH_VARIANT` — which git reads as "OpenSSH, and skip the
 * config entirely" — is treated here as absent, so a `plink` in the config
 * can still decline it. Widening this to a deny-list of the known non-OpenSSH
 * variants would match git exactly today, at the cost of appending blindly to
 * whatever variant git adds next.
 */
const OPENSSH_VARIANTS = new Set(["", "auto", "ssh"]);

/**
 * Whether an ssh command line already decides `BatchMode` for itself.
 *
 * @remarks
 * Deliberately matches `BatchMode` only where it is an OPTION — after a `-o`,
 * with or without intervening space or quoting, and taking either the
 * `Key=value` or the `"Key value"` spelling `ssh -o` accepts. A bare
 * occurrence of the word does not count: `ssh -F /tmp/BatchMode` names a
 * config file and decides nothing, and treating it as a decision would skip
 * the pin for a caller who never asked to be prompted.
 *
 * A miss in the other direction is harmless, which is why this errs toward
 * matching less: because OpenSSH honors the first value obtained, appending
 * after a spelling this does not recognize is inert rather than overriding —
 * the caller's own value still wins.
 */
const DECIDES_BATCH_MODE = /(?:^|\s)-o\s*["']?\s*BatchMode\s*[=\s]/i;

/**
 * The program an ssh command line invokes, as git's shell would see it.
 *
 * @remarks
 * `GIT_SSH_COMMAND` is interpreted by the shell, so the program may be
 * QUOTED to carry spaces — `"/opt/my tools/ssh" -i key` is a working setup
 * (verified against git 2.55). Splitting on whitespace alone would read that
 * as `"/opt/my`, fail to recognize ssh, and silently skip the pin.
 *
 * This is quote-aware, not shell-aware: it does not expand variables, honor
 * escapes, or handle a command built by shell operators. Anything it cannot
 * read confidently comes back `undefined` and the caller's command is left
 * strictly alone — the safe direction, since declining only forgoes the new
 * protection where mangling would break a working remote.
 */
const sshProgram = (command: string): string | undefined => {
	const quote = command[0];
	if (quote === '"' || quote === "'") {
		const closing = command.indexOf(quote, 1);
		return closing === -1 ? undefined : command.slice(1, closing);
	}
	return command.split(/\s+/)[0];
};

/**
 * Appends `-o BatchMode=yes` to an ssh command line, or declines.
 *
 * @remarks
 * Declining is the important half, and it covers two cases where appending
 * would do harm rather than good:
 *
 * - **The program is not OpenSSH.** `plink` (PuTTY) has no `-o KEY=VALUE`
 *   form at all — its non-interactive switch is `-batch` — so appending two
 *   tokens breaks a previously working setup outright instead of degrading.
 *   The same goes for a wrapper script taking positional arguments. git
 *   itself dispatches on the program's basename; this mirrors that, and
 *   anything unrecognized is left strictly alone.
 * - **The caller already decides `BatchMode`.** OpenSSH takes the FIRST value
 *   obtained for a repeated option (`ssh_config(5)`; verified against
 *   OpenSSH 10.3 with `ssh -G`), so an append after the caller's own
 *   `-o BatchMode=no` is silently inert. Rather than pretend otherwise, the
 *   caller's decision stands and no pin is applied — a caller who explicitly
 *   asked to be prompted owns the resulting wait.
 */
const withBatchMode = (command: string): Option.Option<string> => {
	const trimmed = command.trim();
	const program = sshProgram(trimmed);
	if (program === undefined || !OPENSSH_PROGRAM.test(program) || DECIDES_BATCH_MODE.test(trimmed)) {
		return Option.none();
	}
	return Option.some(`${trimmed} ${BATCH_MODE}`);
};

/**
 * The spawn environment for a network-touching member: {@link BASE_ENV} plus
 * a `GIT_SSH_COMMAND` carrying `BatchMode`, when there is an ssh command
 * worth pinning.
 *
 * @remarks
 * `resolved` is the ssh COMMAND git would have used if this package pinned
 * nothing. Resolving it first is what makes the pin additive rather than
 * destructive: a pinned environment key wins over the merged parent
 * environment AND over `core.sshCommand` and `GIT_SSH` in git's own
 * precedence order, so pinning a bare `ssh` would silently discard a
 * configured identity file and turn "prompts for a passphrase" into "cannot
 * reach the remote at all" — a worse failure than the one being fixed, and
 * the one this design set out to avoid.
 *
 * `GIT_SSH` never reaches here, deliberately. It is the third rung of that
 * precedence order (`GIT_SSH_COMMAND` > `core.sshCommand` > `GIT_SSH` > plain
 * `ssh`, verified against git 2.55), but it names a PROGRAM and supports no
 * arguments — appending to it would have git invoke a program of that literal
 * name. So when `GIT_SSH` is the deciding rung, {@link Git.layer}'s resolution
 * declines to pin at all rather than displace it, exactly as it declines for
 * plink. `GIT_TERMINAL_PROMPT` and `GIT_ASKPASS` still apply to those callers;
 * only the ssh-level pin is skipped.
 */
const sshEnv = (resolved: string): Record<string, string> =>
	Option.match(withBatchMode(resolved), {
		onNone: () => ({ ...BASE_ENV }),
		onSome: (pinned) => ({ ...BASE_ENV, GIT_SSH_COMMAND: pinned }),
	});

/** The lines git prints after a failed conversation with a remote, whatever the cause (connect.c, pkt-line.c). */
const TRANSPORT_TRAILERS: ReadonlySet<string> = new Set([
	"fatal: Could not read from remote repository.",
	"fatal: the remote end hung up unexpectedly",
]);

/** Whether `line` is one git (or ssh) prefixes as a diagnostic: `fatal:`, `error:` or `ssh:`. */
const isGitDiagnostic = (line: string): boolean =>
	line.startsWith("fatal:") || line.startsWith("error:") || line.startsWith("ssh:");

/**
 * Whether `line` is a generic trailer git prints after the line that says why: a transport trailer, or a submodule
 * clone's `fatal: clone of '<url>' into submodule path '<path>' failed` (builtin/submodule--helper.c
 * `clone_submodule`, printed last whatever made the clone fail).
 */
const isTrailer = (line: string): boolean =>
	TRANSPORT_TRAILERS.has(line) ||
	(line.startsWith("fatal: clone of '") && line.includes("' into submodule path '") && line.endsWith("' failed"));

/**
 * git ran and failed in a way that is not one of the recognized domain cases
 * ({@link NotARepositoryError} / {@link UnknownRefError}), or the spawn itself
 * failed before git could run at all.
 *
 * @remarks
 * `exitCode` and `stderr` are populated when git actually ran. `detail`
 * carries a human-readable explanation whenever the failure is not summed up
 * by an exit code: an absorbed spawn-level `PlatformError`, a per-run timeout,
 * a pre-spawn guard refusal, or output git produced that the member could not
 * parse. `kind` discriminates a pre-spawn guard rejection (`"refused"`) from a
 * genuine git failure (`"failed"`) structurally, so composed retry/fallback
 * logic never has to parse the prose in `message` or `detail`.
 *
 * **`message` never carries what git printed.** It names the redacted argv,
 * the cwd and the exit code (or the output-free `display` sentence when git did
 * not run or its answer could not be used), and never `stderr` or `detail`:
 * `detail` can quote git's own answer, and a message is what every log line and
 * span exporter renders. Read `stderr` and `detail` on purpose, or call
 * {@link GitCommandError.messageWithOutput} for the message with their tail. A
 * consumer forwarding the underlying reason maps `detail` through when it is
 * set; when it is absent, git ran and failed, and `exitCode` and `stderr` are
 * the data to forward. Note that `detail` may be set after git ran
 * and exited successfully (e.g. `Git.log` sets `detail: "unparseable log output: …"`
 * with `kind: "failed"`), so routing on `detail !== undefined` rather than
 * assuming git never started is the correct consumer boundary.
 *
 * @public
 */
export class GitCommandError extends Schema.TaggedError<GitCommandError>()("GitCommandError", {
	/**
	 * Discriminates a pre-spawn guard rejection from a genuine git failure.
	 * `"refused"` — a pre-spawn guard (an option-like ref) rejected the
	 * invocation and no process was ever spawned. `"failed"` — git actually ran
	 * and exited non-zero, or the spawn/IO itself failed. Composed retry/fallback
	 * logic routes on this instead of matching `detail` prose.
	 */
	kind: Schema.Literals(["refused", "failed"]),
	/**
	 * The REDACTED argument vector, without the leading `git`.
	 *
	 * Sensitive positionals — config values, a URL's embedded userinfo — are
	 * already masked by the constructor's redaction mask before this error is
	 * constructed (`configSet`'s value reads `<redacted>`; a
	 * `https://user:token@host/...` remote keeps everything but its
	 * `userinfo@`). The raw argv is never persisted in an error value, and
	 * `message` renders this redacted vector.
	 */
	args: Schema.Array(Schema.String),
	/** The working directory the command ran in. */
	cwd: Schema.String,
	/** git's exit code, when it produced one. */
	exitCode: Schema.optionalKey(Schema.Number),
	/**
	 * git's stderr, captured under `LC_ALL=C`, with credential-shaped tokens
	 * masked (`//u:tok@h/r` reads `//<redacted>@h/r`): git echoes a remote it
	 * could not parse, token included. Classification reads the raw stream;
	 * only the stored copy is masked.
	 */
	stderr: Schema.String,
	/**
	 * A human-readable reason, set whenever an exit code does not sum up the
	 * failure: an absorbed spawn failure, a timeout, a pre-spawn guard refusal,
	 * or output git produced that the member could not parse. It can quote
	 * that output, so `message` never renders it;
	 * {@link GitCommandError.messageWithOutput} does, when stderr is empty.
	 */
	detail: Schema.optionalKey(Schema.String),
	/**
	 * Why a remote refused access, when git's stderr says so: `"authentication"`
	 * (credentials were demanded and none were usable, a prompt included, since
	 * every `Git` spawn runs with prompts disabled), `"not-found"` (the remote
	 * answered that the repository does not exist) or `"unreachable"` (the host
	 * could not be resolved or connected to). Absent for every other failure,
	 * and for every member but `clone`, `fetch`, `fetchAny`, `fetchRefspecs`,
	 * `fetchUnshallow`, `lsRemote`, `submoduleAdd` and `submoduleUpdate`.
	 *
	 * @remarks
	 * A field rather than a new error class, so a `catchTag("GitCommandError")`
	 * written before it existed still sees every failure it saw. It is read
	 * from git's text under `LC_ALL=C`, so it is as good as git's wording: a
	 * host that hides a private repository behind an authentication challenge
	 * (GitHub does for an anonymous `https` request) reads as
	 * `"authentication"`, and an unknown remote NAME reads as `"not-found"`,
	 * because git prints the same `does not appear to be a git repository` for
	 * both. A timeout and a spawn failure carry no `access`.
	 *
	 * A TLS failure (a certificate git cannot verify, an intercepting proxy, a
	 * failed handshake) carries no `access` either, deliberately: the host
	 * answered, so it is not `"unreachable"`, and it is a configuration fault to
	 * fix rather than a remote to report unavailable.
	 */
	access: Schema.optionalKey(Schema.Literals(["authentication", "not-found", "unreachable"])),
	/**
	 * Which pre-spawn refusal this is, when a caller may need to act on it:
	 * `"work-tree-moved"` — untrusted mode refused because the repository's own
	 * configuration (`core.worktree`) moved its work tree away from the
	 * directory holding its `.git`, outside the working directory or to an
	 * ancestor of it. `"repository-config"` — untrusted mode refused because
	 * the repository's own configuration (local or worktree scope) holds a key
	 * outside the mode's allow-list, or an allowed key with a refused value
	 * (an include directive among them), named in `keys`.
	 * `"repository-local-remote"` — untrusted mode refused a `push` whose
	 * destination the repository's own configuration chose (a remote's `url`
	 * or `pushurl`, or an `insteadOf` / `pushInsteadOf` rewrite) and which is a
	 * local path or `file://` URL: git runs the receiving repository's hooks
	 * there, under its own config. Only ever set
	 * with `kind: "refused"`, and absent on every other refusal and failure.
	 *
	 * @remarks
	 * A field rather than a new error class, as with `access`, so a
	 * `catchTag("GitCommandError")` written before it existed still sees the
	 * refusal; route on it instead of on `detail` text.
	 */
	reason: Schema.optionalKey(Schema.Literals(["work-tree-moved", "repository-config", "repository-local-remote"])),
	/**
	 * The repository config keys that made untrusted mode refuse, as git lists
	 * them (`core.fsmonitor`, `include.path`, `includeif.gitdir:/x/.path`), each
	 * once, sorted; never a value, and a credential git kept in a key's
	 * subsection (`url.https://user:token@host/.insteadof`) is masked as
	 * `GitRemote.redactText` masks it. Set only with `reason: "repository-config"`.
	 */
	keys: Schema.optionalKey(Schema.Array(Schema.String)),
	/**
	 * The work tree git found, as git printed it, when untrusted mode refused it. Set only with
	 * `reason: "work-tree-moved"`. An absolute path: it is kept out of `message`, `detail` and `display`.
	 */
	workTree: Schema.optionalKey(Schema.String),
	/**
	 * What this package says about the failure with every path, argument value and line of git's text left out: the
	 * text `display` answers. Every error the `Git` service builds sets it; an error built elsewhere may leave it out,
	 * and `display` then derives a line from the structured fields.
	 */
	displayDetail: Schema.optionalKey(Schema.String),
}) {
	/**
	 * Renders the invocation and its failure into a one-line message: the redacted argv, the working directory, and
	 * the exit code (with the access reading when `access` is set) when git ran and failed, or the `display` sentence
	 * otherwise. Never git's `stderr` or the `detail`, which can quote what git printed; an untrusted-mode refusal
	 * (`reason` set) is its `display` sentence alone, with no directory.
	 *
	 * @remarks
	 * The message is also what a span's stand-in error renders (see {@link Git.standIn}), so it reads only fields the
	 * stand-in keeps. A caller that wants git's text in its own log line asks for
	 * {@link GitCommandError.messageWithOutput}. Show `display` instead where the text reaches a model or another user:
	 * the message still names the working directory and the arguments.
	 */
	override get message(): string {
		// An untrusted-mode refusal comes from a discovery read the caller never ran, in a repository whose path is the
		// caller's to keep: neither the read nor the directory is named.
		if (this.reason !== undefined) return this.display;
		const invocation = `git ${this.args.join(" ")} in ${this.cwd}`;
		if (this.exitCode === undefined || this.exitCode === 0) return `${invocation}: ${this.display}`;
		const failed = `${invocation} failed (exit ${this.exitCode})`;
		return this.access === undefined ? failed : `${failed}: ${ACCESS_DISPLAY[this.access]}`;
	}

	/**
	 * The `message` followed by the last 2000 characters of git's `stderr`, or of `detail` when stderr holds no text,
	 * for a caller that writes the failure to its own log.
	 *
	 * @remarks
	 * The same shape as `@effected/commands`' `CommandFailedError.messageWithOutput`. The stderr is the stored copy,
	 * so credential-shaped tokens are already masked; it is still whatever git, ssh or the server wrote, so it belongs
	 * only where the caller chose to put it.
	 */
	messageWithOutput(): string {
		const output = this.stderr.trim() ? this.stderr : this.detail?.trim() ? this.detail : undefined;
		return output === undefined ? this.message : `${this.message}:\n${tail(output)}`;
	}

	/**
	 * The line of `stderr` that says why git refused, as git (or ssh, or the
	 * server) wrote it, prefix included, or `undefined` when no line does (a
	 * timeout, a spawn failure, a pre-spawn refusal, or a failure git explained
	 * otherwise).
	 *
	 * @remarks
	 * Two rules, in order:
	 *
	 * 1. **With `access` set**, the line that reads as that refusal: the first
	 *    line beginning `fatal:`, `error:` or `ssh:` that does, else the first
	 *    line of any shape that does (OpenSSH's unprefixed
	 *    `git@host: Permission denied (publickey).`, GitHub's
	 *    `ERROR: Repository not found.` over ssh, a `remote:` line). So it is the
	 *    same line the `access` reading was taken from, wherever git printed it.
	 * 2. **Otherwise**, the last line beginning `fatal:`, `error:` or `ssh:`.
	 *
	 * Rule 2 passes over the lines git prints after the one that says why, when
	 * an earlier line qualifies:
	 * `fatal: Could not read from remote repository.` and
	 * `fatal: the remote end hung up unexpectedly` (every failed conversation
	 * with a remote ends with one), and
	 * `fatal: clone of '<url>' into submodule path '<path>' failed` (every
	 * failed `submoduleAdd` or `submoduleUpdate` clone ends with it). A trailer
	 * alone is still the answer. Under rule 2 a `remote:` line (the server's own
	 * text) is never picked; it stays in `stderr`.
	 *
	 * Derived from the stored `stderr` at read time, so it is already masked
	 * the way `stderr` is (a remote's `userinfo@` reads `<redacted>@`) and it
	 * adds nothing to the encoded error. Paths in it are left as git printed
	 * them, absolute ones included.
	 */
	get refusal(): string | undefined {
		const lines = this.stderr.split("\n").map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line));
		if (this.access !== undefined) {
			const access = this.access;
			const matching = lines.filter((line) => accessOfLine(line) === access);
			const line = matching.find(isGitDiagnostic) ?? matching[0];
			if (line !== undefined) return line;
		}
		const diagnostics = lines.filter(isGitDiagnostic);
		return diagnostics.findLast((line) => !isTrailer(line)) ?? diagnostics.at(-1);
	}

	/**
	 * A one-line account of the failure that is safe to show: it never holds git's stderr, an absolute path, the
	 * working directory or an argument's value. `message` is for the developer who ran the call; this is for a model,
	 * a log line or another user.
	 *
	 * @remarks
	 * It is `displayDetail` when the error carries one, which every error the `Git` service builds does: a fixed
	 * sentence for a refusal, a spawn failure, a timeout or an answer that could not be used, and
	 * `git <subcommand> failed (exit <n>)` when git ran and failed, followed by the access reading when `access` is
	 * set. Otherwise it is derived from `kind`, `reason`, `exitCode`, `access` and the subcommand alone. The
	 * subcommand is named only when it is a plain lowercase word, so an argument is never echoed. Read `keys`,
	 * `refusal`, `stderr` and `detail` for the data this leaves out.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * // Report a failed fetch to a model without the checkout's path or git's own text.
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   return yield* git.fetch("/work/notes").pipe(
	 *     Effect.as("fetched"),
	 *     Effect.catchTag("GitCommandError", (error) => Effect.succeed(error.display)),
	 *   );
	 * });
	 * ```
	 */
	get display(): string {
		return this.displayDetail ?? displayOf(this);
	}
}

/**
 * A subcommand name: a lowercase word, so never an option of `git` itself, a path or a value. `Git.raw` accepts
 * nothing else as its first argument, and a display line names nothing else of an argv.
 */
const isSubcommandName = (word: string | undefined): word is string =>
	word !== undefined && /^[a-z][a-z0-9-]*$/.test(word);

/** `git <subcommand>` when the argv names a plain one (past leading `-c` pairs), else `git`. */
const displayCommand = (args: ReadonlyArray<string>): string => {
	const subcommand = args[subcommandIndex(args)];
	return isSubcommandName(subcommand) ? `git ${subcommand}` : "git";
};

/** What an untrusted-mode refusal says with the paths, keys and addresses left out, by `GitCommandError.reason`. */
const REFUSAL_DISPLAY: Readonly<Record<NonNullable<GitCommandError["reason"]>, string>> = {
	"work-tree-moved": "untrusted mode refused a repository whose work tree is not the directory holding its .git",
	"repository-config": "untrusted mode refused the repository's own configuration",
	"repository-local-remote": "untrusted mode refused a push to a local repository",
};

/**
 * The display line of a failure, from its structured fields alone: never `stderr`, `detail`, `cwd` or an argument
 * past the subcommand word. `GitCommandError.display` answers it for an error that carries no `displayDetail`, and
 * `classify` stores it for a run git failed.
 */
const displayOf = (error: {
	readonly kind: GitCommandError["kind"];
	readonly args: ReadonlyArray<string>;
	readonly exitCode?: number | undefined;
	readonly access?: GitCommandError["access"];
	readonly reason?: GitCommandError["reason"];
}): string => {
	if (error.reason !== undefined) return REFUSAL_DISPLAY[error.reason];
	if (error.kind === "refused") return "the call was refused before git ran";
	const command = displayCommand(error.args);
	if (error.exitCode === undefined) return `${command} could not be run, or its answer could not be used`;
	const failed = `${command} failed (exit ${error.exitCode})`;
	return error.access === undefined ? failed : `${failed}: ${ACCESS_DISPLAY[error.access]}`;
};

/** What each access reading says in a display line. */
const ACCESS_DISPLAY: Readonly<Record<NonNullable<GitCommandError["access"]>, string>> = {
	authentication: "the remote demanded credentials and none were usable",
	"not-found": "the remote repository was not found",
	unreachable: "the remote host could not be reached",
};

/**
 * `cwd` is not inside a git work tree.
 *
 * @public
 */
export class NotARepositoryError extends Schema.TaggedError<NotARepositoryError>()("NotARepositoryError", {
	/** The working directory that is not a git repository. */
	cwd: Schema.String,
}) {
	/** Renders the failing directory into a one-line message. */
	override get message(): string {
		return `not a git repository: ${this.cwd}`;
	}
}

/**
 * `ref` does not resolve to an object in the repository at `cwd`.
 *
 * @public
 */
export class UnknownRefError extends Schema.TaggedError<UnknownRefError>()("UnknownRefError", {
	/** The ref (or ref range) that failed to resolve. */
	ref: Schema.String,
	/** The working directory the ref was resolved against. */
	cwd: Schema.String,
}) {
	/** Renders the unresolvable ref into a one-line message. */
	override get message(): string {
		return `unknown ref '${this.ref}' in ${this.cwd}`;
	}
}

/**
 * `Git.diffFile` found `path` neither at `ref` nor in the index.
 *
 * @public
 */
export class FileNotFoundError extends Schema.TaggedError<FileNotFoundError>()("FileNotFoundError", {
	/** The path that matched nothing. */
	path: Schema.String,
	/** The ref the path was diffed against. */
	ref: Schema.String,
	/** The working directory the diff ran in. */
	cwd: Schema.String,
}) {
	/** Renders the missing path into a one-line message. */
	override get message(): string {
		return `no such file '${this.path}' at '${this.ref}' or in the index of ${this.cwd}`;
	}
}

/**
 * Options for `Git.diffFile`.
 *
 * @public
 */
export interface GitDiffFileOptions extends GitLocateOptions {
	/**
	 * Return `""` for a path found neither at the ref nor in the index, instead
	 * of failing with {@link FileNotFoundError}. Default `false`.
	 */
	readonly allowMissing?: boolean;
}

/**
 * A `git push` was rejected because the remote ref has moved: the classic
 * non-fast-forward rejection (`fetch first` / `non-fast-forward`), or a
 * `--force-with-lease` lease failure (`stale info`).
 *
 * @remarks
 * The typed signal a fetch-then-retry (or rebase-then-retry) fallback
 * branches on — every other push failure stays a {@link GitCommandError}.
 * Only `Git.push` can fail with this error.
 *
 * @public
 */
export class NonFastForwardError extends Schema.TaggedError<NonFastForwardError>()("NonFastForwardError", {
	/** The working directory the push ran in. */
	cwd: Schema.String,
	/** The refspec that was rejected, when the caller passed one. */
	refspec: Schema.optionalKey(Schema.String),
}) {
	/** Renders the rejected push into a one-line message. */
	override get message(): string {
		return this.refspec !== undefined
			? `push of '${this.refspec}' rejected as non-fast-forward in ${this.cwd}`
			: `push rejected as non-fast-forward in ${this.cwd}`;
	}
}

/**
 * A merge-shaped member (`pull`, `stashPop`, `stashApply`) stopped with
 * conflict markers in the working tree.
 *
 * @remarks
 * The typed signal a resolve-or-abort recovery branches on. The conflicted
 * state is REAL: git has already written conflict markers, and (for `pull`)
 * `MERGE_HEAD` is set — the caller owns resolving or aborting. Detection
 * matches git's conflict report, which lands on STDOUT for a merge and on
 * stderr for a rebase-mode pull; both streams are inspected.
 *
 * @public
 */
export class MergeConflictError extends Schema.TaggedError<MergeConflictError>()("MergeConflictError", {
	/** The working directory the merge ran in. */
	cwd: Schema.String,
}) {
	/** Renders the conflicted merge into a one-line message. */
	override get message(): string {
		return `merge conflict in ${this.cwd}: fix conflicts (or abort) before continuing`;
	}
}

/**
 * A merge-shaped operation refused to start because local modifications would
 * be overwritten — git's refusal reads
 * `Your local changes ... would be overwritten by merge`.
 *
 * @remarks
 * The typed "commit or stash first" signal. Unlike {@link MergeConflictError}
 * the working tree is UNTOUCHED — git aborted before changing anything.
 * Only the merge-shaped members (`mergeFastForward`, `pull`, `stashPop`,
 * `stashApply`) can fail with this error.
 *
 * @public
 */
export class DirtyWorktreeError extends Schema.TaggedError<DirtyWorktreeError>()("DirtyWorktreeError", {
	/** The working directory whose local changes blocked the operation. */
	cwd: Schema.String,
}) {
	/** Renders the blocked operation into a one-line message. */
	override get message(): string {
		return `local changes would be overwritten in ${this.cwd}: commit or stash them first`;
	}
}

/**
 * `Git.commitsThatAdd` hit a shallow clone's boundary for `paths` and was not
 * allowed to deepen any further.
 *
 * @remarks
 * In a shallow clone git reports the boundary commit as adding every file it
 * contains, so for these paths the commit that really added them is outside the
 * fetched history. The lookup fails rather than crediting the boundary commit.
 * To recover, pass `deepen` (or raise `deepen.maxRounds`), or run
 * `Git.fetchUnshallow` first.
 *
 * @public
 */
export class ShallowHistoryError extends Schema.TaggedError<ShallowHistoryError>()("ShallowHistoryError", {
	/** The working directory of the shallow clone. */
	cwd: Schema.String,
	/** The paths whose adding commit lies behind the shallow boundary. */
	paths: Schema.Array(Schema.String),
	/** How many `git fetch --deepen` rounds ran before giving up; `0` when deepening was not enabled. */
	rounds: Schema.Number,
}) {
	/** Renders the unresolved paths and the rounds spent into a one-line message. */
	override get message(): string {
		const why =
			this.rounds === 0
				? "deepening is not enabled"
				: `still shallow after ${this.rounds} deepen round${this.rounds === 1 ? "" : "s"}`;
		return `the commit that added ${this.paths.join(", ")} is behind the shallow boundary of ${this.cwd} (${why})`;
	}
}

/**
 * `merge --ff-only` refused: the current branch cannot be fast-forwarded to
 * the ref, so nothing moved.
 *
 * @remarks
 * Raised only by `Git.mergeFastForward`. `histories` says why: `"diverged"`
 * when the branch has commits the ref lacks (git's
 * `Not possible to fast-forward`), `"unrelated"` when git finds no common
 * ancestor at all (`refusing to merge unrelated histories`). The second is the shallow-clone
 * case: a clone fetched again with a `depth` has its shallow boundary
 * rewritten, so the old tip and the new one share no commit git can see, and
 * fetching once more with a depth does not help. A distinct class from
 * {@link NonFastForwardError}, which is a push the remote rejected.
 *
 * @public
 */
export class FastForwardRefusedError extends Schema.TaggedError<FastForwardRefusedError>()("FastForwardRefusedError", {
	/** The working directory of the checkout. */
	cwd: Schema.String,
	/** The ref the branch was to be fast-forwarded to. */
	ref: Schema.String,
	/** Why git refused: the histories diverged, or git found them unrelated. */
	histories: Schema.Literals(["diverged", "unrelated"]),
}) {
	/** Renders the checkout, the ref and the reason into a one-line message. */
	override get message(): string {
		return this.histories === "diverged"
			? `cannot fast-forward ${this.cwd} to ${this.ref}: the histories have diverged`
			: `cannot fast-forward ${this.cwd} to ${this.ref}: git finds the histories unrelated (a shallow boundary, or no common ancestor)`;
	}
}

/**
 * `Git.mergeFastForward` refused to move a checkout that is stopped in the
 * middle of a merge, rebase, cherry-pick, revert or bisect; nothing moved.
 *
 * @remarks
 * A class of its own rather than a third `FastForwardRefusedError.histories`
 * value, because the recovery differs: the histories may fast-forward fine,
 * and what the caller must do is finish or abort `operation` (or leave the
 * checkout alone), not fetch or give up on a diverged branch. A handler
 * written for diverged histories would otherwise swallow it. git itself does
 * not refuse every case: a rebase stopped at an `edit` or `break` step is
 * detached and clean, and `merge --ff-only` would move its `HEAD`.
 *
 * @public
 */
export class OperationInProgressError extends Schema.TaggedError<OperationInProgressError>()(
	"OperationInProgressError",
	{
		/** The working directory of the checkout. */
		cwd: Schema.String,
		/** The operation the checkout is stopped in, as `WorkTreeState.operation` reports it. */
		operation: Schema.Literals(["merge", "rebase", "cherry-pick", "revert", "bisect"]),
	},
) {
	/** Renders the checkout and the operation into a one-line message. */
	override get message(): string {
		return `${this.cwd} is in the middle of a ${this.operation}: finish or abort it first`;
	}
}

/**
 * `Git.apply` with `threeWay` fell back to a three-way merge and stopped with conflicts: the patch was applied,
 * and conflict markers were written into `paths`.
 *
 * @remarks
 * The conflicted state is REAL, as for {@link MergeConflictError}: every file the patch touched has been written,
 * the cleanly applied ones staged and each of `paths` left with conflict markers in the working tree and its three
 * stages in the index. The caller owns resolving it, or discarding the working tree. A distinct class from
 * {@link PatchDoesNotApplyError}, where nothing was written at all.
 *
 * `paths` are root-relative, in git's sorted order, read from its `U <path>` report. git prints them one per line, unquoted, so a
 * path holding a newline cannot be told apart there; `Git.lsFiles` reads the index's unmerged entries exactly.
 *
 * `keptOurs` are the paths among them git could not merge at all, a binary file above all
 * (`Cannot merge binary files`): no marker is written into one, its working copy still holds the checkout's own
 * content, the patch's side is in the index at stage 3 only, and nothing in the file says so.
 *
 * Under `check` nothing is written: the error then says the patch WOULD merge with conflicts in `paths`, and the
 * working tree and index are untouched.
 *
 * @public
 */
export class ApplyConflictError extends Schema.TaggedError<ApplyConflictError>()("ApplyConflictError", {
	/** The working directory the patch was applied in. */
	cwd: Schema.String,
	/** The paths left with conflict markers, root-relative. */
	paths: Schema.Array(Schema.String),
	/**
	 * The paths of `paths` whose working copy kept the checkout's own content, with no marker written: git could
	 * not merge them (a binary file). `Git.apply` always sets it; it is optional so an error built without it
	 * still decodes.
	 */
	keptOurs: Schema.optionalKey(Schema.Array(Schema.String)),
}) {
	/** Renders the conflicted paths into a one-line message. */
	override get message(): string {
		return `patch applied with conflicts in ${this.cwd}: ${this.paths.join(", ")}`;
	}
}

/**
 * `Git.apply` refused the patch: some part of it does not apply to the working tree, and git wrote nothing.
 *
 * @remarks
 * git applies a patch all or nothing, so the working tree and the index are UNTOUCHED, even when another part of
 * the same patch would have merged with conflicts. `paths` are the files git named: a hunk whose context is not
 * there (`patch does not apply`, also under `threeWay` when the repository lacks the preimage blob a three-way merge
 * needs), a new file already present (`already exists in working directory`, `already exists in index`), a file
 * the index does not hold or whose working copy differs from it (`does not exist in index`, `does not match index`),
 * a file missing from the working tree or of another type there (`No such file or directory`, `wrong type`), a path
 * beyond a symbolic link, or a path git will not write (`invalid path`, under `.git` or outside the work tree), each
 * named once in git's order. Read from git's text, one line per path, so a path holding a newline cannot be
 * told apart. A patch git cannot parse at all is a {@link GitCommandError}.
 *
 * @public
 */
export class PatchDoesNotApplyError extends Schema.TaggedError<PatchDoesNotApplyError>()("PatchDoesNotApplyError", {
	/** The working directory the patch was applied in. */
	cwd: Schema.String,
	/** The files git named as not applying, in its order. */
	paths: Schema.Array(Schema.String),
}) {
	/** Renders the refused paths into a one-line message. */
	override get message(): string {
		return `patch does not apply in ${this.cwd}: ${this.paths.join(", ")}`;
	}
}

/**
 * `Git.workTreePatch`, `Git.workTreePatchEntries` or `Git.checkoutExpecting` refused a checkout whose index holds
 * unmerged entries: a merge, rebase, cherry-pick, stash pop or three-way apply stopped with conflicts there, and
 * `paths` are still unresolved.
 *
 * @remarks
 * A conflicted file's working copy holds conflict markers, and a patch would carry them as ordinary lines into the
 * checkout it is applied in. The refusal comes before any spawn that writes, and it is read from the index's
 * unmerged stages rather than from an operation's marker files, so a conflict left by a command that records no
 * operation (`stash pop`, `apply --3way`) is refused too. Resolve the paths (stage a resolution) or abort the
 * operation first. Distinct from {@link OperationInProgressError}, which carries no paths and is raised for an
 * operation with or without conflicts.
 *
 * @public
 */
export class UnmergedPathsError extends Schema.TaggedError<UnmergedPathsError>()("UnmergedPathsError", {
	/** The working directory whose index holds the unmerged entries. */
	cwd: Schema.String,
	/** The unmerged paths, root-relative, each once in index order. */
	paths: Schema.Array(Schema.String),
}) {
	/** Renders the unresolved paths into a one-line message. */
	override get message(): string {
		return `unmerged paths in ${this.cwd}: ${this.paths.join(", ")}; resolve or abort first`;
	}
}

/**
 * One path `Git.checkoutExpecting` is told about: the blob the caller last saw in the working tree there, which
 * the switch may replace only while the path still holds it.
 *
 * @public
 */
export interface CheckoutExpectation {
	/** The path, relative to the work tree's root. */
	readonly path: string;
	/**
	 * The blob id the working tree is expected to hold at `path`, as `Git.hashFile` answers it (the id `git add`
	 * would record, a link's being the blob of its target text), or `Option.none()` when nothing is expected there.
	 */
	readonly oid: Option.Option<string>;
	/**
	 * The entry mode expected with it: a regular file (`"100644"`), an executable one (`"100755"`) or a symbolic
	 * link (`"120000"`). Left out, it is whatever kind the path has when the member starts, so only the content is
	 * held to what the caller saw; any later change of kind or executable bit is still caught.
	 */
	readonly mode?: "100644" | "100755" | "120000";
}

/**
 * `Git.checkoutExpecting` refused the switch: one or more of the paths the caller named no longer hold the blob
 * the caller expected there. Nothing moved.
 *
 * @remarks
 * The working tree, the index, every ref and `HEAD` are as they were. `caughtBy` says who saw the difference:
 * `"compare"` is the member's own reading, taken just before the switch (git compared each named file's content
 * with its expected blob), and then `paths` lists every named path that differs. `"switch"` is git itself, inside
 * the process that was about to rewrite the files: it found a named path changed since that comparison and
 * stopped before writing anything. git names only the first such path; the others in `paths` are what a second
 * comparison found after the refusal, so the list may be shorter than what changed.
 *
 * Read the working tree again and decide again. Calling the member a second time with the same expectations
 * refuses the same way.
 *
 * @public
 */
export class CheckoutExpectationError extends Schema.TaggedError<CheckoutExpectationError>()(
	"CheckoutExpectationError",
	{
		/** The working directory of the checkout. */
		cwd: Schema.String,
		/** The ref the checkout was to switch to. */
		ref: Schema.String,
		/** The named paths that differ, root-relative, in the order the caller named them. */
		paths: Schema.Array(
			Schema.Struct({
				/** The path, relative to the work tree's root. */
				path: Schema.String,
				/** The blob id the caller expected there; absent when the caller expected nothing there. */
				expected: Schema.optionalKey(Schema.String),
				/**
				 * What is there instead: `"changed"` (other content, another executable bit or another kind of entry),
				 * `"missing"` (nothing, where a blob was expected) or `"present"` (something, where nothing was expected).
				 */
				found: Schema.Literals(["changed", "missing", "present"]),
			}),
		),
		/** Who saw the difference: the member's comparison before the switch, or git in the switching process. */
		caughtBy: Schema.Literals(["compare", "switch"]),
	},
) {
	/** Renders the differing paths into a one-line message. */
	override get message(): string {
		return `${this.cwd} no longer holds what was expected at ${this.paths.map((entry) => `${entry.path} (${entry.found})`).join(", ")}: nothing was switched to ${this.ref}`;
	}

	/**
	 * A one-line account that is safe to show: the number of paths, never a path, the working directory or the ref.
	 * The counterpart of `GitCommandError.display`; read `paths` for the names.
	 */
	get display(): string {
		const count = this.paths.length;
		return `${count} expected ${count === 1 ? "path" : "paths"} changed before the switch: nothing was switched`;
	}
}

/**
 * `Git.checkoutExpecting` refused the switch: it would overwrite or remove something at a path the caller did not
 * name. Nothing moved.
 *
 * @remarks
 * The working tree, the index, every ref and `HEAD` are as they were. `reason` says what git found at `path`:
 * `"changed"` is a tracked file whose working copy differs from the index, `"staged"` an index entry that differs
 * from both `HEAD` and the target, and `"untracked"` a file or directory git does not track, in the way of a path
 * the target holds (a named untracked path the target replaces with a directory is reported here too). git stops
 * at the first such path, so there may be more: `Git.wouldOverwrite` lists them all. Name the path with the blob
 * it holds to consent to its replacement, or move it away.
 *
 * @public
 */
export class CheckoutWouldOverwriteError extends Schema.TaggedError<CheckoutWouldOverwriteError>()(
	"CheckoutWouldOverwriteError",
	{
		/** The working directory of the checkout. */
		cwd: Schema.String,
		/** The ref the checkout was to switch to. */
		ref: Schema.String,
		/** The first path git refused to overwrite, root-relative. */
		path: Schema.String,
		/** What git found there: a changed working file, a staged change, or an untracked file in the way. */
		reason: Schema.Literals(["changed", "staged", "untracked"]),
	},
) {
	/** Renders the blocking path into a one-line message. */
	override get message(): string {
		return `switching ${this.cwd} to ${this.ref} would overwrite ${this.path} (${this.reason}), which was not named: nothing was switched`;
	}

	/**
	 * A one-line account that is safe to show: the reason, never the path, the working directory or the ref. The
	 * counterpart of `GitCommandError.display`.
	 */
	get display(): string {
		return `the switch would overwrite a path that was not named (${this.reason}): nothing was switched`;
	}
}

/**
 * `Git.readObject` read an object whose bytes do not hash to the id it was asked for.
 *
 * @remarks
 * git names an object by the hash of `"<type> <size>\0"` followed by its content, and `cat-file`, `log` and
 * `rev-parse` all trust the name: a loose object file planted under another object's id is read back as that
 * object. `Git.readObject` hashes what it read again and fails with this error when the two ids differ, so a
 * caller reading from an object store it does not trust never sees the forged bytes. `actual` is the id the bytes
 * really hash to.
 *
 * @public
 */
export class ObjectHashMismatchError extends Schema.TaggedError<ObjectHashMismatchError>()("ObjectHashMismatchError", {
	/** The working directory the object was read in. */
	cwd: Schema.String,
	/** The object id that was asked for. */
	oid: Schema.String,
	/** The id the bytes git answered with hash to. */
	actual: Schema.String,
	/** The type git reported for the object. */
	type: Schema.Literals(["commit", "tree", "blob", "tag"]),
}) {
	/** Renders the two ids into a one-line message. */
	override get message(): string {
		return `object ${this.oid} in ${this.cwd} does not hash to its id: its ${this.type} bytes hash to ${this.actual}`;
	}
}

/**
 * What `Git.objectInfo` answers for a name that resolves: the object's id, type and size.
 *
 * @public
 */
export class GitObjectInfo extends Schema.Class<GitObjectInfo>("GitObjectInfo")({
	/** The full object id the name resolved to. */
	oid: Schema.String,
	/** The object's type. */
	type: Schema.Literals(["commit", "tree", "blob", "tag"]),
	/** The size of the object's content in bytes. */
	size: Schema.Number,
}) {
	/** Whether the object is a commit. */
	get isCommit(): boolean {
		return this.type === "commit";
	}
}

/**
 * An object read by `Git.readObject`: its raw content, checked against its id.
 *
 * @remarks
 * `bytes` is the object's content as git stores it, with no decoding: a commit's header lines, a blank line and
 * its message; a tree's binary entries; a blob's bytes. Holding one is proof that `bytes` hash to `oid` as an
 * object of `type`, because `Git.readObject` fails rather than answer bytes that do not.
 *
 * @public
 */
export class GitObject extends Schema.Class<GitObject>("GitObject")({
	/** The object's full id, the one asked for. */
	oid: Schema.String,
	/** The object's type. */
	type: Schema.Literals(["commit", "tree", "blob", "tag"]),
	/** The object's raw content. */
	bytes: Schema.Uint8Array,
}) {
	/** `bytes` decoded as UTF-8, a byte that is not valid UTF-8 replaced: a commit's or a tag's text. */
	get text(): string {
		return new TextDecoder().decode(this.bytes);
	}
}

/**
 * One file `Git.conflictMarkers` found conflict-marker lines in.
 *
 * @public
 */
export class ConflictMarkerEntry extends Schema.Class<ConflictMarkerEntry>("ConflictMarkerEntry")({
	/** The file's path, relative to the work tree's root. */
	path: Schema.String,
	/**
	 * Whether the index still holds the path unmerged. `false` is the case no index read shows: the entry was
	 * resolved (staged) with the markers still in the file, or the markers were never a merge's.
	 */
	unmerged: Schema.Boolean,
	/** The marker lines, in file order. */
	markers: Schema.Array(ConflictMarker),
}) {}

/**
 * What `Git.applyReport` says happened to one file of a patch.
 *
 * @public
 */
export class ApplyPathResult extends Schema.Class<ApplyPathResult>("ApplyPathResult")({
	/** The path the patch leaves the file at (a rename's new name), relative to the work tree's root. */
	path: Schema.String,
	/**
	 * What happened to the file:
	 *
	 * - `"clean"`: the patch's change is in the file (applied directly, or merged three-way with no conflict).
	 * - `"conflicted"`: a three-way merge wrote conflict markers into the file.
	 * - `"kept-ours"`: git could not merge the file (a binary file) and left the checkout's own content in the
	 *   working copy, with no marker; the patch's side is in the index at stage 3 only.
	 * - `"rejected"`: git named the file as the reason it refused the whole patch.
	 * - `"not-applied"`: the patch was refused for another file, and git applies all or nothing, so this file
	 *   was not written.
	 */
	result: Schema.Literals(["clean", "conflicted", "kept-ours", "rejected", "not-applied"]),
	/** Whether the patch carries the file as a binary patch. */
	binary: Schema.Boolean,
}) {}

/**
 * The per-file outcome of one `Git.applyReport`.
 *
 * @remarks
 * `outcome` sums the paths up: `"applied"` when every path is `"clean"`; `"conflicted"` when git wrote the patch
 * and at least one path is `"conflicted"` or `"kept-ours"`; `"refused"` when git wrote nothing, every path being
 * `"rejected"` or `"not-applied"`. Under `check` nothing is ever written, and the report says what an apply would
 * do.
 *
 * @public
 */
export class ApplyReport extends Schema.Class<ApplyReport>("ApplyReport")({
	/** The outcome for the patch as a whole. */
	outcome: Schema.Literals(["applied", "conflicted", "refused"]),
	/** One result per file the patch covers, in the patch's order. */
	paths: Schema.Array(ApplyPathResult),
}) {}

/**
 * What `Git.workTreePatchEntries` answers: a patch and what it holds for each file.
 *
 * @public
 */
export interface WorkTreePatch {
	/** The patch, as `Git.workTreePatch` answers it. */
	readonly patch: Uint8Array;
	/** One entry per file the patch covers, in its order, each with the id of the blob the patch produces. */
	readonly entries: ReadonlyArray<GitPatchEntry>;
}

/**
 * `Git.commit` could not sign the commit: the signing program failed or is not set up, so no commit was written.
 *
 * @remarks
 * The typed "signing is required and is not set up" signal: a missing or failing `gpg.program` (git's
 * `gpg failed to sign the data`, which covers a missing key and an agent that refused), an ssh signing format with
 * no `user.signingKey`, or `ssh-keygen` failing to sign. Every other commit failure stays a {@link GitCommandError}.
 *
 * An ssh signing failure is reported by `ssh-keygen`'s own text, which git follows only with its generic
 * `failed to write commit object`; that shape is read as a signing failure only when the call asked for signing
 * (`sign: true`). A commit signed because `commit.gpgSign` is set, with `sign` left out, reads it as a
 * {@link GitCommandError}. `stderr` is git's text, credentials masked as on {@link GitCommandError}.
 *
 * @public
 */
export class SigningFailedError extends Schema.TaggedError<SigningFailedError>()("SigningFailedError", {
	/** The working directory the commit ran in. */
	cwd: Schema.String,
	/**
	 * git's stderr, which carries the signing program's own reason when the program gives one. It may give none: a
	 * program that exits non-zero silently leaves only `error: gpg failed to sign the data:`, `(no gpg output)` and
	 * `fatal: failed to write commit object`, and one that is missing or not executable adds only git's
	 * `fatal: cannot exec '<program>': <reason>` before them (probed, git 2.56). Do not expect a key or agent message.
	 */
	stderr: Schema.String,
}) {
	/**
	 * Renders the failed signature into a one-line message naming the working directory. Never git's `stderr`: a
	 * caller that wants it in its own log line asks for {@link SigningFailedError.messageWithOutput}.
	 */
	override get message(): string {
		return `could not sign the commit in ${this.cwd}`;
	}

	/**
	 * The `message` followed by the last 2000 characters of git's `stderr`, when it holds text, for a caller that
	 * writes the failure to its own log.
	 *
	 * @remarks
	 * The stderr is the stored copy, credentials masked; it is still what git and the signing program wrote, so it
	 * belongs only where the caller chose to put it.
	 */
	messageWithOutput(): string {
		return this.stderr.trim() ? `${this.message}:\n${tail(this.stderr)}` : this.message;
	}

	/**
	 * A one-line account that is safe to show: never the signing program's text, never the working directory. The
	 * counterpart of `GitCommandError.display`; read `stderr` for what the program said.
	 */
	get display(): string {
		return "could not sign the commit: the signing program failed or is not set up";
	}
}

/**
 * What one `Git.raw` invocation answered: git ran, whatever it exited with.
 *
 * @public
 */
export class GitRawResult extends Schema.Class<GitRawResult>("GitRawResult")({
	/** git's stdout, decoded as UTF-8, exactly as printed. */
	stdout: Schema.String,
	/** git's stderr under `LC_ALL=C`, credential-shaped tokens masked as on {@link GitCommandError}. */
	stderr: Schema.String,
	/** git's exit code: `0` on success, anything else as the subcommand documents it. */
	exitCode: Schema.Int,
}) {}

/**
 * The opt-in policy that lets `Git.commitsThatAdd` deepen a shallow clone.
 *
 * @public
 */
export interface GitDeepenPolicy {
	/** Commits to add per round, as `git fetch --deepen=<by>`. A positive integer, default `50`. */
	readonly by?: number;
	/** The most deepen rounds to run before failing with `ShallowHistoryError`. A positive integer, default `20`. */
	readonly maxRounds?: number;
	/** The remote to deepen from: a name or a URL. Default `origin`. */
	readonly remote?: string;
}

/**
 * One entry of a `git ls-tree` listing.
 *
 * @public
 */
export class LsTreeEntry extends Schema.Class<LsTreeEntry>("LsTreeEntry")({
	/** The entry's file mode, e.g. `100644`. */
	mode: Schema.String,
	/** The kind of object the entry points at. */
	type: Schema.Literals(["blob", "tree", "commit"]),
	/** The object id the entry points at. */
	oid: Schema.String,
	/** The entry's path, relative to the tree root. May contain spaces or newlines. */
	path: Schema.String,
}) {}

/**
 * One entry of a `git diff --name-status` listing.
 *
 * @remarks
 * The `status` vocabulary is this package's own decoded spelling:
 * `"typeChanged"` and `"broken"` — deliberately NOT git porcelain's
 * `"typechange"` word. A consumer mapping these values onto an existing
 * enum that follows porcelain's spelling must translate.
 *
 * @public
 */
export class NameStatusEntry extends Schema.Class<NameStatusEntry>("NameStatusEntry")({
	/**
	 * The change kind, decoded from git's one-letter status code. `T` decodes
	 * to `"typeChanged"` and `B` to `"broken"` — this package's spelling, not
	 * porcelain's `"typechange"`.
	 */
	status: Schema.Literals([
		"added",
		"modified",
		"deleted",
		"renamed",
		"copied",
		"typeChanged",
		"unmerged",
		"unknown",
		"broken",
	]),
	/** The entry's path — for a rename or copy, the NEW path. */
	path: Schema.String,
	/** The pre-rename/pre-copy path; present only for renamed/copied entries. */
	oldPath: Schema.optionalKey(Schema.String),
}) {}

/**
 * One working-tree entry that a forced move to another ref (`git checkout -f <ref>`, `git reset --hard <ref>`) would
 * replace or remove, from {@link GitShape.wouldOverwrite}.
 *
 * @remarks
 * `reason` says why it is at risk:
 *
 * - `"modified"`: a tracked change, staged or not (a staged new file included), which the move resets. A local
 *   edit to a file the target removes is one.
 * - `"submodule-modified"`: a submodule git shows as changed with nothing staged for it: its checked-out commit
 *   moved, or its work tree holds changes or untracked files. The move does not write inside a submodule, but it
 *   moves the gitlink those changes were made against.
 * - `"untracked"`: an untracked file, link or other entry at a path the target tracks.
 * - `"ignored"`: the same, but git ignores it (inside an ignored directory included).
 * - `"untracked-parent"`: a real directory, above a path the target adds, that `HEAD` does not track under exactly
 *   that name: it is the user's own (untracked content, or nothing git lists), and the move writes into it. Only
 *   the outermost such directory of a path is named.
 * - `"ignored-parent"`: the same, but git ignores the directory.
 * - `"kind-change"`: the target puts a directory where an untracked file or link is (at the path or at one of its
 *   parents), or a file, link or submodule where a directory holds content `HEAD` does not track; or a parent of
 *   a path the target removes is no longer a directory (a link, which is never followed, or a file).
 * - `"fold-collision"`: the filesystem finds an entry at the path under another spelling, one that matches only
 *   under the volume's case or Unicode folding; `onDisk` is that spelling when the parent's listing shows it.
 * - `"unreadable"`: the entry could not be looked at (a failure other than absence), so it is reported rather than
 *   assumed safe.
 *
 * @public
 */
export class OverwriteEntry extends Schema.Class<OverwriteEntry>("OverwriteEntry")({
	/** The path, relative to the work tree's root: the one the move writes or removes, or a parent in its way. */
	path: Schema.String,
	/** Why the move would destroy what is there. */
	reason: Schema.Literals([
		"modified",
		"submodule-modified",
		"untracked",
		"ignored",
		"untracked-parent",
		"ignored-parent",
		"kind-change",
		"fold-collision",
		"unreadable",
	]),
	/**
	 * What `lstat` found at `path`, never following a link; absent for `"modified"`, `"submodule-modified"` and
	 * `"unreadable"`.
	 */
	found: Schema.optionalKey(Schema.Literals(["file", "directory", "symlink", "other"])),
	/** For `"fold-collision"`, the spelling the filesystem holds, relative to the work tree's root. */
	onDisk: Schema.optionalKey(Schema.String),
}) {}

/**
 * The outcome of classifying one completed run (or spawn failure) against
 * git's stderr taxonomy. Never leaked outside this module — every `Git`
 * method maps it to its own public return type.
 */
type Classified =
	| { readonly _tag: "success"; readonly output: string; readonly bytes?: Uint8Array }
	| { readonly _tag: "absent" }
	| { readonly _tag: "refMissing" }
	| { readonly _tag: "notARepository" }
	| { readonly _tag: "unknownRef" }
	| { readonly _tag: "nonFastForward" }
	| { readonly _tag: "mergeConflict" }
	| { readonly _tag: "dirtyWorktree" }
	| { readonly _tag: "notFastForward"; readonly histories: FastForwardRefusedError["histories"] }
	| { readonly _tag: "applyConflict"; readonly paths: ReadonlyArray<string>; readonly keptOurs: ReadonlyArray<string> }
	| { readonly _tag: "patchDoesNotApply"; readonly paths: ReadonlyArray<string> }
	| { readonly _tag: "signingFailed"; readonly stderr: string }
	| { readonly _tag: "treeRefusal"; readonly path: string; readonly reason: CheckoutWouldOverwriteError["reason"] }
	| { readonly _tag: "raw"; readonly stdout: string; readonly stderr: string; readonly exitCode: number }
	| {
			readonly _tag: "sparseSet";
			readonly leftBehind: ReadonlyArray<string>;
			readonly untrackedDirectories: ReadonlyArray<string>;
	  }
	| { readonly _tag: "failure"; readonly error: GitCommandError };

/**
 * Which method-specific classification rows apply on top of the shared
 * taxonomy: `"show"` enables the absent-at-ref degrade, `"refExists"` enables
 * the exit-1-is-false degrade, `"isAncestor"` reads exit 1 as absent whatever
 * stderr holds, `"quiet"` enables the silent-exit-1-is-absent
 * degrade, `"noSuchRemote"` enables the no-such-remote degrade, `"push"`
 * enables the rejected-non-fast-forward row, `"merge"` enables the
 * dirty-worktree and merge-conflict rows, `"log"` enables the unborn-HEAD
 * degrade, `"tree"` enables the no-work-tree degrade, `"exitTwoAbsent"` enables
 * the silent-exit-2-is-absent degrade (`ls-remote --exit-code` found no match),
 * `"unsetAbsent"` enables the silent-exit-5-is-absent degrade (`config --unset`
 * of a key that was never set), `"clone"` skips the not-a-repository row (a
 * clone needs no repository at `cwd`) and reads a missing `--branch` as an
 * unknown ref, `"sparseList"` reads `this worktree is not sparse` as absent,
 * `"worktreeConfig"` reads a missing `config.worktree` as absent,
 * `"sparseSet"` reads the paths a successful `sparse-checkout set` left behind
 * off its warnings, `"ffOnly"` enables the dirty-worktree row and reads
 * `Not possible to fast-forward`, `refusing to merge unrelated histories` and
 * `not something we can merge` as their own outcomes, `"apply"` skips the
 * unknown-ref row and reads `git apply`'s refusals and three-way conflicts,
 * `"commit"` reads a signing failure and `"commitSigned"` (a commit that asked
 * to sign) also reads a bare `failed to write commit object`, `"refFree"` skips the
 * unknown-ref row (an invocation that names no ref cannot fail on one, so a
 * stderr carrying that text, a path in a message say, stays a generic
 * failure), `"verify"` reads `rev-parse --verify`'s one answer for a name it
 * cannot resolve (`Needed a single revision`) as an unknown ref,
 * `"readTree"` reads the path a two-way `read-tree -m -u` refused to overwrite, `"raw"` reads nothing at all: every completed run, whatever its exit
 * code, is the three values git answered (`Git.raw`), `"generic"` enables none of
 * them.
 */
type ClassifyKind =
	| "clone"
	| "ffOnly"
	| "sparseList"
	| "worktreeConfig"
	| "sparseSet"
	| "show"
	| "exitTwoAbsent"
	| "unsetAbsent"
	| "refExists"
	| "isAncestor"
	| "quiet"
	| "noSuchRemote"
	| "push"
	| "merge"
	| "log"
	| "tree"
	| "refFree"
	| "apply"
	| "commit"
	| "commitSigned"
	| "readTree"
	| "verify"
	| "raw"
	| "generic";

const NOT_A_REPOSITORY = "not a git repository";
// The other ways git says the directory is not inside a repository (probed against git 2.56 under LC_ALL=C), each
// the start of a line of its own, so a path or a remote's message that merely quotes the words cannot match:
//  - `git diff` with no `--no-index` asks for it, exit 129 (diff-no-index.c), with a capital `N`, so the line is
//    compared case-insensitively;
//  - a `git config` write, unset or section edit with no `-f` file, exit 128 (builtin/config.c);
//  - a `git config` read or list at `--local` or `--worktree`, exit 128 (builtin/config.c).
// A `--cached` diff says none of these (git falls into its no-index mode and refuses `--cached` as unknown); its
// member asks git where the repository is instead (`Git.stagedChanges`).
const OUTSIDE_REPOSITORY_LINES = [
	"warning: not a git repository. use --no-index to compare two paths outside a working tree",
	"fatal: not in a git directory",
	"fatal: --local can only be used inside a git repository",
	"fatal: --worktree can only be used inside a git repository",
];

/** Whether a line of `stderr` is one of git's own answers for a directory outside any repository. */
const saysOutsideRepository = (stderr: string): boolean =>
	stderr.includes(NOT_A_REPOSITORY) ||
	stderr.split("\n").some((line) => {
		const lower = line.toLowerCase();
		return OUTSIDE_REPOSITORY_LINES.some((phrase) => lower.startsWith(phrase));
	});
// Unanchored substring matching against LC_ALL=C-pinned phrases: a path or ref
// name that happens to literally contain one of these phrases could misclassify.
// Accepted for now; anchoring is deliberately deferred until a real collision
// is observed.
const UNKNOWN_REF_PATTERNS = [
	"unknown revision",
	"bad revision",
	"Not a valid object name",
	"invalid object name",
	// fetch's missing-remote-ref shape — the typed signal a tag-then-branch
	// fetch fallback (Effect.orElse) branches on.
	"couldn't find remote ref",
];
// `rev-parse --verify` answers every name that does not resolve to exactly one
// object (a missing ref, a missing path at a ref, a peel the object cannot
// satisfy) with `fatal: Needed a single revision` (probed against git 2.56
// under LC_ALL=C), none of the phrases above. Scoped to the `"verify"` kind:
// git's script commands run `rev-parse --verify` themselves, so the line can
// reach the stderr of a member that names no ref and has no unknown-ref arm.
const UNVERIFIED_REVISION_PATTERN = "Needed a single revision";
const ABSENT_AT_REF_PATTERNS = ["does not exist in", "exists on disk, but not in"];
// Push-rejection shapes (probed against git 2.54 under LC_ALL=C): the remote
// moved (`fetch first`), the classic wording (`non-fast-forward`), and a
// --force-with-lease lease failure (`stale info`). All ride the `! [rejected]`
// line, which is required alongside one of these so an unrelated stderr
// mention cannot misclassify.
const PUSH_REJECTED_PATTERNS = ["non-fast-forward", "fetch first", "stale info"];
// Merge-conflict shapes: git's merge machinery reports `CONFLICT (` and
// `Automatic merge failed` on STDOUT (probed: pull and stash pop alike), while
// a rebase-mode pull reports `could not apply` on stderr — both streams are
// matched.
const MERGE_CONFLICT_PATTERNS = ["CONFLICT (", "Automatic merge failed", "could not apply"];
// The dirty-worktree refusal (`error: Your local changes to the following
// files would be overwritten by merge`) arrives on stderr, before git touches
// anything.
const DIRTY_WORKTREE_PATTERN = "would be overwritten by";
// An unborn HEAD: `git log` in a repository whose current branch carries no
// commits exits 128 with `fatal: your current branch '<name>' does not have
// any commits yet` (probed against git 2.54 under LC_ALL=C). A history that
// does not exist yet is the EMPTY history, so this degrades rather than
// failing — scoped to the `"log"` kind, because for every other member an
// unborn HEAD is a genuine failure to report.
const UNBORN_HEAD_PATTERN = "does not have any commits yet";

// No working tree: a work-tree-only command (`rev-parse --show-toplevel`) run
// in a bare repository or inside `.git` exits 128 with `fatal: this operation
// must be run in a work tree` (probed against git 2.56 under LC_ALL=C).
// Scoped to the `"tree"` kind: for `treeIdentity` a directory with no working
// tree has no tree identity, while every other member keeps reporting it as a
// failure.
const NO_WORK_TREE_PATTERN = "must be run in a work tree";

const matchesAny = (stderr: string, patterns: ReadonlyArray<string>): boolean =>
	patterns.some((pattern) => stderr.includes(pattern));

// `git apply` refusing (apply.c, probed against git 2.56 under LC_ALL=C): one
// `error: <path>: <why>` line per file that stops the patch, after which git
// writes nothing. Read before the conflict row: a patch that conflicts in one
// file and does not apply in another still prints `with conflicts` for the
// first, and is refused whole.
const APPLY_REFUSAL_SUFFIXES = [
	": patch does not apply",
	": already exists in working directory",
	": already exists in index",
	": does not exist in index",
	": does not match index",
	// Without --index: a file the patch modifies is missing from the working tree (`error_errno` on lstat), or
	// has another type there (a symbolic link where the patch has a regular file).
	": No such file or directory",
	": wrong type",
];
// The two refusals git words with the path quoted inside the message instead: a
// path under a symbolic link (`affected file '<path>' is beyond a symbolic
// link`), and a path git will not write at all, under `.git` or climbing out of
// the work tree (`invalid path '<path>'`, exit 128).
const APPLY_QUOTED_REFUSALS: ReadonlyArray<readonly [string, string]> = [
	["error: affected file '", "' is beyond a symbolic link"],
	["error: invalid path '", "'"],
];
// A three-way apply that merged with conflicts: `Applied patch to '<path>' with
// conflicts.` per file, then `U <path>` per conflicted file (apply.c
// `write_out_results`), exit 1.
const APPLY_CONFLICT_PATTERN = "' with conflicts.";
const APPLY_UNMERGED_PREFIX = "U ";

/** The paths `git apply` refused, from its `error: <path>: <why>` lines, each once in git's order. */
const applyRefusedPaths = (stderr: string): ReadonlyArray<string> => {
	const paths = new Set<string>();
	for (const line of stderr.split("\n")) {
		if (!line.startsWith("error: ")) continue;
		const quoted = APPLY_QUOTED_REFUSALS.find(([prefix, suffix]) => line.startsWith(prefix) && line.endsWith(suffix));
		if (quoted !== undefined) {
			paths.add(line.slice(quoted[0].length, line.length - quoted[1].length));
			continue;
		}
		const suffix = APPLY_REFUSAL_SUFFIXES.find((candidate) => line.endsWith(candidate));
		if (suffix !== undefined) paths.add(line.slice("error: ".length, line.length - suffix.length));
	}
	return [...paths];
};

/** The paths of `ls-files --unmerged -z` records (`<mode> <oid> <stage>\t<path>`), each once in index order. */
const parseUnmergedPaths = (output: string): ReadonlyArray<string> => {
	const paths = new Set<string>();
	for (const record of output.split("\0")) {
		const tab = record.indexOf("\t");
		if (tab !== -1) paths.add(record.slice(tab + 1));
	}
	return [...paths];
};

// The per-file line of a three-way apply that conflicted (`Applied patch to '<path>' with conflicts.`), printed
// under `--check` too, where the `U <path>` report is not (nothing is unmerged: nothing was written).
const APPLY_APPLIED_PREFIX = "Applied patch to '";
// A file git's merge could not merge at all (ll-merge.c `ll_binary_merge`): it keeps the checkout's side in the
// working copy and reports the file conflicted, with no marker written.
const APPLY_BINARY_PREFIX = "warning: Cannot merge binary files: ";
const APPLY_BINARY_SUFFIX = " (ours vs. theirs)";

/** The text between `prefix` and `suffix` on each line of `stderr` that has both. */
const linesBetween = (stderr: string, prefix: string, suffix: string): ReadonlyArray<string> =>
	stderr
		.split("\n")
		.filter((line) => line.length >= prefix.length + suffix.length && line.startsWith(prefix) && line.endsWith(suffix))
		.map((line) => line.slice(prefix.length, line.length - suffix.length));

/**
 * The paths a conflicted three-way `git apply` reported as unmerged, from its `U <path>` lines; under `--check`,
 * which prints none, from its `Applied patch to '<path>' with conflicts.` lines.
 */
const applyConflictedPaths = (stderr: string): ReadonlyArray<string> => {
	const unmerged = linesBetween(stderr, APPLY_UNMERGED_PREFIX, "");
	return unmerged.length > 0 ? unmerged : linesBetween(stderr, APPLY_APPLIED_PREFIX, APPLY_CONFLICT_PATTERN);
};

/** The paths a three-way `git apply` could not merge and left holding the checkout's side. */
const applyKeptOursPaths = (stderr: string): ReadonlyArray<string> =>
	linesBetween(stderr, APPLY_BINARY_PREFIX, APPLY_BINARY_SUFFIX);

// `read-tree -m -u` refusing (unpack-trees.c's plumbing messages, probed against git 2.56 under LC_ALL=C): one
// `error:` line naming the first path it will not overwrite, after which git writes nothing. A tracked file whose
// working copy no longer matches its index entry, an index entry that differs from both trees, and an untracked
// file or directory in the way of a path the new tree holds.
const TREE_REFUSALS: ReadonlyArray<readonly [string, string, CheckoutWouldOverwriteError["reason"]]> = [
	["error: Entry '", "' not uptodate. Cannot merge.", "changed"],
	["error: Entry '", "' would be overwritten by merge. Cannot merge.", "staged"],
	["error: Untracked working tree file '", "' would be overwritten by merge.", "untracked"],
	["error: Untracked working tree file '", "' would be removed by merge.", "untracked"],
	["error: Updating '", "' would lose untracked files in it", "untracked"],
];

/** The first path a two-way `read-tree -m -u` refused to overwrite, and why, from its `error:` line. */
const treeRefusal = (
	stderr: string,
): { readonly path: string; readonly reason: CheckoutWouldOverwriteError["reason"] } | undefined => {
	for (const [prefix, suffix, reason] of TREE_REFUSALS) {
		const path = linesBetween(stderr, prefix, suffix)[0];
		if (path !== undefined) return { path, reason };
	}
	return undefined;
};

/**
 * Parses `git ls-files --modified --deleted -t -z`: each path whose working file differs from its index entry,
 * `"missing"` when git also lists it deleted (`R`), `"changed"` otherwise (`C`).
 */
const parseModifiedFiles = (output: string): ReadonlyMap<string, "changed" | "missing"> => {
	const found = new Map<string, "changed" | "missing">();
	for (const record of output.split("\0")) {
		const path = record.slice(2);
		if (record.startsWith("R ")) found.set(path, "missing");
		else if (record.startsWith("C ") && !found.has(path)) found.set(path, "changed");
	}
	return found;
};

/**
 * The config `Git.checkoutExpecting` pins on the spawns that compare the working tree with its private index and
 * switch it, so git's own up-to-date check is as strict as git can make it whatever the repository says: the
 * change time and every stat field are compared (`core.trustctime`, `core.checkStat`), no entry is trusted
 * unread (`core.ignoreStat`), and no file-system monitor answers in place of an `lstat` (`core.fsmonitor`).
 */
const EXPECT_PINS: Readonly<Record<string, string>> = {
	"core.trustctime": "true",
	"core.checkStat": "default",
	"core.ignoreStat": "false",
	"core.fsmonitor": "false",
};

// A signing failure (gpg-interface.c, probed against git 2.56 under LC_ALL=C):
// the openpgp and x509 formats report `gpg failed to sign the data` whatever
// the program said (a missing key, a refusing agent, a program that is not
// there); the ssh format names its missing key setting, a key it cannot read
// the fingerprint of, or an ssh-keygen too old to sign.
const SIGNING_FAILURE_PATTERNS = [
	"gpg failed to sign the data",
	"user.signingKey needs to be set for ssh signing",
	"either user.signingkey or gpg.ssh.defaultKeyCommand needs to be configured",
	"failed to get the ssh fingerprint for key",
	"ssh-keygen -Y sign is needed",
];
// Any other ssh-keygen failure is printed as ssh-keygen wrote it, followed only
// by commit's generic trailer. Read as a signing failure only for a commit that
// asked to sign, and never when the object store reports its own write failure
// (object-file.c), which ends with the same trailer.
const COMMIT_OBJECT_WRITE_FAILED = "failed to write commit object";
const OBJECT_STORE_FAILURE_PATTERNS = [
	"insufficient permission for adding an object",
	"unable to create temporary file",
	"unable to write loose object",
	"unable to write file",
	"error when closing loose object file",
	"fsync error on",
	"unable to deflate new object",
];

/** Whether a failed commit's stderr says the signature could not be made; `signed` is a commit that asked to sign. */
const isSigningFailure = (stderr: string, signed: boolean): boolean =>
	matchesAny(stderr, SIGNING_FAILURE_PATTERNS) ||
	(signed && stderr.includes(COMMIT_OBJECT_WRITE_FAILED) && !matchesAny(stderr, OBJECT_STORE_FAILURE_PATTERNS));

// A clone whose `--branch` the remote lacks: `fatal: Remote branch <b> not found
// in upstream origin` (builtin/clone.c, probed against git 2.56). Scoped to the
// `"clone"` kind.
const CLONE_MISSING_BRANCH_PATTERN = "not found in upstream";

// Sparse checkout is off: `sparse-checkout list` exits 128 with `fatal: this
// worktree is not sparse` (builtin/sparse-checkout.c, probed against git 2.56).
// Scoped to the `"sparseList"` kind.
const NOT_SPARSE_PATTERN = "this worktree is not sparse";

// A worktree-scope read with `extensions.worktreeConfig` on and no worktree
// file yet: `config --worktree --list` exits 128 with `fatal: unable to read
// config file '<gitdir>/config.worktree': No such file or directory` (config.c,
// probed against git 2.56 under LC_ALL=C). The file is created on the first
// worktree-scope write, so its absence is the empty scope. Both halves are
// required, so a missing file named anything else stays a failure. Scoped to
// the `"worktreeConfig"` kind.
const UNREADABLE_CONFIG_PATTERN = "unable to read config file";
const MISSING_WORKTREE_CONFIG_PATTERN = "config.worktree': No such file or directory";

// `merge --ff-only` refusing (builtin/merge.c, probed against git 2.56 under
// LC_ALL=C): diverged histories exit 128 with `fatal: Not possible to
// fast-forward, aborting.`; histories with no common ancestor (a shallow
// boundary a later `fetch --depth` rewrote, or truly unrelated ones) exit 128
// with `fatal: refusing to merge unrelated histories`; a ref git cannot
// resolve exits 1 with `merge: <ref> - not something we can merge`. Scoped to
// the `"ffOnly"` kind: no other member runs `merge`.
const NOT_FAST_FORWARD_PATTERN = "Not possible to fast-forward";
const UNRELATED_HISTORIES_PATTERN = "refusing to merge unrelated histories";
const NOT_MERGEABLE_PATTERN = "not something we can merge";

// The access-refusal rows, read only for a member that asks (`access: true` on
// the run) and only once every shared row has passed. Unanchored like every
// other row, and read line by line: git prints its generic trailers last (an
// ssh failure ends with `Could not read from remote repository`, a submodule
// clone with `clone of '<url>' into submodule path '<p>' failed`), which no row
// matches, so every line of the stream is read, not the last. When two lines
// read differently, authentication beats unreachable beats not-found.
//
// Authentication — credentials were demanded and none were usable:
//  - `could not read Username for '<url>': terminal prompts disabled` and its
//    Password twin: git's credential prompt under GIT_TERMINAL_PROMPT=0
//    (prompt.c `git_prompt`, credential.c; reproduced against a loopback 401).
//  - `Authentication failed for '<url>'`: an http 401 after credentials were
//    sent (http.c `handle_curl_result`, HTTP_NOAUTH; reproduced the same way).
//  - `Permission denied (`: OpenSSH's `Permission denied (publickey).`
//    (sshconnect2.c). The parenthesis is load-bearing: a local EACCES reads
//    `...: Permission denied` with none.
//  - `The requested URL returned error: 403`: an http 403, which git reports
//    through curl's own text (http.c `handle_curl_result`, HTTP_ERROR;
//    reproduced against a loopback 403). The server refused the credentials it
//    was given, or demands some it will not challenge for: access denied,
//    read as authentication like a 401. The status code is load-bearing: a
//    404 or a 500 reads the same with another number.
const ACCESS_AUTHENTICATION_PATTERNS = [
	"terminal prompts disabled",
	"Authentication failed for",
	"Permission denied (",
	"The requested URL returned error: 403",
];
// Unreachable — no conversation with the host happened:
//  - curl's messages behind git's `unable to access '<url>': ...` (http.c):
//    `Could not resolve host`, `Could not resolve proxy`, `Failed to connect to`
//    (reproduced against a closed loopback port) and `Connection timed out`.
//  - OpenSSH: `ssh: Could not resolve hostname <h>` (ssh.c) and
//    `ssh: connect to host <h> port <p>: <strerror>` (sshconnect.c), whose
//    strerror is one of `Connection refused` (reproduced), `Operation timed
//    out`, `Connection timed out`, `No route to host`, `Network is unreachable`.
//  Deliberately NOT here: the TLS failures (`SSL certificate problem`,
//  `SSL_connect`, gnutls's `server certificate verification failed`,
//  `schannel:`). The host answered; a broken certificate chain or an
//  intercepting proxy is a configuration fault the caller must see, and a
//  consumer that reads "unreachable" as "unavailable, carry on" would hide it.
//  They stay plain failures with no `access`.
//  - the git:// transport: `unable to connect to <host>` and `unable to look up
//    <host>` (connect.c).
const ACCESS_UNREACHABLE_PATTERNS = [
	"Could not resolve host",
	"Could not resolve proxy",
	"Could not resolve hostname",
	"Failed to connect to",
	"Connection refused",
	"Connection timed out",
	"Operation timed out",
	"No route to host",
	"Network is unreachable",
	"unable to connect to",
	"unable to look up",
];
// Not found — the host answered and there is no such repository:
//  - `'<path>' does not appear to be a git repository`: the local and ssh
//    transports' answer (connect.c, upload-pack; reproduced over file://).
//  - `Repository not found`: GitHub's `remote: Repository not found.` over https
//    and `ERROR: Repository not found.` over ssh (the server's own text).
//  - `repository '<url>' not found` (http.c, an http 404) and `repository
//    '<path>' does not exist` (builtin/clone.c and submodule--helper for a
//    plain local path; reproduced): both need the `repository '` prefix, since
//    `not found` and `does not exist` alone are ordinary words.
const ACCESS_NOT_FOUND_PATTERNS = ["does not appear to be a git repository", "Repository not found"];
const ACCESS_NOT_FOUND_QUOTED_SUFFIXES = ["' not found", "' does not exist"];

/** The access refusal one line of stderr reads as, or `undefined` for a line that reads as none. */
const accessOfLine = (line: string): GitCommandError["access"] => {
	if (matchesAny(line, ACCESS_AUTHENTICATION_PATTERNS)) return "authentication";
	if (matchesAny(line, ACCESS_UNREACHABLE_PATTERNS)) return "unreachable";
	if (
		matchesAny(line, ACCESS_NOT_FOUND_PATTERNS) ||
		(line.includes("repository '") && matchesAny(line, ACCESS_NOT_FOUND_QUOTED_SUFFIXES))
	) {
		return "not-found";
	}
	return undefined;
};

/** The precedence of the access readings when several lines read as one: the most specific cause first. */
const ACCESS_PRECEDENCE: ReadonlyArray<NonNullable<GitCommandError["access"]>> = [
	"authentication",
	"unreachable",
	"not-found",
];

/**
 * The access refusal git's stderr reports, or `undefined` for any other failure. Every line is read on its own, so
 * a refusal anywhere in the stream counts, whatever line git prints last; when lines disagree, `ACCESS_PRECEDENCE`
 * decides.
 */
const accessRefusal = (stderr: string): GitCommandError["access"] => {
	const found = new Set(stderr.split("\n").map(accessOfLine));
	return ACCESS_PRECEDENCE.find((access) => found.has(access));
};

// The two warnings a successful `sparse-checkout set` prints instead of
// refusing (unpack-trees.c and dir.c, probed against git 2.56): a header line
// followed by one tab-indented raw path per tracked file left in place, and one
// line per directory kept for its untracked files. Paths are printed raw, so a
// path holding a newline cannot be told apart — the line-based parse
// `submoduleStatus` already lives with.
const LEFT_BEHIND_HEADER = "The following paths are not up to date and were left despite sparse patterns:";
const UNTRACKED_PREFIX = "warning: directory '";
const UNTRACKED_SUFFIX = "' contains untracked files, but is not in the sparse-checkout cone";

/** The paths a successful `sparse-checkout set` reported leaving behind. */
const parseSparseSetWarnings = (
	stderr: string,
): { readonly leftBehind: ReadonlyArray<string>; readonly untrackedDirectories: ReadonlyArray<string> } => {
	const leftBehind: Array<string> = [];
	const untrackedDirectories: Array<string> = [];
	let inList = false;
	for (const line of stderr.split("\n")) {
		if (inList && line.startsWith("\t")) {
			leftBehind.push(line.slice(1));
			continue;
		}
		inList = line.endsWith(LEFT_BEHIND_HEADER);
		if (line.startsWith(UNTRACKED_PREFIX) && line.endsWith(UNTRACKED_SUFFIX)) {
			untrackedDirectories.push(line.slice(UNTRACKED_PREFIX.length, line.length - UNTRACKED_SUFFIX.length));
		}
	}
	return { leftBehind, untrackedDirectories };
};

/**
 * `error`'s message, with the masked `args` where core quotes the command line it could not start: core escapes a quote
 * or a backslash there, so a secret holding one no longer reads as the exact text the masks look for.
 */
const spawnFailureMessage = (error: PlatformError.PlatformError, args: ReadonlyArray<string>): string => {
	const commandLine = error.reason._tag === "BadArgument" ? undefined : error.reason.pathOrDescriptor;
	return commandLine === undefined
		? error.message
		: error.message.split(String(commandLine)).join(`git ${args.join(" ")}`);
};

/**
 * Classifies one completed run (or spawn-level `PlatformError`) against
 * git's stderr taxonomy. Written once — every `Git` method funnels through
 * this before deciding its own return value.
 *
 * `args` is the invocation's REDACTED argv: it is the only argv this
 * function may persist into a `GitCommandError`, per the redaction policy.
 */
const classify = (
	cwd: string,
	args: ReadonlyArray<string>,
	outcome: Collected | PlatformError.PlatformError,
	kind: ClassifyKind,
	maskExact: (text: string) => string = (text) => text,
	access = false,
): Classified => {
	// Exact strings first (they match a secret holding a quote or a space,
	// which the token-wise shape masker splits on), then the shape backstop.
	const scrub = (text: string): string => maskCredentialsInText(maskExact(text));
	if (outcome instanceof PlatformError.PlatformError) {
		// The non-NotFound arms keep the underlying diagnostic: flattening the
		// PlatformError to its reason tag alone drops module/method/cause detail
		// a caller debugging a PermissionDenied or TimedOut spawn genuinely needs.
		const detail =
			outcome.reason._tag === "NotFound"
				? "git is not installed (or the working directory does not exist)"
				: `spawn failed: ${outcome.reason._tag}: ${spawnFailureMessage(outcome, args)}`;
		// The platform's own message names the command and may name a path: the display line keeps the reason alone.
		const displayDetail =
			outcome.reason._tag === "NotFound"
				? detail
				: `${displayCommand(args)} could not be started (${outcome.reason._tag})`;
		return {
			_tag: "failure",
			error: GitCommandError.make({ kind: "failed", args, cwd, stderr: "", detail: scrub(detail), displayDetail }),
		};
	}
	const { stdout, stderr, exitCode } = outcome;
	// A raw invocation's answer is the caller's to read: no row applies, and only the stored stderr is masked.
	if (kind === "raw") return { _tag: "raw", stdout, stderr: scrub(stderr), exitCode };
	// `apply --3way --check` exits 0 for a patch that would merge with conflicts, saying so on stderr alone.
	if (exitCode === 0 && kind === "apply" && stderr.includes(APPLY_CONFLICT_PATTERN)) {
		return { _tag: "applyConflict", paths: applyConflictedPaths(stderr), keptOurs: applyKeptOursPaths(stderr) };
	}
	if (exitCode === 0) {
		return kind === "sparseSet"
			? { _tag: "sparseSet", ...parseSparseSetWarnings(stderr) }
			: { _tag: "success", output: stdout, ...(outcome.bytes !== undefined ? { bytes: outcome.bytes } : {}) };
	}
	if (kind !== "clone" && saysOutsideRepository(stderr)) {
		return { _tag: "notARepository" };
	}
	if (kind === "apply") {
		const refused = applyRefusedPaths(stderr);
		if (refused.length > 0) {
			return { _tag: "patchDoesNotApply", paths: refused };
		}
		if (exitCode === 1 && stderr.includes(APPLY_CONFLICT_PATTERN)) {
			return { _tag: "applyConflict", paths: applyConflictedPaths(stderr), keptOurs: applyKeptOursPaths(stderr) };
		}
	}
	if (kind === "readTree") {
		const refused = treeRefusal(stderr);
		if (refused !== undefined) return { _tag: "treeRefusal", ...refused };
	}
	if (kind !== "refFree" && kind !== "apply" && matchesAny(stderr, UNKNOWN_REF_PATTERNS)) {
		return { _tag: "unknownRef" };
	}
	if (kind === "verify" && stderr.includes(UNVERIFIED_REVISION_PATTERN)) {
		return { _tag: "unknownRef" };
	}
	if ((kind === "commit" || kind === "commitSigned") && isSigningFailure(stderr, kind === "commitSigned")) {
		return { _tag: "signingFailed", stderr: scrub(stderr) };
	}
	if (kind === "clone" && stderr.includes(CLONE_MISSING_BRANCH_PATTERN)) {
		return { _tag: "unknownRef" };
	}
	if (kind === "sparseList" && stderr.includes(NOT_SPARSE_PATTERN)) {
		return { _tag: "absent" };
	}
	if (
		kind === "worktreeConfig" &&
		stderr.includes(UNREADABLE_CONFIG_PATTERN) &&
		stderr.includes(MISSING_WORKTREE_CONFIG_PATTERN)
	) {
		return { _tag: "absent" };
	}
	if (kind === "push" && stderr.includes("[rejected]") && matchesAny(stderr, PUSH_REJECTED_PATTERNS)) {
		return { _tag: "nonFastForward" };
	}
	if (kind === "merge") {
		// The dirty refusal is checked FIRST: it aborts before any merge starts,
		// so its stderr can never carry conflict text — but checking it first
		// keeps the ordering explicit rather than incidental.
		if (stderr.includes(DIRTY_WORKTREE_PATTERN)) {
			return { _tag: "dirtyWorktree" };
		}
		if (matchesAny(stdout, MERGE_CONFLICT_PATTERNS) || matchesAny(stderr, MERGE_CONFLICT_PATTERNS)) {
			return { _tag: "mergeConflict" };
		}
	}
	if (kind === "ffOnly") {
		// The dirty refusal first, as for "merge": it aborts before git decides
		// anything about the histories.
		if (stderr.includes(DIRTY_WORKTREE_PATTERN)) {
			return { _tag: "dirtyWorktree" };
		}
		if (stderr.includes(NOT_FAST_FORWARD_PATTERN)) {
			return { _tag: "notFastForward", histories: "diverged" };
		}
		if (stderr.includes(UNRELATED_HISTORIES_PATTERN)) {
			return { _tag: "notFastForward", histories: "unrelated" };
		}
		if (stderr.includes(NOT_MERGEABLE_PATTERN)) {
			return { _tag: "unknownRef" };
		}
	}
	if (kind === "log" && stderr.includes(UNBORN_HEAD_PATTERN)) {
		return { _tag: "absent" };
	}
	if (kind === "tree" && stderr.includes(NO_WORK_TREE_PATTERN)) {
		return { _tag: "absent" };
	}
	if (kind === "isAncestor" && exitCode === 1) {
		// `merge-base --is-ancestor` documents exit 1 as "no" and every other non-zero code as an error, so a warning
		// beside it (`refname 'x' is ambiguous`) does not make the answer a failure.
		return { _tag: "absent" };
	}
	if (kind === "quiet" && exitCode === 1 && stderr === "") {
		// --quiet probes (symbolic-ref) and config --get signal "unset" as a
		// silent exit 1; any stderr text means a real failure instead.
		return { _tag: "absent" };
	}
	if (kind === "unsetAbsent" && exitCode === 5 && stderr === "") {
		// `config --unset` of a never-set key exits 5 silently; exit 5 with
		// stderr (e.g. "multiple values") is a real failure and stays one.
		return { _tag: "absent" };
	}
	if (kind === "exitTwoAbsent" && exitCode === 2 && stderr === "") {
		// `ls-remote --exit-code` signals "no ref matched" as a silent exit 2.
		return { _tag: "absent" };
	}
	if (kind === "noSuchRemote" && stderr.includes("No such remote")) {
		return { _tag: "absent" };
	}
	if (kind === "show" && matchesAny(stderr, ABSENT_AT_REF_PATTERNS)) {
		return { _tag: "absent" };
	}
	if (kind === "refExists" && exitCode === 1) {
		return { _tag: "refMissing" };
	}
	// Classified on the raw stderr above; stored masked, because git echoes a
	// remote it could not parse — token included — and the stored stderr
	// reaches `GitCommandError.messageWithOutput` and whatever a caller logs.
	const refusal = access ? accessRefusal(stderr) : undefined;
	return {
		_tag: "failure",
		error: GitCommandError.make({
			kind: "failed",
			args,
			cwd,
			exitCode,
			stderr: scrub(stderr),
			...(refusal !== undefined ? { access: refusal } : {}),
			displayDetail: displayOf({ kind: "failed", args, exitCode, access: refusal }),
		}),
	};
};

/**
 * Copies the index file to `copy`, replacing what is there; `false` when there is no index (nothing ever staged).
 *
 * The copy keeps the real index's mtime. git trusts an entry's stat data only when the entry is older than the
 * index file; one as new as it ("racily clean") has its content compared instead (read-cache.c
 * `is_racy_timestamp`). A copy stamped now would make every such entry look trusted, and a same-size edit made in
 * the second the index was written would go unseen. Date keeps milliseconds, which only rounds the stamp down: an
 * entry racy against the real index stays racy against the copy.
 */
const copyIndex = (
	fs: FileSystem.FileSystem,
	index: string,
	copy: string,
): Effect.Effect<boolean, PlatformError.PlatformError> =>
	fs.stat(index).pipe(
		Effect.flatMap((info) =>
			fs.copyFile(index, copy).pipe(
				Effect.andThen(
					Option.match(info.mtime, {
						onNone: () => Effect.void,
						onSome: (mtime) =>
							fs.utimes(
								copy,
								Option.getOrElse(info.atime, () => mtime),
								mtime,
							),
					}),
				),
				Effect.as(true),
			),
		),
		Effect.catch((error) => (error.reason._tag === "NotFound" ? Effect.succeed(false) : Effect.fail(error))),
	);

/**
 * The typed failure for a successful git exit whose answer this package could
 * not use: output it could not parse (an older git, an unexpected locale), or a
 * file the answer named that could not be read or written (`info/exclude`).
 * The redacted argv, no stderr, the `detail` saying what went wrong, and `display`, the same account with any path,
 * quoted answer or platform message left out (`GitCommandError.displayDetail`).
 */
const unparseableOutput = (invocation: GitInvocation, cwd: string, detail: string, display: string): GitCommandError =>
	new GitCommandError({
		kind: "failed",
		args: invocation.redactedArgs,
		cwd,
		stderr: "",
		detail,
		displayDetail: display,
	});

/**
 * Runs an invocation's command in `cwd`, classifies the outcome, and never
 * fails: a spawn-level `PlatformError` and a per-run timeout are both
 * absorbed into the `"failure"` classification rather than escaping the
 * effect's error channel.
 *
 * The argv handed to `classify` — and therefore persisted into any
 * `GitCommandError` — is the invocation's REDACTED argv, never the raw one:
 * the redaction mask the pure constructor carries is applied here, at the
 * single classification choke point (the redaction policy).
 *
 * This is also the single ENVIRONMENT choke point: `env` (computed once in
 * {@link Git.layer}) is applied here the same way `cwd` is, so every one of
 * the service's members is spawned with the pins and nothing else in the
 * package needs to know they exist. The ambient {@link GitRunOptions} (env,
 * config, timeout) are read here too, beneath the pins.
 *
 * Because `GIT_CONFIG_COUNT` is among the repository variables a
 * `ignoreRepositoryEnv` locating read unsets, run-option `config` does not
 * reach those reads; that is intended. Untrusted mode's own environment
 * entries still do: {@link spawnClassified} writes them after the removal.
 */
const runClassified = (
	invocation: GitInvocation,
	cwd: string,
	kind: ClassifyKind,
	env: Record<string, string>,
	context: SpawnContext,
): Effect.Effect<Classified, never, ChildProcessSpawner.ChildProcessSpawner> =>
	Effect.flatMap(
		Effect.all([Effect.service(CurrentRunOptions), Effect.service(CurrentSpawnTrace)]),
		([runOptions, traced]) => {
			// Under GitFixture.recordSpawns only: the directory each spawn runs in, as a pin for its trace2 stream to carry.
			const pinned = traced ? { ...env, [SPAWN_CWD_VAR]: cwd } : env;
			const mode = untrustedMode(runOptions.untrusted);
			if (mode === "off") {
				return spawnClassified(invocation, cwd, kind, pinned, context, runOptions, NO_OVERRIDES);
			}
			const untrustedEnv = { ...pinned, ...UNTRUSTED_ENV };
			// A discovery read reads; it never reaches a remote, so no transport pin and no access rows, and its
			// answer is text whatever the member's own output is.
			const { pins: _memberPins, ...shared } = context;
			const discoveryContext: SpawnContext = { ...shared, access: false, transports: false, bytes: false };
			const read: DiscoveryRead = (discovery, discoveryKind) =>
				spawnClassified(discovery, cwd, discoveryKind, untrustedEnv, discoveryContext, runOptions, DISCOVERY_OVERRIDES);
			const check = workTreeCheck(context, runOptions);
			return Effect.flatMap(Effect.service(CurrentDiscovery), (discovery) => {
				const spawn = Effect.flatMap(
					discovery.active === undefined
						? untrustedOverrides(read, cwd, check, mode)
						: reusedOverrides(discovery.active, read, cwd, check, mode),
					(sets) =>
						Result.isFailure(sets)
							? Effect.succeed<Classified>({ _tag: "failure", error: sets.failure })
							: spawnClassified(
									invocation,
									cwd,
									kind,
									untrustedEnv,
									context,
									runOptions,
									// The class of member decides the set: a write keeps what the read-only pins would break.
									discovery.mutating ? sets.success.write : sets.success.read,
								),
				);
				// A mutating member's own next spawn must not reuse what this one may have changed.
				return discovery.mutating && discovery.chain.length > 0
					? Effect.ensuring(spawn, clearDiscovery(discovery.chain))
					: spawn;
			});
		},
	);

/**
 * What a member's spawn carries beside its argv and environment: the
 * locating reads' own `unset`, the inherited `GIT_CONFIG_COUNT` a scoped
 * `config` is appended after, whether the failure is read for an access
 * refusal, whether the `ext::` and `fd::` transports are pinned to `never`
 * by default (`TRANSPORT_DEFAULTS`), and whether the ambient environment
 * sets `GIT_PROXY_COMMAND`, which untrusted mode then leaves alone, and the
 * platform services the mode's work-tree check reads through.
 */
interface SpawnContext {
	readonly unset?: ReadonlyArray<string>;
	/** The platform services `Git.layer` resolved, which untrusted mode's work-tree check reads `.git` through. */
	readonly platform: DiscoveryPlatform;
	readonly inheritedConfigCount: number;
	readonly access?: boolean;
	readonly transports?: boolean;
	/** Whether stdout is collected as bytes (`Collected.bytes`) rather than decoded text. */
	readonly bytes?: boolean;
	/**
	 * Config a member pins for its own spawn, whatever any config file or run option says: written like the mode's
	 * overrides and after them (a `-c` pair, or a `GIT_CONFIG_COUNT` entry for a key holding `=`), so it wins over
	 * both. The discovery reads never carry it.
	 */
	readonly pins?: Readonly<Record<string, string>>;
	readonly ambientProxy: boolean;
	/** The repository variables the process environment sets, which a spawn inherits unless it unsets them. */
	readonly ambientRepository: AmbientRepository;
}

/**
 * The transport pins every member that takes a remote address from its
 * caller carries by default, untrusted mode or not: the `ext::` transport
 * runs its URL as a command (git-remote-ext(1)) and `fd::` speaks over
 * inherited descriptors (git-remote-fd(1)). git's own default for both is
 * already `never`, so these change nothing for a caller whose config leaves
 * them alone; they close the gap a user config setting either to `always`
 * opens. Written as `GIT_CONFIG_COUNT` entries BEFORE run-option `config`,
 * so a caller's own entry for either key, later in the list, wins.
 */
const TRANSPORT_DEFAULTS: Readonly<Record<string, string>> = {
	"protocol.ext.allow": "never",
	"protocol.fd.allow": "never",
};

/**
 * One spawn of `invocation` with `overrides.args` (`-c` pairs) placed in front
 * of its argv and `overrides.config` written as `GIT_CONFIG_COUNT` entries,
 * classified. Both are the runner's, never the constructor's, and stay out of
 * the persisted redacted argv.
 *
 * The `overrides.config` entries go after every `GIT_CONFIG_COUNT` entry in
 * force, so they win over them. When the spawn drops the inherited entries
 * (a locating read's `ignoreRepositoryEnv`, or a run option's `unset` of
 * `GIT_CONFIG_COUNT` that nothing in the spawn sets back), they start at
 * index 0 instead and survive the removal, so the mode still applies while
 * the caller's config stays dropped.
 */
const spawnClassified = (
	invocation: GitInvocation,
	cwd: string,
	kind: ClassifyKind,
	env: Record<string, string>,
	context: SpawnContext,
	runOptions: GitRunOptions,
	overrides: UntrustedOverrides,
): Effect.Effect<Classified, never, ChildProcessSpawner.ChildProcessSpawner> => {
	const { inheritedConfigCount, access = false } = context;
	const unset = context.unset ?? [];
	const args = invocation.redactedArgs;
	const maskExact = invocation.scrub;
	// Scoped config is appended after the GIT_CONFIG_COUNT entries already in force: the run options' own,
	// else the inherited environment's, which the spawn extends.
	const inherited =
		runOptions.env?.GIT_CONFIG_COUNT === undefined
			? inheritedConfigCount
			: configCount(runOptions.env.GIT_CONFIG_COUNT);
	// The transport defaults go first, so a caller's own `config` entry for either key, written after, wins.
	const config = context.transports === true ? { ...TRANSPORT_DEFAULTS, ...runOptions.config } : runOptions.config;
	// The BASE_ENV-carrying `env` argument is spread last, so a run option can
	// add keys but never undo a pin.
	const scoped = { ...runOptions.env, ...configEnv(config, inherited), ...env };
	// The mode's entries: after every entry in force, or from 0 when the spawn drops them (see above).
	const dropsConfigCount =
		unset.includes(CONFIG_COUNT) || (runOptions.unset?.includes(CONFIG_COUNT) === true && !(CONFIG_COUNT in scoped));
	const countInScope = scoped[CONFIG_COUNT];
	const inForce = dropsConfigCount ? 0 : countInScope === undefined ? inheritedConfigCount : configCount(countInScope);
	// `core.gitProxy` is first-match-wins and read before the command line, so no `-c` can replace a
	// repository's entry; an empty GIT_PROXY_COMMAND makes git skip the key altogether (connect.c
	// `git_use_proxy`, probed). One the caller or the ambient environment sets already does that, and is kept.
	const proxy: Record<string, string> =
		overrides.neutraliseProxy && !context.ambientProxy && runOptions.env?.GIT_PROXY_COMMAND === undefined
			? { GIT_PROXY_COMMAND: "" }
			: {};
	// A member's own pins ride the same two routes, after the mode's, so they win over them.
	const pins = Object.entries(context.pins ?? {});
	const pinArgs = pins.flatMap(([key, value]) => (key.includes("=") ? [] : ["-c", `${key}=${value}`]));
	const pinConfig = Object.fromEntries(pins.filter(([key]) => key.includes("=")));
	const modeEnv = { ...configEnv({ ...overrides.config, ...pinConfig }, inForce), ...proxy };
	const spawnEnv = { ...scoped, ...modeEnv };
	const duration = runOptions.timeout === undefined ? GIT_TIMEOUT : Duration.fromInputUnsafe(runOptions.timeout);
	// A run option's `unset` never strips a key the spawn sets itself, so a pin survives it. The locating
	// reads' own `unset` keeps its documented reach: it drops run-option `config` (GIT_CONFIG_COUNT) too,
	// but never the mode's own entries.
	const removals = [
		...unset.filter((key) => !(key in modeEnv)),
		...(runOptions.unset ?? []).filter((key) => !(key in spawnEnv)),
	];
	const argv = isUntrusted(runOptions.untrusted) ? withoutRecursion(invocation.command.args) : invocation.command.args;
	const own = withProgramFlag(argv, overrides);
	const base =
		overrides.args.length === 0 && pinArgs.length === 0 && own === invocation.command.args
			? invocation.command
			: ChildProcess.make(
					invocation.command.command,
					[...overrides.args, ...pinArgs, ...own],
					invocation.command.options,
				);
	// The grace after SIGTERM before SIGKILL: the run option's, else `runCollected`'s default.
	const killable =
		runOptions.forceKillAfter === undefined
			? base
			: ChildProcess.make(base.command, base.args, { ...base.options, forceKillAfter: runOptions.forceKillAfter });
	const command =
		removals.length === 0
			? ChildProcess.setEnv(ChildProcess.setCwd(killable, cwd), spawnEnv)
			: withoutVars(killable, cwd, spawnEnv, removals);
	const entry = (started: number, outcome: Collected | PlatformError.PlatformError | "timeout") =>
		transcript(invocation, started, outcome);
	const spawned = Effect.flatMap(Clock.currentTimeMillis, (started) =>
		runCollected(command, context.bytes === true).pipe(
			Effect.tap((collected) => entry(started, collected)),
			Effect.map((collected) => classify(cwd, args, collected, kind, maskExact, access)),
			Effect.catch((platformError) =>
				Effect.as(entry(started, platformError), classify(cwd, args, platformError, kind, maskExact)),
			),
			Effect.timeoutOrElse({
				duration,
				orElse: () =>
					Effect.as(
						entry(started, "timeout"),
						// Names the duration actually used: the run option, or the default.
						<Classified>{
							_tag: "failure",
							error: GitCommandError.make({
								kind: "failed",
								args,
								cwd,
								stderr: "",
								detail: `timed out after ${Duration.format(duration)}`,
								displayDetail: `${displayCommand(args)} timed out after ${Duration.format(duration)}`,
							}),
						},
					),
			}),
		),
	);
	// Under GitFixture.layerWith's `beforeSpawn` only: the test's own step, run before the process and outside its
	// clock, so the transcript's duration and the timeout measure git alone.
	return Effect.flatMap(Effect.service(CurrentBeforeSpawn), (beforeSpawn) =>
		beforeSpawn === undefined
			? spawned
			: Effect.andThen(
					Effect.suspend(() => beforeSpawn(base.args.map(String))),
					spawned,
				),
	);
};

/**
 * The environment untrusted-repository mode adds to every spawn, as a pin:
 * `GIT_OPTIONAL_LOCKS=0` keeps `git status` from writing a refreshed index
 * into a repository the caller only meant to read (git.txt);
 * `GIT_NO_LAZY_FETCH=1` keeps a read of a missing object in a partial clone
 * from fetching it (a lazy fetch runs the promisor remote's transport, a
 * remote helper or ssh command included); `GIT_PROTOCOL_FROM_USER=0` makes
 * every transport whose policy is `user` refuse (transport.c
 * `is_transport_allowed`): an unknown remote helper, and `file` unless your
 * config allows it (`protocol.file.allow=always`) or `GIT_ALLOW_PROTOCOL`
 * names it; `GIT_NO_REPLACE_OBJECTS=1` keeps a `refs/replace/*` ref of the
 * repository from swapping the commit or tree git reads for another
 * (replace-object.c); and `GIT_GRAFT_FILE` names a path that cannot exist
 * (a child of `/dev/null`), so the repository's `info/grafts` never rewrites
 * a commit's parents (commit.c reads the variable in place of that file, and
 * a file that cannot be opened is no grafts, with no warning).
 */
const UNTRUSTED_ENV = {
	GIT_OPTIONAL_LOCKS: "0",
	GIT_NO_LAZY_FETCH: "1",
	GIT_PROTOCOL_FROM_USER: "0",
	GIT_NO_REPLACE_OBJECTS: "1",
	GIT_GRAFT_FILE: "/dev/null/effected-git-no-grafts",
} as const;

/**
 * The overrides untrusted-repository mode always applies, each closing one
 * way a repository's config makes a read run a command:
 *
 * - `core.fsmonitor` names a hook git runs on every index refresh
 *   (fsmonitor.c `query_fsmonitor_hook`); `false` turns it off.
 * - `core.hooksPath` moves the hook directory; `/dev/null` holds no hook, so
 *   neither `.git/hooks` nor a repository-chosen directory runs.
 * - `protocol.ext.allow` admits the `ext::` transport, whose URL git runs as
 *   a command (transport-helper, git-remote-ext(1)); a repository can set it
 *   to `always`. `protocol.fd.allow` is its `fd::` twin.
 * - `log.showSignature` makes every `git log` verify signatures, running the
 *   gpg program (log-tree.c `show_signature`).
 * - `submodule.recurse` makes `checkout`, `reset`, `restore`, `pull` and the
 *   rest recurse into each submodule by default, running git there under the
 *   submodule's own config (`.git/modules/<name>/config`, its filters
 *   included), which the mode never reads; `false` leaves recursion to an
 *   explicit `--recurse-submodules` flag, which still wins.
 * - `maintenance.auto` and `gc.auto` make `commit`, `fetch`, `pull` and
 *   their kind run `git maintenance run --auto` afterwards, whose `gc --auto`
 *   runs the repository's `gc.recentObjectsHook` (gc.c, repack.c);
 *   `maintenance.auto=false` and `gc.auto=0` run no maintenance at all.
 * - `core.editor` and `sequence.editor` name the program git opens to edit a
 *   message or a rebase todo list. No member asks for an editor, but a
 *   repository's own settings can (`pull.rebase=interactive` makes a pull's
 *   rebase interactive); `:` is the shell's no-op, so git sees the file
 *   unedited.
 * - `core.commitGraph` makes git answer a commit's parents and generation
 *   from `objects/info/commit-graph` instead of the commit objects
 *   (commit-graph.c), a file the repository can plant; `false` reads the
 *   objects.
 *
 * Every member gets these, read or write: none of them is something a write
 * needs (a hook a caller wants run is the caller's to run).
 */
const UNTRUSTED_FIXED: ReadonlyArray<readonly [string, string]> = [
	["core.fsmonitor", "false"],
	["core.hooksPath", "/dev/null"],
	["protocol.ext.allow", "never"],
	["protocol.fd.allow", "never"],
	["log.showSignature", "false"],
	["submodule.recurse", "false"],
	["maintenance.auto", "false"],
	["gc.auto", "0"],
	["core.editor", ":"],
	["sequence.editor", ":"],
	["core.commitGraph", "false"],
];

const UNTRUSTED_FIXED_ARGS: ReadonlyArray<string> = UNTRUSTED_FIXED.flatMap(([key, value]) => [
	"-c",
	`${key}=${value}`,
]);

/**
 * The overrides for one spawn: `-c` pairs placed in front of its argv, the
 * entries `-c` cannot spell, written as `GIT_CONFIG_COUNT` environment
 * entries instead, and whether the repository's config names a
 * `core.gitProxy` the spawn must neutralise (see `spawnClassified`).
 */
/** @internal */
export interface UntrustedOverrides {
	readonly args: ReadonlyArray<string>;
	readonly config: Readonly<Record<string, string>>;
	readonly neutraliseProxy: boolean;
	/** Whether a repository-set `remote.<name>.uploadpack` must be overridden with `--upload-pack`. */
	readonly uploadPack: boolean;
	/** Whether a repository-set `remote.<name>.receivepack` must be overridden with `--receive-pack`. */
	readonly receivePack: boolean;
}

/**
 * One repository's overrides for each class of member: `read` for the
 * read-only members, `write` for the mutating ones (the shape's `mutating`
 * wrapper marks them). `write` is `read` without the submodule `ignore`
 * pins, which would hide a submodule's changes from a commit or a stash.
 */
/** @internal */
export interface UntrustedSets {
	readonly read: UntrustedOverrides;
	readonly write: UntrustedOverrides;
}

/** No overrides: a spawn outside untrusted mode. */
const NO_OVERRIDES: UntrustedOverrides = {
	args: [],
	config: {},
	neutraliseProxy: false,
	uploadPack: false,
	receivePack: false,
};

/** What each discovery read runs under: the fixed overrides alone. */
const DISCOVERY_OVERRIDES: UntrustedOverrides = { ...NO_OVERRIDES, args: UNTRUSTED_FIXED_ARGS };

const CONFIG_COUNT = "GIT_CONFIG_COUNT";

/** The config scopes a repository's own files (and what they include) report. */
const REPOSITORY_SCOPES: ReadonlySet<string> = new Set(["local", "worktree"]);

/**
 * A filter driver's command keys and the value each takes when no trusted
 * config sets it: an empty command is no filter (convert.c `apply_filter`
 * runs nothing for an empty command), and `required=false` keeps git from
 * failing the run because the emptied filter "failed".
 */
const FILTER_NEUTRAL: ReadonlyArray<readonly [string, string]> = [
	["clean", ""],
	["smudge", ""],
	["process", ""],
	["required", "false"],
];

/**
 * The per-remote programs a repository's config can name, and the flag that
 * puts git's built-in default back for each subcommand that runs one:
 * `uploadpack` runs on the serving side of a fetch over the local and ssh
 * transports (for a local remote, through the shell, on this machine),
 * `receivepack` of a push. No `-c` can replace them: git keeps the FIRST
 * value it reads (remote.c, "more than one uploadpack given, using the
 * first"), and command-line config is read last; the command's own flag wins
 * over config (probed, git 2.56).
 */
const PROGRAM_FLAGS: ReadonlyMap<string, readonly ["uploadPack" | "receivePack", string]> = new Map([
	["fetch", ["uploadPack", "--upload-pack=git-upload-pack"]],
	["pull", ["uploadPack", "--upload-pack=git-upload-pack"]],
	["ls-remote", ["uploadPack", "--upload-pack=git-upload-pack"]],
	["push", ["receivePack", "--receive-pack=git-receive-pack"]],
]);

/** Where an argv's subcommand sits: past any leading `-c` pairs the constructor wrote. */
const subcommandIndex = <W>(args: ReadonlyArray<W>): number => {
	let index = 0;
	while (args[index] === "-c") index += 2;
	return index;
};

/**
 * The argv with the default-program flag the overrides call for placed right
 * after its subcommand (past any leading `-c` pairs the constructor wrote),
 * or the same array when none applies.
 */
const withProgramFlag = <W>(args: ReadonlyArray<W>, overrides: UntrustedOverrides): ReadonlyArray<W | string> => {
	const index = subcommandIndex(args);
	const entry = PROGRAM_FLAGS.get(String(args[index]));
	if (entry === undefined || !overrides[entry[0]]) return args;
	return [...args.slice(0, index + 1), entry[1], ...args.slice(index + 1)];
};

/** The subcommands that recurse into submodules by git's default (`fetch.recurseSubmodules`, then `on-demand`). */
const RECURSING_SUBCOMMANDS: ReadonlySet<string> = new Set(["fetch", "pull"]);

/**
 * Under untrusted-repository mode, the argv with `--no-recurse-submodules` placed right after a `fetch` or `pull`
 * subcommand that carries no recursion flag of its own, or the same array. A recursing fetch runs git inside each
 * submodule under that submodule's own config, which the mode never read; a caller's explicit choice stands.
 */
const withoutRecursion = <W>(args: ReadonlyArray<W>): ReadonlyArray<W | string> => {
	const index = subcommandIndex(args);
	if (!RECURSING_SUBCOMMANDS.has(String(args[index]))) return args;
	const decided = args.some(
		(arg) => typeof arg === "string" && (arg === "--no-recurse-submodules" || arg.startsWith("--recurse-submodules")),
	);
	return decided ? args : [...args.slice(0, index + 1), "--no-recurse-submodules", ...args.slice(index + 1)];
};

/**
 * The signature programs (gpg-interface.c) and the value each takes when no trusted config sets it: git's built-in
 * default for the four signing programs, and `false` for `gpg.ssh.defaultKeyCommand`, which git runs to find an ssh
 * key when `user.signingKey` is unset and has no default (`false` runs no repository program and finds no key, so
 * the signature fails as it would with the key unset).
 */
const GPG_DEFAULTS: ReadonlyMap<string, string> = new Map([
	["gpg.program", "gpg"],
	["gpg.openpgp.program", "gpg"],
	["gpg.x509.program", "gpgsm"],
	["gpg.ssh.program", "ssh-keygen"],
	["gpg.ssh.defaultkeycommand", "false"],
]);

/**
 * The merge-driver command untrusted mode pins a repository-defined `merge.<name>.driver` to when no trusted config
 * defines that driver: git's own three-way text merge (`git merge-file`), run as git runs an external driver
 * (merge-ll.c `ll_ext_merge`), writing the result into `%A`. A driver name a repository defines shadows git's
 * built-in drivers and cannot be removed by config, so the command is replaced instead. It merges as git's built-in
 * text driver would, with the same conflict markers (`%L` long, labelled with the revisions git passes as `%X`, `%S`
 * and `%Y`), and exits non-zero on a conflict, which git reads as one; a binary file `merge-file` cannot merge is a
 * conflict that keeps ours, as git's binary driver does.
 */
const MERGE_DRIVER_NEUTRAL = "git merge-file --marker-size=%L -L %X -L %S -L %Y %A %O %B";

/** The alternate-refs program key as it is written on the command line, and as the config listing reports it. */
const ALTERNATE_REFS_KEY = "core.alternateRefsCommand";
const ALTERNATE_REFS_LISTED = "core.alternaterefscommand";

/** One `git config --list --show-scope -z` record as printed: its scope token is not yet checked. */
/** @internal */
export interface RawScopedConfigEntry {
	readonly scope: string;
	readonly key: string;
	readonly value: string;
}

/** Parses `<scope>\0<key>\n<value>\0` records: a scope token, then a `parseConfigList` record. */
const parseScopedConfig = (output: string): ReadonlyArray<RawScopedConfigEntry> => {
	const tokens = output.split("\0");
	const entries: Array<RawScopedConfigEntry> = [];
	for (let index = 0; index + 1 < tokens.length; index += 2) {
		const [entry] = parseConfigList(tokens[index + 1] ?? "");
		if (entry !== undefined) entries.push({ scope: tokens[index] ?? "", key: entry.key, value: entry.value });
	}
	return entries;
};

/** One URL rewrite rule (`url.<base>.insteadOf` / `pushInsteadOf`): a URL starting `prefix` becomes `base` + rest. */
interface UrlRewrite {
	readonly base: string;
	readonly prefix: string;
	readonly scope: string;
}

/** The rule git applies to `url`: the longest matching prefix (remote.c `alias_url`), or `undefined`. */
const rewriteFor = (url: string, rules: ReadonlyArray<UrlRewrite>): UrlRewrite | undefined => {
	let best: UrlRewrite | undefined;
	for (const rule of rules) {
		if (url.startsWith(rule.prefix) && (best === undefined || rule.prefix.length > best.prefix.length)) best = rule;
	}
	return best;
};

/** The repository-scope URL rewrite rules (`url.<base>.<variable>`) in a scoped listing. */
const repositoryRewrites = (config: ReadonlyArray<RawScopedConfigEntry>, variable: string): ReadonlyArray<UrlRewrite> =>
	config.flatMap((entry) => {
		const base = subsectionOf(entry.key);
		return REPOSITORY_SCOPES.has(entry.scope) &&
			entry.key.startsWith("url.") &&
			base !== undefined &&
			entry.key === `url.${base}.${variable}`
			? [{ base, prefix: entry.value, scope: entry.scope }]
			: [];
	});

/**
 * Whether a push destination is a local repository: a path, a `file://` URL, or an address with a DOS drive prefix
 * (`C:/r.git`, `C:r.git`), which Git for Windows reads as a path (`url_is_local_not_ssh`) although it parses as
 * scp-like.
 */
const isLocalAddress = (address: string): boolean =>
	hasDosDrivePrefix(address) || Option.isSome(Option.flatMap(GitRemote.parse(address), GitRemote.localPath));

/**
 * Whether a push argument git found no remote for is a bare name, which git would push to as a path in the work tree:
 * not empty, not `.` or `..`, no `/` (remote.c `valid_remote_nick`), and no `:`, since an scp-like `host:path` with
 * no remote of that name is an address. Asked only after git reports no such remote: a configured remote is
 * resolved by git whatever its name holds.
 */
const isRemoteNickname = (remote: string): boolean =>
	remote !== "" && remote !== "." && remote !== ".." && !remote.includes("/") && !remote.includes(":");

/** A dotted config key's subsection: the text between its first and last dot, or `undefined`. */
const subsectionOf = (key: string): string | undefined => {
	const first = key.indexOf(".");
	const last = key.lastIndexOf(".");
	return first === last ? undefined : key.slice(first + 1, last);
};

/**
 * The overrides for one spawn under untrusted-repository mode, for each class
 * of member, computed from the merged config with scopes and the working
 * tree's `.gitmodules` entries. Pure and total.
 *
 * Both classes get the fixed pins, the repository-defined filter drivers and
 * gpg programs put back to the user's values (or neutral), git's default
 * `uploadpack`/`receivepack` when the repository sets one the user's config
 * does not (as a flag, see `PROGRAM_FLAGS`), and a repository `core.gitProxy`
 * neutralised, `core.alternateRefsCommand` pinned on every spawn to the user's value or to `true`, and
 * `submodule.<name>.update` for every submodule named, pinned to a mode (never a `!` command). Reads
 * also get `diff.ignoreSubmodules=dirty` and `submodule.<name>.ignore=dirty`.
 *
 * Every key goes on the command line as `-c` except one whose name holds `=`:
 * `-c` splits at the first `=`, so `-c filter.a=b.clean=` sets `filter.a`
 * instead (probed, git 2.56). Those go through `GIT_CONFIG_COUNT`, where the
 * key is its own variable. `-c` stays the route for the rest because it wins
 * over every other command-scope source, an inherited `GIT_CONFIG_PARAMETERS`
 * included, which beats `GIT_CONFIG_COUNT` (probed). No other key needs a
 * route: a config file cannot hold a newline in a name (`\n` reads as `n`),
 * and the `-z` listing splits a record at its first newline, so no key here
 * holds one.
 *
 * @internal Exported for the structural inventory test; not on the package's surface.
 */
export const untrustedOverridesFor = (
	config: ReadonlyArray<RawScopedConfigEntry>,
	gitmodules: ReadonlyArray<RawScopedConfigEntry>,
): UntrustedSets => {
	const last = (entries: ReadonlyArray<RawScopedConfigEntry>, key: string, trustedOnly: boolean) =>
		entries.findLast((entry) => entry.key === key && !(trustedOnly && REPOSITORY_SCOPES.has(entry.scope)))?.value;
	const shared = new Map<string, string>();
	const drivers = new Set<string>();
	const gpg = new Set<string>();
	// Each program key the repository sets, by whether a user scope sets the same key: git keeps the first value it
	// reads, and user scopes are read first, so a key the user also sets already runs the user's program.
	const programs = { uploadpack: false, receivepack: false };
	const submodules = new Set<string>();
	const mergeDrivers = new Set<string>();
	const configuredHooks = new Set<string>();
	const aliases = new Set<string>();
	const protocols = new Set<string>();
	let credentialHelpers = false;
	const hookSwitches = new Set<string>();
	let neutraliseProxy = false;
	for (const entry of config) {
		const subsection = subsectionOf(entry.key);
		if (entry.key.startsWith("submodule.") && subsection !== undefined) submodules.add(subsection);
		if (!REPOSITORY_SCOPES.has(entry.scope)) continue;
		if (
			entry.key.startsWith("filter.") &&
			subsection !== undefined &&
			FILTER_NEUTRAL.some(([variable]) => entry.key === `filter.${subsection}.${variable}`)
		) {
			drivers.add(subsection);
		}
		if (entry.key === "core.gitproxy") neutraliseProxy = true;
		for (const variable of ["uploadpack", "receivepack"] as const) {
			if (
				entry.key.startsWith("remote.") &&
				entry.key.endsWith(`.${variable}`) &&
				subsection !== undefined &&
				last(config, entry.key, true) === undefined
			) {
				programs[variable] = true;
			}
		}
		if (GPG_DEFAULTS.has(entry.key)) gpg.add(entry.key);
		if (entry.key.startsWith("merge.") && entry.key.endsWith(".driver") && subsection !== undefined) {
			mergeDrivers.add(subsection);
		}
		if (entry.key.startsWith("alias.")) aliases.add(entry.key.slice("alias.".length));
		if (entry.key === "protocol.allow" || (entry.key.startsWith("protocol.") && entry.key.endsWith(".allow"))) {
			protocols.add(entry.key);
		}
		if (entry.key === "credential.helper" || (entry.key.startsWith("credential.") && entry.key.endsWith(".helper"))) {
			credentialHelpers = true;
		}
		if (entry.key.startsWith("hook.") && subsection !== undefined) {
			if (entry.key.endsWith(".command") || entry.key.endsWith(".event")) configuredHooks.add(subsection);
			if (entry.key.endsWith(".enabled")) hookSwitches.add(subsection);
		}
	}
	for (const entry of gitmodules) {
		const subsection = subsectionOf(entry.key);
		if (subsection !== undefined) submodules.add(subsection);
	}
	for (const driver of drivers) {
		for (const [variable, neutral] of FILTER_NEUTRAL) {
			const key = `filter.${driver}.${variable}`;
			shared.set(key, last(config, key, true) ?? neutral);
		}
	}
	for (const key of gpg) shared.set(key, last(config, key, true) ?? GPG_DEFAULTS.get(key) ?? "");
	// A merge driver the repository defines runs through the shell on every content merge its attributes route to
	// it (`apply --3way`, `pull`, `stash pop`): put back the user's command, else git's text merge.
	for (const name of mergeDrivers) {
		const key = `merge.${name}.driver`;
		shared.set(key, last(config, key, true) ?? MERGE_DRIVER_NEUTRAL);
	}
	// A hook the repository's config defines (`hook.<name>.command` with `hook.<name>.event`) runs whatever
	// `core.hooksPath` says (hook.c). Disable each name the repository sets a command or an event for; a switch it
	// flips (`hook.<name>.enabled`, or the event-wide `hook.<event>.enabled`) goes back to the user's value, so a hook
	// the user disabled stays off. A user hook the repository does not touch still runs.
	for (const name of configuredHooks) shared.set(`hook.${name}.enabled`, "false");
	// An alias the repository defines runs when git looks a command up by name, `remote-<helper>` for a remote helper
	// and `lfs` when git-lfs is not installed among them: emptied (an empty alias is no alias, so the lookup fails).
	for (const name of aliases) shared.set(`alias.${name}`, "");
	// A transport policy the repository sets goes back to the user's, else to git's built-in default (transport.c
	// `get_protocol_config`); `protocol.allow` also governs every protocol with no policy of its own, so when the
	// repository sets it the known-safe ones are pinned to their defaults beside it.
	for (const key of protocols) {
		const trusted = last(config, key, true);
		if (key === "protocol.allow") {
			shared.set(key, trusted ?? "user");
			if (trusted === undefined) {
				for (const safe of ["http", "https", "git", "ssh"]) {
					const own = `protocol.${safe}.allow`;
					if (!shared.has(own)) shared.set(own, last(config, own, true) ?? "always");
				}
			}
		} else {
			const name = key.slice("protocol.".length, -".allow".length);
			shared.set(
				key,
				trusted ?? (["http", "https", "git", "ssh"].includes(name) ? "always" : name === "ext" ? "never" : "user"),
			);
		}
	}
	for (const name of hookSwitches) {
		if (configuredHooks.has(name)) continue;
		const trusted = last(config, `hook.${name}.enabled`, true);
		if (trusted !== undefined) shared.set(`hook.${name}.enabled`, trusted);
	}
	// `core.alternateRefsCommand` runs through the shell whenever a fetch advertises an alternate's tips (the
	// repository has `objects/info/alternates`). No value spells git's default; `true` lists no tips, so the fetch
	// only loses the alternate as a source of haves (an empty command fails with `cannot run`; both probed, 2.56).
	// Pinned on every spawn, set or not: an alternate's own config, or one git reads later, can name it too.
	shared.set(ALTERNATE_REFS_KEY, last(config, ALTERNATE_REFS_LISTED, true) ?? "true");
	// `submodule.<name>.update = !cmd` runs `cmd` through the shell on `submodule update`; git refuses the `!` form
	// only from `.gitmodules`, never from the repository's own config. Keep the value git would use when it names a
	// mode (`checkout`, `rebase`, `merge`, `none`), then the user's, then `.gitmodules`', else `checkout`.
	for (const name of submodules) {
		const key = `submodule.${name}.update`;
		const effective = last(config, key, false) ?? last(gitmodules, key, false);
		const mode = [effective, last(config, key, true), last(gitmodules, key, false)].find(
			(value) => value !== undefined && !value.startsWith("!"),
		);
		shared.set(key, mode ?? "checkout");
	}
	const readOnly = new Map<string, string>();
	readOnly.set("diff.ignoreSubmodules", last(config, "diff.ignoresubmodules", false) === "all" ? "all" : "dirty");
	for (const name of submodules) {
		const key = `submodule.${name}.ignore`;
		const effective = last(config, key, false) ?? last(gitmodules, key, false);
		readOnly.set(key, effective === "all" ? "all" : "dirty");
	}
	// A credential helper the repository names runs on any authenticated transport. git keeps every helper it reads
	// and an empty value resets that list (credential.c), so the reset goes last and the user's own helpers, plain
	// and URL-scoped, are put back after it in the order git read them.
	const credentialPins: ReadonlyArray<readonly [string, string]> = credentialHelpers
		? [
				["credential.helper", ""],
				...config
					.filter(
						(entry) =>
							!REPOSITORY_SCOPES.has(entry.scope) &&
							(entry.key === "credential.helper" ||
								(entry.key.startsWith("credential.") && entry.key.endsWith(".helper"))),
					)
					.map((entry) => [entry.key, entry.value] as const),
			]
		: [];
	const spell = (overrides: ReadonlyMap<string, string>): UntrustedOverrides => {
		const args = [...UNTRUSTED_FIXED_ARGS];
		const env: Record<string, string> = {};
		for (const [key, value] of overrides) {
			// `-c` splits at the first `=`, so a name holding one would set another key.
			if (key.includes("=")) env[key] = value;
			else args.push("-c", `${key}=${value}`);
		}
		// Multi-valued pins, in order, last: read after every other entry, so a reset among them holds.
		for (const [key, value] of credentialPins) if (!key.includes("=")) args.push("-c", `${key}=${value}`);
		return {
			args,
			config: env,
			neutraliseProxy,
			uploadPack: programs.uploadpack,
			receivePack: programs.receivepack,
		};
	};
	return { read: spell(new Map([...shared, ...readOnly])), write: spell(shared) };
};

/** What untrusted mode's first layer does with the repository's own config (`GitUntrustedOptions.repositoryConfig`). */
type FirstLayer = "refuse" | "pin";

/** One discovery read at the guarded spawn's `cwd`, under the fixed overrides. */
type DiscoveryRead = (
	invocation: GitInvocation,
	kind: ClassifyKind,
) => Effect.Effect<Classified, never, ChildProcessSpawner.ChildProcessSpawner>;

/** The platform services untrusted mode's work-tree check reads `.git` through, the ones `Git.layer` resolved. */
interface DiscoveryPlatform {
	readonly fileSystem: FileSystem.FileSystem;
	readonly paths: Path.Path;
}

/**
 * What decides whether a discovered work tree root is the caller's: the platform to read `.git` through, and the
 * repository variables the spawn's git sees, the run options' over the process's inherited ones (a key the spawn's
 * `unset` drops does not count): both are the caller's, never the repository's.
 */
interface WorkTreeCheck {
	readonly platform: DiscoveryPlatform;
	/** The `GIT_WORK_TREE` the spawn's git sees, which git prefers to any `core.worktree`. */
	readonly workTree: string | undefined;
	/** Whether the spawn's git sees a `GIT_DIR`, so it took the repository from the caller rather than discovering it. */
	readonly gitDir: boolean;
}

const workTreeCheck = (context: SpawnContext, runOptions: GitRunOptions): WorkTreeCheck => {
	// What the spawn's git sees: the run options' value over the inherited one, unless the spawn unsets the key.
	const reaching = (key: "GIT_DIR" | "GIT_WORK_TREE"): string | undefined =>
		context.unset?.includes(key) === true ? undefined : (runOptions.env?.[key] ?? context.ambientRepository[key]);
	return { platform: context.platform, workTree: reaching("GIT_WORK_TREE"), gitDir: reaching("GIT_DIR") !== undefined };
};

/** `path`'s physical spelling, or `undefined` when it cannot be resolved; every caller then refuses. */
const physical = (platform: DiscoveryPlatform, path: string): Effect.Effect<string | undefined> =>
	platform.fileSystem.realPath(path).pipe(Effect.orElseSucceed(() => undefined));

/**
 * Whether `a` and `b` name the same directory, both resolved through `realPath`: git prints its paths in its own
 * spelling (forward slashes from Git for Windows) and `realPath` in the platform's, so neither side is compared raw.
 * A path that does not resolve matches nothing.
 */
const samePhysical = (platform: DiscoveryPlatform, a: string, b: string): Effect.Effect<boolean> =>
	Effect.map(
		Effect.all([physical(platform, a), physical(platform, b)]),
		([left, right]) => left !== undefined && left === right,
	);

/**
 * Whether `<root>/.git` is the repository directory `gitDir` (git's `--absolute-git-dir`): that directory
 * itself, or a gitfile (a linked worktree's, a submodule's) whose `gitdir:` line, resolved against `root` as git
 * resolves it, names it. Anything else, an unreadable entry included, is `false`.
 */
const holdsGitDir = (platform: DiscoveryPlatform, root: string, gitDir: string): Effect.Effect<boolean> => {
	const { fileSystem, paths } = platform;
	const entry = paths.join(root, ".git");
	return Effect.gen(function* () {
		const info = yield* fileSystem.stat(entry);
		if (info.type === "Directory") return yield* samePhysical(platform, entry, gitDir);
		if (info.type !== "File") return false;
		const parsed = GitFile.parseResult(yield* fileSystem.readFileString(entry));
		if (Result.isFailure(parsed)) return false;
		return yield* samePhysical(platform, paths.resolve(root, parsed.success.gitdir), gitDir);
	}).pipe(Effect.orElseSucceed(() => false));
};

/**
 * Whether the work tree git found, `root` beside the repository directory `gitDir`, is one untrusted mode runs in:
 *
 * - a `GIT_WORK_TREE` of the caller's names it (git prefers that variable to any `core.worktree`, so it is exactly
 *   that directory, physically);
 * - else `root`'s own `.git` is `gitDir` ({@link holdsGitDir}): git discovered the repository there, and nothing
 *   moved the work tree away from it;
 * - else, under a `GIT_DIR` of the caller's alone, `root` is `cwd` itself, which is where git puts the work tree
 *   when no `core.worktree` moved it.
 */
const acceptsRoot = (check: WorkTreeCheck, cwd: string, root: string, gitDir: string): Effect.Effect<boolean> => {
	const { platform, workTree } = check;
	if (workTree !== undefined) {
		return samePhysical(platform, platform.paths.resolve(cwd, workTree), root);
	}
	return Effect.flatMap(holdsGitDir(platform, root, gitDir), (holds) =>
		holds || !check.gitDir ? Effect.succeed(holds) : samePhysical(platform, cwd, root),
	);
};

/**
 * The work tree root `cwd` is in, or `undefined` when it has none: `notARepository`, and `absent` for a bare
 * repository, have no work tree and so no `.gitmodules`; the command reports that itself.
 *
 * A root git found that is not the caller's fails, refused: the repository's own `core.worktree` (or one its config
 * includes) moved the work tree away from the directory holding its `.git`, and git reads it while it sets the
 * repository up, before any `-c` pin applies, so every write would land in a directory the caller never named. A
 * root `cwd` does not lie inside is refused at once; one that holds `cwd` (`core.worktree = ../..` moves it to an
 * ancestor) is refused unless {@link acceptsRoot} accepts it. A submodule checkout's gitdir sets `core.worktree`
 * back at that checkout, whose `.git` gitfile points at that gitdir, so it is accepted, and so is a linked worktree.
 */
const discoverRoot = (
	read: DiscoveryRead,
	cwd: string,
	check: WorkTreeCheck,
): Effect.Effect<
	Result.Result<string | undefined, GitCommandError>,
	never,
	ChildProcessSpawner.ChildProcessSpawner
> => {
	const invocation = GitCommand.workTreeRoot();
	type Found = Result.Result<string | undefined, GitCommandError>;
	// The work tree git found is the caller's datum (`workTree`), never part of the text: a refusal's message is shown.
	const refuse = (detail: string, workTree: string): Found =>
		Result.fail(
			GitCommandError.make({
				kind: "refused",
				reason: "work-tree-moved",
				args: invocation.redactedArgs,
				cwd,
				stderr: "",
				detail,
				displayDetail: detail,
				...(workTree === "" ? {} : { workTree }),
			}),
		);
	return Effect.flatMap(read(invocation, "tree"), (top): Effect.Effect<Found> => {
		if (top._tag === "failure") return Effect.succeed(Result.fail(top.error));
		if (top._tag !== "success") return Effect.succeed(Result.succeed(undefined));
		// Root, repository directory, flag: the flag is the last line. Either path may hold a newline, so every
		// split of the two is a candidate, and only one the filesystem confirms is taken.
		const output = top.output.endsWith("\n") ? top.output.slice(0, -1) : top.output;
		const flag = output.lastIndexOf("\n");
		const paths = output.slice(0, Math.max(flag, 0));
		const splits: Array<number> = [];
		for (let at = paths.indexOf("\n"); at !== -1; at = paths.indexOf("\n", at + 1)) splits.push(at);
		const shown = splits.length === 0 ? paths : paths.slice(0, splits[0]);
		if (flag === -1 || output.slice(flag + 1) !== "true" || splits.length === 0) {
			return Effect.succeed(
				refuse(
					"untrusted mode: the repository's work tree does not contain the working directory; refusing to run outside it",
					shown,
				),
			);
		}
		return Effect.map(
			Effect.findFirst(splits, (at) => acceptsRoot(check, cwd, paths.slice(0, at), paths.slice(at + 1))),
			Option.match({
				onNone: () =>
					refuse(
						"untrusted mode: the repository's configuration moved its work tree away from the directory holding its .git; refusing to run there",
						shown,
					),
				onSome: (at) => Result.succeed(paths.slice(0, at)),
			}),
		);
	});
};

/** What discovery read of a work tree's submodule settings, and whether they came from a blob rather than its file. */
interface GitmodulesRead {
	readonly entries: ReadonlyArray<RawScopedConfigEntry>;
	readonly fromBlob: boolean;
}

/**
 * The work tree's submodule settings from where git takes them (submodule-config.c `config_from_gitmodules`): the
 * `.gitmodules` file when it exists, else the `.gitmodules` entry of the index, else the one in `HEAD`. A missing
 * source, or one with no `submodule.*` entry, is silent; with no work tree there is none.
 */
const readGitmodules = (
	read: DiscoveryRead,
	platform: DiscoveryPlatform,
	root: string | undefined,
): Effect.Effect<Result.Result<GitmodulesRead, GitCommandError>, never, ChildProcessSpawner.ChildProcessSpawner> =>
	Effect.gen(function* () {
		const none = Result.succeed<GitmodulesRead>({ entries: [], fromBlob: false });
		if (root === undefined) return none;
		const entriesOf = (classified: Classified, fromBlob: boolean): Result.Result<GitmodulesRead, GitCommandError> => {
			if (classified._tag === "failure") return Result.fail(classified.error);
			if (classified._tag !== "success") return Result.succeed({ entries: [], fromBlob });
			const entries = parseConfigList(classified.output).map(({ key, value }) => ({ scope: "file", key, value }));
			return Result.succeed({ entries, fromBlob });
		};
		const file = `${root}/.gitmodules`;
		const info = yield* Effect.result(platform.fileSystem.stat(file));
		// git tests the file with lstat; a path the platform cannot stat for another reason is read as a file too.
		if (Result.isSuccess(info) || info.failure.reason._tag !== "NotFound") {
			return entriesOf(yield* read(GitCommand.submoduleEntriesIn(file), "quiet"), false);
		}
		const objects = yield* read(GitCommand.gitmodulesObjects(), "generic");
		if (objects._tag === "failure") return Result.fail(objects.error);
		if (objects._tag !== "success") return none;
		// The first name that resolves is the one git uses; anything but a blob holds no settings.
		const found = objects.output.split("\n").find((line) => line !== "" && !/ (missing|ambiguous)$/.test(line));
		const [oid, type] = found?.split(" ") ?? [];
		if (oid === undefined || type !== "blob") return none;
		return entriesOf(yield* read(GitCommand.submoduleEntriesInBlob(oid), "quiet"), true);
	});

/** git's include depth limit (config.c `MAX_INCLUDE_DEPTH`): an included file deeper than this fails git's read. */
const MAX_INCLUDE_DEPTH = 10;

/**
 * What following the repository's include directives found: every entry of every file they reach, in the scope of
 * the repository file the chain starts from, and the directives that cannot be followed.
 */
interface FollowedIncludes {
	readonly entries: ReadonlyArray<RawScopedConfigEntry>;
	readonly unfollowable: ReadonlyArray<string>;
}

/** A path value git expands before it uses it (`~/`, `~<user>/`, `%(prefix)/`), which only git itself can expand. */
const expandsAsPath = (value: string): boolean => value.startsWith("~") || value.startsWith("%(");

/** The repository scopes whose own files can hold an include directive. */
type IncludeScope = "local" | "worktree";

/**
 * Follows every include directive in the repository's own config files, whatever its condition says, for
 * `repositoryConfig: "pin"`: the listing lists only what is active where it is read, and a condition can match in
 * another context (a new worktree, another branch), so every file a directive names is read as if it were active.
 *
 * The chains start at `<common dir>/config` for local scope and `<git dir>/config.worktree` for worktree scope, each
 * read only when the listing holds a directive in that scope. Every file is read through git as `--file <path>
 * --no-includes`, which parses and evaluates nothing, under the discovery overrides like every discovery read. A
 * directive's path follows git's rules (config.c `handle_path_include`): git expands `~/`, `~<user>/` and
 * `%(prefix)/` itself (`GitCommand.includePathsIn`), and a relative path is joined, unnormalised, to the directory of
 * the path the including file was opened by. A missing target is ignored, as git ignores it.
 *
 * A directive is unfollowable, named in `unfollowable`, when its path is empty or git cannot expand it; when its
 * target, existing or not, lies in the work tree ({@link inWorkTree}), whose content a checkout changes under a
 * reused result; when its target exists but is no regular file or cannot be read or parsed; when it closes a cycle;
 * or when its target lies deeper than `MAX_INCLUDE_DEPTH`. The target is stat'ed before git opens it, so a FIFO or a
 * device is refused rather than read.
 *
 * git resolves a nested relative path against the directory of the path it opened, so one file reached through two
 * paths (a symbolic link beside it) can include two different files: each file is followed once per physical base
 * directory, keyed by both real paths, and read through git once. A pair reached again is held to the depth limit by
 * the height of the chain below it.
 */
const followIncludes = (
	read: DiscoveryRead,
	platform: DiscoveryPlatform,
	config: ReadonlyArray<RawScopedConfigEntry>,
	cwd: string,
	workTree: string | undefined,
): Effect.Effect<Result.Result<FollowedIncludes, GitCommandError>, never, ChildProcessSpawner.ChildProcessSpawner> =>
	Effect.gen(function* () {
		const { fileSystem, paths } = platform;
		const scopes = new Set(
			config.filter((entry) => REPOSITORY_SCOPES.has(entry.scope) && isIncludeKey(entry.key)).map((e) => e.scope),
		);
		const entries: Array<RawScopedConfigEntry> = [];
		const unfollowable = new Set<string>();
		if (scopes.size === 0) return Result.succeed<FollowedIncludes>({ entries, unfollowable: [] });
		/** Each (file, base directory) pair followed, by both real paths, with the height of the chain below it. */
		const heights = new Map<string, number>();
		/** Each file read, by real path, with its entries. */
		const contents = new Map<string, ReadonlyArray<ConfigListEntry>>();

		/** The repository directory git printed for `invocation`, without its trailing newline. */
		const locate = Effect.fnUntraced(function* (invocation: GitInvocation) {
			const located = yield* read(invocation, "generic");
			if (located._tag === "failure") return Result.fail(located.error);
			if (located._tag !== "success") {
				const detail = "untrusted mode: could not locate the repository's configuration files";
				return Result.fail(
					GitCommandError.make({
						kind: "failed",
						args: invocation.redactedArgs,
						cwd,
						stderr: "",
						detail,
						displayDetail: detail,
					}),
				);
			}
			return Result.succeed(located.output.replace(/\r?\n$/, ""));
		});
		const commonDir = yield* locate(GitCommand.commonDir());
		if (Result.isFailure(commonDir)) return Result.fail(commonDir.failure);
		const gitDir = yield* locate(GitCommand.gitDir());
		if (Result.isFailure(gitDir)) return Result.fail(gitDir.failure);
		const physicalOrSelf = (path: string) => Effect.map(physical(platform, path), (real) => real ?? path);
		// Every work tree of the repository, the main one included when the read runs in a linked worktree: a checkout
		// in any of them changes what a target there holds.
		const worktrees = yield* read(GitCommand.worktreeList(), "generic");
		if (worktrees._tag === "failure") return Result.fail(worktrees.error);
		const treePaths = [
			...(workTree === undefined ? [] : [workTree]),
			...(worktrees._tag === "success"
				? parseWorktreeList(worktrees.output)
						.filter((entry) => !entry.bare)
						.map((entry) => entry.path)
				: []),
		];

		/**
		 * A directory entry's identity: its device and inode, which a case-folding or normalising filesystem gives every
		 * spelling of one entry alike, else (a platform reporting no inode) its real path. `undefined` when it does not
		 * exist.
		 */
		const identityOf = Effect.fnUntraced(function* (path: string): Effect.fn.Return<string | undefined> {
			const info = yield* Effect.result(fileSystem.stat(path));
			if (Result.isFailure(info)) return undefined;
			if (Option.isSome(info.success.ino)) return `${info.success.dev}:${info.success.ino.value}`;
			const real = yield* physical(platform, path);
			return real === undefined ? undefined : `path:${real}`;
		});
		const roots = new Set<string>();
		const exempt = new Set<string>();
		for (const tree of treePaths) {
			const id = yield* identityOf(tree);
			if (id !== undefined) roots.add(id);
			// git never tracks a work tree's own `.git`, so a repository directory there is not the tree's content.
			const dotGit = paths.join(tree, ".git");
			const info = yield* Effect.result(fileSystem.stat(dotGit));
			const dotGitId =
				Result.isSuccess(info) && info.success.type === "Directory" ? yield* identityOf(dotGit) : undefined;
			if (dotGitId !== undefined) exempt.add(dotGitId);
		}

		/**
		 * Where a directory lies, by identity, from it up to the filesystem root (a missing one by its nearest existing
		 * ancestor): in a repository directory that no checkout writes, in a work tree, or outside both.
		 */
		const placements = new Map<string, "repository" | "tree" | "outside">();
		const placementOf = Effect.fnUntraced(function* (dir: string): Effect.fn.Return<"repository" | "tree" | "outside"> {
			const known = placements.get(dir);
			if (known !== undefined) return known;
			let placement: "repository" | "tree" | "outside" = "outside";
			for (let at = dir; ; at = paths.dirname(at)) {
				const id = yield* identityOf(at);
				if (id !== undefined && exempt.has(id)) {
					placement = "repository";
					break;
				}
				if (id !== undefined && roots.has(id)) {
					placement = "tree";
					break;
				}
				if (paths.dirname(at) === at) break;
			}
			placements.set(dir, placement);
			return placement;
		});
		// The git and common directories no checkout writes, unless a work tree holds them anywhere but at its `.git`.
		for (const dir of [commonDir.success, gitDir.success]) {
			const id = yield* identityOf(dir);
			if (id !== undefined && (yield* placementOf(dir)) === "outside") exempt.add(id);
		}
		placements.clear();

		/** Whether the entry `entry` of the physical directory `parent` is a work tree's content. */
		const entryInTree = Effect.fnUntraced(function* (parent: string, entry: string): Effect.fn.Return<boolean> {
			if ((yield* placementOf(parent)) !== "tree") return false;
			const id = yield* identityOf(entry);
			return id === undefined || !exempt.has(id);
		});

		/**
		 * Whether `target`, or any entry along it, lies in a work tree of the repository, walked one component at a
		 * time as the operating system resolves it: each entry is placed by its physical parent (a tracked symbolic
		 * link is in the tree wherever it points), and where it resolves, its real path is placed too. A component that
		 * does not exist yet is placed by its nearest existing ancestor, so a target a later checkout would create is
		 * caught. Placement compares identities, never spellings.
		 */
		const inWorkTree = Effect.fnUntraced(function* (target: string): Effect.fn.Return<boolean> {
			if (roots.size === 0) return false;
			const parts = target.split(paths.sep === "/" ? "/" : /[\\/]/);
			let current = yield* physicalOrSelf(parts[0] === "" ? paths.sep : `${parts[0]}${paths.sep}`);
			let resolving = true;
			for (const part of parts.slice(1)) {
				if (part === "" || part === ".") continue;
				if (part === "..") {
					current = paths.dirname(current);
					continue;
				}
				const entry = paths.join(current, part);
				if (yield* entryInTree(current, entry)) return true;
				const real: string | undefined = resolving ? yield* physical(platform, entry) : undefined;
				if (real !== undefined && (yield* entryInTree(paths.dirname(real), real))) return true;
				resolving = real !== undefined;
				current = real ?? entry;
			}
			return false;
		});

		/** A file's entries, `undefined` when git could not read or parse it. */
		const entriesOf = Effect.fnUntraced(function* (file: string) {
			const listed = yield* read(GitCommand.configEntriesIn(file), "generic");
			return listed._tag === "success" ? parseConfigList(listed.output) : undefined;
		});

		/** A file's directives, each with the path it names (`undefined`: unfollowable), in file order. */
		const directivesOf = Effect.fnUntraced(function* (file: string, listed: ReadonlyArray<ConfigListEntry>) {
			const own = listed.filter((entry) => isIncludeKey(entry.key));
			let expanded: ReadonlyArray<ConfigListEntry> | undefined = [];
			if (own.some((entry) => expandsAsPath(entry.value))) {
				const answer = yield* read(GitCommand.includePathsIn(file), "quiet");
				const printed = answer._tag === "success" ? parseConfigList(answer.output) : undefined;
				// git drops an entry it reads as missing (`:(optional)`): matched by position only when nothing moved.
				expanded =
					printed !== undefined &&
					printed.length === own.length &&
					printed.every((entry, index) => entry.key === own[index]?.key)
						? printed
						: undefined;
			}
			return own.map((entry, index) => {
				const value = expandsAsPath(entry.value) ? expanded?.[index]?.value : entry.value;
				if (value === undefined || value === "") return { key: entry.key, target: undefined };
				return {
					key: entry.key,
					target: paths.isAbsolute(value) ? value : `${paths.dirname(file)}/${value}`,
				};
			});
		});

		/** The height of the chain below `file` (0 with no followed include), recording what cannot be followed. */
		const below = Effect.fnUntraced(function* (
			file: string,
			listed: ReadonlyArray<ConfigListEntry>,
			depth: number,
			stack: ReadonlySet<string>,
			scope: IncludeScope,
		): Effect.fn.Return<number, never, ChildProcessSpawner.ChildProcessSpawner> {
			let height = 0;
			for (const { key, target } of yield* directivesOf(file, listed)) {
				if (target === undefined) {
					unfollowable.add(key);
					continue;
				}
				const reached = yield* visit(key, target, depth + 1, stack, scope);
				if (reached !== undefined) height = Math.max(height, reached + 1);
			}
			return height;
		});

		/** Follows one directive to `target` at `depth`: its chain's height, or `undefined` for a missing target. */
		const visit = Effect.fnUntraced(function* (
			key: string,
			target: string,
			depth: number,
			stack: ReadonlySet<string>,
			scope: IncludeScope,
		): Effect.fn.Return<number | undefined, never, ChildProcessSpawner.ChildProcessSpawner> {
			// A refused directive counts as followed with nothing below it: any refusal fails the whole read anyway.
			const refuse = () => {
				unfollowable.add(key);
				return 0;
			};
			if (yield* inWorkTree(target)) return refuse();
			const info = yield* Effect.result(fileSystem.stat(target));
			if (Result.isFailure(info)) return info.failure.reason._tag === "NotFound" ? undefined : refuse();
			if (info.success.type !== "File" || depth > MAX_INCLUDE_DEPTH) return refuse();
			const [real, base] = yield* Effect.all([physical(platform, target), physical(platform, paths.dirname(target))]);
			if (real === undefined || base === undefined) return refuse();
			// A path holds no NUL, so the pair's key is unambiguous.
			const pair = `${real}${NUL}${base}`;
			if (stack.has(pair)) return refuse();
			const known = heights.get(pair);
			if (known !== undefined) return depth + known > MAX_INCLUDE_DEPTH ? refuse() : known;
			let listed = contents.get(real);
			if (listed === undefined) {
				listed = yield* entriesOf(target);
				if (listed === undefined) return refuse();
				contents.set(real, listed);
				for (const { key: listedKey, value } of listed) entries.push({ scope, key: listedKey, value });
			}
			const height = yield* below(target, listed, depth, new Set(stack).add(pair), scope);
			heights.set(pair, height);
			return height;
		});

		for (const scope of ["local", "worktree"] as const) {
			if (!scopes.has(scope)) continue;
			const root =
				scope === "local" ? paths.join(commonDir.success, "config") : paths.join(gitDir.success, "config.worktree");
			const listed = yield* entriesOf(root);
			const [real, base] = yield* Effect.all([physical(platform, root), physical(platform, paths.dirname(root))]);
			if (listed === undefined || real === undefined || base === undefined) {
				const detail = `untrusted mode: could not read the repository's ${scope} configuration file`;
				const args = GitCommand.configListWithScope().redactedArgs;
				return Result.fail(
					GitCommandError.make({ kind: "failed", args, cwd, stderr: "", detail, displayDetail: detail }),
				);
			}
			yield* below(root, listed, 0, new Set([`${real}${NUL}${base}`]), scope);
		}
		return Result.succeed<FollowedIncludes>({ entries, unfollowable: [...unfollowable] });
	});

/** One discovery's overrides, and whether its submodule settings came from a blob, which no file stat can vouch for. */
interface Discovered {
	readonly sets: UntrustedSets;
	readonly fromBlob: boolean;
}

/**
 * The merged configuration with scopes and `root`'s `.gitmodules`, read concurrently, as the overrides. `mode` is the
 * first layer's: `refuse` holds the repository's own config to the allow-list, `pin` refuses only what the overrides
 * cannot neutralise.
 */
const discoverOverrides = (
	read: DiscoveryRead,
	platform: DiscoveryPlatform,
	cwd: string,
	root: string | undefined,
	mode: FirstLayer,
): Effect.Effect<Result.Result<Discovered, GitCommandError>, never, ChildProcessSpawner.ChildProcessSpawner> =>
	Effect.gen(function* () {
		const listing = GitCommand.configListWithScope();
		const [listed, modules] = yield* Effect.all([read(listing, "generic"), readGitmodules(read, platform, root)], {
			concurrency: "unbounded",
		});
		if (listed._tag === "failure") return Result.fail(listed.error);
		if (listed._tag !== "success") {
			const detail = "untrusted mode: could not read the configuration";
			return Result.fail(
				GitCommandError.make({
					kind: "failed",
					args: listing.redactedArgs,
					cwd,
					stderr: "",
					detail,
					displayDetail: detail,
				}),
			);
		}
		if (Result.isFailure(modules)) return Result.fail(modules.failure);
		const gitmodules = modules.success.entries;
		const listedConfig = parseScopedConfig(listed.output);
		// Under `pin`, every file the repository's config includes is read whatever its condition says, and its keys
		// join the listing as the repository's own: a `-c` pin outranks every file in every context, so a condition
		// that matches later cannot bring back a program the pins already blank.
		const followed =
			mode === "pin"
				? yield* followIncludes(read, platform, listedConfig, cwd, root)
				: Result.succeed<FollowedIncludes>({ entries: [], unfollowable: [] });
		if (Result.isFailure(followed)) return Result.fail(followed.failure);
		const included = followed.success.entries;
		const config = included.length === 0 ? listedConfig : [...listedConfig, ...included];
		// Deny by default: the repository's own config may hold only the keys git writes for an ordinary checkout.
		// Anything else (a program, an include whose condition resolves elsewhere, a helper transport) is refused
		// here, before any spawn, rather than trusted to the overrides below.
		// Under `pin` the repository is the caller's to read, so only what no override can reach is refused.
		// git keeps a key's subsection whole, and a `url.<base>` or `credential.<url>` base can carry a credential.
		const keys =
			mode === "pin"
				? [...new Set([...pinRefusedRepositoryKeys(listedConfig, included), ...followed.success.unfollowable])].sort()
				: refusedRepositoryKeys(config);
		// A subsection is free text, so a credential in it may hold whitespace, which the token-wise mask reads as two
		// words and leaves alone. The backstop masks up to the last `@` first.
		const refused = [...new Set(keys.map((key) => GitRemote.redactText(maskUserinfoAnywhere(key))))];
		if (refused.length > 0) {
			return Result.fail(
				GitCommandError.make({
					kind: "refused",
					reason: "repository-config",
					keys: refused,
					args: listing.redactedArgs,
					cwd,
					stderr: "",
					detail:
						mode === "pin"
							? `untrusted mode refuses repository config its pins cannot neutralise or include directives it cannot follow: ${refused.join(", ")}`
							: `untrusted mode refuses repository config outside its allow-list: ${refused.join(", ")}`,
					// A key's subsection is free text (an `includeIf` condition is a path), so the display counts the keys.
					displayDetail:
						mode === "pin"
							? `untrusted mode refuses repository config its pins cannot neutralise or include directives it cannot follow (${refused.length} ${refused.length === 1 ? "key" : "keys"})`
							: `untrusted mode refuses repository config outside its allow-list (${refused.length} ${refused.length === 1 ? "key" : "keys"})`,
				}),
			);
		}
		return Result.succeed<Discovered>({
			sets: untrustedOverridesFor(config, gitmodules),
			fromBlob: modules.success.fromBlob,
		});
	});

/**
 * Reads what untrusted-repository mode needs before a spawn, each read through
 * {@link spawnClassified} under the fixed overrides: the work tree's root,
 * then the merged config with scopes and that root's `.gitmodules`. Any read
 * that fails fails the spawn it guards, closed: running the command without
 * its overrides is exactly what the mode exists to prevent.
 */
const untrustedOverrides = (
	read: DiscoveryRead,
	cwd: string,
	check: WorkTreeCheck,
	mode: FirstLayer,
): Effect.Effect<Result.Result<UntrustedSets, GitCommandError>, never, ChildProcessSpawner.ChildProcessSpawner> =>
	Effect.flatMap(discoverRoot(read, cwd, check), (root) =>
		Result.isFailure(root)
			? Effect.succeed(Result.fail(root.failure))
			: Effect.map(
					discoverOverrides(read, check.platform, cwd, root.success, mode),
					Result.map((found) => found.sets),
				),
	);

/**
 * One reuse scope's discovery results: each working directory's root (`undefined` for none), and the overrides per
 * entry key. Replaced whole on every change, never mutated.
 */
interface DiscoveryState {
	readonly roots: ReadonlyMap<string, string | undefined>;
	readonly overrides: ReadonlyMap<string, CachedOverrides>;
}

/**
 * One cached entry: the overrides, and what the root's `.gitmodules` held when they were read
 * ({@link gitmodulesFingerprint}). A tracked `.gitmodules` changes with a checkout the kit never sees, and its
 * submodule names feed the overrides, so a hit is reused only while the file still holds the same.
 */
interface CachedOverrides {
	readonly sets: UntrustedSets;
	readonly gitmodules: string | undefined;
}

/**
 * What `root`'s `.gitmodules` holds now, read through the platform the layer resolved: its content, `absent`, or
 * `none` with no work tree. `undefined`, which matches nothing, when it is no regular file or cannot be read, so
 * every spawn then reads it again through git. Content rather than a stat: a checkout can rewrite the file with the
 * same size within the clock's resolution, and the file is small.
 */
/** The largest `.gitmodules` a reuse-scope hit compares by content (1 MiB); a larger one is read again each spawn. */
const GITMODULES_FINGERPRINT_LIMIT = ByteSize.mebibytes(1);

const gitmodulesFingerprint = (
	platform: DiscoveryPlatform,
	root: string | undefined,
): Effect.Effect<string | undefined> => {
	if (root === undefined) return Effect.succeed("none");
	const file = platform.paths.join(root, ".gitmodules");
	return Effect.gen(function* () {
		const info = yield* Effect.result(platform.fileSystem.stat(file));
		if (Result.isFailure(info)) return info.failure.reason._tag === "NotFound" ? "absent" : undefined;
		// Not a regular file, or too large to compare cheaply on every spawn: read again through git each time.
		if (info.success.type !== "File" || ByteSize.isGreaterThan(info.success.size, GITMODULES_FINGERPRINT_LIMIT))
			return undefined;
		return `file:${yield* platform.fileSystem.readFileString(file)}`;
	}).pipe(Effect.orElseSucceed(() => undefined));
};

const EMPTY_DISCOVERY: DiscoveryState = { roots: new Map(), overrides: new Map() };

/**
 * The reuse caches in force: `active` is the one spawns read from (`undefined`: re-read before every spawn), `chain`
 * every enclosing reuse scope's cache, which a mutating member clears, and `mutating` whether the spawn runs inside
 * a mutating member. Set by `Git.withRunOptions` and by the shape's mutating-member wrapper; internal.
 */
interface DiscoveryScope {
	readonly active: SynchronizedRef.SynchronizedRef<DiscoveryState> | undefined;
	readonly chain: ReadonlyArray<SynchronizedRef.SynchronizedRef<DiscoveryState>>;
	readonly mutating: boolean;
}

const CurrentDiscovery = Context.Reference<DiscoveryScope>("@effected/git/DiscoveryScope", {
	defaultValue: () => ({ active: undefined, chain: [], mutating: false }),
});

/** The entry key for a root, or for a directory with no work tree, which keys by itself (a path holds no NUL). */
const discoveryKey = (cwd: string, root: string | undefined): string => (root === undefined ? `${NUL}${cwd}` : root);

/** The cached entry for `cwd` with the root it was read for, or `undefined` on a miss. */
const cachedOverrides = (
	state: DiscoveryState,
	cwd: string,
): { readonly entry: CachedOverrides; readonly root: string | undefined } | undefined => {
	if (!state.roots.has(cwd)) return undefined;
	const root = state.roots.get(cwd);
	const entry = state.overrides.get(discoveryKey(cwd, root));
	return entry === undefined ? undefined : { entry, root };
};

/** Whether a cached entry still holds: the root's `.gitmodules` holds what it held when the entry was read. */
const stillHolds = (entry: CachedOverrides, now: string | undefined): boolean =>
	entry.gitmodules !== undefined && entry.gitmodules === now;

/** A fill's answer beside the state to store, typed so every branch of the fill agrees. */
const filled = (
	result: Result.Result<UntrustedSets, GitCommandError>,
	next: DiscoveryState,
): readonly [Result.Result<UntrustedSets, GitCommandError>, DiscoveryState] => [result, next];

/**
 * The overrides for a spawn at `cwd` from the scope's cache, filling it on a miss. A hit holds only while the root's
 * `.gitmodules` still holds what it did when the entry was read ({@link gitmodulesFingerprint}); otherwise the entry
 * is read again. The fill runs under the cache's own lock and checks again inside it, so concurrent fibers never fill
 * one entry twice, and a clear (which takes the same lock) never interleaves with a fill. A failed read stores
 * nothing, not even the root.
 */
const reusedOverrides = (
	cache: SynchronizedRef.SynchronizedRef<DiscoveryState>,
	read: DiscoveryRead,
	cwd: string,
	check: WorkTreeCheck,
	mode: FirstLayer,
): Effect.Effect<Result.Result<UntrustedSets, GitCommandError>, never, ChildProcessSpawner.ChildProcessSpawner> =>
	Effect.flatMap(SynchronizedRef.get(cache), (seen) => {
		const fill = SynchronizedRef.modifyEffect(cache, (state) =>
			Effect.gen(function* () {
				let root = state.roots.get(cwd);
				if (!state.roots.has(cwd)) {
					const found = yield* discoverRoot(read, cwd, check);
					if (Result.isFailure(found)) return filled(Result.fail(found.failure), state);
					root = found.success;
				}
				const roots = new Map(state.roots).set(cwd, root);
				const key = discoveryKey(cwd, root);
				// Taken before the reads, so a change during them shows as a mismatch next time, never as a match.
				const gitmodules = yield* gitmodulesFingerprint(check.platform, root);
				const known = state.overrides.get(key);
				if (known !== undefined && stillHolds(known, gitmodules)) {
					return filled(Result.succeed(known.sets), { roots, overrides: state.overrides });
				}
				const discovered = yield* discoverOverrides(read, check.platform, cwd, root, mode);
				if (Result.isFailure(discovered)) return filled(Result.fail(discovered.failure), state);
				const { sets, fromBlob } = discovered.success;
				// Settings read from the index or `HEAD` change with no file to fingerprint: such an entry never matches.
				const entry: CachedOverrides = { sets, gitmodules: fromBlob ? undefined : gitmodules };
				return filled(Result.succeed(sets), { roots, overrides: new Map(state.overrides).set(key, entry) });
			}),
		);
		const hit = cachedOverrides(seen, cwd);
		if (hit === undefined) return fill;
		return Effect.flatMap(gitmodulesFingerprint(check.platform, hit.root), (now) =>
			stillHolds(hit.entry, now) ? Effect.succeed(Result.succeed(hit.entry.sets)) : fill,
		);
	});

/** Empties every cache in `chain`; each clear takes its cache's lock, so it lands after any fill in flight. */
const clearDiscovery = (chain: ReadonlyArray<SynchronizedRef.SynchronizedRef<DiscoveryState>>): Effect.Effect<void> =>
	Effect.forEach(chain, (cache) => SynchronizedRef.set(cache, EMPTY_DISCOVERY), { discard: true });

/**
 * Wraps a mutating member: it marks every spawn the member makes as a write, so untrusted mode applies its write
 * set (`UntrustedSets.write`) rather than the read set, and inside a reuse scope every such spawn clears the caches
 * after it runs and the member clears them again when it ends, however it ends: a mutating member can add a
 * submodule, rewrite the config or create the repository a later read would otherwise trust stale results for.
 * `wrapMutating` applies it to every member `MUTATING_MEMBERS` names.
 */
const mutating =
	<Args extends ReadonlyArray<unknown>, A, E, R>(member: (...args: Args) => Effect.Effect<A, E, R>) =>
	(...args: Args): Effect.Effect<A, E, R> =>
		Effect.flatMap(Effect.service(CurrentDiscovery), (discovery) => {
			const marked = Effect.provideService(member(...args), CurrentDiscovery, { ...discovery, mutating: true });
			return discovery.chain.length === 0 ? marked : Effect.ensuring(marked, clearDiscovery(discovery.chain));
		});

/**
 * The mutating members of {@link GitShape}, the ones whose TSDoc opens `Mutating:`: the one source of the
 * classification. `wrapMutating` wraps each in `mutating`, and `Git.mutatingMembers` publishes a copy, so a consumer
 * holding the public set cannot change what the service wraps. The structural test holds it to the TSDoc.
 */
const MUTATING_MEMBERS = [
	"checkout",
	"checkoutExpecting",
	"fetch",
	"fetchAny",
	"fetchRefspecs",
	"fetchUnshallow",
	"commitsThatAdd",
	"reset",
	"clean",
	"restore",
	"branchCreate",
	"branchDelete",
	"submoduleUpdate",
	"submoduleAdd",
	"submoduleInit",
	"submoduleDeinit",
	"submoduleSync",
	"submoduleSetUrl",
	"submoduleSetBranch",
	"submoduleAbsorbgitdirs",
	"submoduleForeach",
	"sparseCheckoutSet",
	"sparseCheckoutDisable",
	"clone",
	"mergeFastForward",
	"infoExcludeAdd",
	"lfsInstall",
	"lfsFetch",
	"configSet",
	"configAdd",
	"init",
	"add",
	"remoteAdd",
	"remoteRemove",
	"remoteSetUrl",
	"stashPush",
	"stashPop",
	"stashApply",
	"stashDrop",
	"tagCreate",
	"tagDelete",
	"commit",
	"apply",
	"applyReport",
	"raw",
	"hashObject",
	"hashFile",
	"push",
	"pull",
	"configUnset",
	"configRemoveSection",
	"configRenameSection",
	"rm",
	"mv",
	"worktreeAdd",
	"worktreeRemove",
] as const satisfies ReadonlyArray<keyof GitShape>;

/** Wraps every member `MUTATING_MEMBERS` names in `mutating`; the rest pass through unchanged. */
const wrapMutating = (shape: GitShape): GitShape => {
	const wrapped: Record<string, unknown> = { ...shape };
	for (const name of MUTATING_MEMBERS) {
		// `mutating` preserves each member's own signature; the loop only loses which one it holds.
		wrapped[name] = mutating(
			shape[name] as (...args: ReadonlyArray<unknown>) => Effect.Effect<unknown, unknown, unknown>,
		);
	}
	return wrapped as unknown as GitShape;
};

const encoder = new TextEncoder();

/**
 * The size of one stream as a transcript states it: `<n bytes, m lines>`, never the text. A last line with no
 * trailing newline counts as a line.
 */
const sizeOf = (text: string): string => {
	let lines = 0;
	for (let index = text.indexOf("\n"); index !== -1; index = text.indexOf("\n", index + 1)) lines++;
	if (!text.endsWith("\n")) lines++;
	return `<${encoder.encode(text).length} bytes, ${lines} ${lines === 1 ? "line" : "lines"}>`;
};

/**
 * Logs one invocation at Debug: the redacted argv as the message, then a `stdout:` and a `stderr:` line stating each
 * non-empty stream's size (`<n bytes, m lines>`; a bytes run's stdout as `<n bytes>`), never its text. Core's
 * `tracerLogger` writes a log line emitted inside a span to that span as an event, so a line here that held git's
 * output would put it in the trace that the span's veiled exit keeps it out of. Never fails.
 */
const transcript = (
	invocation: GitInvocation,
	started: number,
	outcome: Collected | PlatformError.PlatformError | "timeout",
): Effect.Effect<void> =>
	Effect.gen(function* () {
		const lines = [`git ${invocation.redactedArgs.join(" ")}`];
		let exitCode: number | string;
		if (outcome === "timeout") {
			exitCode = "timeout";
		} else if (outcome instanceof PlatformError.PlatformError) {
			// No process ran, so this is the platform's account of the spawn, not git's output.
			exitCode = "spawn-failed";
			const message = spawnFailureMessage(outcome, invocation.redactedArgs);
			lines.push(`spawn failed: ${outcome.reason._tag}: ${maskCredentialsInText(invocation.scrub(message))}`);
		} else {
			exitCode = outcome.exitCode;
			if (outcome.bytes !== undefined && outcome.bytes.length > 0) {
				lines.push(`stdout: <${outcome.bytes.length} bytes>`);
			}
			if (outcome.stdout !== "") lines.push(`stdout: ${sizeOf(outcome.stdout)}`);
			if (outcome.stderr !== "") lines.push(`stderr: ${sizeOf(outcome.stderr)}`);
		}
		const finished = yield* Clock.currentTimeMillis;
		yield* Effect.logDebug(lines.join("\n")).pipe(
			Effect.annotateLogs({ [Attr.exitCode]: exitCode, [Attr.durationMs]: finished - started }),
		);
	});

/**
 * `command` at `cwd` with `env` applied and every key in `unset` removed from
 * the inherited environment.
 *
 * @remarks
 * `ChildProcess.setEnv` takes string values only, so a removal is spelled as
 * an `undefined` value in the command's own `env` (which core types as
 * `Record<string, string | undefined>`). Under `extendEnv: true` the platform
 * spawner merges that record over the parent environment, and an `undefined`
 * value leaves the variable out of the child's environment entirely. The
 * integration suite proves the removal against a real git.
 */
const withoutVars = (
	command: ChildProcess.StandardCommand,
	cwd: string,
	env: Record<string, string>,
	unset: ReadonlyArray<string>,
): ChildProcess.StandardCommand => {
	const removed: Record<string, string | undefined> = {};
	for (const key of unset) removed[key] = undefined;
	return ChildProcess.make(command.command, command.args, {
		...command.options,
		cwd,
		env: { ...command.options.env, ...env, ...removed },
	});
};

/** Splits `-z` (NUL-terminated) output into its constituent entries. */
const parseNulSeparated = (output: string): ReadonlyArray<string> =>
	output.split("\0").filter((entry) => entry.length > 0);

/**
 * Parses NUL-terminated output whose entries may be empty (`git config --get-all -z`): every record git
 * terminated, an empty value included, with only the text after the last NUL dropped. An empty config value is
 * meaningful (an empty `remote.<name>.url` clears the URLs before it), so it must survive.
 */
const parseNulTerminated = (output: string): ReadonlyArray<string> => output.split("\0").slice(0, -1);

/**
 * Parses `git ls-tree -r -z` output: each NUL-terminated entry is
 * `<mode> <type> <oid>\t<path>`. `path` is everything after the first tab,
 * so a path containing spaces or newlines is preserved intact.
 */
const parseLsTree = (output: string): ReadonlyArray<LsTreeEntry> =>
	parseNulSeparated(output).map((entry) => {
		const tabIndex = entry.indexOf("\t");
		const header = entry.slice(0, tabIndex).split(" ");
		const path = entry.slice(tabIndex + 1);
		return LsTreeEntry.make({
			mode: header[0] ?? "",
			// git's own tree-entry format only ever emits these three kinds.
			type: (header[1] ?? "blob") as "blob" | "tree" | "commit",
			oid: header[2] ?? "",
			path,
		});
	});

/** git's one-letter name-status codes, score digits stripped (`R100` → `R`). */
const NAME_STATUS_CODES: Record<string, NameStatusEntry["status"] | undefined> = {
	A: "added",
	B: "broken",
	C: "copied",
	D: "deleted",
	M: "modified",
	R: "renamed",
	T: "typeChanged",
	U: "unmerged",
	X: "unknown",
};

/**
 * Parses `git diff --name-status -z` output. A plain entry is two NUL tokens
 * (`<code>`, `<path>`); a rename/copy entry is three (`<R|C><score>`,
 * `<oldPath>`, `<newPath>`), and only the code's first character carries the
 * status — the similarity score digits are dropped.
 */
const parseNameStatus = (output: string): ReadonlyArray<NameStatusEntry> => {
	const tokens = output.split("\0");
	const entries: Array<NameStatusEntry> = [];
	let index = 0;
	while (index < tokens.length) {
		const code = tokens[index] ?? "";
		if (code === "") {
			index += 1;
			continue;
		}
		const letter = code.charAt(0);
		const status = NAME_STATUS_CODES[letter] ?? "unknown";
		if (letter === "R" || letter === "C") {
			entries.push(NameStatusEntry.make({ status, path: tokens[index + 2] ?? "", oldPath: tokens[index + 1] ?? "" }));
			index += 3;
		} else {
			entries.push(NameStatusEntry.make({ status, path: tokens[index + 1] ?? "" }));
			index += 2;
		}
	}
	return entries;
};

/**
 * The metadata of a single commit, read via `git log -1` with NUL-separated
 * `%H` / `%G?` / `%B` placeholders.
 *
 * @public
 */
export class CommitInfo extends Schema.Class<CommitInfo>("CommitInfo")({
	/** The commit's full object id (`%H`). */
	sha: Schema.String,
	/** git's `%G?` signature verdict: Good, Bad, Unknown validity, eXpired, expired-key (Y), Revoked, cannot-check (E), None. */
	signatureStatus: Schema.Literals(["G", "B", "U", "X", "Y", "R", "E", "N"]),
	/** The raw commit message (`%B`), untrimmed — includes git's trailing format newline. */
	message: Schema.String,
}) {}

/**
 * One commit of a `git log` listing, with the paths that commit touched.
 *
 * @remarks
 * Both dates are decoded from git's strict-ISO `%aI` / `%cI` into
 * `DateTime.Utc` — the instant, comparable and orderable across commits made
 * in different timezones. **The committer's local UTC offset is not
 * preserved**: git records it, `DateTime.Utc` does not carry it, and encoding
 * a `CommitLogEntry` therefore renders both dates as `Z`-suffixed UTC rather
 * than the offset git printed. Nothing in the kit needs the offset; a consumer
 * that does wants a different member, not a wider entry.
 *
 * `paths` is the commit's `--name-only` listing, **repository-root-relative
 * regardless of the `cwd` the log ran in**, and raw (`-z` disables git's
 * C-style path quoting, so a path containing a space, a quote or a newline
 * arrives verbatim). It is EMPTY for a commit that touched nothing under the
 * requested pathspec — most commonly a merge commit, whose diff git omits by
 * default (see `Git.log`'s `firstParentDiffMerges`).
 *
 * @public
 */
export class CommitLogEntry extends Schema.Class<CommitLogEntry>("CommitLogEntry")({
	/** The commit's full object id (`%H`). */
	sha: Schema.String,
	/** When the change was authored (`%aI`), as a UTC instant. */
	authoredAt: Schema.DateTimeUtcFromString,
	/** When the commit object was written (`%cI`), as a UTC instant. */
	committedAt: Schema.DateTimeUtcFromString,
	/** The author's name (`%an`). */
	authorName: Schema.String,
	/** The author's email address (`%ae`). */
	authorEmail: Schema.String,
	/** The paths this commit touched, root-relative and raw; empty when it touched none. */
	paths: Schema.Array(Schema.String),
}) {}

/** The `\x1e` byte every `git log` record opens with (`GitCommand.log`'s `%x1e`). */
const LOG_RECORD_SEPARATOR = String.fromCodePoint(0x1e);
/** The unit separator (`%x1f`) between a stash record's fields. */
const UNIT_SEPARATOR = String.fromCodePoint(0x1f);

/**
 * Parses `GitCommand.log`'s output. Unlike this package's other parsers this
 * one can FAIL: the two dates have to decode, and a header that does not carry
 * its five fields cannot be answered with a plausible-looking entry.
 *
 * The probed byte shape per record (git 2.54, `-z`) is
 * `\x1e<sha>\0<%aI>\0<%cI>\0<%an>\0<%ae>\0` followed, only when the commit
 * touched something, by `\n` and one NUL-terminated path each. Splitting a
 * record on `\0` therefore yields the five header fields, then one token per
 * path (the FIRST of which carries git's `\n` separator ahead of the path
 * itself), then one empty token left by the final NUL. Empty output is the
 * empty log — a pathspec no commit touched exits 0 with nothing on stdout.
 */
const parseLog = (output: string): Result.Result<ReadonlyArray<CommitLogEntry>, string> => {
	if (output === "") return Result.succeed([]);
	if (!output.startsWith(LOG_RECORD_SEPARATOR)) {
		return Result.fail("log output did not open with a record separator");
	}
	const entries: Array<CommitLogEntry> = [];
	for (const record of output.split(LOG_RECORD_SEPARATOR).slice(1)) {
		const tokens = record.split("\0");
		const [sha, authoredAtIso, committedAtIso, authorName, authorEmail] = tokens;
		if (
			sha === undefined ||
			authoredAtIso === undefined ||
			committedAtIso === undefined ||
			authorName === undefined ||
			authorEmail === undefined
		) {
			return Result.fail("a log record carried fewer fields than the format declares");
		}
		const authoredAt = DateTime.make(authoredAtIso);
		const committedAt = DateTime.make(committedAtIso);
		if (Option.isNone(authoredAt) || Option.isNone(committedAt)) {
			return Result.fail(`a log record carried an undecodable date ("${authoredAtIso}", "${committedAtIso}")`);
		}
		const rest = tokens.slice(5);
		// The record's final NUL leaves one empty trailing token; dropping it is
		// what distinguishes "no paths" from "one empty path".
		if (rest[rest.length - 1] === "") rest.pop();
		entries.push(
			CommitLogEntry.make({
				sha,
				authoredAt: authoredAt.value,
				committedAt: committedAt.value,
				authorName,
				authorEmail,
				// Only the first path token carries the `\n` git prints between the
				// format output and the diff, and exactly one byte of it is git's:
				// a path may itself legally begin with a newline.
				paths: rest.map((path, index) => (index === 0 && path.startsWith("\n") ? path.slice(1) : path)),
			}),
		);
	}
	return Result.succeed(entries);
};

/** One two-letter porcelain v1 status axis code. */
const porcelainCode = Schema.Literals([" ", "M", "T", "A", "D", "R", "C", "U", "?", "!"]);

/**
 * Options for {@link StatusEntry.toLine} / {@link StatusEntry.format}: how a
 * rename/copy entry's path field renders.
 *
 * @public
 */
export interface StatusRenderOptions {
	/**
	 * `"new"` (the default) renders only the NEW path — the entry's current
	 * path, the one that exists on disk. `"arrow"` renders git's own non-`-z`
	 * porcelain form, `<origPath> -> <path>`. Non-rename entries are
	 * unaffected either way.
	 */
	readonly renames?: "new" | "arrow";
}

/**
 * One entry of a `git status --porcelain -z` listing.
 *
 * @remarks
 * **An untracked (`??`) path ending in `/` is a directory, not a file** —
 * never read or commit it as one. Which directories appear that way depends
 * on the listing's untracked-files mode (`Git.status`'s `untrackedFiles`):
 *
 * - under `"normal"`, a directory holding only untracked files collapses to
 *   one `?? dir/` entry; a directory containing an untracked nested
 *   repository collapses at the outer directory (`?? vendor/`);
 * - under `"all"` (the default), every untracked file has its own entry, and
 *   the only `??` path still ending in `/` is an untracked nested repository
 *   (`?? vendor/inner/`), which git never descends into.
 *
 * Only the untracked axis is pinned by the mode. Other git config still
 * shapes the listing — `status.renames`, for example, decides whether a
 * rename appears as an `R` entry.
 *
 * @public
 */
export class StatusEntry extends Schema.Class<StatusEntry>("StatusEntry")({
	/** The index-side status code (first porcelain column). */
	x: porcelainCode,
	/** The working-tree-side status code (second porcelain column). */
	y: porcelainCode,
	/**
	 * The entry's path, relative to the repository root — for a rename or
	 * copy, the NEW path. A `??` path ending in `/` is a directory (see the
	 * class remarks).
	 */
	path: Schema.String,
	/** The original path; present only on rename/copy entries. */
	origPath: Schema.optionalKey(Schema.String),
}) {
	/**
	 * Renders this entry back to one porcelain-shaped line: `XY <path>`.
	 *
	 * @remarks
	 * **The rename convention is decided here, once, for every consumer.** By
	 * default a rename/copy entry renders its NEW path only — `path` IS the
	 * entry's current path, the one a line-oriented downstream can actually
	 * open — which is a deliberate divergence from git's own non-`-z`
	 * rendering (`orig -> new`). The arrow form is ambiguous to naive
	 * line/whitespace splitters (paths may contain spaces, or a literal
	 * `" -> "`), so it is opt-in via `renames: "arrow"` for consumers that
	 * want git parity.
	 *
	 * A second recorded divergence: git's non-`-z` porcelain C-quotes paths
	 * containing special characters; this renderer emits paths raw. It exists
	 * for whitespace-insensitive text consumers — a machine parser should
	 * consume the decoded {@link StatusEntry} values (or `-z` output)
	 * directly, never re-parse this rendering.
	 */
	toLine(options?: StatusRenderOptions): string {
		const rendered =
			options?.renames === "arrow" && this.origPath !== undefined ? `${this.origPath} -> ${this.path}` : this.path;
		return `${this.x}${this.y} ${rendered}`;
	}

	/**
	 * Renders entries back to porcelain-shaped text: one {@link StatusEntry.toLine}
	 * line per entry, newline-joined, no trailing newline.
	 *
	 * @remarks
	 * The route back from `Git.status`'s parsed entries to line-oriented text,
	 * so a consumer whose downstream contract is porcelain-shaped text does
	 * not hand-roll its own renderer (and re-decide the rename convention —
	 * see {@link StatusEntry.toLine} for that decision). An empty array
	 * renders as the empty string.
	 */
	static readonly format = (entries: ReadonlyArray<StatusEntry>, options?: StatusRenderOptions): string =>
		entries.map((entry) => entry.toLine(options)).join("\n");
}

/**
 * Parses `git log -1 --format=%H%x00%G?%x00%B` output: exactly two NUL
 * separators, everything after the second is the raw message, untrimmed.
 * Only ever called on the successful output of this package's own format
 * string, so the separators are guaranteed present.
 */
const parseCommitInfo = (output: string): CommitInfo => {
	const first = output.indexOf("\0");
	const second = output.indexOf("\0", first + 1);
	return CommitInfo.make({
		sha: output.slice(0, first),
		// Our own format string only ever emits git's %G? verdict letters.
		signatureStatus: output.slice(first + 1, second) as CommitInfo["signatureStatus"],
		message: output.slice(second + 1),
	});
};

/**
 * Parses `git status --porcelain -z` output: each entry is `XY <path>`, and a
 * rename/copy entry appends the ORIGINAL path as one extra NUL token AFTER
 * the new path — the opposite order from `diff --name-status`.
 */
const parseStatus = (output: string): ReadonlyArray<StatusEntry> => {
	const tokens = output.split("\0");
	const entries: Array<StatusEntry> = [];
	let index = 0;
	while (index < tokens.length) {
		const token = tokens[index] ?? "";
		if (token === "") {
			index += 1;
			continue;
		}
		// Porcelain v1 only ever emits these axis codes.
		const x = token.charAt(0) as StatusEntry["x"];
		const y = token.charAt(1) as StatusEntry["y"];
		const path = token.slice(3);
		if (x === "R" || x === "C" || y === "R" || y === "C") {
			entries.push(StatusEntry.make({ x, y, path, origPath: tokens[index + 1] ?? "" }));
			index += 2;
		} else {
			entries.push(StatusEntry.make({ x, y, path }));
			index += 1;
		}
	}
	return entries;
};

/**
 * One line of a `git submodule status` listing.
 *
 * @remarks
 * The `state` decodes git's one-character prefix: `" "` → `"current"` (the
 * checked-out commit matches the index gitlink), `"-"` → `"uninitialized"`,
 * `"+"` → `"outOfSync"` (the checked-out commit differs from the gitlink),
 * `"U"` → `"conflict"` (merge conflicts). `describe` carries the
 * parenthesized `git describe` suffix git appends for initialized
 * submodules.
 *
 * @public
 */
export class SubmoduleStatusEntry extends Schema.Class<SubmoduleStatusEntry>("SubmoduleStatusEntry")({
	/** The decoded state prefix. */
	state: Schema.Literals(["current", "uninitialized", "outOfSync", "conflict"]),
	/** The submodule's checked-out (or, uninitialized, gitlink) commit sha. */
	sha: Schema.String,
	/** The submodule's path relative to the superproject root. */
	path: Schema.String,
	/** The `git describe` suffix, present only for initialized submodules. */
	describe: Schema.optionalKey(Schema.String),
}) {}

/**
 * Parses `git submodule status` output. Line-based — the one parser in this
 * package without a `-z` mode to lean on, because git does not offer one for
 * `submodule status`; a submodule path containing a newline (or a literal
 * ` (` suffix mimicking the describe parenthesis) would corrupt the parse.
 * Accepted as a git-imposed limitation.
 */
const parseSubmoduleStatus = (output: string): ReadonlyArray<SubmoduleStatusEntry> => {
	const entries: Array<SubmoduleStatusEntry> = [];
	for (const line of output.split("\n")) {
		const trimmedEnd = line.endsWith("\r") ? line.slice(0, -1) : line;
		if (trimmedEnd === "") continue;
		const prefix = trimmedEnd.charAt(0);
		const state =
			prefix === "-" ? "uninitialized" : prefix === "+" ? "outOfSync" : prefix === "U" ? "conflict" : "current";
		const rest =
			prefix === " " || prefix === "-" || prefix === "+" || prefix === "U" ? trimmedEnd.slice(1) : trimmedEnd;
		const shaEnd = rest.indexOf(" ");
		const sha = shaEnd === -1 ? rest : rest.slice(0, shaEnd);
		const remainder = shaEnd === -1 ? "" : rest.slice(shaEnd + 1);
		const describeStart = remainder.endsWith(")") ? remainder.lastIndexOf(" (") : -1;
		if (describeStart === -1) {
			entries.push(SubmoduleStatusEntry.make({ state, sha, path: remainder }));
		} else {
			entries.push(
				SubmoduleStatusEntry.make({
					state,
					sha,
					path: remainder.slice(0, describeStart),
					describe: remainder.slice(describeStart + 2, -1),
				}),
			);
		}
	}
	return entries;
};

/**
 * One ref a remote advertises, from `git ls-remote`.
 *
 * @remarks
 * `ref` is the FULL refname as advertised (`refs/heads/main`,
 * `refs/tags/v1`), including the `^{}` suffix on an annotated tag's peeled
 * entry — an annotated tag appears twice, once as the tag object and once
 * peeled to its commit.
 *
 * `sha` is 40 hex characters from a SHA-1 repository and 64 from a SHA-256
 * one, so any entry tells a caller the remote's object format before it
 * creates a repository to fetch into.
 *
 * @public
 */
export class LsRemoteEntry extends Schema.Class<LsRemoteEntry>("LsRemoteEntry")({
	/** The sha the advertised ref points at. */
	sha: Schema.String,
	/** The full advertised refname, `^{}` peel suffix included. */
	ref: Schema.String,
	/**
	 * The full refname this symbolic ref points at, such as `refs/heads/main` on
	 * the `HEAD` entry. Present only when the listing asked for `symref` and the
	 * remote advertised the ref as symbolic.
	 */
	symref: Schema.optionalKey(Schema.String),
}) {
	/**
	 * The human-facing short name of an advertised refname: the
	 * `refs/heads/` / `refs/tags/` / `refs/remotes/` prefix and any `^{}`
	 * peel suffix stripped (`refs/tags/v1^{}` → `v1`).
	 */
	static readonly shortName = (ref: string): string => {
		const base = ref.endsWith("^{}") ? ref.slice(0, -3) : ref;
		for (const prefix of ["refs/heads/", "refs/tags/", "refs/remotes/"]) {
			if (base.startsWith(prefix)) {
				return base.slice(prefix.length);
			}
		}
		return base;
	};

	/**
	 * The entries whose short name is a NEAR MISS for `ref`: not an exact
	 * match, but ending in `ref` right behind a separator (`@`, `/`, `-`,
	 * `_`) — the monorepo-prefixed-tag case, where a caller asks for
	 * `4.0.0` and the remote advertises `effect@4.0.0`.
	 *
	 * @remarks
	 * A pure, decode-side helper for validate-before-mutate flows: run
	 * `lsRemote`, look for the wanted ref, and when it is absent hand the
	 * listing to this to compute a suggestion. Deliberately a helper on the
	 * ENTRY value rather than behavior baked into the service — the service
	 * returns the full listing and the caller owns the matching policy. An
	 * annotated tag's peeled `^{}` entry shares its base short name, so a
	 * near miss on such a tag can surface both of its entries.
	 */
	static readonly nearMatches = (entries: ReadonlyArray<LsRemoteEntry>, ref: string): ReadonlyArray<LsRemoteEntry> => {
		const separators = ["@", "/", "-", "_"];
		return entries.filter((entry) => {
			const short = LsRemoteEntry.shortName(entry.ref);
			if (short === ref || !short.endsWith(ref)) {
				return false;
			}
			return separators.includes(short.charAt(short.length - ref.length - 1));
		});
	};
}

/**
 * Parses `git ls-remote` output: one `<sha>\t<refname>` line per advertised
 * ref. Line-based deliberately — refnames cannot contain a newline (or a
 * tab), so the split is safe without a `-z` mode (which `ls-remote` does not
 * offer). Under `--symref`, a `ref: <target>\t<name>` line names where a
 * symbolic ref points; it becomes the `symref` of `<name>`'s own entry, and a
 * symbolic ref git lists with no object (nothing for it to point at yet)
 * yields no entry.
 */
const parseLsRemote = (output: string): ReadonlyArray<LsRemoteEntry> => {
	const lines = output.split("\n").filter((line) => line.length > 0);
	const targets = new Map<string, string>();
	for (const line of lines) {
		if (!line.startsWith("ref: ")) continue;
		const tabIndex = line.indexOf("\t");
		targets.set(line.slice(tabIndex + 1), line.slice("ref: ".length, tabIndex));
	}
	return lines
		.filter((line) => !line.startsWith("ref: "))
		.map((line) => {
			const tabIndex = line.indexOf("\t");
			const ref = line.slice(tabIndex + 1);
			const symref = targets.get(ref);
			return LsRemoteEntry.make({
				sha: line.slice(0, tabIndex),
				ref,
				...(symref === undefined ? {} : { symref }),
			});
		});
};

/**
 * One stash entry, from `git stash list`.
 *
 * @public
 */
export class StashEntry extends Schema.Class<StashEntry>("StashEntry")({
	/** The reflog selector (`stash@{0}`) — the index other stash methods take. */
	ref: Schema.String,
	/** The stash commit's sha. */
	sha: Schema.String,
	/** The reflog subject: `WIP on <branch>: ...` or `On <branch>: <message>`. */
	message: Schema.String,
}) {}

/**
 * Parses `git stash list -z --format=%gd%x1f%H%x1f%gs` output: NUL-terminated
 * records of unit-separated (`\x1f`) fields. Reflog subjects are single-line
 * and cannot contain either separator byte.
 */
const parseStashList = (output: string): ReadonlyArray<StashEntry> =>
	parseNulSeparated(output).map((record) => {
		const [ref = "", sha = "", ...rest] = record.split(UNIT_SEPARATOR);
		return StashEntry.make({ ref, sha, message: rest.join(UNIT_SEPARATOR) });
	});

/**
 * One local (or remote-tracking) branch, from `git branch --list`.
 *
 * @public
 */
export class BranchEntry extends Schema.Class<BranchEntry>("BranchEntry")({
	/** The short branch name (`main`, or `origin/main` for a remote branch). */
	name: Schema.String,
	/** The branch tip's sha. */
	sha: Schema.String,
	/** Whether this branch is checked out in the current working tree. */
	current: Schema.Boolean,
}) {}

/**
 * Parses `git branch --list --format=%(HEAD)%00%(refname:short)%00%(objectname)`
 * output: newline-separated records (refnames cannot contain newlines) of
 * NUL-separated fields. The `%(HEAD)` marker is `*` for the checked-out
 * branch; anything else (` `, or `+` for a branch checked out in a linked
 * worktree) is not-current.
 */
const parseBranchList = (output: string): ReadonlyArray<BranchEntry> =>
	output
		.split("\n")
		.filter((line) => line.length > 0)
		.map((line) => {
			const [marker = "", name = "", sha = ""] = line.split("\0");
			return BranchEntry.make({ name, sha, current: marker === "*" });
		});

/**
 * One ref, from `git for-each-ref`.
 *
 * @public
 */
export class RefEntry extends Schema.Class<RefEntry>("RefEntry")({
	/** The full refname (`refs/tags/v1`). */
	ref: Schema.String,
	/** The sha of the object the ref points at. */
	sha: Schema.String,
	/**
	 * The pointed-at object's type. An annotated tag is `tag` (the tag
	 * object itself, not its target commit).
	 */
	objectType: Schema.Literals(["commit", "tag", "tree", "blob"]),
}) {}

/**
 * Parses `git for-each-ref --format=%(refname)%00%(objectname)%00%(objecttype)`
 * output: newline-separated records (refnames cannot contain newlines) of
 * NUL-separated fields.
 */
const parseForEachRef = (output: string): ReadonlyArray<RefEntry> =>
	output
		.split("\n")
		.filter((line) => line.length > 0)
		.map((line) => {
			const [ref = "", sha = "", objectType = "commit"] = line.split("\0");
			// Our own fixed format only ever emits git's four object types.
			return RefEntry.make({ ref, sha, objectType: objectType as RefEntry["objectType"] });
		});

/**
 * One configuration entry, from `git config --list`.
 *
 * @public
 */
export class ConfigListEntry extends Schema.Class<ConfigListEntry>("ConfigListEntry")({
	/** The canonical dotted key (`section.subsection.key`). */
	key: Schema.String,
	/**
	 * The raw value. A valueless key (git's boolean-true shorthand,
	 * `[section]` + bare `key`) surfaces as the empty string — distinguish it
	 * with `configGetAll` if the difference matters.
	 */
	value: Schema.String,
}) {}

/**
 * The scope a merged config entry came from, as `git config --show-scope` names it: `system`, `global`, `local`,
 * `worktree`, or `command` for a `-c` pair or a `GIT_CONFIG_COUNT` entry.
 *
 * @public
 */
export const ConfigEntryScope = Schema.Literals(["system", "global", "local", "worktree", "command"]);

/**
 * One entry of the merged configuration with the scope it came from, read by `Git.configListWithScope`.
 *
 * @remarks
 * An entry from an included file (`[include]`, or an `[includeIf]` whose condition holds) carries the scope of the
 * file that included it: a key a user's global config includes reads `global`.
 *
 * @public
 */
export class ScopedConfigEntry extends Schema.Class<ScopedConfigEntry>("ScopedConfigEntry")({
	/** Where git read the entry: the including file's scope for an included one. */
	scope: ConfigEntryScope,
	/** The canonical dotted key (`section.subsection.key`), lower-cased by git outside the subsection. */
	key: Schema.String,
	/** The raw value; a valueless key (git's boolean-true shorthand) is the empty string. */
	value: Schema.String,
}) {}

const isConfigEntryScope = Schema.is(ConfigEntryScope);

/**
 * Parses `git config --list -z` output: NUL-terminated records, key separated
 * from value by the FIRST newline (a config value may itself contain
 * newlines — the reason `-z` is load-bearing). A record with no newline is a
 * valueless boolean-shorthand key.
 */
const parseConfigList = (output: string): ReadonlyArray<ConfigListEntry> =>
	parseNulSeparated(output).map((record) => {
		const newlineIndex = record.indexOf("\n");
		return newlineIndex === -1
			? ConfigListEntry.make({ key: record, value: "" })
			: ConfigListEntry.make({ key: record.slice(0, newlineIndex), value: record.slice(newlineIndex + 1) });
	});

/**
 * The base `git submodule init` resolves a relative submodule URL against, chosen from the merged config as
 * submodule--helper's `resolve_relative_url` chooses it: the default remote is the current branch's
 * `branch.<name>.remote` (last value), else the only remote when exactly one is configured (any
 * `remote.<name>.*` key makes one), else `origin`; the base is that remote's last raw `url` value, no `insteadOf`
 * applied. `undefined` when that remote has no `url`, where git uses the work tree. Pure.
 */
const submoduleBaseFrom = (config: ReadonlyArray<ConfigListEntry>, branch: string | undefined): string | undefined => {
	const lastOf = (key: string) => config.findLast((entry) => entry.key === key)?.value;
	const remotes = new Set<string>();
	for (const entry of config) {
		const name = entry.key.startsWith("remote.") ? subsectionOf(entry.key) : undefined;
		if (name !== undefined) remotes.add(name);
	}
	const branchRemote = branch === undefined ? undefined : lastOf(`branch.${branch}.remote`);
	const remote = branchRemote ?? (remotes.size === 1 ? [...remotes][0] : undefined) ?? "origin";
	return lastOf(`remote.${remote}.url`);
};

/**
 * One working tree, from `git worktree list --porcelain`.
 *
 * @public
 */
export class WorktreeEntry extends Schema.Class<WorktreeEntry>("WorktreeEntry")({
	/** The working tree's absolute path. */
	path: Schema.String,
	/** The checked-out commit sha; absent for a bare repository entry. */
	head: Schema.optionalKey(Schema.String),
	/** The checked-out branch's full refname; absent when detached or bare. */
	branch: Schema.optionalKey(Schema.String),
	/** Whether the working tree is in detached-HEAD state. */
	detached: Schema.Boolean,
	/** Whether the entry is the bare repository itself. */
	bare: Schema.Boolean,
	/** Present when the worktree is locked; holds the lock reason (possibly empty). */
	locked: Schema.optionalKey(Schema.String),
	/** Present when the worktree is prunable; holds the reason (possibly empty). */
	prunable: Schema.optionalKey(Schema.String),
}) {}

/**
 * Parses `git worktree list --porcelain -z` output: NUL-terminated attribute
 * lines, one blank attribute terminating each entry. Attribute vocabulary:
 * `worktree <path>`, `HEAD <sha>`, `branch <ref>`, and the flag/annotation
 * attributes `detached`, `bare`, `locked [<reason>]`, `prunable [<reason>]`.
 */
const parseWorktreeList = (output: string): ReadonlyArray<WorktreeEntry> => {
	const entries: Array<WorktreeEntry> = [];
	let path: string | undefined;
	let head: string | undefined;
	let branch: string | undefined;
	let detached = false;
	let bare = false;
	let locked: string | undefined;
	let prunable: string | undefined;
	const flush = (): void => {
		if (path !== undefined) {
			entries.push(
				WorktreeEntry.make({
					path,
					detached,
					bare,
					...(head !== undefined ? { head } : {}),
					...(branch !== undefined ? { branch } : {}),
					...(locked !== undefined ? { locked } : {}),
					...(prunable !== undefined ? { prunable } : {}),
				}),
			);
		}
		path = undefined;
		head = undefined;
		branch = undefined;
		detached = false;
		bare = false;
		locked = undefined;
		prunable = undefined;
	};
	for (const attribute of output.split("\0")) {
		if (attribute === "") {
			flush();
		} else if (attribute.startsWith("worktree ")) {
			path = attribute.slice("worktree ".length);
		} else if (attribute.startsWith("HEAD ")) {
			head = attribute.slice("HEAD ".length);
		} else if (attribute.startsWith("branch ")) {
			branch = attribute.slice("branch ".length);
		} else if (attribute === "detached") {
			detached = true;
		} else if (attribute === "bare") {
			bare = true;
		} else if (attribute === "locked" || attribute.startsWith("locked ")) {
			locked = attribute === "locked" ? "" : attribute.slice("locked ".length);
		} else if (attribute === "prunable" || attribute.startsWith("prunable ")) {
			prunable = attribute === "prunable" ? "" : attribute.slice("prunable ".length);
		}
	}
	flush();
	return entries;
};

/**
 * How two working trees relate: the same tree, two worktrees of one
 * repository, or two repositories.
 *
 * @public
 */
export type TreeRelation = "same-tree" | "sibling-worktree" | "different-repo";

/**
 * A working tree's identity, from `Git.treeIdentity`: its physical toplevel
 * and its repository's common directory.
 *
 * @remarks
 * Both paths are git's own symlink-resolved answers, so two identities
 * compare as strings with no realpath step. Compare them only with other git
 * answers, never with a path spelled by the caller. `commonDir` is shared by
 * every worktree of one repository, and `toplevel` is different for each, so
 * the pair tells a sibling worktree apart from the same tree.
 *
 * @public
 */
export class TreeIdentity extends Schema.Class<TreeIdentity>("TreeIdentity")({
	/** The working tree's physical root (`git rev-parse --show-toplevel`). */
	toplevel: Schema.String,
	/** The repository's physical common directory, shared by all its worktrees. */
	commonDir: Schema.String,
}) {
	/**
	 * How `self` relates to `that`: `"same-tree"` when both name one working
	 * tree, `"sibling-worktree"` when they are different worktrees of one
	 * repository, `"different-repo"` otherwise.
	 */
	static readonly relation: {
		(that: TreeIdentity): (self: TreeIdentity) => TreeRelation;
		(self: TreeIdentity, that: TreeIdentity): TreeRelation;
	} = dual(2, (self: TreeIdentity, that: TreeIdentity): TreeRelation => {
		if (self.commonDir !== that.commonDir) return "different-repo";
		return self.toplevel === that.toplevel ? "same-tree" : "sibling-worktree";
	});
}

/**
 * Options for the repository-locating reads (`Git.repoRoot`, `Git.commonDir`,
 * `Git.gitDir`, `Git.treeIdentity` and `Git.stamp`) and for `Git.diffFile`.
 *
 * @public
 */
export interface GitLocateOptions {
	/**
	 * Remove the variables that point git at one particular repository from
	 * the child's environment, so git finds the repository from `cwd` alone.
	 * Default `false`.
	 *
	 * @remarks
	 * Set it in code that can run inside a git hook. git exports `GIT_DIR` to
	 * a hook (with `GIT_INDEX_FILE` and `GIT_PREFIX`), and a git that inherits
	 * `GIT_DIR` with no `GIT_WORK_TREE` takes its `cwd` as the top of the
	 * working tree. Probed against git 2.56 in a linked worktree's
	 * `pre-commit`: `rev-parse --show-toplevel` from `<worktree>/sub` answers
	 * `<worktree>/sub`, and from another repository's directory it answers that
	 * directory. With this option the answers are `<worktree>` and the other
	 * repository's real toplevel.
	 *
	 * The variables removed are the ones `git rev-parse --local-env-vars`
	 * lists, which git clears itself before it runs a command in another
	 * repository: `GIT_DIR`, `GIT_WORK_TREE`, `GIT_COMMON_DIR`,
	 * `GIT_INDEX_FILE`, `GIT_OBJECT_DIRECTORY`, `GIT_CONFIG_PARAMETERS` and the
	 * rest of that list. `GIT_CEILING_DIRECTORIES` is not on it and still
	 * applies.
	 *
	 * Only these reads (and diffFile) take the option, and it is off by default, for
	 * two reasons. A caller who sets `GIT_DIR` and `GIT_WORK_TREE` on purpose
	 * (a bare dotfiles repository, say) wants git to honour them. And a hook's
	 * staged reads must keep `GIT_INDEX_FILE`: under `git commit <paths>` it
	 * names a temporary index holding what is being committed, and a read of
	 * the real index sees something else.
	 */
	readonly ignoreRepositoryEnv?: boolean;
}

/** The variables a locating read removes from the child's environment, per `options`. */
const locateUnset = (options: GitLocateOptions | undefined): ReadonlyArray<string> =>
	options?.ignoreRepositoryEnv === true ? REPOSITORY_ENV_VARS : [];

/**
 * Splits `git rev-parse --show-toplevel --path-format=absolute
 * --git-common-dir` output into its two lines, or `undefined` when the answer
 * is not exactly two non-empty lines (an older git echoes the flag as a
 * third).
 */
const parseTreeIdentity = (output: string): TreeIdentity | undefined => {
	const lines = output.replace(/\r?\n$/, "").split(/\r?\n/);
	const [toplevel, commonDir] = lines;
	if (lines.length !== 2 || toplevel === undefined || commonDir === undefined) return undefined;
	if (toplevel === "" || commonDir === "" || commonDir.startsWith("-")) return undefined;
	return TreeIdentity.make({ toplevel, commonDir });
};

/**
 * The current branch's upstream, from `Git.upstream`.
 *
 * @public
 */
export class UpstreamBranch extends Schema.Class<UpstreamBranch>("UpstreamBranch")({
	/**
	 * The upstream's full refname: `refs/remotes/origin/main`, or
	 * `refs/heads/<b>` when the branch tracks a local branch (remote `.`).
	 */
	ref: Schema.String,
	/**
	 * The upstream's short name, the same string
	 * `git rev-parse --abbrev-ref @{upstream}` answers (`origin/main`).
	 */
	name: Schema.String,
	/**
	 * Whether the upstream is configured but its ref no longer exists (the
	 * remote branch was deleted and pruned). `ahead` and `behind` are 0 then.
	 */
	gone: Schema.Boolean,
	/** Commits on the branch that the upstream lacks. */
	ahead: Schema.Number,
	/** Commits on the upstream that the branch lacks. */
	behind: Schema.Number,
}) {}

/**
 * A named branch's upstream, from `Git.upstreamOf`: an {@link UpstreamBranch}
 * that also says which remote the branch tracks.
 *
 * @public
 */
export class BranchUpstream extends UpstreamBranch.extend<BranchUpstream>("BranchUpstream")({
	/** The remote's name (`branch.<name>.remote`), or `.` when the branch tracks a local branch. */
	remote: Schema.String,
	/**
	 * The ref on the remote (`branch.<name>.merge`), `refs/heads/main`. Its
	 * branch name need not be the local branch's, nor the one in `ref`.
	 */
	remoteRef: Schema.String,
}) {}

// git's C-locale `%(upstream:track,nobracket)`: empty when in sync, else
// `ahead N`, `behind N` or `ahead N, behind M` (`gone` is handled first).
const TRACK = /^(?:ahead (\d+)(?:, behind (\d+))?|behind (\d+))?$/;

/**
 * Parses the `for-each-ref` upstream record for exactly `branchRef`: the
 * tracking `state`, and the fields after it in `rest`. Yields `Option.none`
 * when the branch has no record (unborn, or no such branch) or no upstream,
 * and `undefined` when the tracking field is not one git's C locale writes.
 */
const parseUpstream = (output: string, branchRef: string) => {
	const prefix = `${branchRef}${NUL}`;
	const line = output.split("\n").find((record) => record.startsWith(prefix));
	if (line === undefined) return Option.none();
	const [, ref = "", name = "", track = "", ...rest] = line.split(NUL);
	if (ref === "") return Option.none();
	if (track === "gone") return Option.some({ state: { ref, name, gone: true, ahead: 0, behind: 0 }, rest });
	const counts = TRACK.exec(track);
	if (counts === null) return undefined;
	const state = {
		ref,
		name,
		gone: false,
		ahead: Number(counts[1] ?? 0),
		behind: Number(counts[2] ?? counts[3] ?? 0),
	};
	return Option.some({ state, rest });
};

/**
 * How far two refs have diverged, from `git rev-list --left-right --count`.
 *
 * @remarks
 * `ahead` counts the commits reachable from the left ref and not the right,
 * `behind` the reverse, so `ahead === 0 && behind > 0` is a fast-forward of
 * the left ref to the right one. In a shallow clone the counts stop at the
 * shallow boundary.
 *
 * @public
 */
export class AheadBehind extends Schema.Class<AheadBehind>("AheadBehind")({
	/** Commits on the left ref that the right ref lacks. */
	ahead: Schema.Number,
	/** Commits on the right ref that the left ref lacks. */
	behind: Schema.Number,
}) {}

/**
 * A {@link FollowState} whose branch has a remote-tracking ref: the branch
 * name and the commit counts between `HEAD` and
 * `refs/remotes/origin/<following>`, as last fetched.
 *
 * @remarks
 * `following` is a branch name on `origin` (`main`), not a ref. No commits
 * ahead and some behind is a fast-forward, as for {@link AheadBehind}.
 * `fetched` is always `true`, and `make` fills it.
 *
 * @public
 */
export class FollowStateFetched extends Schema.Class<FollowStateFetched>("FollowStateFetched")({
	/** The discriminant: the remote-tracking ref exists, so the counts are real. */
	fetched: Schema.tag(true),
	/** The branch on `origin` the checkout follows. */
	following: Schema.String,
	/** Commits on `HEAD` that the followed branch lacks. */
	ahead: Schema.Number,
	/** Commits on the followed branch that `HEAD` lacks. */
	behind: Schema.Number,
}) {}

/**
 * A {@link FollowState} whose branch has no remote-tracking ref yet
 * (`refs/remotes/origin/<following>` was never fetched): the branch is
 * named, and no counts exist to give.
 *
 * @remarks
 * There is no `ahead` or `behind` here on purpose: `0`/`0` would read as "up
 * to date". Fetch the branch (`Git.fetch` with
 * `+refs/heads/<following>:refs/remotes/origin/<following>` under a
 * single-branch clone) and ask again. `fetched` is always `false`, and `make`
 * fills it.
 *
 * @public
 */
export class FollowStateUnfetched extends Schema.Class<FollowStateUnfetched>("FollowStateUnfetched")({
	/** The discriminant: no remote-tracking ref, so no counts. */
	fetched: Schema.tag(false),
	/** The branch on `origin` the checkout follows. */
	following: Schema.String,
}) {}

/**
 * What a checkout follows and how far it is from it, from `Git.followState`,
 * discriminated on `fetched`: {@link FollowStateFetched} carries the counts,
 * {@link FollowStateUnfetched} names a branch whose remote-tracking ref does
 * not exist yet.
 *
 * @remarks
 * `state.fetched` narrows: `ahead` and `behind` exist only when it is
 * `true`. Construct a variant class; there is no union constructor.
 *
 * @public
 */
export type FollowState = FollowStateFetched | FollowStateUnfetched;

/**
 * The upstream a working tree's branch tracks, from `Git.workTreeState`.
 *
 * @remarks
 * Narrower than {@link UpstreamBranch}: `git status --porcelain=v2` names the
 * upstream by its short name only, so there is no full refname here.
 *
 * @public
 */
export class WorkTreeUpstream extends Schema.Class<WorkTreeUpstream>("WorkTreeUpstream")({
	/** The upstream's short name (`origin/main`), as `Git.upstream` reports it in `UpstreamBranch.name`. */
	name: Schema.String,
	/**
	 * Whether the upstream is configured but its ref no longer exists (the
	 * remote branch was deleted and pruned). `ahead` and `behind` are 0 then.
	 */
	gone: Schema.Boolean,
	/** Commits on the branch that the upstream lacks. */
	ahead: Schema.Number,
	/** Commits on the upstream that the branch lacks. */
	behind: Schema.Number,
}) {}

/**
 * Everything `Git.workTreeState` reads from one
 * `git status --porcelain=v2 --branch`: where `HEAD` is, what it tracks, and
 * whether anything is staged, unstaged, unmerged or untracked, as booleans. It
 * names no path: `Git.workingChanges` lists the changed paths.
 *
 * @remarks
 * - `branch` is absent when `HEAD` is detached; `head` is absent on an unborn
 *   branch (a repository with no commits yet), where `branch` is still set.
 * - `staged` and `unstaged` count tracked paths only, a submodule whose
 *   checkout moved or holds changes included; `untracked` is any path git
 *   neither tracks nor ignores. `conflicted` is an unmerged path.
 * - A branch literally named `(detached)` reads as a detached `HEAD`, because
 *   that is the text git prints for both.
 * - `operation` is the operation the checkout is stopped in, read from the
 *   state files git keeps for it (`MERGE_HEAD`, `rebase-merge`,
 *   `rebase-apply`, `CHERRY_PICK_HEAD`, `REVERT_HEAD`, `sequencer/todo`,
 *   `BISECT_LOG`, each where `git rev-parse --git-path` puts it). It is the
 *   first of those found in that order, as `git status` checks them. A
 *   multi-commit cherry-pick or revert whose stopped step was resolved and
 *   committed leaves only `sequencer/` behind, with no `CHERRY_PICK_HEAD` or
 *   `REVERT_HEAD` (probed, git 2.56); git still reports it in progress, and
 *   so does this field, reading `"cherry-pick"` or `"revert"` off the todo
 *   list's first command as git does. A rebase stopped at an
 *   `edit` or `break` step is detached and clean, so this field is the only
 *   thing that tells it from a submodule at its pin. A `git am` in progress
 *   reads as `"rebase"`: git keeps both in `rebase-apply`.
 *
 * @public
 */
export class WorkTreeState extends Schema.Class<WorkTreeState>("WorkTreeState")({
	/** The checked-out branch's short name; absent when `HEAD` is detached. */
	branch: Schema.optionalKey(Schema.String),
	/** The full object id `HEAD` points at; absent on an unborn branch. */
	head: Schema.optionalKey(Schema.String),
	/** The branch's upstream; absent when it has none, or when `HEAD` is detached. */
	upstream: Schema.optionalKey(WorkTreeUpstream),
	/** Whether the index differs from `HEAD` for any tracked path. */
	staged: Schema.Boolean,
	/** Whether the working tree differs from the index for any tracked path. */
	unstaged: Schema.Boolean,
	/** Whether any path is unmerged. */
	conflicted: Schema.Boolean,
	/** Whether any path is untracked and not ignored. */
	untracked: Schema.Boolean,
	/** The operation the checkout is stopped in; absent when none is. */
	operation: Schema.optionalKey(Schema.Literals(["merge", "rebase", "cherry-pick", "revert", "bisect"])),
}) {}

/**
 * What `Git.stamp` read from one checkout's index file: its modification time, size and inode, the stat data
 * `git` itself compares to tell a rewritten index from an unchanged one.
 *
 * @remarks
 * `mtime` is milliseconds since the epoch, absent when the platform reports none; `ino` is absent likewise. git
 * rewrites the index through a lock file renamed over it, so any write gives it a new inode on most filesystems,
 * and usually a new time as well.
 *
 * @public
 */
export class GitIndexStamp extends Schema.Class<GitIndexStamp>("GitIndexStamp")({
	/** The index file's modification time, in milliseconds since the epoch; absent when the platform reports none. */
	mtime: Schema.optionalKey(Schema.Number),
	/** The index file's size in bytes. */
	size: Schema.BigInt,
	/** The index file's inode number; absent when the platform reports none. */
	ino: Schema.optionalKey(Schema.BigInt),
}) {}

/**
 * A cheap stamp of a checkout's `HEAD` and index, from `Git.stamp`: two stamps of the same checkout that differ
 * mean `HEAD` or the index moved between the reads. For a cache key: compare two with `Equal.equals`, or key a
 * `Map` by {@link GitStamp.key}.
 *
 * @remarks
 * - `head` is the full object id `HEAD` resolves to; absent on an unborn branch (no commit yet).
 * - `ref` is the full refname `HEAD` points at (`refs/heads/main`), set on an unborn branch too; absent when `HEAD`
 *   is detached. A switch between two branches at the same commit moves it.
 * - `index` is the stat of this checkout's own index file (a linked worktree's, or `GIT_INDEX_FILE`'s unless the
 *   stamp was read with `ignoreRepositoryEnv`); absent when there is none yet (nothing was ever staged).
 *
 * **What moves it.** A commit, an amend, a reset, a checkout or switch, a merge, a rebase step, a pull that moves the
 * branch, and anything that writes the index: `add`, `rm`, `restore --staged`, and also a `git status` that
 * refreshes stat data without changing what is staged. That last one is a stamp that moved with nothing a cache
 * cares about changed: a spurious miss, never a stale hit.
 *
 * **What it does not detect.** An edit to a tracked file that is not staged, an untracked file, a change to the
 * configuration, a ref other than the one `HEAD` points at (another branch, a tag, a remote-tracking ref), and the
 * stash. Pair it with `Git.workTreeState` or a hash of the paths you read when those matter.
 *
 * **Same-millisecond rewrites.** The index part is stat data, not content. A rewrite that keeps the same size, lands
 * in the same millisecond and reuses the same inode reads as unchanged. git's lock-and-rename write makes the inode
 * change on common filesystems, but one that reuses a freed inode at once, or reports no inode, leaves time and size
 * to tell them apart. This is the stat-data question git itself calls racy; it does not affect `head` or `ref`.
 *
 * @public
 */
export class GitStamp extends Schema.Class<GitStamp>("GitStamp")({
	/** The full object id `HEAD` resolves to; absent on an unborn branch. */
	head: Schema.optionalKey(Schema.String),
	/** The full refname `HEAD` points at; absent when `HEAD` is detached. */
	ref: Schema.optionalKey(Schema.String),
	/** The stat of this checkout's index file; absent when it has none. */
	index: Schema.optionalKey(GitIndexStamp),
}) {
	/**
	 * The stamp as one string, for a `Map` key: equal for two stamps exactly when `Equal.equals` says they are
	 * equal. Treat it as opaque.
	 */
	get key(): string {
		const index = this.index;
		return JSON.stringify([
			this.head ?? null,
			this.ref ?? null,
			index === undefined
				? null
				: [index.mtime ?? null, String(index.size), index.ino === undefined ? null : String(index.ino)],
		]);
	}
}

/**
 * An operation a checkout can be stopped in, as {@link WorkTreeState}'s
 * `operation` and `Git.operationInProgress` report it.
 *
 * @public
 */
export type WorkTreeOperation = NonNullable<WorkTreeState["operation"]>;

/**
 * How each `OPERATION_MARKERS` row is found: a file or directory under the git directory, a pseudoref the ref
 * backend stores (a file under the `files` format, a ref-table entry under `reftable`), or the sequencer's todo
 * list, whose first command names the operation.
 */
type OperationMarker = "path" | "ref" | "sequencer";

/**
 * The state each in-progress operation leaves, in the order `git status` checks them (wt-status.c
 * `wt_status_get_state`): the first that exists names the operation. `MERGE_HEAD` stays a file under every ref
 * format (a special ref, like `FETCH_HEAD`), while `CHERRY_PICK_HEAD` and `REVERT_HEAD` move into the ref table
 * under `reftable` (probed, git 2.56). The sequencer sits between the `REVERT_HEAD` and `BISECT_LOG` rows, where git
 * consults it.
 */
const OPERATION_MARKERS: ReadonlyArray<readonly [string, WorkTreeOperation | undefined, OperationMarker]> = [
	["MERGE_HEAD", "merge", "path"],
	["rebase-apply", "rebase", "path"],
	["rebase-merge", "rebase", "path"],
	["CHERRY_PICK_HEAD", "cherry-pick", "ref"],
	["REVERT_HEAD", "revert", "ref"],
	["sequencer/todo", undefined, "sequencer"],
	["BISECT_LOG", "bisect", "path"],
];

/** The pseudorefs among `OPERATION_MARKERS`, read in one `for-each-ref` when the ref format is not `files`. */
const OPERATION_REFS = OPERATION_MARKERS.filter(([, , marker]) => marker === "ref").map(([name]) => name);

/**
 * The operation a sequencer todo list belongs to, read as git's
 * `sequencer_get_last_command` reads it: leading whitespace skipped, then
 * `pick` (or its nickname `p`) or `revert`, followed by a space or a tab.
 * Anything else names no operation. Pure.
 */
const sequencerOperation = (todo: string): WorkTreeOperation | undefined => {
	let start = 0;
	while (start < todo.length && " \t\r\n".includes(todo[start] ?? "")) start++;
	const line = todo.slice(start);
	const command = (word: string) => line.startsWith(word) && (line[word.length] === " " || line[word.length] === "\t");
	if (command("pick") || command("p")) return "cherry-pick";
	if (command("revert")) return "revert";
	return undefined;
};

// porcelain v2 `--branch` headers (wt-status.c `wt_porcelain_v2_print_tracking`):
// `# branch.oid <sha> | (initial)`, `# branch.head <name> | (detached)`,
// `# branch.upstream <name>` when one is configured, and `# branch.ab +<a> -<b>`
// only when that upstream's ref exists, so an upstream line with no `ab` line is
// a gone upstream.
const AB = /^\+(\d+) -(\d+)$/;

/**
 * Parses `status --porcelain=v2 --branch -z --no-renames` output, or answers
 * `undefined` for a record git's C locale does not write.
 */
const parseWorkTreeState = (output: string): WorkTreeState | undefined => {
	const headers = new Map<string, string>();
	let staged = false;
	let unstaged = false;
	let conflicted = false;
	let untracked = false;
	const records = output.split("\0");
	for (let index = 0; index < records.length; index++) {
		const record = records[index] ?? "";
		if (record === "") continue;
		if (record.startsWith("# ")) {
			const space = record.indexOf(" ", 2);
			headers.set(space === -1 ? record.slice(2) : record.slice(2, space), space === -1 ? "" : record.slice(space + 1));
			continue;
		}
		switch (record.slice(0, 2)) {
			case "1 ":
			case "2 ":
				if (record[2] !== ".") staged = true;
				if (record[3] !== ".") unstaged = true;
				// A rename record carries its original path as one more field; skip it
				// so a path that looks like a record is never read as one.
				if (record[0] === "2") index++;
				break;
			case "u ":
				conflicted = true;
				break;
			case "? ":
				untracked = true;
				break;
			case "! ":
				break;
			default:
				return undefined;
		}
	}
	const oid = headers.get("branch.oid");
	const head = headers.get("branch.head");
	if (oid === undefined || head === undefined || oid === "") return undefined;
	const upstreamName = headers.get("branch.upstream");
	let upstream: WorkTreeUpstream | undefined;
	if (upstreamName !== undefined) {
		const ab = headers.get("branch.ab");
		if (ab === undefined) {
			upstream = WorkTreeUpstream.make({ name: upstreamName, gone: true, ahead: 0, behind: 0 });
		} else {
			const counts = AB.exec(ab);
			if (counts === null) return undefined;
			upstream = WorkTreeUpstream.make({
				name: upstreamName,
				gone: false,
				ahead: Number(counts[1]),
				behind: Number(counts[2]),
			});
		}
	}
	return WorkTreeState.make({
		...(head === "(detached)" ? {} : { branch: head }),
		...(oid === "(initial)" ? {} : { head: oid }),
		...(upstream !== undefined && head !== "(detached)" ? { upstream } : {}),
		staged,
		unstaged,
		conflicted,
		untracked,
	});
};

/**
 * One registered submodule's state, from `Git.submoduleState`: its
 * `.gitmodules` entry, the commit the superproject records for it, and what
 * its checkout has.
 *
 * @remarks
 * `recorded` is the gitlink in the superproject's INDEX, the commit
 * `git submodule status` compares against and the next commit records; it
 * equals `HEAD:<path>` unless the gitlink is staged. `differs` is git's `+`
 * prefix: the checkout's `HEAD` is not `recorded`. `initialized` is git's
 * reading too: an uninitialised submodule (`-`) has no `checkout`.
 *
 * @public
 */
export class SubmoduleState extends Schema.Class<SubmoduleState>("SubmoduleState")({
	/** The submodule's `.gitmodules` entry: name, path, url and branch. */
	entry: GitmodulesEntry,
	/** Whether git reports the submodule initialised (any `submodule status` prefix but `-` and `U`). */
	initialized: Schema.Boolean,
	/** The commit the superproject's index records at the path; absent when it holds no gitlink there. */
	recorded: Schema.optionalKey(Schema.String),
	/** The commit the submodule's checkout has at `HEAD`; absent when it is not initialised. */
	checkout: Schema.optionalKey(Schema.String),
	/** Whether the checkout's `HEAD` differs from `recorded` (git's `+`). */
	differs: Schema.Boolean,
	/** Whether the gitlink is unmerged in the superproject (git's `U`). */
	conflicted: Schema.Boolean,
}) {}

/** Parses `rev-list --left-right --count` output: two decimal counts joined by a tab. */
const parseAheadBehind = (output: string): AheadBehind | undefined => {
	const fields = (output.endsWith("\n") ? output.slice(0, -1) : output).split("\t");
	if (fields.length !== 2 || !fields.every((field) => /^\d+$/.test(field))) return undefined;
	return AheadBehind.make({ ahead: Number(fields[0]), behind: Number(fields[1]) });
};

/**
 * `path` with every trailing `/` removed, by a backward scan: linear in the run of slashes, where the
 * `/\/+$/` replacement it stands for retries from every slash in a run that a non-slash ends (quadratic).
 */
const withoutTrailingSlashes = (path: string): string => {
	let end = path.length;
	while (end > 0 && path.charCodeAt(end - 1) === 0x2f) end--;
	return path.slice(0, end);
};

/** The characters git's `isspace` (and so `strbuf_trim`) counts as space: not `\v` or `\f`. */
const GIT_SPACE = " \t\n\r";

/**
 * One cone directory as git normalizes it (`strbuf_to_cone_pattern`): trimmed of git's spaces, then split on `/`
 * with empty and `.` segments dropped and `..` removing the segment before it. `""` when nothing is left, or when a
 * `..` climbs above the root, which git refuses.
 */
const normalizeConeDirectory = (directory: string): string => {
	let start = 0;
	let end = directory.length;
	while (start < end && GIT_SPACE.includes(directory.charAt(start))) start++;
	while (end > start && GIT_SPACE.includes(directory.charAt(end - 1))) end--;
	const segments: Array<string> = [];
	for (const segment of directory.slice(start, end).split("/")) {
		if (segment === "" || segment === ".") continue;
		if (segment === "..") {
			if (segments.pop() === undefined) return "";
			continue;
		}
		segments.push(segment);
	}
	return segments.join("/");
};

/**
 * The sparse-checkout state of one worktree, from `git sparse-checkout list`
 * and `core.sparseCheckoutCone`.
 *
 * @remarks
 * Sparse checkout off is `{ enabled: false, cone: false, patterns: [] }`, an
 * answer rather than a failure. In cone mode (`cone: true`, git's default when
 * `core.sparseCheckoutCone` is unset) `patterns` are the directories in the
 * cone, as `sparse-checkout set --cone` takes them, in canonical form
 * ({@link SparseCheckoutState.canonicalCone}): normalized as git normalizes them (no leading, trailing or
 * doubled `/`, no `.` or `..` segment), no duplicate,
 * no directory inside another listed one, sorted by UTF-16 code unit
 * (`Array.sort`'s order). Canonicalise a desired list with the same static and
 * compare element by element to tell a reapply that changes nothing. Otherwise they are the
 * raw patterns `sparse-checkout set --no-cone` took, in file order and
 * unchanged: a later non-cone pattern overrides an earlier one (`!` negation
 * included), so sorting them would change what they select. git prints them
 * one per line and raw, so a pattern holding a newline cannot be read back.
 *
 * @public
 */
export class SparseCheckoutState extends Schema.Class<SparseCheckoutState>("SparseCheckoutState")({
	/** Whether sparse checkout is on for the worktree. */
	enabled: Schema.Boolean,
	/** Whether the patterns are cone-mode directories; `false` when sparse checkout is off. */
	cone: Schema.Boolean,
	/** The directories in force, canonical (cone mode), or the patterns in force, in file order. */
	patterns: Schema.Array(Schema.String),
}) {
	/**
	 * Cone-mode directories in the canonical form `sparseCheckoutList` answers
	 * with: each normalized as git normalizes a cone directory, empty entries
	 * dropped, duplicates dropped, every directory inside another listed one
	 * dropped (`a/b` under `a`; `ab` is not inside `a`), sorted by UTF-16 code
	 * unit.
	 *
	 * @remarks
	 * Each entry is normalized as git's `strbuf_to_cone_pattern` does before
	 * it writes the cone (builtin/sparse-checkout.c, git 2.56): leading and
	 * trailing spaces, tabs, carriage returns and newlines trimmed, then
	 * `strbuf_normalize_path`: a leading `/` and doubled `/` collapse, `.`
	 * segments go, and `..` removes the segment before it. So `b//c`, `/b/c`,
	 * `./b/c/` and `b/x/../c` all read `b/c` (probed:
	 * `sparse-checkout set --cone b//c` lists `b/c`; a leading `/` is refused by `set`'s own check
	 * but normalizes to the same cone under `--skip-checks`). An entry whose
	 * `..` climbs above the root (`../x`, `a/../..`) is dropped: git refuses
	 * the whole list with "could not normalize path", so no listed state can
	 * hold one.
	 *
	 * git applies the same reduction: probed against git 2.56,
	 * `sparse-checkout set --cone a/b a c/ d/e ab` lists `a`, `ab`, `c`, `d/e`,
	 * since a listed directory already selects everything below it. So the
	 * canonical form of the list a caller is about to set, compared element by
	 * element with a listed state's `patterns`, tells whether the selection
	 * would change. Pure. Cone mode only: a `--no-cone` pattern list is
	 * order-sensitive and must not be passed here.
	 *
	 * @example
	 * ```ts
	 * import { SparseCheckoutState } from "@effected/git";
	 *
	 * console.log(SparseCheckoutState.canonicalCone(["src/", "docs", "src/lib", "docs"]));
	 * // => ["docs", "src"]
	 * ```
	 */
	static canonicalCone(directories: ReadonlyArray<string>): ReadonlyArray<string> {
		const sorted = [...new Set(directories.map(normalizeConeDirectory).filter((d) => d !== ""))].sort();
		// Sorted, a directory's descendants follow it, though not always contiguously (`a`, `a-b`, `a/b`), so each
		// entry is checked against every kept ancestor prefix rather than only the previous entry.
		const kept = new Set<string>();
		const result: Array<string> = [];
		for (const directory of sorted) {
			let inside = false;
			for (let slash = directory.indexOf("/"); slash !== -1; slash = directory.indexOf("/", slash + 1)) {
				if (kept.has(directory.slice(0, slash))) {
					inside = true;
					break;
				}
			}
			if (inside) continue;
			kept.add(directory);
			result.push(directory);
		}
		return result;
	}
}

/**
 * What a successful `git sparse-checkout set` left in the working tree outside
 * the new patterns, read off git's warnings.
 *
 * @remarks
 * `sparse-checkout set` never refuses: a tracked file with local changes
 * outside the patterns is kept, and so is a directory holding untracked files,
 * and git exits 0 with a warning. Both lists are empty when nothing was kept.
 * Paths are as git printed them, raw and repository-relative.
 *
 * @public
 */
export class SparseCheckoutSetResult extends Schema.Class<SparseCheckoutSetResult>("SparseCheckoutSetResult")({
	/** Tracked files left in place because they were not up to date (git's "left despite sparse patterns"). */
	leftBehind: Schema.Array(Schema.String),
	/** Directories left in place because they hold untracked files, each ending in `/`. */
	untrackedDirectories: Schema.Array(Schema.String),
}) {}

/** git's boolean spellings for a config value (`git config --type=bool`). */
const gitBoolean = (value: string): boolean => {
	const normalized = value.trim().toLowerCase();
	if (normalized === "true" || normalized === "yes" || normalized === "on") return true;
	if (normalized === "false" || normalized === "no" || normalized === "off" || normalized === "") return false;
	return /^-?\d+$/.test(normalized) && Number(normalized) !== 0;
};

/** What `Git.wouldOverwrite` found at one path, looked at with `lstat` and the parent's listing. */
type Lookup =
	| { readonly _tag: "absent" }
	| { readonly _tag: "unreadable" }
	| { readonly _tag: "found"; readonly kind: FoundKind }
	| { readonly _tag: "folded"; readonly kind: FoundKind; readonly onDisk?: string };

/** An `OverwriteEntry.found` value. */
type FoundKind = NonNullable<OverwriteEntry["found"]>;

/** Every proper parent directory of a root-relative path, outermost first: `a/b/c` is `a`, `a/b`. */
const parentsOf = (rel: string): ReadonlyArray<string> => {
	const parts = rel.split("/");
	return parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join("/"));
};

/** A filesystem entry type in `OverwriteEntry.found`'s spelling. */
const foundKind = (type: FileSystem.File.Type): FoundKind =>
	type === "File" ? "file" : type === "Directory" ? "directory" : type === "SymbolicLink" ? "symlink" : "other";

/** What a tree entry's mode checks out as: a link, a directory (a submodule), or a file. */
const kindOfMode = (mode: string): FoundKind =>
	mode === "120000" ? "symlink" : mode === "160000" ? "directory" : "file";

/**
 * A name's case- and normalization-folded key, used only to name the spelling a folding volume answered with. The
 * volume's own `lstat` decides whether two names collide; this key never does.
 */
const foldKey = (name: string): string => name.normalize("NFC").toLowerCase();

/**
 * Whether `root` is not a plain work-tree-relative path, which `Git.workTreePatch` refuses as an include root:
 * empty, holding a newline or NUL, absolute, or with an empty, `.` or `..` segment (one trailing `/` aside). git
 * matches a literal pathspec spelled any of those ways against nothing, so the root would carry nothing silently.
 */
const isMalformedIncludeRoot = (root: string): boolean => {
	if (root === "" || root.includes("\n") || root.includes("\0") || root.startsWith("/")) return true;
	const segments = (root.endsWith("/") ? root.slice(0, -1) : root).split("/");
	return segments.some((segment) => segment === "" || segment === "." || segment === "..");
};

/** The options `Git.apply` and `Git.applyReport` share. */
interface ApplyOptions {
	readonly threeWay?: boolean;
	readonly index?: boolean;
	readonly check?: boolean;
	readonly reverse?: boolean;
	readonly builtinMergeDrivers?: boolean;
}

/** Whether `text` is a full object id as git prints one: 40 (SHA-1) or 64 (SHA-256) lowercase hex digits. */
const isObjectId = (text: string): boolean =>
	(text.length === 40 || text.length === 64) &&
	[...text].every((char) => (char >= "0" && char <= "9") || (char >= "a" && char <= "f"));

const OBJECT_TYPES: ReadonlySet<string> = new Set(["commit", "tree", "blob", "tag"]);

/** The entry modes `Git.checkoutExpecting` accepts for an expected path: a file, an executable file, a link. */
const EXPECT_MODES: ReadonlySet<string> = new Set(["100644", "100755", "120000"]);

/** An `<oid> <type> <size>` line of `cat-file --batch` or `--batch-check`, or `undefined` for any other text. */
const parseObjectHeader = (line: string): GitObjectInfo | undefined => {
	const parts = line.split(" ");
	const [oid, type, size] = parts;
	if (parts.length !== 3 || oid === undefined || type === undefined || size === undefined) return undefined;
	if (
		!isObjectId(oid) ||
		!OBJECT_TYPES.has(type) ||
		size === "" ||
		[...size].some((char) => char < "0" || char > "9")
	) {
		return undefined;
	}
	return GitObjectInfo.make({ oid, type: type as GitObjectInfo["type"], size: Number(size) });
};

/**
 * Parses `git apply --numstat -z` output: one `<added>\t<deleted>\t<path>` record per file, NUL-terminated, with
 * `-\t-` standing for a binary file.
 */
const parseApplyNumstat = (output: string): ReadonlyArray<{ readonly path: string; readonly binary: boolean }> =>
	output.split("\0").flatMap((record) => {
		const first = record.indexOf("\t");
		const second = first === -1 ? -1 : record.indexOf("\t", first + 1);
		return second === -1 ? [] : [{ path: record.slice(second + 1), binary: record.startsWith("-\t-\t") }];
	});

/**
 * Parses `git grep -n -z` output for the conflict-marker pattern: one `<path>\0<line>\0<text>\n` record per
 * matching line. A path is read up to its NUL, so one holding a newline survives.
 */
const parseConflictMarkers = (output: string): ReadonlyMap<string, ReadonlyArray<ConflictMarker>> => {
	const found = new Map<string, Array<ConflictMarker>>();
	let at = 0;
	while (at < output.length) {
		const pathEnd = output.indexOf("\0", at);
		const lineEnd = pathEnd === -1 ? -1 : output.indexOf("\0", pathEnd + 1);
		if (pathEnd === -1 || lineEnd === -1) break;
		const feed = output.indexOf("\n", lineEnd + 1);
		const textEnd = feed === -1 ? output.length : feed;
		const line = Number(output.slice(pathEnd + 1, lineEnd));
		const kind = conflictMarkerKind(output.slice(lineEnd + 1, textEnd));
		if (Number.isInteger(line) && kind !== undefined) {
			const path = output.slice(at, pathEnd);
			const markers = found.get(path) ?? [];
			markers.push(ConflictMarker.make({ line, kind }));
			found.set(path, markers);
		}
		at = textEnd + 1;
	}
	return found;
};

/** An exclude file's lines with their `\n` or `\r\n` removed and a leading byte order mark dropped. */
const excludeLines = (text: string): ReadonlyArray<string> => {
	const body = ByteOrderMark.strip(text);
	if (body === "") return [];
	const lines = body.split("\n").map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line));
	// The empty string after a final line break is not a line.
	return body.endsWith("\n") ? lines.slice(0, -1) : lines;
};

/**
 * The patterns of an exclude file's text: every line but blank ones and `#`
 * comments, its line break removed, a leading byte order mark dropped.
 * Leading whitespace is kept, as git keeps it.
 */
const excludePatterns = (text: string): ReadonlyArray<string> =>
	excludeLines(text).filter((line) => line.trim() !== "" && !line.startsWith("#"));

/**
 * The exclude file's text with `pattern` appended as its own line, or
 * `undefined` when a line equal to `pattern` is already there.
 *
 * @remarks
 * Everything already in the file is kept byte for byte. The new line ends
 * with the file's own line break, `\r\n` when its first line break is one and
 * `\n` otherwise, and a missing final line break is added first, so the
 * pattern never fuses onto the last line.
 */
const appendExcludePattern = (text: string, pattern: string): string | undefined => {
	if (excludeLines(text).includes(pattern)) return undefined;
	const firstBreak = text.indexOf("\n");
	const eol = firstBreak > 0 && text[firstBreak - 1] === "\r" ? "\r\n" : "\n";
	const separator = ByteOrderMark.strip(text) === "" || text.endsWith("\n") ? "" : eol;
	return `${text}${separator}${pattern}${eol}`;
};

/**
 * One index (staging area) entry, from `git ls-files --stage`.
 *
 * @remarks
 * The index-side sibling of {@link LsTreeEntry}: this is the ONLY place a
 * staged-but-uncommitted gitlink (`mode` `160000`) is visible — `lsTree`
 * reads the committed tree and misses exactly that window.
 *
 * @public
 */
export class LsFilesEntry extends Schema.Class<LsFilesEntry>("LsFilesEntry")({
	/** The entry's file mode, e.g. `100644` — `160000` for a gitlink. */
	mode: Schema.String,
	/** The staged object id. */
	oid: Schema.String,
	/** The merge stage: `0` normally; `1`/`2`/`3` during an unresolved merge. */
	stage: Schema.Number,
	/** The entry's path, relative to `cwd`. May contain spaces or newlines. */
	path: Schema.String,
	/**
	 * Whether the entry carries the skip-worktree bit (`git update-index
	 * --skip-worktree`, and every entry outside a sparse checkout): git
	 * leaves its working-tree file alone. Always `false` on an unmerged
	 * entry, whose tag git reports as unmerged instead. `make` defaults it to
	 * `false`.
	 */
	skipWorktree: Schema.Boolean.pipe(Schema.withConstructorDefault(Effect.succeed(false))),
	/**
	 * Whether the entry carries the assume-unchanged bit (`git update-index
	 * --assume-unchanged`): git does not stat its working-tree file, so a
	 * change there goes unreported. `make` defaults it to `false`.
	 */
	assumeUnchanged: Schema.Boolean.pipe(Schema.withConstructorDefault(Effect.succeed(false))),
}) {}

/**
 * Parses `git ls-files --stage -v -z` output: each NUL-terminated entry is
 * `<tag> <mode> <oid> <stage>\t<path>`. `path` is everything after the first
 * tab, so a path containing spaces or newlines is preserved intact — the same
 * split rule as `parseLsTree`. The tag is `S` for skip-worktree, lower case for
 * assume-unchanged (ls-files.c `show_ce`, probed against git 2.56).
 */
const parseLsFiles = (output: string): ReadonlyArray<LsFilesEntry> =>
	parseNulSeparated(output).map((entry) => {
		const tabIndex = entry.indexOf("\t");
		const [tag = "", mode = "", oid = "", stage = "0"] = entry.slice(0, tabIndex).split(" ");
		return LsFilesEntry.make({
			mode,
			oid,
			stage: Number(stage),
			path: entry.slice(tabIndex + 1),
			skipWorktree: tag.toUpperCase() === "S",
			assumeUnchanged: tag !== tag.toUpperCase(),
		});
	});

/**
 * Refuse a caller-supplied ref or range that git would parse as an option.
 *
 * Refs are caller-controlled and land in git's argv as positional entries; a
 * value beginning with `-` is read as a flag instead — `checkout("-b")` would
 * CREATE a branch. A bare `--` separator is not a safe fix for every command
 * (it switches `checkout` into pathspec mode), so option-like values are
 * refused outright, before any spawn, as a typed {@link GitCommandError}.
 * `show`'s `path` needs no guard: it is fused after the ref into one
 * `ref:path` token, which cannot begin with `-` unless the ref does.
 *
 * `sensitive` values get the same check but a REDACTED report: a refused
 * sensitive positional (a `configSet` value) must not leak into
 * `GitCommandError.args`/`detail` any more than a spawned one may — the
 * redaction policy applies to guard rejections too.
 */
const rejectOptionLikeRefs = (
	cwd: string,
	refs: ReadonlyArray<string>,
	sensitive: ReadonlyArray<string> = [],
): Effect.Effect<void, GitCommandError> => {
	const offending = refs.find((ref) => ref.startsWith("-"));
	if (offending !== undefined) {
		return Effect.fail(
			new GitCommandError({
				kind: "refused",
				args: [offending],
				cwd,
				stderr: "",
				detail: `refused a ref argument git would parse as an option: ${JSON.stringify(offending)}`,
				displayDetail: "refused a ref argument git would parse as an option",
			}),
		);
	}
	const offendingSensitive = sensitive.find((value) => value.startsWith("-"));
	return offendingSensitive === undefined
		? Effect.void
		: Effect.fail(
				new GitCommandError({
					kind: "refused",
					args: ["<redacted>"],
					cwd,
					stderr: "",
					detail: "refused a sensitive argument git would parse as an option (value redacted)",
					displayDetail: "refused a sensitive argument git would parse as an option (value redacted)",
				}),
			);
};

/**
 * Refuse a caller-supplied numeric index/limit that is not a non-negative
 * integer.
 *
 * Every relational comparison against `NaN` is `false`, so a bare
 * `value < 0` guard admits `NaN` (and a fractional value truncates nothing —
 * it rides straight into the argv as `stash@{1.5}` / `--max-count=NaN`).
 * Integrality and range are therefore checked together, pre-spawn, as a
 * typed refusal.
 */
const rejectNonNaturalNumber = (
	cwd: string,
	label: string,
	value: number | undefined,
): Effect.Effect<void, GitCommandError> =>
	value === undefined || (Number.isInteger(value) && value >= 0)
		? Effect.void
		: Effect.fail(
				new GitCommandError({
					kind: "refused",
					args: [String(value)],
					cwd,
					stderr: "",
					detail: `refused ${label}: expected a non-negative integer, received ${value}`,
					displayDetail: `refused ${label}: expected a non-negative integer, received ${value}`,
				}),
			);

/** Refuse a caller-supplied count that must be at least one, for the same `NaN` reason as {@link rejectNonNaturalNumber}. */
const rejectNonPositiveInteger = (cwd: string, label: string, value: number): Effect.Effect<void, GitCommandError> =>
	Number.isInteger(value) && value >= 1
		? Effect.void
		: Effect.fail(
				new GitCommandError({
					kind: "refused",
					args: [String(value)],
					cwd,
					stderr: "",
					detail: `refused ${label}: expected a positive integer, received ${value}`,
					displayDetail: `refused ${label}: expected a positive integer, received ${value}`,
				}),
			);

/** How many `git log` lookups `Git.commitsThatAdd` runs at once. */
const ADDING_COMMIT_CONCURRENCY = 8;

/**
 * The ssh-related environment, read once at layer construction. None of these
 * can change under a running service, so none is re-read per call — unlike
 * their git-config counterparts, which are repository-local.
 */
interface SshFromEnv {
	/** `GIT_SSH_COMMAND` — a full command line; the first rung. */
	readonly command: Option.Option<string>;
	/** `GIT_SSH` — a program name with no argument support; the third rung. */
	readonly program: Option.Option<string>;
	/** `GIT_SSH_VARIANT` — overrides git's basename inference of the grammar. */
	readonly variant: Option.Option<string>;
	/** `GIT_CONFIG_COUNT` — the inherited runtime config entries a scoped `config` is appended after. */
	readonly configCount: number;
	/** Whether `GIT_PROXY_COMMAND` is set and not blank, which makes git skip `core.gitProxy` itself. */
	readonly proxyCommand: boolean;
	/**
	 * `GIT_DIR` and `GIT_WORK_TREE` as the process inherited them: the caller's own repository variables (a bare
	 * dotfiles repository, a hook's environment), which git honours and untrusted mode's work-tree check counts as
	 * the caller's, like the same keys in run-option `env`.
	 */
	readonly repository: AmbientRepository;
}

/** The repository variables a spawn inherits from the process, read once by `Git.layer`. */
interface AmbientRepository {
	readonly GIT_DIR?: string;
	readonly GIT_WORK_TREE?: string;
}

/**
 * The failure a span may see in place of `error`: a {@link GitCommandError} of the same `kind`, argv, working
 * directory, exit code, `access`, `reason` and `displayDetail`, with `stderr` emptied and no `detail`, `keys` or
 * `workTree` (each holds text git printed); a {@link SigningFailedError} with `stderr` emptied; any other value as it is. The public form is
 * `Git.standIn`.
 *
 * @remarks
 * The stand-in's `message` reads as the original's, which never held output. Every other `Git` error carries
 * structured fields only (a path, a ref, an operation), so it passes as it is.
 */
const gitStandIn = (error: unknown): unknown => {
	if (error instanceof GitCommandError) {
		return GitCommandError.make({
			kind: error.kind,
			args: error.args,
			cwd: error.cwd,
			stderr: "",
			...(error.exitCode === undefined ? {} : { exitCode: error.exitCode }),
			...(error.access === undefined ? {} : { access: error.access }),
			...(error.reason === undefined ? {} : { reason: error.reason }),
			...(error.displayDetail === undefined ? {} : { displayDetail: error.displayDetail }),
		});
	}
	if (error instanceof SigningFailedError) return SigningFailedError.make({ cwd: error.cwd, stderr: "" });
	return error;
};

/**
 * Applied inside every `Git` member's span, as the last `Effect.fn` argument: see `SpanVeil.veil` in
 * `@effected/telemetry`.
 */
const veiled = SpanVeil.veil(gitStandIn);

/**
 * Builds the `Git.Service` shape over an already-resolved `ChildProcessSpawner`, `FileSystem` and `Path`, so every
 * member's `R` is `never`: a caller never provides a platform service per call, which would also replace the run
 * options of the scope it is provided in when the context it provides carries them.
 */
const make = (
	spawner: ChildProcessSpawner.ChildProcessSpawner["Service"],
	fileSystem: FileSystem.FileSystem,
	paths: Path.Path,
	ssh: SshFromEnv,
) => {
	/**
	 * Gives a member that reads or writes a file (the state files, `.gitmodules`, `info/exclude`) the platform
	 * services resolved at construction. Only those two keys are provided, so the run options and the discovery scope
	 * of the caller's fiber stay in force.
	 */
	const withPlatform =
		<Args extends ReadonlyArray<unknown>, A, E, R>(member: (...args: Args) => Effect.Effect<A, E, R>) =>
		(...args: Args): Effect.Effect<A, E, Exclude<Exclude<R, FileSystem.FileSystem>, Path.Path>> =>
			member(...args).pipe(
				Effect.provideService(FileSystem.FileSystem, fileSystem),
				Effect.provideService(Path.Path, paths),
			);

	const platform: DiscoveryPlatform = { fileSystem, paths };
	const context = (options?: Partial<SpawnContext>): SpawnContext => ({
		...options,
		platform,
		inheritedConfigCount: ssh.configCount,
		ambientProxy: ssh.proxyCommand,
		ambientRepository: ssh.repository,
	});

	const runFor = (
		invocation: GitInvocation,
		cwd: string,
		kind: ClassifyKind,
		unset?: ReadonlyArray<string>,
		transports = false,
		pins?: Readonly<Record<string, string>>,
	) =>
		runClassified(
			invocation,
			cwd,
			kind,
			BASE_ENV,
			context({ ...(unset !== undefined ? { unset } : {}), transports, ...(pins !== undefined ? { pins } : {}) }),
		).pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));

	/**
	 * `runFor` with `env` added beneath the pins (a pin always wins) and, with `bytes`, stdout collected as bytes
	 * (`Classified` success `bytes`). `workTreePatch` needs both: its temporary `GIT_INDEX_FILE`, and a patch that
	 * may not decode as UTF-8. `checkoutExpecting` needs the first, with the member's own config `pins`.
	 */
	const runWith = (
		invocation: GitInvocation,
		cwd: string,
		kind: ClassifyKind,
		env: Readonly<Record<string, string>>,
		bytes = false,
		pins?: Readonly<Record<string, string>>,
	) =>
		runClassified(
			invocation,
			cwd,
			kind,
			{ ...env, ...BASE_ENV },
			context({ bytes, ...(pins !== undefined ? { pins } : {}) }),
		).pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));

	/** One `git config --get <key>` at `cwd`; unset and failure both read as `""`. */
	const readConfig = (cwd: string, key: string) =>
		Effect.map(runFor(GitCommand.configGet(key), cwd, "quiet"), (classified) =>
			classified._tag === "success" ? classified.output.trim() : "",
		);

	/**
	 * Resolves the spawn environment for a member that reaches a remote,
	 * following git's OWN precedence order rather than a simplification of it:
	 * `GIT_SSH_COMMAND` > `core.sshCommand` > `GIT_SSH` > plain `ssh` (each
	 * rung verified against git 2.55).
	 *
	 * The config reads are why this is per-call rather than per-service:
	 * `core.sshCommand` and `ssh.variant` are both repository-local, while one
	 * `Git` instance serves every `cwd` a caller hands it. Each is skipped when
	 * its environment counterpart already decides the answer, and the two run
	 * concurrently, so the common case costs one round trip on a member about
	 * to touch the network anyway.
	 *
	 * They deliberately run through `runFor` (BASE_ENV, no ssh pin): a local
	 * config read needs no ssh, and routing them through the network path would
	 * recurse.
	 */
	const resolveSshEnv = (cwd: string) =>
		Effect.gen(function* () {
			// A per-call GIT_SSH_COMMAND (from `withRunOptions`) is the first rung,
			// above the ambient one; everything below it is unchanged.
			const runOptions = yield* Effect.service(CurrentRunOptions);
			// Each per-call variable takes its ambient counterpart's rung, above it.
			const perCallRung = (name: string, ambient: Option.Option<string>) => {
				const value = (runOptions.env?.[name] ?? "").trim();
				return value === "" ? ambient : Option.some(value);
			};
			const sshCommand = perCallRung("GIT_SSH_COMMAND", ssh.command);
			const sshProgram = perCallRung("GIT_SSH", ssh.program);
			const sshVariant = perCallRung("GIT_SSH_VARIANT", ssh.variant);
			const [fromConfig, variantFromConfig] = yield* Effect.all(
				[
					Option.isSome(sshCommand) ? Effect.succeed("") : readConfig(cwd, "core.sshCommand"),
					Option.isSome(sshVariant) ? Effect.succeed("") : readConfig(cwd, "ssh.variant"),
				],
				{ concurrency: "unbounded" },
			);

			// The variant decides the argument GRAMMAR, so it is checked first: a
			// non-OpenSSH variant means `-o BatchMode=yes` is not a thing git's ssh
			// invocation understands, whatever the command happens to be named.
			const variant = Option.getOrElse(sshVariant, () => variantFromConfig)
				.trim()
				.toLowerCase();
			if (!OPENSSH_VARIANTS.has(variant)) {
				return { ...BASE_ENV };
			}

			const command = Option.getOrElse(sshCommand, () => fromConfig).trim();
			if (command !== "") {
				return sshEnv(command);
			}
			// No COMMAND anywhere, so GIT_SSH is the deciding rung if it is set. It
			// names a program and takes no arguments, so pinning anything here would
			// displace it rather than extend it — decline instead.
			if (Option.isSome(sshProgram)) {
				return { ...BASE_ENV };
			}
			return sshEnv("ssh");
		});

	/**
	 * `runFor` for a member that reaches a remote. Everything else spawns with
	 * `BASE_ENV` alone — a member that never invokes ssh has no business
	 * pinning an ssh command, and would pay the config read for nothing.
	 *
	 * `access` turns on the access-refusal rows, for a member that
	 * `GitCommandError.access`'s TSDoc names.
	 */
	const runForNetwork = (
		invocation: GitInvocation,
		cwd: string,
		kind: ClassifyKind,
		access = false,
		transports = false,
	) =>
		Effect.gen(function* () {
			const env = yield* resolveSshEnv(cwd);
			return yield* runClassified(invocation, cwd, kind, env, context({ access, transports })).pipe(
				Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
			);
		});

	const show = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.show")(function* (cwd: string, ref: string, path: string) {
			yield* Effect.annotateCurrentSpan({ [Attr.ref]: ref, [Attr.path]: path });
			yield* rejectOptionLikeRefs(cwd, [ref]);
			const classified = yield* runFor(GitCommand.show(ref, path), cwd, "show");
			switch (classified._tag) {
				case "success":
					return Option.some(classified.output);
				case "absent":
					return Option.none();
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref, cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.show: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const diffFile = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.diffFile")(function* (
			cwd: string,
			ref: string,
			path: string,
			options?: GitDiffFileOptions,
		) {
			yield* Effect.annotateCurrentSpan({ [Attr.ref]: ref, [Attr.path]: path });
			yield* rejectOptionLikeRefs(cwd, [ref]);
			const classified = yield* runFor(GitCommand.diffFile(ref, path), cwd, "generic", locateUnset(options));
			switch (classified._tag) {
				case "success": {
					if (classified.output !== "" || options?.allowMissing === true) return classified.output;
					// An empty diff is the same for an unchanged file and a missing one: probe to tell them apart.
					for (const invocation of [GitCommand.lsTree(ref, [path]), GitCommand.lsFiles([path])]) {
						const probe = yield* runFor(invocation, cwd, "generic", locateUnset(options));
						switch (probe._tag) {
							case "success":
								if (probe.output !== "") return "";
								break;
							case "notARepository":
								return yield* Effect.fail(new NotARepositoryError({ cwd }));
							case "unknownRef":
								return yield* Effect.fail(new UnknownRefError({ ref, cwd }));
							case "failure":
								return yield* Effect.fail(probe.error);
							default:
								return yield* Effect.die(`Git.diffFile: unexpected classification "${probe._tag}"`);
						}
					}
					return yield* Effect.fail(new FileNotFoundError({ path, ref, cwd }));
				}
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref, cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.diffFile: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const lsTree = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.lsTree")(function* (
			cwd: string,
			ref: string,
			options?: { readonly pathspec?: ReadonlyArray<string> },
		) {
			yield* Effect.annotateCurrentSpan({ [Attr.ref]: ref });
			yield* rejectOptionLikeRefs(cwd, [ref]);
			const classified = yield* runFor(GitCommand.lsTree(ref, options?.pathspec ?? []), cwd, "generic");
			switch (classified._tag) {
				case "success":
					return parseLsTree(classified.output);
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref, cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.lsTree: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const refExists = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.refExists")(function* (cwd: string, ref: string) {
			yield* Effect.annotateCurrentSpan({ [Attr.ref]: ref });
			yield* rejectOptionLikeRefs(cwd, [ref]);
			const classified = yield* runFor(GitCommand.refExists(ref), cwd, "refExists");
			switch (classified._tag) {
				case "success":
					return true;
				case "refMissing":
					return false;
				case "unknownRef":
					// A ref that doesn't resolve IS the negative answer this method
					// promises — never an error, and never a defect.
					return false;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.refExists: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const mergeBase = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.mergeBase")(function* (cwd: string, a: string, b: string) {
			yield* Effect.annotateCurrentSpan({ [Attr.leftRef]: a, [Attr.rightRef]: b });
			yield* rejectOptionLikeRefs(cwd, [a, b]);
			const classified = yield* runFor(GitCommand.mergeBase(a, b), cwd, "generic");
			switch (classified._tag) {
				case "success":
					return classified.output.trim();
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: `${a}...${b}`, cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.mergeBase: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const mergeBaseOption = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.mergeBaseOption")(function* (cwd: string, a: string, b: string) {
			yield* Effect.annotateCurrentSpan({ [Attr.leftRef]: a, [Attr.rightRef]: b });
			yield* rejectOptionLikeRefs(cwd, [a, b]);
			// "quiet" kind: no common ancestor is a SILENT exit 1 (probed against
			// git 2.54) — the legitimate "these histories are disjoint" answer,
			// degraded to Option.none. An unknown ref still exits 128 with a
			// `Not a valid object name` stderr and stays UnknownRefError; a NOISY
			// exit 1 stays a loud GitCommandError.
			const classified = yield* runFor(GitCommand.mergeBase(a, b), cwd, "quiet");
			switch (classified._tag) {
				case "success":
					return Option.some(classified.output.trim());
				case "absent":
					return Option.none();
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: `${a}...${b}`, cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.mergeBaseOption: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const isAncestor = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.isAncestor")(function* (cwd: string, a: string, b: string) {
			yield* Effect.annotateCurrentSpan({ [Attr.leftRef]: a, [Attr.rightRef]: b });
			yield* rejectOptionLikeRefs(cwd, [a, b]);
			return yield* runParsed(
				"Git.isAncestor",
				GitCommand.isAncestor(a, b),
				cwd,
				`${a}...${b}`,
				"isAncestor",
				() => true,
				() => false,
			);
		}, veiled),
	);

	const changedFiles = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.changedFiles")(function* (
			cwd: string,
			options: {
				readonly base: string;
				readonly head: string;
				readonly relative?: boolean;
				readonly renames?: boolean;
			},
		) {
			const relative = options.relative ?? false;
			yield* Effect.annotateCurrentSpan({
				[Attr.base]: options.base,
				[Attr.head]: options.head,
				[Attr.relative]: relative,
				[Attr.renames]: options.renames ?? "(config)",
			});
			yield* rejectOptionLikeRefs(cwd, [options.base, options.head]);
			const classified = yield* runFor(
				GitCommand.changedFiles(options.base, options.head, relative, options.renames),
				cwd,
				"generic",
			);
			switch (classified._tag) {
				case "success":
					return parseNulSeparated(classified.output);
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: `${options.base}...${options.head}`, cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.changedFiles: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	// Runs a NUL-separated `git diff` path listing (the unstaged and staged
	// queries) and classifies through the shared path. No ref is named, so
	// `unknownRef` should not arise; it is kept in their error channel
	// defensively, as `git diff --cached` compares against `HEAD`. The ref-free
	// `ls-files` listings use `collectRefFreePaths` instead.
	const collectPaths = (method: string, invocation: GitInvocation, cwd: string) =>
		Effect.gen(function* () {
			const classified = yield* runFor(invocation, cwd, "generic");
			switch (classified._tag) {
				case "success":
					return parseNulSeparated(classified.output);
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: "working tree", cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`${method}: unexpected classification "${classified._tag}"`);
			}
		});

	// The `git ls-files` listings (untracked and ignored paths) read the index and walk the working tree, naming no
	// ref at all, so they classify as `"refFree"` and `UnknownRefError` is not in their error channel. A stderr that
	// happens to carry an unknown-ref phrase (a path in a message) is the generic failure it is.
	const collectRefFreePaths = (method: string, invocation: GitInvocation, cwd: string) =>
		Effect.gen(function* () {
			const classified = yield* runFor(invocation, cwd, "refFree");
			switch (classified._tag) {
				case "success":
					return parseNulSeparated(classified.output);
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`${method}: unexpected classification "${classified._tag}"`);
			}
		});

	const unstagedChanges = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.unstagedChanges")(function* (
			cwd: string,
			options?: {
				readonly relative?: boolean;
				readonly ignoreSubmodules?: GitIgnoreSubmodules;
				readonly renames?: boolean;
			},
		) {
			const relative = options?.relative ?? false;
			const ignoreSubmodules = yield* ignoreSubmodulesFor(options?.ignoreSubmodules);
			yield* Effect.annotateCurrentSpan({
				[Attr.relative]: relative,
				[Attr.ignoreSubmodules]: ignoreSubmodules ?? "(config)",
				[Attr.renames]: options?.renames ?? "(config)",
			});
			return yield* collectPaths(
				"Git.unstagedChanges",
				GitCommand.unstagedChanges(relative, ignoreSubmodules, options?.renames),
				cwd,
			);
		}, veiled),
	);

	const stagedChanges = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.stagedChanges")(function* (
			cwd: string,
			options?: { readonly relative?: boolean; readonly renames?: boolean },
		) {
			const relative = options?.relative ?? false;
			yield* Effect.annotateCurrentSpan({
				[Attr.relative]: relative,
				[Attr.renames]: options?.renames ?? "(config)",
			});
			return yield* collectPaths("Git.stagedChanges", GitCommand.stagedChanges(relative, options?.renames), cwd).pipe(
				// Outside a repository git refuses `--cached` as an unknown option (exit 129) and names no repository, so
				// a usage failure asks git once where the repository is, through the same run options, and fails
				// NotARepositoryError only when git answers that there is none. A success never spawns the second read.
				Effect.catchTag("GitCommandError", (error) =>
					error.exitCode === 129
						? Effect.flatMap(runFor(GitCommand.gitDir(), cwd, "generic"), (located) =>
								Effect.fail(located._tag === "notARepository" ? NotARepositoryError.make({ cwd }) : error),
							)
						: Effect.fail(error),
				),
			);
		}, veiled),
	);

	const untrackedFiles = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.untrackedFiles")(function* (cwd: string, options?: { readonly relative?: boolean }) {
			const relative = options?.relative ?? false;
			yield* Effect.annotateCurrentSpan({ [Attr.relative]: relative });
			return yield* collectRefFreePaths("Git.untrackedFiles", GitCommand.untrackedFiles(relative), cwd);
		}, veiled),
	);

	const ignoredFiles = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.ignoredFiles")(function* (
			cwd: string,
			options?: { readonly relative?: boolean; readonly directory?: boolean },
		) {
			const relative = options?.relative ?? false;
			const directory = options?.directory ?? false;
			yield* Effect.annotateCurrentSpan({ [Attr.relative]: relative, [Attr.directories]: directory });
			return yield* collectRefFreePaths("Git.ignoredFiles", GitCommand.ignoredFiles(relative, directory), cwd);
		}, veiled),
	);

	const workingChanges = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.workingChanges")(function* (
			cwd: string,
			options?: { readonly relative?: boolean; readonly renames?: boolean },
		) {
			yield* Effect.annotateCurrentSpan({
				[Attr.relative]: options?.relative ?? false,
				[Attr.renames]: options?.renames ?? "(config)",
			});
			const unstaged = yield* unstagedChanges(cwd, options);
			const staged = yield* stagedChanges(cwd, options);
			const untracked = yield* untrackedFiles(cwd, options);
			return [...new Set([...unstaged, ...staged, ...untracked])];
		}, veiled),
	);

	const nameStatus = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.nameStatus")(function* (
			cwd: string,
			options: {
				readonly base: string;
				readonly head?: string;
				readonly relative?: boolean;
				readonly renames?: boolean;
			},
		) {
			const relative = options.relative ?? false;
			yield* Effect.annotateCurrentSpan({
				[Attr.base]: options.base,
				[Attr.head]: options.head ?? "(working tree)",
				[Attr.relative]: relative,
				[Attr.renames]: options.renames ?? "(config)",
			});
			yield* rejectOptionLikeRefs(cwd, options.head === undefined ? [options.base] : [options.base, options.head]);
			const classified = yield* runFor(
				GitCommand.nameStatus(options.base, options.head, relative, options.renames),
				cwd,
				"generic",
			);
			switch (classified._tag) {
				case "success":
					return parseNameStatus(classified.output);
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(
						new UnknownRefError({
							ref: options.head === undefined ? options.base : `${options.base}...${options.head}`,
							cwd,
						}),
					);
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.nameStatus: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const revParse = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.revParse")(function* (cwd: string, ref: string) {
			yield* Effect.annotateCurrentSpan({ [Attr.ref]: ref });
			yield* rejectOptionLikeRefs(cwd, [ref]);
			const classified = yield* runFor(GitCommand.revParse(ref), cwd, "verify");
			switch (classified._tag) {
				case "success":
					return classified.output.trim();
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref, cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.revParse: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const checkout = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.checkout")(function* (
			cwd: string,
			ref: string,
			options?: { readonly detach?: boolean; readonly force?: boolean; readonly branch?: string },
		) {
			const detach = options?.detach ?? false;
			yield* Effect.annotateCurrentSpan({ [Attr.ref]: ref, [Attr.detach]: detach });
			yield* rejectOptionLikeRefs(cwd, options?.branch !== undefined ? [ref, options.branch] : [ref]);
			if (detach && options?.branch !== undefined) {
				return yield* Effect.fail(
					new GitCommandError({
						kind: "refused",
						args: ["checkout", "-B", options.branch, "--detach"],
						cwd,
						stderr: "",
						detail: "refused checkout with both branch and detach: git cannot create a branch and detach HEAD at once",
						displayDetail:
							"refused checkout with both branch and detach: git cannot create a branch and detach HEAD at once",
					}),
				);
			}
			const classified = yield* runFor(
				GitCommand.checkout(ref, detach, {
					force: options?.force ?? false,
					...(options?.branch !== undefined ? { branch: options.branch } : {}),
				}),
				cwd,
				"generic",
			);
			switch (classified._tag) {
				case "success":
					return undefined;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref, cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.checkout: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const reset = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.reset")(function* (
			cwd: string,
			options?: { readonly mode?: "soft" | "mixed" | "hard"; readonly ref?: string },
		) {
			const mode = options?.mode ?? "mixed";
			yield* Effect.annotateCurrentSpan({ [Attr.resetMode]: mode, [Attr.ref]: options?.ref ?? "HEAD" });
			if (options?.ref !== undefined) {
				yield* rejectOptionLikeRefs(cwd, [options.ref]);
			}
			const classified = yield* runFor(GitCommand.reset(mode, options?.ref), cwd, "generic");
			switch (classified._tag) {
				case "success":
					return undefined;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: options?.ref ?? "HEAD", cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.reset: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const clean = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.clean")(function* (
			cwd: string,
			options?: {
				readonly directories?: boolean;
				readonly ignored?: boolean;
				readonly paths?: ReadonlyArray<string>;
				readonly nested?: boolean;
			},
		) {
			const directories = options?.directories ?? false;
			const ignored = options?.ignored ?? false;
			yield* Effect.annotateCurrentSpan({ [Attr.directories]: directories, [Attr.ignored]: ignored });
			const classified = yield* runFor(
				GitCommand.clean(directories, ignored, options?.paths ?? [], options?.nested ?? false),
				cwd,
				"generic",
			);
			switch (classified._tag) {
				case "success":
					return undefined;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: "working tree", cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.clean: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const restore = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.restore")(function* (
			cwd: string,
			paths: ReadonlyArray<string>,
			options?: { readonly source?: string; readonly staged?: boolean; readonly worktree?: boolean },
		) {
			yield* Effect.annotateCurrentSpan({
				[Attr.pathCount]: paths.length,
				[Attr.sourceRef]: options?.source ?? "(index)",
			});
			if (options?.source !== undefined) {
				yield* rejectOptionLikeRefs(cwd, [options.source]);
			}
			const classified = yield* runFor(
				GitCommand.restore(paths, options?.source, options?.staged ?? false, options?.worktree ?? false),
				cwd,
				"generic",
			);
			switch (classified._tag) {
				case "success":
					return undefined;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: options?.source ?? "working tree", cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.restore: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const branchCreate = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.branchCreate")(function* (
			cwd: string,
			name: string,
			options?: { readonly startPoint?: string; readonly checkout?: boolean; readonly force?: boolean },
		) {
			const checkoutBranch = options?.checkout ?? false;
			const force = options?.force ?? false;
			yield* Effect.annotateCurrentSpan({
				[Attr.branchName]: name,
				[Attr.startPoint]: options?.startPoint ?? "HEAD",
				[Attr.checkout]: checkoutBranch,
				[Attr.force]: force,
			});
			yield* rejectOptionLikeRefs(cwd, [name, ...(options?.startPoint !== undefined ? [options.startPoint] : [])]);
			const classified = yield* runFor(
				GitCommand.branchCreate(name, options?.startPoint, checkoutBranch, force),
				cwd,
				"generic",
			);
			switch (classified._tag) {
				case "success":
					return undefined;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: options?.startPoint ?? name, cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.branchCreate: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const branchDelete = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.branchDelete")(function* (
			cwd: string,
			name: string,
			options?: { readonly force?: boolean; readonly remote?: boolean },
		) {
			yield* Effect.annotateCurrentSpan({
				[Attr.branchName]: name,
				[Attr.force]: options?.force ?? false,
			});
			yield* rejectOptionLikeRefs(cwd, [name]);
			const classified = yield* runFor(
				GitCommand.branchDelete(name, options?.force ?? false, options?.remote ?? false),
				cwd,
				"generic",
			);
			switch (classified._tag) {
				case "success":
					return undefined;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: name, cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.branchDelete: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const isShallow = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.isShallow")(function* (cwd: string) {
			const classified = yield* runFor(GitCommand.isShallow(), cwd, "generic");
			switch (classified._tag) {
				case "success":
					// rev-parse --is-shallow-repository prints exactly "true" or "false".
					return classified.output.trim() === "true";
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: "HEAD", cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.isShallow: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const fetchRefspecs = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.fetchRefspecs")(function* (
			cwd: string,
			options: {
				readonly remote?: string;
				readonly refspecs: ReadonlyArray<string>;
				readonly depth?: number;
				readonly unshallow?: boolean;
				readonly filter?: string;
				readonly noTags?: boolean;
				readonly prune?: boolean;
				readonly noRecurseSubmodules?: boolean;
				readonly protocolVersion?: 2;
			},
		) {
			const remote = options.remote ?? "origin";
			yield* Effect.annotateCurrentSpan({ [Attr.refspecCount]: options.refspecs.length });
			if (options.refspecs.length === 0) {
				return yield* Effect.fail(
					new GitCommandError({
						kind: "refused",
						// Redacted: the remote may be a credentialed URL.
						args: GitCommand.fetchRefspecs(remote, []).redactedArgs,
						cwd,
						stderr: "",
						detail: "refused a fetch with no refspecs",
						displayDetail: "refused a fetch with no refspecs",
					}),
				);
			}
			yield* rejectOptionLikeRefs(cwd, [remote, ...options.refspecs]);
			yield* rejectNonNaturalNumber(cwd, "a fetch depth", options.depth);
			const classified = yield* runForNetwork(
				GitCommand.fetchRefspecs(remote, options.refspecs, {
					...(options.depth !== undefined ? { depth: options.depth } : {}),
					...(options.unshallow ? { unshallow: true } : {}),
					...(options.filter !== undefined ? { filter: options.filter } : {}),
					...(options.noTags ? { noTags: true } : {}),
					...(options.prune ? { prune: true } : {}),
					...(options.noRecurseSubmodules ? { noRecurseSubmodules: true } : {}),
					...(options.protocolVersion === 2 ? { protocolVersion: 2 as const } : {}),
				}),
				cwd,
				"generic",
				true,
				true,
			);
			switch (classified._tag) {
				case "success":
					return undefined;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: options.refspecs.join(" "), cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.fetchRefspecs: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const fetchUnshallow = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.fetchUnshallow")(function* (cwd: string, options?: { readonly remote?: string }) {
			const remote = options?.remote ?? "origin";
			yield* rejectOptionLikeRefs(cwd, [remote]);
			const classified = yield* runForNetwork(GitCommand.fetchUnshallow(remote), cwd, "generic", true, true);
			switch (classified._tag) {
				case "success":
					return undefined;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: "--unshallow", cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.fetchUnshallow: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	/** One path's newest adding commit: `none` when git found none, else its sha and whether it has parents. */
	const addingCommit = (cwd: string, path: string) =>
		Effect.gen(function* () {
			const invocation = GitCommand.addingCommit(path);
			const classified = yield* runFor(invocation, cwd, "log");
			switch (classified._tag) {
				case "success": {
					const output = classified.output.trim();
					if (output === "") {
						return Option.none<{ readonly sha: string; readonly rooted: boolean }>();
					}
					const separator = output.indexOf("\0");
					if (separator <= 0) {
						return yield* Effect.fail(
							unparseableOutput(
								invocation,
								cwd,
								"unparseable adding-commit output",
								"unparseable adding-commit output",
							),
						);
					}
					return Option.some({
						sha: output.slice(0, separator),
						rooted: output.slice(separator + 1).trim() !== "",
					});
				}
				case "absent":
				case "unknownRef":
					// An unborn HEAD has no history, so nothing added the path.
					return Option.none<{ readonly sha: string; readonly rooted: boolean }>();
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.commitsThatAdd: unexpected classification "${classified._tag}"`);
			}
		});

	const fetchDeepen = (cwd: string, by: number, remote: string) =>
		Effect.gen(function* () {
			const classified = yield* runForNetwork(GitCommand.fetchDeepen(by, remote), cwd, "generic", false, true);
			switch (classified._tag) {
				case "success":
					return undefined;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: `--deepen=${by}`, cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.commitsThatAdd: unexpected classification "${classified._tag}"`);
			}
		});

	const commitsThatAdd = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.commitsThatAdd")(function* (
			cwd: string,
			paths: ReadonlyArray<string>,
			options?: { readonly deepen?: GitDeepenPolicy },
		) {
			const deepen = options?.deepen;
			const by = deepen?.by ?? 50;
			const maxRounds = deepen?.maxRounds ?? 20;
			const remote = deepen?.remote ?? "origin";
			yield* Effect.annotateCurrentSpan({
				[Attr.pathCount]: paths.length,
				[Attr.deepen]: deepen !== undefined,
			});
			if (deepen !== undefined) {
				yield* rejectNonPositiveInteger(cwd, "a deepen step", by);
				yield* rejectNonPositiveInteger(cwd, "a deepen round limit", maxRounds);
				yield* rejectOptionLikeRefs(cwd, [remote]);
			}

			const resolved = new Map<string, Option.Option<string>>();
			let pending: ReadonlyArray<string> = Array.from(new Set(paths));
			let rounds = 0;
			while (pending.length > 0) {
				const found = yield* Effect.forEach(pending, (path) => addingCommit(cwd, path), {
					concurrency: ADDING_COMMIT_CONCURRENCY,
				});
				const boundary: Array<{ readonly path: string; readonly sha: string }> = [];
				pending.forEach((path, index) => {
					const hit = found[index] as (typeof found)[number];
					if (Option.isNone(hit)) {
						resolved.set(path, Option.none());
					} else if (hit.value.rooted) {
						resolved.set(path, Option.some(hit.value.sha));
					} else {
						boundary.push({ path, sha: hit.value.sha });
					}
				});
				if (boundary.length === 0) {
					break;
				}
				// A commit with no parents is a real root commit in a complete
				// repository, and a shallow clone's boundary commit otherwise.
				if (!(yield* isShallow(cwd))) {
					for (const { path, sha } of boundary) {
						resolved.set(path, Option.some(sha));
					}
					break;
				}
				if (deepen === undefined || rounds >= maxRounds) {
					return yield* Effect.fail(new ShallowHistoryError({ cwd, paths: boundary.map(({ path }) => path), rounds }));
				}
				yield* fetchDeepen(cwd, by, remote);
				rounds += 1;
				pending = boundary.map(({ path }) => path);
			}
			yield* Effect.annotateCurrentSpan({ [Attr.deepenRounds]: rounds });
			return paths.map((path) => resolved.get(path) ?? Option.none<string>());
		}, veiled),
	);

	const fetch = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.fetch")(function* (
			cwd: string,
			options: {
				readonly ref: string;
				readonly remote?: string;
				readonly depth?: number;
				readonly tag?: boolean;
				readonly unshallow?: boolean;
				readonly recurseSubmodules?: GitRecurseSubmodules;
			},
		) {
			const remote = options.remote ?? "origin";
			const tag = options.tag ?? false;
			const unshallow = options.unshallow ?? false;
			yield* Effect.annotateCurrentSpan({
				[Attr.ref]: options.ref,
				[Attr.fetchAsTag]: tag,
				[Attr.unshallow]: unshallow,
			});
			yield* rejectOptionLikeRefs(cwd, [remote, options.ref]);
			yield* rejectNonNaturalNumber(cwd, "a fetch depth", options.depth);
			if (unshallow && options.depth !== undefined) {
				// git itself rejects the pair (`--depth and --unshallow cannot be used
				// together`, exit 128) — refused typed pre-spawn, the submoduleDeinit
				// constraint-refusal precedent.
				return yield* Effect.fail(
					new GitCommandError({
						kind: "refused",
						args: ["--unshallow", "--depth", String(options.depth)],
						cwd,
						stderr: "",
						detail: "refused: fetch cannot combine unshallow with depth (git rejects the pair)",
						displayDetail: "refused: fetch cannot combine unshallow with depth (git rejects the pair)",
					}),
				);
			}
			const classified = yield* runForNetwork(
				GitCommand.fetch(remote, options.ref, options.depth, tag, unshallow, options.recurseSubmodules),
				cwd,
				"generic",
				true,
				true,
			);
			switch (classified._tag) {
				case "success":
					return undefined;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: options.ref, cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.fetch: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const fetchAny = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.fetchAny")(function* (
			cwd: string,
			options: {
				readonly ref: string;
				readonly remote?: string;
				readonly depth?: number;
				readonly recurseSubmodules?: GitRecurseSubmodules;
			},
		) {
			yield* Effect.annotateCurrentSpan({ [Attr.ref]: options.ref });
			return yield* fetch(cwd, { ...options, tag: true }).pipe(
				// UnknownRefError is the typed "not a tag on the remote" signal; a
				// GitCommandError keeps unclassified tag-form stderr shapes on the
				// fallback path too. NotARepositoryError deliberately propagates —
				// the plain form would fail identically, so the retry is pure waste.
				// A refused GitCommandError (kind "refused") is a pre-spawn guard
				// rejection — an option-like remote or ref — that the plain form's own
				// guard would reproduce identically: it short-circuits here rather than
				// routing through a phantom fallback and re-rejecting. Routing on `kind`
				// is why fetchAny no longer duplicates the guard up front.
				Effect.catchTag(["UnknownRefError", "GitCommandError"], (error) =>
					error._tag === "GitCommandError" && error.kind === "refused" ? Effect.fail(error) : fetch(cwd, options),
				),
			);
		}, veiled),
	);

	const submoduleUpdate = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.submoduleUpdate")(function* (
			cwd: string,
			options?: {
				readonly init?: boolean;
				readonly depth?: number;
				readonly paths?: ReadonlyArray<string>;
				readonly checkout?: boolean;
				readonly remote?: boolean;
				readonly fetch?: false;
				readonly recursive?: boolean;
				readonly force?: boolean;
				readonly protocolVersion?: 2;
			},
		) {
			const init = options?.init ?? false;
			const checkout = options?.checkout ?? false;
			yield* Effect.annotateCurrentSpan({ [Attr.init]: init, [Attr.checkout]: checkout });
			yield* rejectNonNaturalNumber(cwd, "a submodule update depth", options?.depth);
			const classified = yield* runForNetwork(
				GitCommand.submoduleUpdate(init, options?.depth, options?.paths ?? [], {
					checkout,
					remote: options?.remote ?? false,
					recursive: options?.recursive ?? false,
					force: options?.force ?? false,
					...(options?.protocolVersion === 2 ? { protocolVersion: 2 as const } : {}),
					// exactOptionalPropertyTypes: `fetch` only exists when the caller
					// asked for --no-fetch; an explicit undefined is not assignable.
					...(options?.fetch === false ? { fetch: false as const } : {}),
				}),
				cwd,
				"generic",
				true,
				true,
			);
			switch (classified._tag) {
				case "success":
					return undefined;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: "submodule update", cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.submoduleUpdate: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const submoduleAdd = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.submoduleAdd")(function* (
			cwd: string,
			options: {
				readonly url: string;
				readonly path: string;
				readonly depth?: number;
				readonly branch?: string;
				readonly name?: string;
			},
		) {
			// The url is deliberately NOT annotated: a URL can embed userinfo, and
			// span annotations carry stable identifiers only (the redaction policy).
			yield* Effect.annotateCurrentSpan({ [Attr.submodulePath]: options.path });
			yield* rejectNonNaturalNumber(cwd, "a submodule add depth", options.depth);
			yield* rejectOptionLikeRefs(cwd, [
				...(options.branch !== undefined ? [options.branch] : []),
				...(options.name !== undefined ? [options.name] : []),
			]);
			const classified = yield* runForNetwork(
				GitCommand.submoduleAdd(options.url, options.path, options.depth, {
					...(options.branch !== undefined ? { branch: options.branch } : {}),
					...(options.name !== undefined ? { name: options.name } : {}),
				}),
				cwd,
				"generic",
				true,
				true,
			);
			switch (classified._tag) {
				case "success":
					return undefined;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: options.path, cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.submoduleAdd: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const sparseCheckoutSet = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.sparseCheckoutSet")(function* (
			cwd: string,
			patterns: ReadonlyArray<string>,
			options: { readonly cone: boolean },
		) {
			yield* Effect.annotateCurrentSpan({ [Attr.cone]: options.cone });
			yield* rejectOptionLikeRefs(cwd, patterns);
			const classified = yield* runFor(GitCommand.sparseCheckoutSet(patterns, options.cone), cwd, "sparseSet");
			switch (classified._tag) {
				case "sparseSet":
					return SparseCheckoutSetResult.make({
						leftBehind: classified.leftBehind,
						untrackedDirectories: classified.untrackedDirectories,
					});
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: "sparse-checkout", cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.sparseCheckoutSet: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const sparseCheckoutDisable = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.sparseCheckoutDisable")(function* (cwd: string) {
			yield* runVoid("Git.sparseCheckoutDisable", GitCommand.sparseCheckoutDisable(), cwd, "sparse-checkout");
			// Mirrors actions/checkout: also clear the worktree-config extension that
			// sparse checkout may have set; git exits 5 when the key was never set,
			// which is the expected case here and is ignored. Any other failure surfaces.
			yield* runParsed(
				"Git.sparseCheckoutDisable",
				GitCommand.configUnset("extensions.worktreeConfig"),
				cwd,
				"extensions.worktreeConfig",
				"unsetAbsent",
				() => undefined,
				() => undefined,
			);
		}, veiled),
	);

	const sparseCheckoutList = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.sparseCheckoutList")(function* (cwd: string) {
			const listed = yield* runParsed(
				"Git.sparseCheckoutList",
				GitCommand.sparseCheckoutList(),
				cwd,
				"sparse-checkout",
				"sparseList",
				(output): ReadonlyArray<string> => output.split("\n").filter((line) => line !== ""),
				() => undefined,
			);
			if (listed === undefined) {
				return SparseCheckoutState.make({ enabled: false, cone: false, patterns: [] });
			}
			// Unset is cone mode: git's default since cone mode became the default. Read as git reads a boolean, so a bare
			// key is cone mode too, which a plain `--get` prints as an empty line.
			const cone = yield* runParsed(
				"Git.sparseCheckoutList",
				GitCommand.configGetBool("core.sparseCheckoutCone"),
				cwd,
				"core.sparseCheckoutCone",
				"quiet",
				gitBoolean,
				() => true,
			);
			return SparseCheckoutState.make({
				enabled: true,
				cone,
				patterns: cone ? SparseCheckoutState.canonicalCone(listed) : listed,
			});
		}, veiled),
	);

	const clone = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.clone")(function* (
			cwd: string,
			options: {
				readonly url: string;
				readonly directory: string;
				readonly depth?: number;
				readonly branch?: string;
				readonly noCheckout?: boolean;
				readonly sparse?: boolean;
				readonly filter?: string;
			},
		) {
			// The url is deliberately NOT annotated: a URL can embed userinfo.
			if (options.depth !== undefined) yield* rejectNonPositiveInteger(cwd, "a clone depth", options.depth);
			yield* rejectOptionLikeRefs(cwd, options.branch !== undefined ? [options.branch] : []);
			const classified = yield* runForNetwork(
				GitCommand.clone(options.url, options.directory, {
					...(options.depth !== undefined ? { depth: options.depth } : {}),
					...(options.branch !== undefined ? { branch: options.branch } : {}),
					...(options.noCheckout ? { noCheckout: true } : {}),
					...(options.sparse ? { sparse: true } : {}),
					...(options.filter !== undefined ? { filter: options.filter } : {}),
				}),
				cwd,
				"clone",
				true,
				true,
			);
			switch (classified._tag) {
				case "success":
					return undefined;
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: options.branch ?? "HEAD", cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.clone: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const aheadBehind = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.aheadBehind")(function* (cwd: string, left: string, right: string) {
			yield* Effect.annotateCurrentSpan({ [Attr.leftRef]: left, [Attr.rightRef]: right });
			yield* rejectOptionLikeRefs(cwd, [left, right]);
			const invocation = GitCommand.aheadBehind(left, right);
			const classified = yield* runFor(invocation, cwd, "generic");
			switch (classified._tag) {
				case "success": {
					const counts = parseAheadBehind(classified.output);
					return (
						counts ??
						(yield* Effect.fail(
							unparseableOutput(invocation, cwd, "unparseable rev-list counts", "unparseable rev-list counts"),
						))
					);
				}
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: `${left}...${right}`, cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.aheadBehind: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const followState = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.followState")(function* (
			cwd: string,
			options?: { readonly branch?: string; readonly offline?: boolean },
		) {
			yield* Effect.annotateCurrentSpan({ [Attr.offline]: options?.offline ?? false });
			const given = options?.branch;
			if (given !== undefined) yield* rejectOptionLikeRefs(cwd, [given]);
			// okfit's ladder: the caller's branch, then origin/HEAD, then the checked-out branch, then (online) the
			// remote's own HEAD, which is the only rung a detached checkout with no origin/HEAD can reach.
			let following: Option.Option<string> = given === undefined ? Option.none() : Option.some(given);
			if (Option.isNone(following)) following = yield* defaultBranch(cwd);
			if (Option.isNone(following)) following = yield* currentBranch(cwd);
			if (Option.isNone(following) && options?.offline !== true) {
				const head = yield* remoteHead(cwd, "origin");
				following = Option.flatMap(head, (ref) =>
					ref.startsWith("refs/heads/") ? Option.some(ref.slice("refs/heads/".length)) : Option.none(),
				);
			}
			if (Option.isNone(following)) return Option.none<FollowState>();
			const branch = following.value;
			const tracking = `refs/remotes/origin/${branch}`;
			// The UnknownRefError path only: a missing tracking ref is a state, not a failure. A tracking ref that exists
			// means `HEAD` did not resolve (an unborn branch), which stays the error.
			const counts = yield* aheadBehind(cwd, "HEAD", tracking).pipe(
				Effect.map(Option.some),
				Effect.catchTag("UnknownRefError", (error) =>
					Effect.flatMap(refExists(cwd, tracking), (exists) =>
						exists ? Effect.fail(error) : Effect.succeed(Option.none<AheadBehind>()),
					),
				),
			);
			return Option.some<FollowState>(
				Option.match(counts, {
					onNone: () => FollowStateUnfetched.make({ following: branch }),
					onSome: ({ ahead, behind }) => FollowStateFetched.make({ following: branch, ahead, behind }),
				}),
			);
		}, veiled),
	);

	/**
	 * The operation `cwd`'s checkout is stopped in, if any: one
	 * `rev-parse --git-path ... --show-ref-format` for every marker at once,
	 * then a stat of each answer. The existence check goes through `FileSystem`
	 * because no git command reports it in a form fit to parse (porcelain v2
	 * leaves it out; the long `git status` says it in prose), and a stat spawns
	 * nothing. A pseudoref is a file only under the `files` format; under any
	 * other (`reftable`) the `ref` rows come from one
	 * `for-each-ref --include-root-refs`, spawned only when the walk reaches
	 * them, so a `files` repository still costs one process.
	 */
	const operationOf = (cwd: string) =>
		Effect.gen(function* () {
			const invocation = GitCommand.statePaths(OPERATION_MARKERS.map(([name]) => name));
			const classified = yield* runFor(invocation, cwd, "generic");
			switch (classified._tag) {
				case "success":
					break;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					// `--git-path` resolves no ref, so `unknownRef` cannot honestly arise.
					return yield* Effect.die(`Git.workTreeState: unexpected classification "${classified._tag}"`);
			}
			// Only git's terminating newline goes: a directory may end in whitespace.
			const answers = (classified.output.endsWith("\n") ? classified.output.slice(0, -1) : classified.output).split(
				"\n",
			);
			if (answers.length !== OPERATION_MARKERS.length + 1 || answers.some((answer) => answer === "")) {
				return yield* Effect.fail(
					unparseableOutput(invocation, cwd, "unparseable --git-path answers", "unparseable --git-path answers"),
				);
			}
			// A git before 2.45 knows neither the flag nor reftable, and echoes the flag back.
			const format = answers[OPERATION_MARKERS.length];
			const refsAreFiles = format === "files" || format === "--show-ref-format";
			let refs: ReadonlySet<string> | undefined;
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			for (const [index, [name, operation, marker]] of OPERATION_MARKERS.entries()) {
				const file = path.resolve(cwd, answers[index] ?? "");
				if (marker === "sequencer") {
					// git reads the todo list itself (`sequencer_get_last_command`): absent, or under a non-directory,
					// is no sequencer; any other read failure is the stat failure below.
					const todo = yield* fs.readFileString(file).pipe(
						Effect.map(Option.some),
						Effect.catch((error) =>
							error.reason._tag === "NotFound" || error.reason._tag === "BadResource"
								? Effect.succeed(Option.none<string>())
								: Effect.fail(
										unparseableOutput(
											invocation,
											cwd,
											`could not read ${file}: ${error.message}`,
											"could not read a file of the repository",
										),
									),
						),
					);
					const found = Option.isSome(todo) ? sequencerOperation(todo.value) : undefined;
					if (found !== undefined) return found;
					continue;
				}
				if (marker === "ref" && !refsAreFiles) {
					if (refs === undefined) {
						const listed = yield* runFor(GitCommand.rootRefs(OPERATION_REFS), cwd, "generic");
						switch (listed._tag) {
							case "success":
								refs = new Set(listed.output.split("\n").filter((line) => line !== ""));
								break;
							case "notARepository":
								return yield* Effect.fail(new NotARepositoryError({ cwd }));
							case "failure":
								return yield* Effect.fail(listed.error);
							default:
								// A pattern that matches nothing lists nothing: no ref error can honestly arise.
								return yield* Effect.die(`Git.workTreeState: unexpected classification "${listed._tag}"`);
						}
					}
					if (refs.has(name)) return operation;
					continue;
				}
				const found = yield* fs
					.exists(file)
					.pipe(
						Effect.mapError((error) =>
							unparseableOutput(
								invocation,
								cwd,
								`could not stat ${file}: ${error.message}`,
								"could not stat a file of the repository",
							),
						),
					);
				if (found) return operation;
			}
			return undefined;
		});

	const operationInProgress = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.operationInProgress")(function* (cwd: string) {
			return Option.fromUndefinedOr(yield* operationOf(cwd));
		}, veiled),
	);

	const workTreeState = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.workTreeState")(function* (
			cwd: string,
			options?: { readonly ignoreSubmodules?: GitIgnoreSubmodules },
		) {
			const ignoreSubmodules = yield* ignoreSubmodulesFor(options?.ignoreSubmodules);
			yield* Effect.annotateCurrentSpan({ [Attr.ignoreSubmodules]: ignoreSubmodules ?? "(config)" });
			const invocation = GitCommand.workTreeState(ignoreSubmodules);
			const [classified, operation] = yield* Effect.all(
				[runFor(invocation, cwd, "generic"), Effect.result(operationOf(cwd))],
				{ concurrency: "unbounded" },
			);
			switch (classified._tag) {
				case "success": {
					const state = parseWorkTreeState(classified.output);
					if (state === undefined) {
						return yield* Effect.fail(
							unparseableOutput(invocation, cwd, "unparseable porcelain v2 status", "unparseable porcelain v2 status"),
						);
					}
					const found = yield* Effect.fromResult(operation);
					return found === undefined ? state : WorkTreeState.make({ ...state, operation: found });
				}
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					// status names no ref, so no ref-error stderr can honestly reach this arm.
					return yield* Effect.die(`Git.workTreeState: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const submoduleState = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.submoduleState")(function* (cwd: string, path: string) {
			yield* Effect.annotateCurrentSpan({ [Attr.submodulePath]: path });
			const located = GitCommand.repoRoot();
			const top = yield* runParsed("Git.submoduleState", located, cwd, "repository root", "generic", (output) =>
				output.endsWith("\n") ? output.slice(0, -1) : output,
			);
			const paths = yield* Path.Path;
			const file = paths.join(top, ".gitmodules");
			const text = yield* AtomicFile.readText(file).pipe(
				Effect.map(({ text }) => Option.some(text)),
				Effect.catch((error) =>
					error.cause.reason._tag === "NotFound"
						? Effect.succeed(Option.none<string>())
						: Effect.fail(
								unparseableOutput(
									located,
									cwd,
									`could not read ${file}: ${error.cause.message}`,
									"could not read a file of the repository",
								),
							),
				),
			);
			if (Option.isNone(text)) return Option.none<SubmoduleState>();
			const parsed = Gitmodules.parseResult(text.value);
			if (Result.isFailure(parsed)) {
				return yield* Effect.fail(
					unparseableOutput(
						located,
						cwd,
						`unparseable ${file}: ${parsed.failure.message}`,
						"could not parse a file of the repository",
					),
				);
			}
			// git writes `submodule.<name>.path` without a trailing slash; accept one from the caller.
			const wanted = withoutTrailingSlashes(path);
			const entry = parsed.success.entries.find((candidate) => candidate.path === wanted);
			if (entry === undefined) return Option.none<SubmoduleState>();
			const gitlinks = (yield* runParsed(
				"Git.submoduleState",
				GitCommand.lsFiles([entry.path]),
				top,
				"index",
				"generic",
				parseLsFiles,
			)).filter((candidate) => candidate.path === entry.path && candidate.mode === "160000");
			const recorded = gitlinks.find((candidate) => candidate.stage === 0)?.oid;
			const conflicted = gitlinks.some((candidate) => candidate.stage !== 0);
			if (recorded === undefined) {
				// No stage-0 gitlink: `submodule status` has nothing to compare, and
				// refuses a path the index holds no gitlink at.
				return Option.some(SubmoduleState.make({ entry, initialized: false, differs: false, conflicted }));
			}
			const listed = yield* runParsed(
				"Git.submoduleState",
				GitCommand.submoduleStatus([entry.path]),
				top,
				"submodule status",
				"generic",
				parseSubmoduleStatus,
			);
			const status = listed.find((candidate) => candidate.path === entry.path);
			const initialized = status !== undefined && (status.state === "current" || status.state === "outOfSync");
			return Option.some(
				SubmoduleState.make({
					entry,
					initialized,
					recorded,
					...(initialized && status !== undefined ? { checkout: status.sha } : {}),
					differs: status?.state === "outOfSync",
					conflicted: conflicted || status?.state === "conflict",
				}),
			);
		}, veiled),
	);

	const submoduleUrlBase = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.submoduleUrlBase")(function* (cwd: string) {
			const configInvocation = GitCommand.configList();
			const [listed, head] = yield* Effect.all(
				[runFor(configInvocation, cwd, "generic"), runFor(GitCommand.headRef(), cwd, "quiet")],
				{ concurrency: "unbounded" },
			);
			const failed = [listed, head].find((classified) => classified._tag !== "success" && classified._tag !== "absent");
			if (failed !== undefined) {
				switch (failed._tag) {
					case "notARepository":
						return yield* Effect.fail(new NotARepositoryError({ cwd }));
					case "failure":
						return yield* Effect.fail(failed.error);
					default:
						// Neither read names a ref the caller gave, so no ref error can honestly arise.
						return yield* Effect.die(`Git.submoduleUrlBase: unexpected classification "${failed._tag}"`);
				}
			}
			if (listed._tag !== "success") {
				return yield* Effect.fail(
					unparseableOutput(
						configInvocation,
						cwd,
						"config --list reported no configuration",
						"config --list reported no configuration",
					),
				);
			}
			// `symbolic-ref --quiet HEAD` names the branch even when it is unborn; a quiet exit 1 is a detached HEAD.
			const ref = head._tag === "success" ? head.output.replace(/\r?\n$/, "") : undefined;
			const branch = ref?.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : undefined;
			const url = submoduleBaseFrom(parseConfigList(listed.output), branch);
			if (url !== undefined) return url;
			// No URL: git resolves against the directory `submodule init` runs in, the work tree root.
			const located = GitCommand.repoRoot();
			return yield* runParsed("Git.submoduleUrlBase", located, cwd, "repository root", "generic", (output) =>
				output.endsWith("\n") ? output.slice(0, -1) : output,
			).pipe(Effect.catchTag("UnknownRefError", () => Effect.die("Git.submoduleUrlBase: rev-parse named no ref")));
		}, veiled),
	);

	const mergeFastForward = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.mergeFastForward")(function* (cwd: string, ref: string) {
			yield* Effect.annotateCurrentSpan({ [Attr.ref]: ref });
			yield* rejectOptionLikeRefs(cwd, [ref]);
			const operation = yield* operationOf(cwd);
			if (operation !== undefined) return yield* Effect.fail(new OperationInProgressError({ cwd, operation }));
			const classified = yield* runFor(GitCommand.mergeFastForward(ref), cwd, "ffOnly");
			switch (classified._tag) {
				case "success":
					return undefined;
				case "notFastForward":
					return yield* Effect.fail(new FastForwardRefusedError({ cwd, ref, histories: classified.histories }));
				case "dirtyWorktree":
					return yield* Effect.fail(new DirtyWorktreeError({ cwd }));
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref, cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.mergeFastForward: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	/**
	 * Where this checkout's `$GIT_DIR/<name>` lives, absolute: git's
	 * `--git-path` answer resolved against `cwd`. For `info/exclude` it differs
	 * from `<cwd>/.git/info/exclude` in a linked worktree (the common directory)
	 * and a submodule (`.git/modules/<name>` of the superproject); for `index`
	 * it is the worktree's own index, or `GIT_INDEX_FILE` when that is set.
	 */
	const gitPathFile = (cwd: string, name: string) =>
		Effect.gen(function* () {
			const invocation = GitCommand.gitPath(name);
			const classified = yield* runFor(invocation, cwd, "generic");
			switch (classified._tag) {
				case "success":
					break;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					// `--git-path` resolves no ref, so `unknownRef` cannot honestly arise.
					return yield* Effect.die(`Git --git-path ${name}: unexpected classification "${classified._tag}"`);
			}
			// Only git's terminating newline goes: a directory may end in whitespace.
			const answer = classified.output.endsWith("\n") ? classified.output.slice(0, -1) : classified.output;
			if (answer === "" || answer.includes("\n")) {
				return yield* Effect.fail(
					unparseableOutput(
						invocation,
						cwd,
						`unparseable --git-path answer: ${answer}`,
						"unparseable --git-path answer",
					),
				);
			}
			const path = yield* Path.Path;
			return { invocation, file: path.resolve(cwd, answer) };
		});

	/** The exclude file's text, `""` when it does not exist; any other IO failure is a `GitCommandError`. */
	const readExclude = (invocation: GitInvocation, cwd: string, file: string) =>
		AtomicFile.readText(file).pipe(
			Effect.map(({ text }) => text),
			Effect.catch((error) =>
				error.cause.reason._tag === "NotFound"
					? Effect.succeed("")
					: Effect.fail(
							unparseableOutput(
								invocation,
								cwd,
								`could not read ${file}: ${error.cause.message}`,
								"could not read a file of the repository",
							),
						),
			),
		);

	const infoExcludeList = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.infoExcludeList")(function* (cwd: string) {
			const { invocation, file } = yield* gitPathFile(cwd, "info/exclude");
			return excludePatterns(yield* readExclude(invocation, cwd, file));
		}, veiled),
	);

	const infoExcludeAdd = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.infoExcludeAdd")(function* (cwd: string, pattern: string) {
			yield* Effect.annotateCurrentSpan({ [Attr.ignorePattern]: pattern });
			if (pattern.trim() === "" || pattern.includes("\n") || pattern.includes("\r") || pattern.startsWith("#")) {
				return yield* Effect.fail(
					new GitCommandError({
						kind: "refused",
						args: [pattern],
						cwd,
						stderr: "",
						detail: `refused an exclude pattern that is not one pattern line: ${JSON.stringify(pattern)}`,
						displayDetail: "refused an exclude pattern that is not one pattern line",
					}),
				);
			}
			const { invocation, file } = yield* gitPathFile(cwd, "info/exclude");
			const next = appendExcludePattern(yield* readExclude(invocation, cwd, file), pattern);
			if (next === undefined) return false;
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			yield* fs.makeDirectory(path.dirname(file), { recursive: true }).pipe(
				Effect.andThen(AtomicFile.write(file, next).pipe(Effect.mapError((error) => error.cause))),
				Effect.mapError((error) =>
					unparseableOutput(
						invocation,
						cwd,
						`could not write ${file}: ${error.message}`,
						"could not write a file of the repository",
					),
				),
			);
			return true;
		}, veiled),
	);

	const lfsInstall = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.lfsInstall")(function* (cwd: string, options?: { readonly local?: boolean }) {
			yield* Effect.annotateCurrentSpan({ [Attr.local]: options?.local ?? false });
			return yield* runVoid("Git.lfsInstall", GitCommand.lfsInstall(options?.local ?? false), cwd, "lfs");
		}, veiled),
	);

	const lfsFetch = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.lfsFetch")(function* (
			cwd: string,
			options: { readonly remote?: string; readonly ref: string },
		) {
			const remote = options.remote ?? "origin";
			// The remote is deliberately NOT annotated: it may be a URL.
			yield* Effect.annotateCurrentSpan({ [Attr.ref]: options.ref });
			yield* rejectOptionLikeRefs(cwd, [remote, options.ref]);
			const classified = yield* runForNetwork(GitCommand.lfsFetch(remote, options.ref), cwd, "generic");
			switch (classified._tag) {
				case "success":
					return undefined;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: options.ref, cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.lfsFetch: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const remoteHead = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.remoteHead")(function* (cwd: string, remote: string) {
			// The remote is deliberately NOT annotated: it may be a URL.
			yield* rejectOptionLikeRefs(cwd, [remote]);
			return yield* runParsed(
				"Git.remoteHead",
				GitCommand.lsRemoteSymref(remote, "HEAD"),
				cwd,
				"HEAD",
				"exitTwoAbsent",
				(output): Option.Option<string> => {
					for (const line of output.split("\n")) {
						const match = /^ref:\s+(\S+)\s+HEAD\s*$/.exec(line);
						if (match?.[1] !== undefined) {
							return Option.some(match[1]);
						}
					}
					return Option.none();
				},
				() => Option.none<string>(),
				true,
				false,
				true,
			);
		}, veiled),
	);

	const configSet = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.configSet")(function* (
			cwd: string,
			key: string,
			value: string,
			options?: { readonly file?: string },
		) {
			yield* Effect.annotateCurrentSpan({
				[Attr.configKey]: maskUserinfoAnywhere(key),
			});
			// git config has no documented -- separator, so key, value AND file are all
			// guarded — a leading-dash value is refused typed rather than risking git
			// reading it as a flag. Recorded limitation: a legitimate "-..." config
			// value cannot be written through this method. The value rides the
			// SENSITIVE arm: a refused config value is reported as <redacted>, never
			// echoed into the error (the redaction policy).
			yield* rejectOptionLikeRefs(cwd, [key, ...(options?.file !== undefined ? [options.file] : [])], [value]);
			const classified = yield* runFor(GitCommand.configSet(key, value, options?.file), cwd, "generic");
			switch (classified._tag) {
				case "success":
					return undefined;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: key, cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.configSet: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const configAdd = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.configAdd")(function* (
			cwd: string,
			key: string,
			value: string,
			options?: { readonly file?: string },
		) {
			yield* Effect.annotateCurrentSpan({
				[Attr.configKey]: maskUserinfoAnywhere(key),
			});
			// Same guard as configSet: no -- separator exists, and the value rides the
			// SENSITIVE arm so a refusal reports <redacted>.
			yield* rejectOptionLikeRefs(cwd, [key, ...(options?.file !== undefined ? [options.file] : [])], [value]);
			return yield* runVoid("Git.configAdd", GitCommand.configAdd(key, value, options?.file), cwd, key);
		}, veiled),
	);

	const init = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.init")(function* (
			cwd: string,
			path: string,
			options?: { readonly objectFormat?: "sha1" | "sha256"; readonly initialBranch?: string },
		) {
			yield* Effect.annotateCurrentSpan({ [Attr.objectFormat]: options?.objectFormat ?? "sha1" });
			yield* rejectOptionLikeRefs(cwd, [
				path,
				...(options?.initialBranch !== undefined ? [options.initialBranch] : []),
			]);
			return yield* runVoid("Git.init", GitCommand.init(path, options), cwd, path);
		}, veiled),
	);

	const version = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.version")(function* (cwd: string) {
			const invocation = GitCommand.version();
			const parsed = yield* runParsed("Git.version", invocation, cwd, "version", "generic", (output) => ({
				output,
				version: GitVersion.parse(output),
			}));
			if (Option.isNone(parsed.version)) {
				return yield* Effect.fail(
					new GitCommandError({
						kind: "failed",
						args: invocation.redactedArgs,
						cwd,
						stderr: "",
						detail: `could not parse git version output: ${JSON.stringify(parsed.output.trim())}`,
						displayDetail: "could not parse git version output",
					}),
				);
			}
			return parsed.version.value;
		}, veiled),
	);

	const add = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.add")(function* (cwd: string, paths: ReadonlyArray<string>) {
			yield* Effect.annotateCurrentSpan({ [Attr.pathCount]: paths.length });
			const classified = yield* runFor(GitCommand.add(paths), cwd, "generic");
			switch (classified._tag) {
				case "success":
					return undefined;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: "working tree", cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.add: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const defaultBranch = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.defaultBranch")(function* (cwd: string, options?: { readonly remote?: string }) {
			const remote = options?.remote ?? "origin";
			yield* rejectOptionLikeRefs(cwd, [remote]);
			const classified = yield* runFor(GitCommand.defaultBranch(remote), cwd, "quiet");
			switch (classified._tag) {
				case "success": {
					const short = classified.output.trim();
					const prefix = `${remote}/`;
					return Option.some(short.startsWith(prefix) ? short.slice(prefix.length) : short);
				}
				case "absent":
					return Option.none();
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: `refs/remotes/${remote}/HEAD`, cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.defaultBranch: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const currentBranch = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.currentBranch")(function* (cwd: string) {
			const classified = yield* runFor(GitCommand.currentBranch(), cwd, "generic");
			switch (classified._tag) {
				case "success": {
					const name = classified.output.trim();
					// A detached HEAD answers with the literal string "HEAD" (exit 0) —
					// "no current branch" is the honest typed answer, not a fake name.
					return name === "HEAD" ? Option.none() : Option.some(name);
				}
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: "HEAD", cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.currentBranch: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const repoRoot = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.repoRoot")(function* (cwd: string, options?: GitLocateOptions) {
			const classified = yield* runFor(GitCommand.repoRoot(), cwd, "generic", locateUnset(options));
			switch (classified._tag) {
				case "success":
					return classified.output.trim();
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: "working tree", cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.repoRoot: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const commonDir = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.commonDir")(function* (cwd: string, options?: GitLocateOptions) {
			const invocation = GitCommand.commonDir();
			const classified = yield* runFor(invocation, cwd, "generic", locateUnset(options));
			switch (classified._tag) {
				case "success": {
					// Strip only git's terminating newline, never `trim`: the answer is an
					// identity, and a directory name may end in whitespace.
					const answer = classified.output.replace(/\r?\n$/, "");
					// git before 2.31 does not know --path-format: rev-parse echoes the flag
					// to stdout, answers the relative form on the next line, and exits 0.
					if (answer.startsWith("-") || answer.includes("\n")) {
						return yield* Effect.fail(
							unparseableOutput(
								invocation,
								cwd,
								`unparseable common-dir output (--path-format needs git 2.31 or later): ${JSON.stringify(answer)}`,
								"unparseable common-dir output (--path-format needs git 2.31 or later)",
							),
						);
					}
					return answer;
				}
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					// rev-parse --git-common-dir names no ref, so no ref-error stderr can reach here.
					return yield* Effect.die(`Git.commonDir: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const gitDir = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.gitDir")(function* (cwd: string, options?: GitLocateOptions) {
			const invocation = GitCommand.gitDir();
			const classified = yield* runFor(invocation, cwd, "generic", locateUnset(options));
			switch (classified._tag) {
				case "success": {
					// Strip only git's terminating newline, never `trim`: a directory name may end in whitespace.
					const answer = classified.output.replace(/\r?\n$/, "");
					if (answer === "" || answer.includes("\n")) {
						return yield* Effect.fail(
							unparseableOutput(
								invocation,
								cwd,
								`unparseable absolute-git-dir output: ${JSON.stringify(answer)}`,
								"unparseable absolute-git-dir output",
							),
						);
					}
					return answer;
				}
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					// `rev-parse --absolute-git-dir` resolves no ref, so `unknownRef` cannot honestly arise.
					return yield* Effect.die(`Git.gitDir: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const stamp = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.stamp")(function* (cwd: string, options?: GitLocateOptions) {
			const invocation = GitCommand.stamp();
			const unset = locateUnset(options);
			const classified = yield* runFor(invocation, cwd, "refFree", unset);
			switch (classified._tag) {
				case "success":
					break;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					// `refFree` reads no ref error, and an unborn `HEAD` is dropped by `--revs-only`, not refused.
					return yield* Effect.die(`Git.stamp: unexpected classification "${classified._tag}"`);
			}
			// Only git's terminating newline goes: a directory may end in whitespace.
			const answers = (classified.output.endsWith("\n") ? classified.output.slice(0, -1) : classified.output).split(
				"\n",
			);
			const [indexPath = "", oid = "", symbolic = ""] = answers;
			// One line on an unborn branch, three otherwise; a git before 2.31 echoes `--path-format=absolute` first.
			const unborn = answers.length === 1;
			const born = answers.length === 3 && oid !== "" && symbolic !== "";
			if (indexPath === "" || indexPath.startsWith("-") || !(unborn || born)) {
				return yield* Effect.fail(
					unparseableOutput(
						invocation,
						cwd,
						`unparseable stamp output (--path-format needs git 2.31 or later): ${JSON.stringify(classified.output)}`,
						"unparseable stamp output (--path-format needs git 2.31 or later)",
					),
				);
			}
			let ref: string | undefined;
			if (born) {
				ref = symbolic === "HEAD" ? undefined : symbolic;
			} else {
				// Unborn: `--revs-only` dropped `HEAD`, so ask which branch it names (a silent exit 1 is detached).
				const named = yield* runFor(GitCommand.headRef(), cwd, "quiet", unset);
				switch (named._tag) {
					case "success":
						ref = named.output.trim();
						break;
					case "absent":
						break;
					case "notARepository":
						return yield* Effect.fail(new NotARepositoryError({ cwd }));
					case "failure":
						return yield* Effect.fail(named.error);
					default:
						return yield* Effect.die(`Git.stamp: unexpected classification "${named._tag}"`);
				}
			}
			const fs = yield* FileSystem.FileSystem;
			const info = yield* fs.stat(indexPath).pipe(
				Effect.map(Option.some),
				Effect.catch((error) =>
					error.reason._tag === "NotFound"
						? Effect.succeed(Option.none<FileSystem.File.Info>())
						: Effect.fail(
								unparseableOutput(
									invocation,
									cwd,
									`could not stat ${indexPath}: ${error.message}`,
									"could not stat a file of the repository",
								),
							),
				),
			);
			return GitStamp.make({
				...(born && { head: oid }),
				...(ref !== undefined && { ref }),
				...(Option.isSome(info) && {
					index: GitIndexStamp.make({
						size: BigInt(info.value.size),
						...(Option.isSome(info.value.mtime) && { mtime: info.value.mtime.value.getTime() }),
						...(Option.isSome(info.value.ino) && { ino: info.value.ino.value }),
					}),
				}),
			});
		}, veiled),
	);

	const treeIdentity = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.treeIdentity")(function* (cwd: string, options?: GitLocateOptions) {
			const invocation = GitCommand.treeIdentity();
			const classified = yield* runFor(invocation, cwd, "tree", locateUnset(options));
			switch (classified._tag) {
				case "success": {
					const identity = parseTreeIdentity(classified.output);
					if (identity === undefined) {
						// git before 2.31 echoes the unknown --path-format flag and exits 0.
						return yield* Effect.fail(
							unparseableOutput(
								invocation,
								cwd,
								`unparseable tree-identity output (--path-format needs git 2.31 or later): ${JSON.stringify(classified.output)}`,
								"unparseable tree-identity output (--path-format needs git 2.31 or later)",
							),
						);
					}
					return Option.some(identity);
				}
				// Outside any repository, and in a repository with no working tree,
				// there is no tree to identify: a tolerated miss, not a failure.
				case "notARepository":
				case "absent":
					return Option.none();
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					// rev-parse names no ref here, so no ref-error stderr can reach this arm.
					return yield* Effect.die(`Git.treeIdentity: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	/** Runs a `for-each-ref` upstream listing and reads the record for exactly `branchRef`. */
	const readUpstream = (method: string, invocation: GitInvocation, cwd: string, branchRef: string) =>
		Effect.gen(function* () {
			const classified = yield* runFor(invocation, cwd, "generic");
			switch (classified._tag) {
				case "success": {
					const parsed = parseUpstream(classified.output, branchRef);
					if (parsed === undefined) {
						return yield* Effect.fail(
							unparseableOutput(
								invocation,
								cwd,
								`unparseable upstream tracking state: ${JSON.stringify(classified.output)}`,
								"unparseable upstream tracking state",
							),
						);
					}
					return parsed;
				}
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`${method}: unexpected classification "${classified._tag}"`);
			}
		});

	const upstream = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.upstream")(function* (cwd: string) {
			const head = yield* runFor(GitCommand.headRef(), cwd, "quiet");
			let branchRef: string;
			switch (head._tag) {
				case "success":
					branchRef = head.output.replace(/\r?\n$/, "");
					break;
				case "absent":
					// A detached HEAD is on no branch, so it tracks nothing.
					return Option.none<UpstreamBranch>();
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "failure":
					return yield* Effect.fail(head.error);
				default:
					return yield* Effect.die(`Git.upstream: unexpected classification "${head._tag}"`);
			}
			const record = yield* readUpstream("Git.upstream", GitCommand.upstream(branchRef), cwd, branchRef);
			return Option.map(record, ({ state }) => UpstreamBranch.make(state));
		}, veiled),
	);

	const upstreamOf = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.upstreamOf")(function* (cwd: string, branch: string) {
			yield* Effect.annotateCurrentSpan({ [Attr.branchName]: branch });
			yield* rejectOptionLikeRefs(cwd, [branch]);
			const branchRef = `refs/heads/${branch}`;
			const invocation = GitCommand.upstreamOf(branchRef);
			const record = yield* readUpstream("Git.upstreamOf", invocation, cwd, branchRef);
			if (Option.isNone(record)) return Option.none<BranchUpstream>();
			const { state, rest } = record.value;
			const [remote, remoteRef] = rest;
			if (remote === undefined || remoteRef === undefined) {
				return yield* Effect.fail(
					unparseableOutput(invocation, cwd, "an upstream record with no remote", "an upstream record with no remote"),
				);
			}
			return Option.some(BranchUpstream.make({ ...state, remote, remoteRef }));
		}, veiled),
	);

	const configGet = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.configGet")(function* (
			cwd: string,
			key: string,
			options?: { readonly scope?: GitConfigScope },
		) {
			yield* Effect.annotateCurrentSpan({
				[Attr.configKey]: maskUserinfoAnywhere(key),
				[Attr.configScope]: options?.scope ?? "(merged)",
			});
			yield* rejectOptionLikeRefs(cwd, [key]);
			const classified = yield* runFor(GitCommand.configGet(key, options?.scope), cwd, "quiet");
			switch (classified._tag) {
				case "success":
					return Option.some(classified.output.trim());
				case "absent":
					return Option.none();
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: key, cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.configGet: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const remoteUrl = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.remoteUrl")(function* (
			cwd: string,
			options?: { readonly remote?: string; readonly asWritten?: boolean },
		) {
			const remote = options?.remote ?? "origin";
			const asWritten = options?.asWritten ?? false;
			yield* Effect.annotateCurrentSpan({ [Attr.asWritten]: asWritten });
			yield* rejectOptionLikeRefs(cwd, [remote]);
			if (asWritten) {
				// `get-url` answers the first value after the last empty one: an empty `url` clears every URL before it
				// (remote.c), and `--get-all` lists the values in config order. Nothing after it is no URL configured.
				const values = yield* configGetAll(cwd, `remote.${remote}.url`);
				return Option.fromUndefinedOr(values[values.lastIndexOf("") + 1]);
			}
			const classified = yield* runFor(GitCommand.remoteUrl(remote), cwd, "noSuchRemote");
			switch (classified._tag) {
				case "success":
					return Option.some(classified.output.trim());
				case "absent":
					return Option.none();
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: remote, cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.remoteUrl: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const commitInfo = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.commitInfo")(function* (cwd: string, ref?: string) {
			const target = ref ?? "HEAD";
			yield* Effect.annotateCurrentSpan({ [Attr.ref]: target });
			yield* rejectOptionLikeRefs(cwd, [target]);
			const classified = yield* runFor(GitCommand.commitInfo(target), cwd, "generic");
			switch (classified._tag) {
				case "success":
					return parseCommitInfo(classified.output);
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: target, cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.commitInfo: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const log = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.log")(function* (
			cwd: string,
			options?: {
				readonly paths?: ReadonlyArray<string>;
				readonly follow?: boolean;
				readonly limit?: number;
				readonly firstParentDiffMerges?: boolean;
				readonly renames?: boolean;
			},
		) {
			const paths = options?.paths ?? [];
			const follow = options?.follow ?? false;
			// Path VALUES are stable identifiers, but a pathspec can be long and is
			// caller-controlled; the count is what a trace needs to correlate.
			yield* Effect.annotateCurrentSpan({
				[Attr.pathCount]: paths.length,
				[Attr.follow]: follow,
				[Attr.renames]: options?.renames ?? "(config)",
			});
			yield* rejectNonNaturalNumber(cwd, "a log limit", options?.limit);
			const invocation = GitCommand.log(
				paths,
				follow,
				options?.limit,
				options?.firstParentDiffMerges ?? false,
				options?.renames,
			);
			if (follow && options?.renames === false) {
				// git 2.56 accepts `--follow --no-renames` and keeps detecting renames anyway, so the walk would not do
				// what `renames: false` asks: a move would still read as its new path alone.
				return yield* Effect.fail(
					new GitCommandError({
						kind: "refused",
						args: invocation.redactedArgs,
						cwd,
						stderr: "",
						detail:
							"refused renames: false with follow: --follow walks a path across renames, so it needs rename detection",
						displayDetail:
							"refused renames: false with follow: --follow walks a path across renames, so it needs rename detection",
					}),
				);
			}
			if (follow && paths.length !== 1) {
				// git's own restriction, refused pre-spawn: `--follow` walks ONE
				// path's history, and git's own diagnostic for the violation is an
				// unclassifiable usage error.
				return yield* Effect.fail(
					new GitCommandError({
						kind: "refused",
						args: invocation.redactedArgs,
						cwd,
						stderr: "",
						detail: `refused --follow: git follows exactly one path, received ${paths.length}`,
						displayDetail: `refused --follow: git follows exactly one path, received ${paths.length}`,
					}),
				);
			}
			const classified = yield* runFor(invocation, cwd, "log");
			switch (classified._tag) {
				case "success": {
					const parsed = parseLog(classified.output);
					if (Result.isFailure(parsed)) {
						return yield* Effect.fail(
							unparseableOutput(invocation, cwd, `unparseable log output: ${parsed.failure}`, "unparseable log output"),
						);
					}
					return parsed.success;
				}
				case "absent":
				case "unknownRef":
					// An unborn HEAD — however this git spells it — has no history,
					// which is the empty log, never a failure. `Git.log` takes no ref,
					// so there is no ref for an UnknownRefError to name and the error
					// is absent from this member's union by construction.
					return [] as ReadonlyArray<CommitLogEntry>;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.log: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const status = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.status")(function* (
			cwd: string,
			options?: { readonly untrackedFiles?: GitUntrackedFilesMode },
		) {
			const untrackedFiles = options?.untrackedFiles ?? "all";
			yield* Effect.annotateCurrentSpan({ [Attr.untrackedFiles]: untrackedFiles });
			const classified = yield* runFor(GitCommand.status(untrackedFiles), cwd, "generic");
			switch (classified._tag) {
				case "success":
					return parseStatus(classified.output);
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: "working tree", cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.status: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const submoduleStatus = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.submoduleStatus")(function* (
			cwd: string,
			options?: { readonly paths?: ReadonlyArray<string>; readonly recursive?: boolean },
		) {
			yield* Effect.annotateCurrentSpan({ [Attr.recursive]: options?.recursive ?? false });
			const classified = yield* runFor(
				GitCommand.submoduleStatus(options?.paths ?? [], options?.recursive ?? false),
				cwd,
				"generic",
			);
			switch (classified._tag) {
				case "success":
					return parseSubmoduleStatus(classified.output);
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: "submodule status", cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.submoduleStatus: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const submoduleInit = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.submoduleInit")(function* (
			cwd: string,
			options?: { readonly paths?: ReadonlyArray<string> },
		) {
			const classified = yield* runFor(GitCommand.submoduleInit(options?.paths ?? []), cwd, "generic");
			switch (classified._tag) {
				case "success":
					return undefined;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: "submodule init", cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.submoduleInit: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const submoduleDeinit = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.submoduleDeinit")(function* (
			cwd: string,
			options: { readonly paths?: ReadonlyArray<string>; readonly all?: boolean; readonly force?: boolean },
		) {
			const paths = options.paths ?? [];
			const all = options.all ?? false;
			yield* Effect.annotateCurrentSpan({ [Attr.all]: all, [Attr.pathCount]: paths.length });
			if (!all && paths.length === 0) {
				// git itself refuses deinit with neither --all nor a pathspec; refusing
				// pre-spawn keeps the contract explicit and spawn-free.
				return yield* Effect.fail(
					new GitCommandError({
						kind: "refused",
						args: ["submodule", "deinit"],
						cwd,
						stderr: "",
						detail: "refused: submoduleDeinit needs either paths or all: true",
						displayDetail: "refused: submoduleDeinit needs either paths or all: true",
					}),
				);
			}
			const classified = yield* runFor(GitCommand.submoduleDeinit(paths, all, options.force ?? false), cwd, "generic");
			switch (classified._tag) {
				case "success":
					return undefined;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: "submodule deinit", cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.submoduleDeinit: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const submoduleSync = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.submoduleSync")(function* (
			cwd: string,
			options?: { readonly paths?: ReadonlyArray<string>; readonly recursive?: boolean },
		) {
			yield* Effect.annotateCurrentSpan({ [Attr.recursive]: options?.recursive ?? false });
			const classified = yield* runFor(
				GitCommand.submoduleSync(options?.paths ?? [], options?.recursive ?? false),
				cwd,
				"generic",
			);
			switch (classified._tag) {
				case "success":
					return undefined;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: "submodule sync", cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.submoduleSync: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const submoduleSetUrl = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.submoduleSetUrl")(function* (cwd: string, path: string, url: string) {
			// The url is deliberately NOT annotated: a URL can embed userinfo, and
			// span annotations carry stable identifiers only (the redaction policy).
			yield* Effect.annotateCurrentSpan({ [Attr.submodulePath]: path });
			const classified = yield* runFor(GitCommand.submoduleSetUrl(path, url), cwd, "generic");
			switch (classified._tag) {
				case "success":
					return undefined;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: path, cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.submoduleSetUrl: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const submoduleSetBranch = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.submoduleSetBranch")(function* (
			cwd: string,
			path: string,
			options?: { readonly branch?: string },
		) {
			const branch = options?.branch;
			yield* Effect.annotateCurrentSpan({
				[Attr.submodulePath]: path,
				[Attr.submoduleBranch]: branch ?? "(default)",
			});
			if (branch !== undefined) {
				yield* rejectOptionLikeRefs(cwd, [branch]);
			}
			const classified = yield* runFor(GitCommand.submoduleSetBranch(path, branch), cwd, "generic");
			switch (classified._tag) {
				case "success":
					return undefined;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: branch ?? path, cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.submoduleSetBranch: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const submoduleAbsorbgitdirs = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.submoduleAbsorbgitdirs")(function* (
			cwd: string,
			options?: { readonly paths?: ReadonlyArray<string> },
		) {
			const classified = yield* runFor(GitCommand.submoduleAbsorbgitdirs(options?.paths ?? []), cwd, "generic");
			switch (classified._tag) {
				case "success":
					return undefined;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: "submodule absorbgitdirs", cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.submoduleAbsorbgitdirs: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const submoduleForeach = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.submoduleForeach")(function* (
			cwd: string,
			command: string,
			options?: { readonly recursive?: boolean },
		) {
			yield* Effect.annotateCurrentSpan({ [Attr.recursive]: options?.recursive ?? false });
			// The command is a positional git would read as a flag if it led with a
			// dash — the same option-injection guard as refs.
			yield* rejectOptionLikeRefs(cwd, [command]);
			const classified = yield* runFor(
				GitCommand.submoduleForeach(command, options?.recursive ?? false),
				cwd,
				"generic",
			);
			switch (classified._tag) {
				case "success":
					return classified.output;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: "submodule foreach", cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.submoduleForeach: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	// Runs a void-returning invocation and classifies through the shared path,
	// mapping `unknownRef` to the given ref label — the shared shape of every
	// mutating method with no method-specific classification rows.
	const runVoid = (method: string, invocation: GitInvocation, cwd: string, refLabel: string, transports = false) =>
		Effect.gen(function* () {
			const classified = yield* runFor(invocation, cwd, "generic", undefined, transports);
			switch (classified._tag) {
				case "success":
					return undefined;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: refLabel, cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`${method}: unexpected classification "${classified._tag}"`);
			}
		});

	// Runs a parse-returning invocation and classifies through the shared path.
	// `absent` handles the `"quiet"` kind's silent-exit-1 degrade (an unset
	// config key, a no-paths-ignored check-ignore run); for kinds that cannot
	// produce it the arm falls to the defensive default die.
	const runParsed = <A>(
		method: string,
		invocation: GitInvocation,
		cwd: string,
		refLabel: string,
		kind: ClassifyKind,
		parse: (output: string) => A,
		absent?: () => A,
		/** Whether this member reaches a remote and so needs the ssh pin resolved. */
		network = false,
		/** Whether a network member's failure is read for an access refusal. */
		access = false,
		/** Whether the member takes a remote address from its caller, so `ext::` and `fd::` are pinned off. */
		transports = false,
	) =>
		Effect.gen(function* () {
			const classified = yield* network
				? runForNetwork(invocation, cwd, kind, access, transports)
				: runFor(invocation, cwd, kind, undefined, transports);
			switch (classified._tag) {
				case "success":
					return parse(classified.output);
				case "absent":
					if (absent !== undefined) {
						return absent();
					}
					return yield* Effect.die(`${method}: unexpected classification "absent"`);
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: refLabel, cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`${method}: unexpected classification "${classified._tag}"`);
			}
		});

	const lsRemote = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.lsRemote")(function* (
			cwd: string,
			remote: string,
			options?: {
				readonly heads?: boolean;
				readonly tags?: boolean;
				readonly patterns?: ReadonlyArray<string>;
				readonly symref?: boolean;
			},
		) {
			// The remote is deliberately NOT annotated: it may be a URL embedding
			// userinfo, and span annotations carry stable identifiers only.
			yield* Effect.annotateCurrentSpan({
				[Attr.heads]: options?.heads ?? false,
				[Attr.tags]: options?.tags ?? false,
				[Attr.patternCount]: (options?.patterns ?? []).length,
			});
			yield* rejectOptionLikeRefs(cwd, [remote, ...(options?.patterns ?? [])]);
			return yield* runParsed(
				"Git.lsRemote",
				GitCommand.lsRemote(
					remote,
					options?.heads ?? false,
					options?.tags ?? false,
					options?.patterns ?? [],
					options?.symref ?? false,
				),
				cwd,
				"ls-remote",
				"generic",
				parseLsRemote,
				undefined,
				true,
				true,
				true,
			);
		}, veiled),
	);

	const remoteAdd = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.remoteAdd")(function* (cwd: string, name: string, url: string) {
			// The url is deliberately NOT annotated.
			yield* Effect.annotateCurrentSpan({ [Attr.remoteName]: name });
			yield* rejectOptionLikeRefs(cwd, [name, url]);
			return yield* runVoid("Git.remoteAdd", GitCommand.remoteAdd(name, url), cwd, name, true);
		}, veiled),
	);

	const remoteRemove = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.remoteRemove")(function* (cwd: string, name: string) {
			yield* Effect.annotateCurrentSpan({ [Attr.remoteName]: name });
			yield* rejectOptionLikeRefs(cwd, [name]);
			return yield* runVoid("Git.remoteRemove", GitCommand.remoteRemove(name), cwd, name);
		}, veiled),
	);

	const remoteSetUrl = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.remoteSetUrl")(function* (cwd: string, name: string, url: string) {
			// The url is deliberately NOT annotated.
			yield* Effect.annotateCurrentSpan({ [Attr.remoteName]: name });
			yield* rejectOptionLikeRefs(cwd, [name, url]);
			return yield* runVoid("Git.remoteSetUrl", GitCommand.remoteSetUrl(name, url), cwd, name);
		}, veiled),
	);

	const stashPush = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.stashPush")(function* (
			cwd: string,
			options?: {
				readonly message?: string;
				readonly includeUntracked?: boolean;
				readonly paths?: ReadonlyArray<string>;
			},
		) {
			yield* Effect.annotateCurrentSpan({ [Attr.includeUntracked]: options?.includeUntracked ?? false });
			return yield* runVoid(
				"Git.stashPush",
				GitCommand.stashPush(options?.message, options?.includeUntracked ?? false, options?.paths ?? []),
				cwd,
				"stash",
			);
		}, veiled),
	);

	// The shared body of stashPop and stashApply — the two merge-shaped stash
	// operations, whose conflict/dirty stderr classifies exactly like a pull's.
	const stashRestore = (method: string, invocation: (index?: number) => GitInvocation) =>
		function* (cwd: string, options?: { readonly index?: number }) {
			yield* Effect.annotateCurrentSpan({ [Attr.stashIndex]: options?.index ?? 0 });
			yield* rejectNonNaturalNumber(cwd, "a stash index", options?.index);
			const classified = yield* runFor(invocation(options?.index), cwd, "merge");
			switch (classified._tag) {
				case "success":
					return undefined;
				case "dirtyWorktree":
					return yield* Effect.fail(new DirtyWorktreeError({ cwd }));
				case "mergeConflict":
					return yield* Effect.fail(new MergeConflictError({ cwd }));
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: "stash", cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`${method}: unexpected classification "${classified._tag}"`);
			}
		};

	const stashPop = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.stashPop")(stashRestore("Git.stashPop", GitCommand.stashPop), veiled),
	);
	const stashApply = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.stashApply")(stashRestore("Git.stashApply", GitCommand.stashApply), veiled),
	);

	const stashDrop = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.stashDrop")(function* (cwd: string, options?: { readonly index?: number }) {
			yield* Effect.annotateCurrentSpan({ [Attr.stashIndex]: options?.index ?? 0 });
			yield* rejectNonNaturalNumber(cwd, "a stash index", options?.index);
			return yield* runVoid("Git.stashDrop", GitCommand.stashDrop(options?.index), cwd, "stash");
		}, veiled),
	);

	const stashList = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.stashList")(function* (cwd: string) {
			return yield* runParsed("Git.stashList", GitCommand.stashList(), cwd, "stash", "generic", parseStashList);
		}, veiled),
	);

	const branchList = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.branchList")(function* (
			cwd: string,
			options?: { readonly remotes?: boolean; readonly all?: boolean },
		) {
			yield* Effect.annotateCurrentSpan({
				[Attr.remoteBranches]: options?.remotes ?? false,
				[Attr.all]: options?.all ?? false,
			});
			return yield* runParsed(
				"Git.branchList",
				GitCommand.branchList(options?.remotes ?? false, options?.all ?? false),
				cwd,
				"branches",
				"generic",
				parseBranchList,
			);
		}, veiled),
	);

	const tagCreate = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.tagCreate")(function* (
			cwd: string,
			name: string,
			options?: { readonly ref?: string; readonly message?: string; readonly force?: boolean },
		) {
			yield* Effect.annotateCurrentSpan({
				[Attr.tagName]: name,
				[Attr.ref]: options?.ref ?? "HEAD",
				[Attr.force]: options?.force ?? false,
			});
			yield* rejectOptionLikeRefs(cwd, [name, ...(options?.ref !== undefined ? [options.ref] : [])]);
			return yield* runVoid(
				"Git.tagCreate",
				GitCommand.tagCreate(name, options?.ref, options?.message, options?.force ?? false),
				cwd,
				options?.ref ?? name,
			);
		}, veiled),
	);

	const tagDelete = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.tagDelete")(function* (cwd: string, name: string) {
			yield* Effect.annotateCurrentSpan({ [Attr.tagName]: name });
			yield* rejectOptionLikeRefs(cwd, [name]);
			return yield* runVoid("Git.tagDelete", GitCommand.tagDelete(name), cwd, name);
		}, veiled),
	);

	const tagList = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.tagList")(function* (cwd: string, options?: { readonly pattern?: string }) {
			yield* rejectOptionLikeRefs(cwd, options?.pattern !== undefined ? [options.pattern] : []);
			return yield* runParsed("Git.tagList", GitCommand.tagList(options?.pattern), cwd, "tags", "generic", (output) =>
				output.split("\n").filter((line) => line.length > 0),
			);
		}, veiled),
	);

	const forEachRef = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.forEachRef")(function* (
			cwd: string,
			options?: { readonly patterns?: ReadonlyArray<string> },
		) {
			yield* Effect.annotateCurrentSpan({ [Attr.patternCount]: (options?.patterns ?? []).length });
			yield* rejectOptionLikeRefs(cwd, options?.patterns ?? []);
			return yield* runParsed(
				"Git.forEachRef",
				GitCommand.forEachRef(options?.patterns ?? []),
				cwd,
				"for-each-ref",
				"generic",
				parseForEachRef,
			);
		}, veiled),
	);

	const revList = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.revList")(function* (
			cwd: string,
			ref: string,
			options?: { readonly limit?: number; readonly firstParent?: boolean },
		) {
			yield* Effect.annotateCurrentSpan({
				[Attr.ref]: ref,
				[Attr.firstParent]: options?.firstParent ?? false,
			});
			yield* rejectOptionLikeRefs(cwd, [ref]);
			yield* rejectNonNaturalNumber(cwd, "a rev-list limit", options?.limit);
			return yield* runParsed(
				"Git.revList",
				GitCommand.revList(ref, options?.limit, options?.firstParent ?? false),
				cwd,
				ref,
				"generic",
				(output) => output.split("\n").filter((line) => line.length > 0),
			);
		}, veiled),
	);

	const commit = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.commit")(function* (
			cwd: string,
			message: string,
			options?: {
				readonly all?: boolean;
				readonly allowEmpty?: boolean;
				readonly amend?: boolean;
				readonly author?: string;
				readonly sign?: boolean;
			},
		) {
			const sign = options?.sign;
			yield* Effect.annotateCurrentSpan({
				[Attr.amend]: options?.amend ?? false,
				[Attr.sign]: sign ?? "config",
			});
			const classified = yield* runFor(
				GitCommand.commit(
					message,
					options?.all ?? false,
					options?.allowEmpty ?? false,
					options?.amend ?? false,
					options?.author,
					sign,
				),
				cwd,
				sign === true ? "commitSigned" : "commit",
			);
			switch (classified._tag) {
				case "success":
					return undefined;
				case "signingFailed":
					return yield* Effect.fail(new SigningFailedError({ cwd, stderr: classified.stderr }));
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: "HEAD", cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.commit: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const workTreePatch = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.workTreePatch")(function* (
			cwd: string,
			ref: string,
			options?: { readonly include?: ReadonlyArray<string>; readonly exclude?: ReadonlyArray<string> },
		) {
			const exclude = options?.exclude ?? [];
			const include = options?.include;
			yield* Effect.annotateCurrentSpan({
				[Attr.ref]: ref,
				[Attr.includeCount]: include === undefined ? "(work tree)" : include.length,
				[Attr.excludeCount]: exclude.length,
			});
			yield* rejectOptionLikeRefs(cwd, [ref]);
			const refuse = (args: ReadonlyArray<string>, display: string, quoted?: string) =>
				Effect.fail(
					new GitCommandError({
						kind: "refused",
						args,
						cwd,
						stderr: "",
						detail: quoted === undefined ? display : `${display}: ${JSON.stringify(quoted)}`,
						displayDetail: display,
					}),
				);
			if (include !== undefined && include.length === 0) {
				return yield* refuse(
					[],
					"refused an empty include: it names no root to carry; leave include out to carry the whole work tree",
				);
			}
			const badRoot = include?.find(isMalformedIncludeRoot);
			if (badRoot !== undefined) {
				return yield* refuse(
					[badRoot],
					"refused an include root that is not a plain path relative to the work tree's root",
					badRoot,
				);
			}
			const offending = exclude.find((pattern) => pattern === "" || pattern.includes("\n") || pattern.includes("\0"));
			if (offending !== undefined) {
				return yield* refuse(
					[offending],
					"refused an exclude pattern that is empty or holds a newline or NUL",
					offending,
				);
			}
			const patch = GitCommand.workTreePatch(ref, exclude, include);
			const { invocation: located, file: index } = yield* gitPathFile(cwd, "index");
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			return yield* Effect.scoped(
				Effect.gen(function* () {
					// The copy is the only index git writes: the real one is read once, by the copy, and never opened for
					// writing, so it stays byte-identical. No index yet (nothing ever staged) is git's empty index.
					const copy = yield* fs.makeTempDirectoryScoped({ prefix: "effected-git-index-" }).pipe(
						Effect.map((directory) => path.join(directory, "index")),
						Effect.tap((copy) => copyIndex(fs, index, copy)),
						Effect.mapError((error) =>
							// Named by the read that located the index: the copy is this member's own step, not git's diff.
							unparseableOutput(
								located,
								cwd,
								`could not copy the index ${index}: ${error.message}`,
								"could not copy the index",
							),
						),
					);
					const env = { GIT_INDEX_FILE: copy };
					// Unmerged stages first: a conflicted file's markers would otherwise travel as ordinary hunks.
					const unmerged = yield* runWith(GitCommand.unmergedFiles(), cwd, "refFree", env);
					switch (unmerged._tag) {
						case "success": {
							const paths = parseUnmergedPaths(unmerged.output);
							if (paths.length > 0) return yield* Effect.fail(new UnmergedPathsError({ cwd, paths }));
							break;
						}
						case "notARepository":
							return yield* Effect.fail(new NotARepositoryError({ cwd }));
						case "failure":
							return yield* Effect.fail(unmerged.error);
						default:
							return yield* Effect.die(`Git.workTreePatch: unexpected classification "${unmerged._tag}"`);
					}
					const added = yield* runWith(GitCommand.intentToAdd(exclude), cwd, "refFree", env);
					switch (added._tag) {
						case "success":
							break;
						case "notARepository":
							return yield* Effect.fail(new NotARepositoryError({ cwd }));
						case "failure":
							return yield* Effect.fail(added.error);
						default:
							return yield* Effect.die(`Git.workTreePatch: unexpected classification "${added._tag}"`);
					}
					const classified = yield* runWith(patch, cwd, "generic", env, true);
					switch (classified._tag) {
						case "success":
							return classified.bytes ?? new Uint8Array(0);
						case "notARepository":
							return yield* Effect.fail(new NotARepositoryError({ cwd }));
						case "unknownRef":
							return yield* Effect.fail(new UnknownRefError({ ref, cwd }));
						case "failure":
							return yield* Effect.fail(classified.error);
						default:
							return yield* Effect.die(`Git.workTreePatch: unexpected classification "${classified._tag}"`);
					}
				}),
			);
		}, veiled),
	);

	const wouldOverwrite = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.wouldOverwrite")(function* (
			cwd: string,
			ref: string,
			options?: { readonly untrackedParents?: boolean; readonly submodules?: boolean },
		) {
			const untrackedParents = options?.untrackedParents ?? true;
			const submodules = options?.submodules ?? true;
			yield* Effect.annotateCurrentSpan({ [Attr.ref]: ref });
			yield* rejectOptionLikeRefs(cwd, [ref]);
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const top = yield* repoRoot(cwd);
			const target = yield* lsTree(top, ref);
			const before = (yield* refExists(top, "HEAD")) ? yield* lsTree(top, "HEAD") : [];
			// Without the submodules: a gitlink's own state is read apart, so it can be named for what it is.
			const unstaged = yield* unstagedChanges(top, { renames: false, ignoreSubmodules: "all" });
			// With them: a submodule git shows as changed, because its checked-out commit moved or its work tree holds
			// changes. The move does not write there, but it moves the gitlink the changes were made against.
			const withSubmodules = submodules
				? yield* unstagedChanges(top, { renames: false, ignoreSubmodules: "none" })
				: [];
			const staged = yield* stagedChanges(top, { renames: false });
			const untracked = yield* untrackedFiles(top);
			const ignored = yield* ignoredFiles(top, { directory: true });
			// Read as git reads a boolean: a bare key is true, and `yes`, `on` or `1` are spellings of it.
			const precompose = yield* runParsed(
				"Git.wouldOverwrite",
				GitCommand.configGetBool("core.precomposeunicode"),
				top,
				"core.precomposeunicode",
				"quiet",
				gitBoolean,
				() => false,
			);

			const found = new Map<string, OverwriteEntry>();
			const report = (entry: OverwriteEntry) => {
				if (!found.has(entry.path)) found.set(entry.path, entry);
			};
			for (const rel of [...staged, ...unstaged]) report(OverwriteEntry.make({ path: rel, reason: "modified" }));
			const plain = new Set(unstaged);
			for (const rel of withSubmodules) {
				if (!plain.has(rel)) report(OverwriteEntry.make({ path: rel, reason: "submodule-modified" }));
			}

			const head = new Map(before.map((entry) => [entry.path, entry]));
			const targeted = new Set(target.map((entry) => entry.path));
			const headDirs = new Set(before.flatMap((entry) => parentsOf(entry.path)));
			// `ignoredFiles` with `directory` lists a wholly ignored directory once, as `<dir>/`.
			const isIgnored = (rel: string) =>
				ignored.some((entry) => (entry.endsWith("/") ? `${rel}/`.startsWith(entry) : entry === rel));
			const holdsUntracked = (dir: string) => [...untracked, ...ignored].some((rel) => rel.startsWith(`${dir}/`));

			const listings = new Map<string, ReadonlyArray<string> | undefined>();
			const listing = (dir: string) =>
				listings.has(dir)
					? Effect.succeed(listings.get(dir))
					: fs.readDirectory(path.join(top, dir)).pipe(
							Effect.map((names): ReadonlyArray<string> | undefined => names),
							Effect.orElseSucceed(() => undefined),
							Effect.tap((names) => Effect.sync(() => listings.set(dir, names))),
						);
			// What is at `rel`: `lstat` (never following a link) says whether the volume finds anything under that name,
			// folding as the volume folds; the parent's listing says whether it holds exactly that spelling.
			const looked = new Map<string, Lookup>();
			const look = Effect.fnUntraced(function* (rel: string) {
				const cached = looked.get(rel);
				if (cached !== undefined) return cached;
				const info = yield* fs.lstat(path.join(top, rel)).pipe(Effect.result);
				let result: Lookup;
				if (Result.isFailure(info)) {
					result = info.failure.reason._tag === "NotFound" ? { _tag: "absent" } : { _tag: "unreadable" };
				} else {
					const slash = rel.lastIndexOf("/");
					const parent = slash === -1 ? "" : rel.slice(0, slash);
					const base = rel.slice(slash + 1);
					const names = yield* listing(parent);
					const kind = foundKind(info.success.type);
					if (names === undefined) result = { _tag: "unreadable" };
					else if (names.some((name) => name === base || (precompose && name.normalize("NFC") === base))) {
						result = { _tag: "found", kind };
					} else {
						const other = names.find((name) => foldKey(name) === foldKey(base));
						result = {
							_tag: "folded",
							kind,
							...(other === undefined ? {} : { onDisk: parent === "" ? other : `${parent}/${other}` }),
						};
					}
				}
				looked.set(rel, result);
				return result;
			});
			// Reports what stopped a lookup at `rel`: an unreadable entry or a folded spelling (absence is no loss).
			const reportBlocked = (rel: string, lookup: Exclude<Lookup, { readonly _tag: "found" }>) => {
				if (lookup._tag === "unreadable") report(OverwriteEntry.make({ path: rel, reason: "unreadable" }));
				if (lookup._tag === "folded") {
					report(
						OverwriteEntry.make({
							path: rel,
							reason: "fold-collision",
							found: lookup.kind,
							...(lookup.onDisk === undefined ? {} : { onDisk: lookup.onDisk }),
						}),
					);
				}
			};

			// Each path `HEAD` tracks that the target does not: the move removes it. A local edit to one is already a
			// tracked change; what is left is what the removal goes through. A parent that is no longer a directory (a
			// link, a file) is named, and nothing behind it is looked at; so is a path the volume finds only under another
			// spelling, or cannot read.
			for (const entry of before) {
				if (targeted.has(entry.path)) continue;
				let stopped = false;
				for (const dir of parentsOf(entry.path)) {
					const lookup = yield* look(dir);
					if (lookup._tag === "found" && lookup.kind === "directory") continue;
					stopped = true;
					if (lookup._tag === "found") {
						report(OverwriteEntry.make({ path: dir, reason: "kind-change", found: lookup.kind }));
					} else {
						reportBlocked(dir, lookup);
					}
					break;
				}
				if (stopped || found.has(entry.path)) continue;
				// Another kind of entry at the path itself is a change git already listed above.
				const lookup = yield* look(entry.path);
				if (lookup._tag !== "found") reportBlocked(entry.path, lookup);
			}

			for (const entry of target) {
				const tracked = head.get(entry.path);
				if (tracked !== undefined && tracked.mode === entry.mode && tracked.oid === entry.oid) continue;
				if (found.has(entry.path)) continue;
				// Each parent the move needs as a directory: a real directory passes; anything else on disk is lost unless
				// it is the file or link `HEAD` tracks there, which the move replaces with the directory.
				let stopped = false;
				let named = false;
				for (const dir of parentsOf(entry.path)) {
					const lookup = yield* look(dir);
					if (lookup._tag === "found" && lookup.kind === "directory") {
						// A real directory `HEAD` does not track under this name is the user's own: the move writes into it.
						// Only the outermost one is named; the walk goes on, so what is in the way deeper is still found.
						if (untrackedParents && !named && !headDirs.has(dir)) {
							named = true;
							report(
								OverwriteEntry.make({
									path: dir,
									reason: isIgnored(dir) ? "ignored-parent" : "untracked-parent",
									found: "directory",
								}),
							);
						}
						continue;
					}
					stopped = true;
					if (lookup._tag !== "found") {
						reportBlocked(dir, lookup);
						break;
					}
					const atDir = head.get(dir);
					if (atDir === undefined || kindOfMode(atDir.mode) !== lookup.kind) {
						report(OverwriteEntry.make({ path: dir, reason: "kind-change", found: lookup.kind }));
					}
					break;
				}
				if (stopped) continue;
				const lookup = yield* look(entry.path);
				if (lookup._tag !== "found") {
					reportBlocked(entry.path, lookup);
					continue;
				}
				if (tracked !== undefined && kindOfMode(tracked.mode) === lookup.kind) continue;
				if (lookup.kind === "directory") {
					// A new submodule is checked out into the directory, leaving what is there; a file or link replaces it,
					// which loses whatever in it `HEAD` does not track.
					if (entry.type === "commit" && tracked === undefined) continue;
					if (tracked !== undefined || !headDirs.has(entry.path) || holdsUntracked(entry.path)) {
						report(OverwriteEntry.make({ path: entry.path, reason: "kind-change", found: "directory" }));
					}
					continue;
				}
				report(
					OverwriteEntry.make({
						path: entry.path,
						reason:
							tracked !== undefined || entry.type === "commit"
								? "kind-change"
								: isIgnored(entry.path)
									? "ignored"
									: "untracked",
						found: lookup.kind,
					}),
				);
			}
			return [...found.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
		}, veiled),
	);

	/** Annotates the span with an apply's options and answers them in `GitCommand.apply`'s argument order. */
	const applyFlags = (options: ApplyOptions | undefined) => {
		const flags = [
			options?.threeWay ?? false,
			options?.index ?? false,
			options?.check ?? false,
			options?.reverse ?? false,
		] as const;
		return Effect.as(
			Effect.annotateCurrentSpan({
				[Attr.threeWay]: flags[0],
				[Attr.updateIndex]: flags[1],
				[Attr.check]: flags[2],
				[Attr.reverse]: flags[3],
				[Attr.builtinMergeDrivers]: options?.builtinMergeDrivers ?? false,
			}),
			flags,
		);
	};

	/**
	 * The pins `builtinMergeDrivers` puts on an apply's own spawn: every `merge.<name>.driver` the merged
	 * configuration defines, at any scope, replaced by git's own text merge, so a `.gitattributes` line can route a
	 * file to no configured program. `undefined` when the option is off or the apply merges nothing (no `threeWay`).
	 * A driver name cannot be removed by config (a defined name shadows git's built-in ones), so each is replaced.
	 */
	const mergeDriverPins = Effect.fnUntraced(function* (member: string, cwd: string, options: ApplyOptions | undefined) {
		if (options?.builtinMergeDrivers !== true || options.threeWay !== true) return undefined;
		const listed = yield* runFor(GitCommand.configListWithScope(), cwd, "refFree");
		switch (listed._tag) {
			case "success":
				return Object.fromEntries(
					parseScopedConfig(listed.output)
						.filter(
							(entry) =>
								entry.key.startsWith("merge.") &&
								entry.key.endsWith(".driver") &&
								subsectionOf(entry.key) !== undefined,
						)
						.map((entry) => [entry.key, MERGE_DRIVER_NEUTRAL] as const),
				);
			case "notARepository":
				return yield* Effect.fail(new NotARepositoryError({ cwd }));
			case "failure":
				return yield* Effect.fail(listed.error);
			default:
				return yield* Effect.die(`${member}: unexpected classification "${listed._tag}"`);
		}
	});

	const apply = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.apply")(function* (cwd: string, patch: Uint8Array | string, options?: ApplyOptions) {
			const flags = yield* applyFlags(options);
			// git refuses an empty patch (`No valid patches in input`); there is nothing to apply.
			if (patch.length === 0) return undefined;
			const pins = yield* mergeDriverPins("Git.apply", cwd, options);
			const classified = yield* runFor(GitCommand.apply(patch, ...flags), cwd, "apply", undefined, false, pins);
			switch (classified._tag) {
				case "success":
					return undefined;
				case "applyConflict":
					return yield* Effect.fail(
						new ApplyConflictError({ cwd, paths: classified.paths, keptOurs: classified.keptOurs }),
					);
				case "patchDoesNotApply":
					return yield* Effect.fail(new PatchDoesNotApplyError({ cwd, paths: classified.paths }));
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.apply: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const applyReport = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.applyReport")(function* (
			cwd: string,
			patch: Uint8Array | string,
			options?: ApplyOptions,
		) {
			const flags = yield* applyFlags(options);
			if (patch.length === 0) return ApplyReport.make({ outcome: "applied", paths: [] });
			// The files the patch covers, read from the patch itself: git's own report names only the files it merged.
			const listed = yield* runFor(GitCommand.applyNumstat(patch, flags[3]), cwd, "apply");
			switch (listed._tag) {
				case "success":
					break;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "failure":
					return yield* Effect.fail(listed.error);
				default:
					return yield* Effect.die(`Git.applyReport: unexpected classification "${listed._tag}"`);
			}
			const files = parseApplyNumstat(listed.output);
			const report = (
				outcome: ApplyReport["outcome"],
				resultOf: (path: string) => ApplyPathResult["result"],
				named: ReadonlyArray<string>,
			) => {
				const known = new Set(files.map((file) => file.path));
				return ApplyReport.make({
					outcome,
					paths: [
						...files,
						// A path git named that the listing spells another way (a deletion, a rename's old name).
						...named.filter((path) => !known.has(path)).map((path) => ({ path, binary: false })),
					].map((file) => ApplyPathResult.make({ path: file.path, result: resultOf(file.path), binary: file.binary })),
				});
			};
			const pins = yield* mergeDriverPins("Git.applyReport", cwd, options);
			const classified = yield* runFor(GitCommand.apply(patch, ...flags), cwd, "apply", undefined, false, pins);
			switch (classified._tag) {
				case "success":
					return report("applied", () => "clean", []);
				case "applyConflict": {
					const { paths, keptOurs } = classified;
					return report(
						"conflicted",
						(path) => (keptOurs.includes(path) ? "kept-ours" : paths.includes(path) ? "conflicted" : "clean"),
						[...paths, ...keptOurs],
					);
				}
				case "patchDoesNotApply": {
					const { paths } = classified;
					return report("refused", (path) => (paths.includes(path) ? "rejected" : "not-applied"), paths);
				}
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.applyReport: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const raw = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.raw")(function* (
			cwd: string,
			args: ReadonlyArray<string>,
			options?: { readonly stdin?: string | Uint8Array; readonly network?: boolean },
		) {
			const [subcommand] = args;
			const network = options?.network ?? false;
			// Only the subcommand word is annotated: every later argument is the caller's and may be a URL or a path.
			yield* Effect.annotateCurrentSpan({
				[Attr.subcommand]: isSubcommandName(subcommand) ? subcommand : "(refused)",
				[Attr.network]: network,
			});
			const refuse = (display: string) =>
				Effect.fail(
					// No argument is echoed: one that is refused here is one nothing has classified as safe to store.
					new GitCommandError({ kind: "refused", args: [], cwd, stderr: "", detail: display, displayDetail: display }),
				);
			// An option before the subcommand is git's own (`-c`, `-C`, `--git-dir`, `--exec-path`, `--config-env`): it
			// would be read after the pins and could undo any of them.
			if (!isSubcommandName(subcommand)) {
				return yield* refuse("refused a raw invocation whose first argument is not a subcommand name");
			}
			if (args.some((arg) => arg.includes("\0"))) {
				return yield* refuse("refused a raw invocation with an argument holding a NUL");
			}
			const invocation = GitCommand.raw(args, options?.stdin);
			// Any argument may be a remote address, so the `ext::` and `fd::` defaults always apply.
			const classified = yield* network
				? runForNetwork(invocation, cwd, "raw", false, true)
				: runFor(invocation, cwd, "raw", undefined, true);
			switch (classified._tag) {
				case "raw":
					yield* Effect.annotateCurrentSpan({ [Attr.exitCode]: classified.exitCode });
					return GitRawResult.make({
						stdout: classified.stdout,
						stderr: classified.stderr,
						exitCode: classified.exitCode,
					});
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.raw: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const objectInfo = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.objectInfo")(function* (cwd: string, object: string) {
			yield* Effect.annotateCurrentSpan({ [Attr.ref]: object });
			const invocation = GitCommand.objectInfo(object);
			// The name is one line of the batch's input: an empty one, or one holding a line break, would ask something else.
			if (object === "" || object.includes("\n") || object.includes("\r") || object.includes("\0")) {
				return yield* Effect.fail(
					new GitCommandError({
						kind: "refused",
						args: invocation.redactedArgs,
						cwd,
						stderr: "",
						detail: `refused an object name that is empty or holds a line break or NUL: ${JSON.stringify(object)}`,
						displayDetail: "refused an object name that is empty or holds a line break or NUL",
					}),
				);
			}
			const classified = yield* runFor(invocation, cwd, "refFree");
			switch (classified._tag) {
				case "success": {
					const line = classified.output.endsWith("\n") ? classified.output.slice(0, -1) : classified.output;
					const info = parseObjectHeader(line);
					if (info !== undefined) return Option.some(info);
					if (line === `${object} missing`) return Option.none<GitObjectInfo>();
					return yield* Effect.fail(
						unparseableOutput(
							invocation,
							cwd,
							line === `${object} ambiguous`
								? `the object name is ambiguous: ${JSON.stringify(object)}`
								: `unparseable cat-file answer: ${JSON.stringify(line.slice(0, 200))}`,
							line === `${object} ambiguous` ? "the object name is ambiguous" : "unparseable cat-file answer",
						),
					);
				}
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.objectInfo: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const readObject = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.readObject")(function* (cwd: string, oid: string) {
			yield* Effect.annotateCurrentSpan({ [Attr.ref]: oid });
			const invocation = GitCommand.readObject(oid);
			// Only a full id can be checked: a ref or an abbreviation names whatever it resolves to.
			if (!isObjectId(oid)) {
				return yield* Effect.fail(
					new GitCommandError({
						kind: "refused",
						args: invocation.redactedArgs,
						cwd,
						stderr: "",
						detail: `refused an object id that is not a full lowercase hex id: ${JSON.stringify(oid)}`,
						displayDetail: "refused an object id that is not a full lowercase hex id",
					}),
				);
			}
			const read = yield* runWith(invocation, cwd, "refFree", {}, true);
			switch (read._tag) {
				case "success":
					break;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "failure":
					return yield* Effect.fail(read.error);
				default:
					return yield* Effect.die(`Git.readObject: unexpected classification "${read._tag}"`);
			}
			const answer = read.bytes ?? new Uint8Array(0);
			const feed = answer.indexOf(0x0a);
			const header = new TextDecoder().decode(feed === -1 ? answer : answer.subarray(0, feed));
			if (header === `${oid} missing`) return Option.none<GitObject>();
			const info = parseObjectHeader(header);
			if (info === undefined || info.oid !== oid || answer.length < feed + 1 + info.size) {
				return yield* Effect.fail(
					unparseableOutput(
						invocation,
						cwd,
						`unparseable cat-file answer: ${JSON.stringify(header.slice(0, 200))}`,
						"unparseable cat-file answer",
					),
				);
			}
			const bytes = answer.slice(feed + 1, feed + 1 + info.size);
			// git names an object by the hash of its type, size and content. Hashing what was read as that type, in the
			// repository's own object format, is the same computation; nothing is written.
			const hashed = yield* runFor(GitCommand.hashObject(bytes, info.type), cwd, "refFree");
			switch (hashed._tag) {
				case "success": {
					const actual = hashed.output.trim();
					if (actual !== oid) {
						return yield* Effect.fail(new ObjectHashMismatchError({ cwd, oid, actual, type: info.type }));
					}
					return Option.some(GitObject.make({ oid, type: info.type, bytes }));
				}
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "failure":
					return yield* Effect.fail(hashed.error);
				default:
					return yield* Effect.die(`Git.readObject: unexpected classification "${hashed._tag}"`);
			}
		}, veiled),
	);

	/** Runs a `hash-object` invocation and answers the id it printed. */
	const runHash = (method: string, invocation: GitInvocation, cwd: string) =>
		Effect.gen(function* () {
			const classified = yield* runFor(invocation, cwd, "refFree");
			switch (classified._tag) {
				case "success": {
					const oid = classified.output.trim();
					return isObjectId(oid)
						? oid
						: yield* Effect.fail(
								unparseableOutput(
									invocation,
									cwd,
									`unparseable hash-object answer: ${JSON.stringify(oid.slice(0, 200))}`,
									"unparseable hash-object answer",
								),
							);
				}
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`${method}: unexpected classification "${classified._tag}"`);
			}
		});

	const hashObject = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.hashObject")(function* (
			cwd: string,
			content: Uint8Array | string,
			options?: {
				readonly type?: "blob" | "commit" | "tree" | "tag";
				readonly write?: boolean;
				readonly path?: string;
			},
		) {
			const type = options?.type ?? "blob";
			const write = options?.write ?? false;
			yield* Effect.annotateCurrentSpan({ [Attr.objectType]: type, [Attr.write]: write });
			return yield* runHash("Git.hashObject", GitCommand.hashObject(content, type, write, options?.path), cwd);
		}, veiled),
	);

	const hashFile = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.hashFile")(function* (
			cwd: string,
			path: string,
			options?: { readonly write?: boolean },
		) {
			const write = options?.write ?? false;
			yield* Effect.annotateCurrentSpan({ [Attr.write]: write });
			if (isRelativePath(path)) yield* Effect.annotateCurrentSpan({ [Attr.path]: path });
			const invocation = GitCommand.hashFile(path, write);
			const fs = yield* FileSystem.FileSystem;
			const paths = yield* Path.Path;
			const file = paths.resolve(cwd, path);
			// Never through a link: the index records a link as a blob of its target text, not as the file it points at.
			type Found =
				{ readonly _tag: "absent" } | { readonly _tag: "other" } | { readonly _tag: "link"; readonly target: string };
			const found = yield* fs.lstat(file).pipe(
				Effect.flatMap(
					(info): Effect.Effect<Found, PlatformError.PlatformError> =>
						info.type === "SymbolicLink"
							? Effect.map(fs.readLink(file), (target) => ({ _tag: "link", target }))
							: Effect.succeed({ _tag: "other" }),
				),
				Effect.catch(
					(error): Effect.Effect<Found, GitCommandError> =>
						error.reason._tag === "NotFound"
							? Effect.succeed({ _tag: "absent" })
							: Effect.fail(
									unparseableOutput(
										invocation,
										cwd,
										`could not read ${file}: ${error.message}`,
										"could not read a file of the repository",
									),
								),
				),
			);
			if (found._tag === "absent") return Option.none<string>();
			return Option.some(
				yield* runHash(
					"Git.hashFile",
					found._tag === "link" ? GitCommand.hashObject(found.target, "blob", write) : invocation,
					cwd,
				),
			);
		}, veiled),
	);

	const checkoutExpecting = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.checkoutExpecting")(function* (
			cwd: string,
			ref: string,
			expected: ReadonlyArray<CheckoutExpectation>,
			options?: { readonly detach?: boolean; readonly branch?: string },
		) {
			const detach = options?.detach ?? false;
			const branch = options?.branch;
			yield* Effect.annotateCurrentSpan({
				[Attr.ref]: ref,
				[Attr.detach]: detach,
				[Attr.pathCount]: expected.length,
			});
			yield* rejectOptionLikeRefs(cwd, branch !== undefined ? [ref, branch] : [ref]);
			const refuse = (display: string, quoted?: string) =>
				Effect.fail(
					new GitCommandError({
						kind: "refused",
						args: quoted === undefined ? [] : [quoted],
						cwd,
						stderr: "",
						detail: quoted === undefined ? display : `${display}: ${JSON.stringify(quoted)}`,
						displayDetail: display,
					}),
				);
			if (detach && branch !== undefined) {
				return yield* refuse(
					"refused checkout with both branch and detach: git cannot create a branch and detach HEAD at once",
				);
			}
			// Everything a caller supplies is checked before any spawn: a path git would read another way, a path named
			// twice (two expectations for one file), and an id that is not a full one (an abbreviation names whatever it
			// resolves to, which is no expectation at all).
			const named = new Map<string, CheckoutExpectation>();
			for (const entry of expected) {
				if (isMalformedIncludeRoot(entry.path) || entry.path.endsWith("/")) {
					return yield* refuse(
						"refused an expected path that is not a plain file path relative to the work tree's root",
						entry.path,
					);
				}
				if (named.has(entry.path)) return yield* refuse("refused a path expected twice", entry.path);
				if (Option.isSome(entry.oid) && !isObjectId(entry.oid.value)) {
					return yield* refuse("refused an expected blob id that is not a full lowercase hex id", entry.oid.value);
				}
				if (entry.mode !== undefined && !EXPECT_MODES.has(entry.mode)) {
					return yield* refuse("refused an expected mode that is not 100644, 100755 or 120000", entry.mode);
				}
				named.set(entry.path, entry);
			}
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const top = yield* repoRoot(cwd);
			// The commit is resolved once and the switch names it by id. Only the last step can need the name again, and it
			// checks that the name still means this commit.
			const resolved = yield* objectInfo(top, `${ref}^{commit}`);
			if (Option.isNone(resolved)) return yield* Effect.fail(new UnknownRefError({ ref, cwd }));
			const commit = resolved.value.oid;
			const target = new Set((yield* lsTree(top, commit)).map((entry) => entry.path));
			const { invocation: located, file: index } = yield* gitPathFile(top, "index");
			const unusable = (detail: string, display: string) => unparseableOutput(located, cwd, detail, display);
			/** One spawn's outcome as the member's own failure; `treeRefusal` is read by the switch alone. */
			const settled = (
				classified: Classified,
				missingRef = "HEAD",
			): Effect.Effect<string, GitCommandError | NotARepositoryError | UnknownRefError> => {
				switch (classified._tag) {
					case "success":
						return Effect.succeed(classified.output);
					case "notARepository":
						return Effect.fail(new NotARepositoryError({ cwd }));
					case "unknownRef":
						return Effect.fail(new UnknownRefError({ ref: missingRef, cwd }));
					case "failure":
						return Effect.fail(classified.error);
					default:
						return Effect.die(`Git.checkoutExpecting: unexpected classification "${classified._tag}"`);
				}
			};
			/** What the work tree holds at a named path, never through a link. */
			const kindOf = (rel: string) =>
				fs.lstat(path.join(top, rel)).pipe(
					Effect.map((info) =>
						info.type === "SymbolicLink"
							? ("120000" as const)
							: info.type === "File"
								? (info.mode & 0o111) !== 0
									? ("100755" as const)
									: ("100644" as const)
								: ("other" as const),
					),
					// Nothing there, or a file where a parent directory should be: either way the path holds nothing.
					Effect.orElseSucceed(() => "absent" as const),
				);
			yield* Effect.scoped(
				Effect.gen(function* () {
					// git's own lock on the index, taken the way git takes it (an exclusive create of `index.lock`): no other
					// git process can write the index while it is held, and it doubles as the private index every step below
					// reads and writes. The real index is replaced only by the switch, by rename, when git refuses nothing.
					const lock = `${index}.lock`;
					yield* Effect.acquireRelease(fs.writeFile(lock, new Uint8Array(0), { flag: "wx" }), () =>
						Effect.ignore(fs.remove(lock)),
					).pipe(
						Effect.mapError((error) =>
							error.reason._tag === "AlreadyExists"
								? unusable(
										`the index is locked (${lock} exists): another git process is running in this checkout, or one crashed and left it`,
										"the index is locked: another git process is running in this checkout, or one crashed and left its lock",
									)
								: unusable(`could not lock the index ${index}: ${error.message}`, "could not lock the index"),
						),
					);
					const copied = yield* copyIndex(fs, index, lock).pipe(
						Effect.mapError((error) =>
							unusable(`could not copy the index ${index}: ${error.message}`, "could not copy the index"),
						),
					);
					if (!copied) {
						return yield* Effect.fail(
							unusable(
								`the checkout has no index (${index}): check a commit out first`,
								"the checkout has no index: check a commit out first",
							),
						);
					}
					const env = { GIT_INDEX_FILE: lock };
					const staged = parseLsFiles(
						yield* Effect.flatMap(runWith(GitCommand.lsFiles(), top, "refFree", env), settled),
					);
					const unmerged = [...new Set(staged.filter((entry) => entry.stage !== 0).map((entry) => entry.path))];
					if (unmerged.length > 0) return yield* Effect.fail(new UnmergedPathsError({ cwd, paths: unmerged }));
					const indexed = new Set(staged.map((entry) => entry.path));
					// Each expectation becomes an index entry git compares the file with, a removal (nothing expected), or,
					// for a path neither the index nor the target holds, nothing at all: the switch leaves such a file in
					// place, as any checkout does an untracked one, so it is only compared.
					const entries: Array<{ readonly path: string; readonly mode: string; readonly oid: string }> = [];
					const inPlace: Array<{ readonly path: string; readonly oid: string; readonly mode: string | undefined }> = [];
					const absent: Array<string> = [];
					for (const [rel, entry] of named) {
						if (Option.isNone(entry.oid)) {
							entries.push({ path: rel, mode: "0", oid: "0".repeat(commit.length) });
							absent.push(rel);
							continue;
						}
						const kind = yield* kindOf(rel);
						const mode = entry.mode ?? (kind === "absent" || kind === "other" ? "100644" : kind);
						if (!indexed.has(rel) && !target.has(rel)) {
							inPlace.push({ path: rel, oid: entry.oid.value, mode: entry.mode });
							continue;
						}
						entries.push({ path: rel, mode, oid: entry.oid.value });
						// git compares a link with the stored blob of its target (read-cache.c `ce_compare_link`), never by
						// hashing, so that blob has to exist. Writing the blob of what the link holds now decides nothing: an
						// id that differs from the expected one is still a difference.
						if (kind === "120000" && mode === "120000") {
							yield* hashFile(top, rel, { write: true });
						}
					}
					// `expected`: the tree the caller describes, `HEAD` with each named path as expected. The switch merges
					// from it, so git treats a named path as its own to replace and every other path as a plain checkout would.
					const side = yield* fs.makeTempDirectoryScoped({ prefix: "effected-git-index-" }).pipe(
						Effect.map((directory) => path.join(directory, "index")),
						Effect.mapError((error) =>
							unusable(`could not make a temporary index: ${error.message}`, "could not make a temporary index"),
						),
					);
					const sideEnv = { GIT_INDEX_FILE: side };
					yield* Effect.flatMap(runWith(GitCommand.readTree("HEAD"), top, "generic", sideEnv), settled);
					if (entries.length > 0) {
						const info = GitCommand.indexInfo(entries);
						yield* Effect.flatMap(runWith(info, top, "refFree", sideEnv), settled);
						yield* Effect.flatMap(runWith(info, top, "refFree", env), settled);
					}
					const written = GitCommand.writeTree();
					const from = (yield* Effect.flatMap(runWith(written, top, "refFree", sideEnv), settled)).trim();
					if (!isObjectId(from)) {
						return yield* Effect.fail(
							unparseableOutput(
								written,
								cwd,
								`unparseable write-tree answer: ${JSON.stringify(from.slice(0, 200))}`,
								"unparseable write-tree answer",
							),
						);
					}
					// The comparison: git hashes each named file and records its stat data on the entry only when the content,
					// the executable bit and the kind are the expected ones. An entry left without them is a difference.
					const differing = Effect.gen(function* () {
						yield* Effect.flatMap(runWith(GitCommand.refreshIndex(), top, "refFree", env, false, EXPECT_PINS), settled);
						const modified = parseModifiedFiles(
							yield* Effect.flatMap(
								runWith(GitCommand.modifiedFiles(), top, "refFree", env, false, EXPECT_PINS),
								settled,
							),
						);
						const found = new Map<string, "changed" | "missing" | "present">();
						for (const entry of entries) {
							const reading = entry.mode === "0" ? undefined : modified.get(entry.path);
							if (reading !== undefined) found.set(entry.path, reading);
						}
						for (const rel of absent) {
							if ((yield* kindOf(rel)) !== "absent") found.set(rel, "present");
						}
						for (const entry of inPlace) {
							const kind = yield* kindOf(entry.path);
							// A directory or a device has no blob id: it is a difference without asking git.
							const oid = kind === "other" ? Option.some("") : yield* hashFile(top, entry.path);
							if (Option.isNone(oid)) found.set(entry.path, "missing");
							else if (oid.value !== entry.oid || (entry.mode !== undefined && entry.mode !== kind)) {
								found.set(entry.path, "changed");
							}
						}
						return found;
					});
					const mismatch = (
						found: ReadonlyMap<string, "changed" | "missing" | "present">,
						caughtBy: CheckoutExpectationError["caughtBy"],
					) =>
						new CheckoutExpectationError({
							cwd,
							ref,
							caughtBy,
							paths: [...named.values()].flatMap((entry) => {
								const reading = found.get(entry.path);
								return reading === undefined
									? []
									: [
											{
												path: entry.path,
												found: reading,
												...(Option.isSome(entry.oid) ? { expected: entry.oid.value } : {}),
											},
										];
							}),
						});
					const before = yield* differing;
					if (before.size > 0) return yield* Effect.fail(mismatch(before, "compare"));
					// The switch: one git process checks every path it is about to replace against the stat data just
					// recorded, then writes. A named file touched since the comparison no longer matches and git refuses the
					// whole move; the real index is renamed into place only when it refuses nothing.
					const switched = yield* runWith(
						GitCommand.readTreeSwitch(from, commit, index),
						top,
						"readTree",
						env,
						false,
						EXPECT_PINS,
					);
					if (switched._tag !== "treeRefusal") return yield* settled(switched, ref);
					const refused = named.get(switched.path);
					const isNamed =
						refused !== undefined &&
						(switched.reason === "changed"
							? entries.some((entry) => entry.path === switched.path)
							: switched.reason === "untracked" && Option.isNone(refused.oid));
					if (!isNamed) {
						return yield* Effect.fail(
							new CheckoutWouldOverwriteError({ cwd, ref, path: switched.path, reason: switched.reason }),
						);
					}
					// git named the first path only; a second comparison finds the others it can. It decides nothing.
					const after = new Map(yield* Effect.orElseSucceed(differing, () => new Map<string, never>()));
					if (!after.has(switched.path)) {
						after.set(switched.path, switched.reason === "untracked" ? "present" : "changed");
					}
					return yield* Effect.fail(mismatch(after, "switch"));
				}),
			);
			// The work tree and the index now hold the target; an ordinary checkout, which finds nothing left to write,
			// moves `HEAD` and the branch and records the move in the reflog as any checkout does. Detached or onto
			// `branch` it is given the commit that was verified. Onto `ref` itself it has to be given the name, so the
			// name is resolved again first: a ref that moved during the call is refused here rather than followed.
			const byName = !detach && branch === undefined;
			if (byName) {
				const again = yield* objectInfo(top, `${ref}^{commit}`);
				if (Option.isNone(again) || again.value.oid !== commit) {
					const detail = `the work tree and the index were switched to ${commit}, but HEAD was not moved: ${ref} no longer names that commit`;
					return yield* Effect.fail(
						new GitCommandError({
							kind: "refused",
							args: GitCommand.checkout(ref, false, {}).redactedArgs,
							cwd,
							stderr: "",
							detail,
							displayDetail:
								"the work tree and the index were switched, but HEAD was not moved: the ref moved during the call",
						}),
					);
				}
			}
			const moved = yield* runFor(
				GitCommand.checkout(byName ? ref : commit, detach, branch !== undefined ? { branch } : {}),
				top,
				"generic",
			);
			if (moved._tag === "failure") {
				const { error } = moved;
				return yield* Effect.fail(
					new GitCommandError({
						kind: error.kind,
						args: error.args,
						cwd,
						stderr: error.stderr,
						...(error.exitCode !== undefined ? { exitCode: error.exitCode } : {}),
						detail: `the work tree and the index were switched, but HEAD was not moved: ${error.detail ?? error.stderr.trim()}`,
						displayDetail: `the work tree and the index were switched, but HEAD was not moved: ${error.display}`,
					}),
				);
			}
			yield* settled(moved, ref);
		}, veiled),
	);

	const conflictMarkers = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.conflictMarkers")(function* (
			cwd: string,
			options?: { readonly paths?: ReadonlyArray<string>; readonly untracked?: boolean },
		) {
			const paths = options?.paths;
			const untracked = options?.untracked ?? false;
			yield* Effect.annotateCurrentSpan({
				[Attr.pathCount]: paths === undefined ? "(work tree)" : paths.length,
				[Attr.untracked]: untracked,
			});
			const invocation = GitCommand.conflictMarkers(paths, untracked);
			const badPath = paths?.find(isMalformedIncludeRoot);
			if (badPath !== undefined) {
				return yield* Effect.fail(
					new GitCommandError({
						kind: "refused",
						args: [badPath],
						cwd,
						stderr: "",
						detail: `refused a path that is not a plain path relative to the work tree's root: ${JSON.stringify(badPath)}`,
						displayDetail: "refused a path that is not a plain path relative to the work tree's root",
					}),
				);
			}
			// No path names nothing to scan; git would read a pathspec with no positive element as the whole tree.
			if (paths !== undefined && paths.length === 0) return [];
			const found = yield* runParsed(
				"Git.conflictMarkers",
				invocation,
				cwd,
				"working tree",
				"quiet",
				parseConflictMarkers,
				(): ReadonlyMap<string, ReadonlyArray<ConflictMarker>> => new Map(),
			);
			if (found.size === 0) return [];
			const unmerged = new Set(
				yield* runParsed(
					"Git.conflictMarkers",
					GitCommand.unmergedFiles(),
					cwd,
					"index",
					"refFree",
					parseUnmergedPaths,
				),
			);
			return [...found].map(([path, markers]) =>
				ConflictMarkerEntry.make({ path, unmerged: unmerged.has(path), markers }),
			);
		}, veiled),
	);

	const workTreePatchEntries = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.workTreePatchEntries")(function* (
			cwd: string,
			ref: string,
			options?: { readonly include?: ReadonlyArray<string>; readonly exclude?: ReadonlyArray<string> },
		) {
			yield* Effect.annotateCurrentSpan({ [Attr.ref]: ref });
			const patch = yield* workTreePatch(cwd, ref, options);
			const entries = GitPatch.entries(patch);
			// git writes no `index` line for a file whose content the patch leaves alone (a mode-only change, a rename
			// with no edit): the blob it produces is the one `ref` already holds at the path it came from.
			if (entries.every((entry) => entry.status === "deleted" || entry.postimage !== undefined)) {
				return { patch, entries } satisfies WorkTreePatch;
			}
			const tree = new Map((yield* lsTree(yield* repoRoot(cwd), ref)).map((entry) => [entry.path, entry.oid]));
			return {
				patch,
				entries: entries.map((entry) => {
					if (entry.status === "deleted" || entry.postimage !== undefined) return entry;
					const oid = tree.get(entry.oldPath ?? entry.path);
					return oid === undefined ? entry : GitPatchEntry.make({ ...entry, preimage: oid, postimage: oid });
				}),
			} satisfies WorkTreePatch;
		}, veiled),
	);

	const push = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.push")(function* (
			cwd: string,
			options?: {
				readonly remote?: string;
				readonly refspec?: string;
				readonly force?: boolean;
				readonly forceWithLease?: boolean;
				readonly expect?: { readonly ref: string; readonly sha?: string };
				readonly tags?: boolean;
				readonly setUpstream?: boolean;
			},
		) {
			const remote = options?.remote ?? "origin";
			const expect = options?.expect;
			// The remote is deliberately NOT annotated: it may be a URL.
			yield* Effect.annotateCurrentSpan({
				[Attr.refspec]: options?.refspec ?? "(current branch)",
				[Attr.forceWithLease]: expect !== undefined || (options?.forceWithLease ?? false),
			});
			yield* rejectOptionLikeRefs(cwd, [remote, ...(options?.refspec !== undefined ? [options.refspec] : [])]);
			// The lease is one `--force-with-lease=<ref>:<sha>` token, which git splits at the first colon: a ref holding
			// one would move the split, and an expected value that is no full id would be resolved as a local ref.
			if (expect !== undefined) {
				const refuse = (display: string, quoted: string) =>
					Effect.fail(
						new GitCommandError({
							kind: "refused",
							args: GitCommand.push(remote, options?.refspec).redactedArgs,
							cwd,
							stderr: "",
							detail: `${display}: ${JSON.stringify(quoted)}`,
							displayDetail: display,
						}),
					);
				if (expect.ref === "" || [...expect.ref].some((char) => char === ":" || char <= " " || char === DEL)) {
					return yield* refuse(
						"refused a lease ref that is empty or holds a colon, a space or a control character",
						expect.ref,
					);
				}
				if (expect.sha !== undefined && !isObjectId(expect.sha)) {
					return yield* refuse("refused a lease value that is not a full lowercase hex object id", expect.sha);
				}
			}
			// Under untrusted mode, a local destination the repository chose would run that repository's hooks under its
			// own config, which git does not let `-c` reach (a local transport's child gets no GIT_CONFIG_PARAMETERS).
			if (isUntrusted((yield* Effect.service(CurrentRunOptions)).untrusted)) {
				const refuse = (targets: ReadonlyArray<string>, why: string) =>
					Effect.fail(
						GitCommandError.make({
							kind: "refused",
							reason: "repository-local-remote",
							args: GitCommand.push(remote, options?.refspec).redactedArgs,
							cwd,
							stderr: "",
							detail: `untrusted mode refuses a push to ${why}: ${targets.map((target) => GitRemote.redactText(target)).join(", ")}`,
							// The destinations are addresses, a local path among them: the display says why and names none.
							displayDetail: `untrusted mode refuses a push to ${why}`,
						}),
					);
				// git resolves the argument first, as push does: a remote by that name (its config, a legacy `remotes/` or
				// `branches/` file, every rewrite), whatever the name looks like, `host:repo.git` included.
				const urls = yield* runFor(GitCommand.remotePushUrls(remote), cwd, "noSuchRemote");
				if (urls._tag === "failure") return yield* Effect.fail(urls.error);
				if (urls._tag === "notARepository") return yield* Effect.fail(new NotARepositoryError({ cwd }));
				if (urls._tag === "success") {
					const local = urls.output.split("\n").filter((url) => url !== "" && isLocalAddress(url));
					if (local.length > 0) return yield* refuse(local, "a local repository the checkout's own config names");
				} else if (urls._tag !== "absent") {
					return yield* Effect.die(`Git.push: unexpected classification "${urls._tag}"`);
				} else if (isRemoteNickname(remote)) {
					// No remote by a name git would read as one: git pushes to a path of that name in the work tree.
					return yield* refuse([remote], "a name that is no remote, which git reads as a path");
				} else {
					// An address the caller passed is the caller's, unless a rewrite the repository defines redirects it.
					const listed = yield* runFor(GitCommand.configListWithScope(), cwd, "refFree");
					if (listed._tag === "failure") return yield* Effect.fail(listed.error);
					if (listed._tag === "notARepository") return yield* Effect.fail(new NotARepositoryError({ cwd }));
					if (listed._tag !== "success")
						return yield* Effect.die(`Git.push: unexpected classification "${listed._tag}"`);
					const config = parseScopedConfig(listed.output);
					const rule =
						rewriteFor(remote, repositoryRewrites(config, "pushinsteadof")) ??
						rewriteFor(remote, repositoryRewrites(config, "insteadof"));
					const target = rule === undefined ? remote : `${rule.base}${remote.slice(rule.prefix.length)}`;
					if (rule !== undefined && isLocalAddress(target)) {
						return yield* refuse([target], "a local repository the checkout's own config rewrites the address to");
					}
					// A local address the caller passed is the caller's choice of repository, except the checkout itself
					// (`.`, or any spelling of its own path): its receive-pack would run the very hooks the mode distrusts.
					const localTarget = Option.flatMap(GitRemote.parse(target), GitRemote.localPath);
					if (Option.isSome(localTarget)) {
						// The repository's common directory is its identity across worktrees: a push to any worktree of the
						// checkout's own repository (through a gitfile or not) runs its receive hooks.
						const ownCommon = yield* physical(platform, yield* commonDir(cwd));
						const own = [yield* physical(platform, yield* gitDir(cwd)), ownCommon];
						// git resolves a relative path from where it set the repository up: the work tree's top, or the
						// git dir of a bare repository, never the caller's subdirectory.
						const base = yield* repoRoot(cwd).pipe(Effect.catchTag("GitCommandError", () => gitDir(cwd)));
						const dir = platform.paths.resolve(base, localTarget.value);
						const named = yield* Effect.all([
							physical(platform, dir),
							physical(platform, platform.paths.join(dir, ".git")),
						]);
						// git follows a `.git` gitfile into its gitdir (setup.c `enter_repo`); asking git for the target's
						// common directory resolves that, and a target that is no repository answers nothing.
						const targetCommon = yield* commonDir(dir).pipe(
							Effect.flatMap((common) => physical(platform, common)),
							Effect.orElseSucceed(() => undefined),
						);
						if (
							named.some((path) => path !== undefined && own.includes(path)) ||
							(targetCommon !== undefined && targetCommon === ownCommon)
						) {
							return yield* refuse([target], "the checkout itself");
						}
					}
				}
			}
			const classified = yield* runForNetwork(
				GitCommand.push(
					remote,
					options?.refspec,
					options?.force ?? false,
					options?.forceWithLease ?? false,
					options?.tags ?? false,
					options?.setUpstream ?? false,
					expect,
				),
				cwd,
				"push",
			);
			switch (classified._tag) {
				case "success":
					return undefined;
				case "nonFastForward":
					return yield* Effect.fail(
						new NonFastForwardError({
							cwd,
							...(options?.refspec !== undefined ? { refspec: options.refspec } : {}),
						}),
					);
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: options?.refspec ?? "HEAD", cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.push: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const pull = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.pull")(function* (
			cwd: string,
			options?: {
				readonly remote?: string;
				readonly ref?: string;
				readonly rebase?: boolean;
				readonly ffOnly?: boolean;
				readonly recurseSubmodules?: GitRecurseSubmodules;
			},
		) {
			const remote = options?.remote ?? "origin";
			// The remote is deliberately NOT annotated: it may be a URL.
			yield* Effect.annotateCurrentSpan({
				[Attr.ref]: options?.ref ?? "(upstream)",
				[Attr.rebase]: options?.rebase ?? false,
			});
			yield* rejectOptionLikeRefs(cwd, [remote, ...(options?.ref !== undefined ? [options.ref] : [])]);
			const rebase = options?.rebase ?? false;
			// git reads the current branch's `branch.<name>.rebase` before `pull.rebase`, so a merge pins that key too.
			const branch = rebase ? undefined : Option.getOrUndefined(yield* currentBranch(cwd));
			const classified = yield* runForNetwork(
				GitCommand.pull(remote, options?.ref, rebase, options?.ffOnly ?? false, options?.recurseSubmodules, branch),
				cwd,
				"merge",
			);
			switch (classified._tag) {
				case "success":
					return undefined;
				case "dirtyWorktree":
					return yield* Effect.fail(new DirtyWorktreeError({ cwd }));
				case "mergeConflict":
					return yield* Effect.fail(new MergeConflictError({ cwd }));
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "unknownRef":
					return yield* Effect.fail(new UnknownRefError({ ref: options?.ref ?? "(upstream)", cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.pull: unexpected classification "${classified._tag}"`);
			}
		}, veiled),
	);

	const configList = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.configList")(function* (
			cwd: string,
			options?: { readonly file?: string; readonly scope?: GitConfigScope },
		) {
			yield* Effect.annotateCurrentSpan({
				[Attr.configScope]: options?.scope ?? "(merged)",
			});
			yield* rejectOptionLikeRefs(cwd, options?.file !== undefined ? [options.file] : []);
			return yield* runParsed(
				"Git.configList",
				GitCommand.configList(options?.file, options?.scope),
				cwd,
				"config",
				options?.scope === "worktree" ? "worktreeConfig" : "generic",
				parseConfigList,
				// Reached only through the `"worktreeConfig"` kind: no `config.worktree` yet is the empty scope.
				() => [],
			);
		}, veiled),
	);

	const configListWithScope = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.configListWithScope")(function* (cwd: string) {
			const invocation = GitCommand.configListWithScope();
			const classified = yield* runFor(invocation, cwd, "refFree");
			switch (classified._tag) {
				case "success":
					break;
				case "notARepository":
					return yield* Effect.fail(new NotARepositoryError({ cwd }));
				case "failure":
					return yield* Effect.fail(classified.error);
				default:
					return yield* Effect.die(`Git.configListWithScope: unexpected classification "${classified._tag}"`);
			}
			const entries: Array<ScopedConfigEntry> = [];
			for (const { scope, key, value } of parseScopedConfig(classified.output)) {
				// A scope this package does not model is a git it was not written against: say so rather than guess.
				if (!isConfigEntryScope(scope)) {
					return yield* Effect.fail(
						unparseableOutput(
							invocation,
							cwd,
							`unknown config scope: ${JSON.stringify(scope)}`,
							"unknown config scope",
						),
					);
				}
				entries.push(new ScopedConfigEntry({ scope, key, value }, { disableChecks: true }));
			}
			return entries;
		}, veiled),
	);

	const configGetAll = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.configGetAll")(function* (
			cwd: string,
			key: string,
			options?: { readonly file?: string },
		) {
			yield* Effect.annotateCurrentSpan({
				[Attr.configKey]: maskUserinfoAnywhere(key),
			});
			yield* rejectOptionLikeRefs(cwd, [key, ...(options?.file !== undefined ? [options.file] : [])]);
			return yield* runParsed(
				"Git.configGetAll",
				GitCommand.configGetAll(key, options?.file),
				cwd,
				key,
				"quiet",
				parseNulTerminated,
				() => [],
			);
		}, veiled),
	);

	const configUnset = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.configUnset")(function* (
			cwd: string,
			key: string,
			options?: { readonly file?: string; readonly all?: boolean },
		) {
			yield* Effect.annotateCurrentSpan({
				[Attr.configKey]: maskUserinfoAnywhere(key),
			});
			yield* rejectOptionLikeRefs(cwd, [key, ...(options?.file !== undefined ? [options.file] : [])]);
			return yield* runVoid(
				"Git.configUnset",
				GitCommand.configUnset(key, options?.file, options?.all ?? false),
				cwd,
				key,
			);
		}, veiled),
	);

	const configRemoveSection = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.configRemoveSection")(function* (
			cwd: string,
			section: string,
			options?: { readonly file?: string },
		) {
			yield* Effect.annotateCurrentSpan({
				[Attr.configSection]: maskUserinfoAnywhere(section),
			});
			// git config has no documented -- separator, so section AND file are both
			// guarded — the configSet/configUnset posture.
			yield* rejectOptionLikeRefs(cwd, [section, ...(options?.file !== undefined ? [options.file] : [])]);
			return yield* runVoid(
				"Git.configRemoveSection",
				GitCommand.configRemoveSection(section, options?.file),
				cwd,
				section,
			);
		}, veiled),
	);

	const configRenameSection = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.configRenameSection")(function* (
			cwd: string,
			oldName: string,
			newName: string,
			options?: { readonly file?: string },
		) {
			yield* Effect.annotateCurrentSpan({
				[Attr.oldSection]: maskUserinfoAnywhere(oldName),
				[Attr.newSection]: maskUserinfoAnywhere(newName),
			});
			yield* rejectOptionLikeRefs(cwd, [oldName, newName, ...(options?.file !== undefined ? [options.file] : [])]);
			return yield* runVoid(
				"Git.configRenameSection",
				GitCommand.configRenameSection(oldName, newName, options?.file),
				cwd,
				oldName,
			);
		}, veiled),
	);

	const rm = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.rm")(function* (
			cwd: string,
			paths: ReadonlyArray<string>,
			options?: { readonly cached?: boolean; readonly recursive?: boolean; readonly force?: boolean },
		) {
			yield* Effect.annotateCurrentSpan({
				[Attr.pathCount]: paths.length,
				[Attr.cached]: options?.cached ?? false,
			});
			return yield* runVoid(
				"Git.rm",
				GitCommand.rm(paths, options?.cached ?? false, options?.recursive ?? false, options?.force ?? false),
				cwd,
				"working tree",
			);
		}, veiled),
	);

	const mv = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.mv")(function* (
			cwd: string,
			source: string,
			destination: string,
			options?: { readonly force?: boolean },
		) {
			if (isRelativePath(source)) yield* Effect.annotateCurrentSpan({ [Attr.sourcePath]: source });
			if (isRelativePath(destination)) yield* Effect.annotateCurrentSpan({ [Attr.destinationPath]: destination });
			return yield* runVoid("Git.mv", GitCommand.mv(source, destination, options?.force ?? false), cwd, "working tree");
		}, veiled),
	);

	const checkIgnore = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.checkIgnore")(function* (cwd: string, paths: ReadonlyArray<string>) {
			yield* Effect.annotateCurrentSpan({ [Attr.pathCount]: paths.length });
			return yield* runParsed(
				"Git.checkIgnore",
				GitCommand.checkIgnore(paths),
				cwd,
				"check-ignore",
				"quiet",
				parseNulSeparated,
				() => [],
			);
		}, veiled),
	);

	const worktreeAdd = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.worktreeAdd")(function* (
			cwd: string,
			path: string,
			options?: { readonly ref?: string; readonly detach?: boolean; readonly force?: boolean },
		) {
			yield* Effect.annotateCurrentSpan({
				[Attr.ref]: options?.ref ?? "(default)",
			});
			yield* rejectOptionLikeRefs(cwd, [path, ...(options?.ref !== undefined ? [options.ref] : [])]);
			return yield* runVoid(
				"Git.worktreeAdd",
				GitCommand.worktreeAdd(path, options?.ref, options?.detach ?? false, options?.force ?? false),
				cwd,
				options?.ref ?? path,
			);
		}, veiled),
	);

	const worktreeList = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.worktreeList")(function* (cwd: string) {
			return yield* runParsed(
				"Git.worktreeList",
				GitCommand.worktreeList(),
				cwd,
				"worktrees",
				"generic",
				parseWorktreeList,
			);
		}, veiled),
	);

	const worktreeRemove = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.worktreeRemove")(function* (
			cwd: string,
			path: string,
			options?: { readonly force?: boolean },
		) {
			yield* rejectOptionLikeRefs(cwd, [path]);
			return yield* runVoid("Git.worktreeRemove", GitCommand.worktreeRemove(path, options?.force ?? false), cwd, path);
		}, veiled),
	);

	const lsFiles = SpanVeil.unveiled(
		Effect.fn("effected.git.Git.lsFiles")(function* (
			cwd: string,
			options?: { readonly pathspec?: ReadonlyArray<string> },
		) {
			yield* Effect.annotateCurrentSpan({ [Attr.patternCount]: (options?.pathspec ?? []).length });
			return yield* runParsed(
				"Git.lsFiles",
				GitCommand.lsFiles(options?.pathspec ?? []),
				cwd,
				"index",
				"generic",
				parseLsFiles,
			);
		}, veiled),
	);

	// Each member `MUTATING_MEMBERS` names (its TSDoc opens `Mutating:`) is wrapped in `mutating` here.
	return wrapMutating({
		show,
		diffFile,
		lsTree,
		refExists,
		mergeBase,
		mergeBaseOption,
		isAncestor,
		changedFiles,
		workingChanges,
		revParse,
		checkout,
		checkoutExpecting: withPlatform(checkoutExpecting),
		fetch,
		fetchAny,
		fetchRefspecs,
		fetchUnshallow,
		isShallow,
		commitsThatAdd,
		reset,
		clean,
		restore,
		branchCreate,
		branchDelete,
		submoduleUpdate,
		submoduleAdd,
		submoduleStatus,
		submoduleInit,
		submoduleDeinit,
		submoduleSync,
		submoduleSetUrl,
		submoduleSetBranch,
		submoduleAbsorbgitdirs,
		submoduleForeach,
		sparseCheckoutSet,
		sparseCheckoutDisable,
		sparseCheckoutList,
		clone,
		aheadBehind,
		followState,
		workTreeState: withPlatform(workTreeState),
		operationInProgress: withPlatform(operationInProgress),
		submoduleState: withPlatform(submoduleState),
		submoduleUrlBase,
		mergeFastForward: withPlatform(mergeFastForward),
		infoExcludeList: withPlatform(infoExcludeList),
		infoExcludeAdd: withPlatform(infoExcludeAdd),
		lfsInstall,
		lfsFetch,
		remoteHead,
		configSet,
		configAdd,
		init,
		version,
		add,
		nameStatus,
		unstagedChanges,
		stagedChanges,
		untrackedFiles,
		ignoredFiles,
		defaultBranch,
		currentBranch,
		repoRoot,
		commonDir,
		gitDir,
		stamp: withPlatform(stamp),
		treeIdentity,
		upstream,
		upstreamOf,
		configGet,
		remoteUrl,
		commitInfo,
		log,
		status,
		lsRemote,
		remoteAdd,
		remoteRemove,
		remoteSetUrl,
		stashPush,
		stashPop,
		stashApply,
		stashDrop,
		stashList,
		branchList,
		tagCreate,
		tagDelete,
		tagList,
		forEachRef,
		revList,
		commit,
		workTreePatch: withPlatform(workTreePatch),
		workTreePatchEntries: withPlatform(workTreePatchEntries),
		wouldOverwrite: withPlatform(wouldOverwrite),
		apply,
		applyReport,
		raw,
		objectInfo,
		readObject,
		hashObject,
		hashFile: withPlatform(hashFile),
		conflictMarkers,
		push,
		pull,
		configList,
		configListWithScope,
		configGetAll,
		configUnset,
		configRemoveSection,
		configRenameSection,
		rm,
		mv,
		checkIgnore,
		worktreeAdd,
		worktreeList,
		worktreeRemove,
		lsFiles,
	} satisfies GitShape);
};

/**
 * The {@link Git} service shape.
 *
 * @remarks
 * Exported so a consumer can type a variable, field or test fake holding the
 * service without re-declaring the surface — `Layer.succeed(Git, fake)`
 * accepts any `GitShape`.
 *
 * @public
 */
export interface GitShape {
	/** `git show <ref>:<path>` — the contents of `path` at `ref`, or `Option.none` if absent there. */
	readonly show: (
		cwd: string,
		ref: string,
		path: string,
	) => Effect.Effect<Option.Option<string>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git diff <ref> -- <path>` — the patch text of one file, working tree
	 * against `ref`.
	 *
	 * @remarks
	 * Color, external diff, textconv, the `a/` `b/` prefixes, relative paths,
	 * context length and the diff algorithm are pinned by flag, so the diff
	 * keys in user git config cannot change the bytes. An unchanged file yields
	 * `""`; a path found neither at `ref` nor in the index fails with
	 * {@link FileNotFoundError}, unless `allowMissing` is set. Pass
	 * `ignoreRepositoryEnv: true` inside a git hook ({@link GitLocateOptions}).
	 */
	readonly diffFile: (
		cwd: string,
		ref: string,
		path: string,
		options?: GitDiffFileOptions,
	) => Effect.Effect<string, GitCommandError | NotARepositoryError | UnknownRefError | FileNotFoundError>;
	/**
	 * `git ls-tree -r -z <ref> [-- <pathspec>...]` — every path in the tree at
	 * `ref`, recursively, optionally scoped to `pathspec`.
	 */
	readonly lsTree: (
		cwd: string,
		ref: string,
		options?: { readonly pathspec?: ReadonlyArray<string> },
	) => Effect.Effect<ReadonlyArray<LsTreeEntry>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/** `git cat-file -e <ref>` — whether `ref` resolves to an existing object. */
	readonly refExists: (cwd: string, ref: string) => Effect.Effect<boolean, GitCommandError | NotARepositoryError>;
	/**
	 * `git merge-base <a> <b>` — the best common ancestor commit, trimmed.
	 * For when absence is EXCEPTIONAL: two refs with no common ancestor fail
	 * loudly as `GitCommandError` (git's silent exit 1 rides the generic
	 * failure arm). When "no common ancestor" is a legitimate answer at your
	 * call site — a reachability probe — use `mergeBaseOption` instead.
	 */
	readonly mergeBase: (
		cwd: string,
		a: string,
		b: string,
	) => Effect.Effect<string, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git merge-base <a> <b>` — the best common ancestor commit, trimmed, as
	 * a PROBE: two refs with no common ancestor (disjoint histories — a
	 * grafted CI clone, an orphan branch) answer `Option.none`, never an
	 * error, because git signals that case as a silent exit 1. An unknown ref
	 * is still a real failure (`UnknownRefError`), and a noisy exit 1 stays a
	 * loud `GitCommandError`. The sibling of `mergeBase`, which fails loudly
	 * when the ancestor is absent.
	 *
	 * The value is a plain sha string — no decode or brand step. A caller
	 * that only wants reachability ("do these histories connect?") reads the
	 * boolean directly: `Option.isSome(yield* git.mergeBaseOption(cwd, a, b))`.
	 */
	readonly mergeBaseOption: (
		cwd: string,
		a: string,
		b: string,
	) => Effect.Effect<Option.Option<string>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git merge-base --is-ancestor <a> <b>` — whether commit `a` is reachable
	 * from `b`, which is whether moving `a` to `b` is a fast-forward. A commit
	 * is its own ancestor.
	 *
	 * @remarks
	 * Only git's exit 1 is `false`. A ref that does not resolve fails as
	 * `UnknownRefError` with `ref` set to the `"a...b"` range label, and a ref
	 * beginning with `-` is refused typed before any spawn. In a shallow clone
	 * git walks to the shallow boundary, so an ancestor cut off behind it
	 * reads as `false`. For the counts, use {@link GitShape.aheadBehind}.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   return (yield* git.isAncestor("/repo", "main", "origin/main")) ? "current or behind" : "has its own commits";
	 * });
	 * ```
	 */
	readonly isAncestor: (
		cwd: string,
		a: string,
		b: string,
	) => Effect.Effect<boolean, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git diff --name-only -z [--relative] [--no-renames | --find-renames] <base>...<head>` — the paths that
	 * differ. Pass `relative: true` to report paths relative to `cwd` and
	 * exclude changes outside it (a workspace nested in a larger repository).
	 *
	 * @remarks
	 * `options.renames` sets rename detection: `false` passes `--no-renames`, so a rename lists both its old and new
	 * path (with detection on, a `--name-only` rename names only the new one, and the deletion goes unseen); `true`
	 * passes `--find-renames`; left out, neither is passed and `diff.renames` decides.
	 */
	readonly changedFiles: (
		cwd: string,
		options: { readonly base: string; readonly head: string; readonly relative?: boolean; readonly renames?: boolean },
	) => Effect.Effect<ReadonlyArray<string>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * The union of unstaged, staged and untracked working-tree paths —
	 * `git diff --name-only -z [--relative]`, `--cached`, and
	 * `git ls-files --others --exclude-standard -z`, deduplicated. Pass
	 * `relative: true` for `cwd`-relative diff paths (`ls-files` reports
	 * `cwd`-relative paths by default too; when `relative` is `false`,
	 * `--full-name` makes it repo-root-relative instead, matching the
	 * un-`--relative` diffs). Its error union still lists `UnknownRefError`, inherited from `stagedChanges`, which compares the index against `HEAD`.
	 *
	 * @remarks
	 * `options.renames` goes to both diffs (see {@link GitShape.changedFiles}). Pass `renames: false` when the
	 * answer gates which paths may travel: with detection on, `git mv .github/workflows/ci.yml alpha/ci.yml` lists
	 * only `alpha/ci.yml`, and a filter that allows `alpha/` lets the deletion outside it ride along unseen.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * // Every path a carry would touch, a rename's old path included, so an allow-list sees both halves.
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   const paths = yield* git.workingChanges("/work/notes", { renames: false });
	 *   return paths.filter((path) => !path.startsWith("alpha/"));
	 * });
	 * ```
	 */
	readonly workingChanges: (
		cwd: string,
		options?: { readonly relative?: boolean; readonly renames?: boolean },
	) => Effect.Effect<ReadonlyArray<string>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git rev-parse --verify <ref>` — resolves `ref` to its full object id, trimmed.
	 *
	 * @remarks
	 * A name git cannot resolve to exactly one object fails `UnknownRefError`: a ref that does not exist, a path
	 * missing at a ref (`HEAD:no-such-file`) and a peel the object cannot satisfy (`<ref>^{tag}` on a commit) alike.
	 */
	readonly revParse: (
		cwd: string,
		ref: string,
	) => Effect.Effect<string, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git checkout [--detach] <ref>` — moves the working tree
	 * (and, for a branch ref, `HEAD`) to `ref`; `options.detach` checks it out
	 * in detached-HEAD state instead of updating a branch.
	 * `options.force` adds `--force`; `options.branch` adds `-B <branch>` with
	 * `ref` as the start point, and is refused together with `detach`.
	 * Real git reports an unknown ref to checkout as a pathspec error, which
	 * classifies as `GitCommandError` rather than `UnknownRefError`; the
	 * `UnknownRefError` arm remains declared for the stderr shapes that do match.
	 */
	readonly checkout: (
		cwd: string,
		ref: string,
		options?: { readonly detach?: boolean; readonly force?: boolean; readonly branch?: string },
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: switches the working tree, the index and `HEAD` to `ref`, replacing each path of `expected` only
	 * while it still holds the blob the caller names for it, and refusing with a
	 * {@link CheckoutExpectationError} that names the paths that differ. The guarded form of
	 * `checkout(cwd, ref, { force: true })`.
	 *
	 * @remarks
	 * A caller that reads a file, decides it may be replaced and then runs a forced checkout loses whatever is
	 * written to the file in between. Here git makes that check itself, in the process that rewrites the files.
	 *
	 * **What `expected` means.** Each entry names a path relative to the work tree's root and the blob id the
	 * caller last saw there ({@link GitShape.hashFile} answers it), or `Option.none()` for a path that held
	 * nothing. Naming a path is consent to its replacement: afterwards it holds what `ref` holds there, or nothing
	 * when `ref` has no such path and the index tracked it. A named path that neither the index nor `ref` holds (an
	 * untracked file the target does not touch) is compared and left in place. A staged version of a named path is
	 * discarded with it. An id that is not a full lowercase hex id, a path that is not a plain file path, a path
	 * named twice and `branch` together with `detach` are refused before any spawn.
	 *
	 * **Paths not named** are treated as a plain `git checkout` treats them, never as `--force` does: a local
	 * change to a path `ref` does not change is carried across; a changed or staged path `ref` does change, and an
	 * untracked file in the way of one, refuses the whole move with {@link CheckoutWouldOverwriteError}. An
	 * untracked file that git ignores is the exception, as in every checkout: git overwrites it without asking.
	 *
	 * **How it works.** The member takes git's own index lock (`index.lock`, created exclusively) and uses that
	 * file as a private copy of the index, so no other git process writes the index meanwhile. It sets each named
	 * path's entry to the expected blob, then has git compare every entry with its file
	 * (`update-index --really-refresh`): git hashes the file as `git add` would (clean filters and end-of-line
	 * conversion applied, so the id is {@link GitShape.hashFile}'s) and records the file's stat data only on a
	 * match. A named path that does not match fails here (`caughtBy: "compare"`). Then one
	 * `git read-tree -m -u` merges from the expected tree to `ref`: before it writes anything it `lstat`s every
	 * path it is about to replace and refuses when one no longer matches the stat data just recorded
	 * (`caughtBy: "switch"`), or when an untracked file has appeared where nothing was expected. Only when git
	 * refuses nothing is the real index replaced, by rename. Last, an ordinary
	 * `git checkout`, which finds nothing left to write, moves `HEAD` and the branch, writes the reflog and runs
	 * the `post-checkout` hook as any checkout does. With `detach` or `branch` it is given the commit `ref` named
	 * when the call began. Without them it is given `ref` itself, so that `HEAD` attaches to a branch, and `ref`
	 * is resolved again first: if it no longer names that commit the call fails with the work tree and the index
	 * switched and `HEAD` not moved. A ref moved between that last resolve and the checkout is still followed.
	 *
	 * **What is detected** (probed against git 2.56). Before the comparison: any difference in content, a deleted
	 * file, a file where a link was expected or the reverse, a directory in the file's place, and the executable
	 * bit where `core.fileMode` is on. Between the comparison and git's own check: a write of another size, a
	 * same-size write at any time (git compares the content again when the file's time is not older than the
	 * index's), a replacement by rename, a change of kind, a changed executable bit, a retargeted link, and a file
	 * created where nothing was expected and `ref` holds a path. The comparison pins `core.trustctime=true`,
	 * `core.checkStat=default`, `core.ignoreStat=false` and `core.fsmonitor=false` on its own spawns, so a
	 * repository setting cannot loosen it.
	 *
	 * **What remains.** Three windows, none of which the caller can close either:
	 *
	 * - Inside the switching process, between git's `lstat` of a path and its replacing that path. git checks every
	 *   path first and writes afterwards, so the window is as long as that one process takes to check the rest of
	 *   the tree and reach the path. A plain `git checkout` has the same window.
	 * - A named file DELETED after the comparison is not noticed: git treats a missing file as safe to write, and
	 *   the path is created with `ref`'s content. No content is lost; the deletion is.
	 * - A write after the comparison that keeps the file's size and inode, puts its modification time back to a
	 *   value older than the comparison, and lands in the same wall-clock second as the file's previous change
	 *   time, is invisible to `lstat` and is overwritten. An ordinary save never does this.
	 *
	 * A named path where nothing was expected, which appears as a file git IGNORES, is overwritten as above.
	 *
	 * **What is left behind.** Any refusal or failure before the switch leaves the working tree, the index (byte
	 * for byte), the refs and `HEAD` untouched, and the lock removed. A symbolic link among the expectations
	 * leaves the blob of its target text in the object database, and the expected tree is written there too: both
	 * are unreachable objects git prunes. If the last step fails (a branch checked out in another worktree, say),
	 * the working tree and the index are already at `ref` with `HEAD` where it was: the {@link GitCommandError}
	 * says so, and `git checkout <ref>` completes the move. A process killed outright can leave `index.lock`
	 * behind, as a killed git does; every git command then refuses until it is removed.
	 *
	 * **Not supported.** A checkout with no index file, an unborn `HEAD` ({@link UnknownRefError}), and an index
	 * holding unmerged entries ({@link UnmergedPathsError}) are refused. Sparse checkout is honoured as
	 * `read-tree` honours it. A submodule is never entered: a gitlink that differs moves in the index and the
	 * submodule's own checkout stays where it was, as with `checkout` without `--recurse-submodules`. Nothing here
	 * serializes two callers; the index lock makes the second fail.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * // Replace two edited files with the target's versions, unless either changed since it was read.
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   const paths = ["notes/a.md", "notes/b.md"];
	 *   const expected = yield* Effect.forEach(paths, (path) =>
	 *     Effect.map(git.hashFile("/work/notes", path), (oid) => ({ path, oid })),
	 *   );
	 *   // ... save what those blobs hold, build the new commit ...
	 *   return yield* git.checkoutExpecting("/work/notes", "refs/heads/next", expected).pipe(
	 *     Effect.as("switched"),
	 *     Effect.catchTag("CheckoutExpectationError", (error) => Effect.succeed(error.display)),
	 *   );
	 * });
	 * ```
	 */
	readonly checkoutExpecting: (
		cwd: string,
		ref: string,
		expected: ReadonlyArray<CheckoutExpectation>,
		options?: { readonly detach?: boolean; readonly branch?: string },
	) => Effect.Effect<
		void,
		| GitCommandError
		| NotARepositoryError
		| UnknownRefError
		| UnmergedPathsError
		| CheckoutExpectationError
		| CheckoutWouldOverwriteError
	>;
	/**
	 * Mutating: `git fetch [--depth <n>] [--unshallow] <remote> [tag] <ref>` —
	 * fetches `options.ref` from `options.remote` (default `origin`) into the
	 * local object database, optionally shallow (`options.depth`), unshallowing
	 * (`options.unshallow`), and/or as a tag (`options.tag`). A ref the remote
	 * does not have surfaces as `UnknownRefError` — the typed signal a
	 * tag-then-branch fetch fallback can branch on.
	 *
	 * `options.ref` also accepts a full refspec (`src:dst`, optionally
	 * `+`-prefixed), passed through verbatim — never guessed at or
	 * transformed. Under a single-branch clone (`actions/checkout`'s default
	 * `fetch-depth: 1` shape) a bare-ref fetch updates only `FETCH_HEAD` and
	 * never creates the remote-tracking ref, so
	 * `+refs/heads/<b>:refs/remotes/origin/<b>` is the spelling that
	 * materializes `origin/<b>`.
	 *
	 * `options.unshallow` follows `fetchUnshallow`'s caller-guards rule: git
	 * rejects `--unshallow` in a non-shallow repository (a loud
	 * `GitCommandError`, deliberately untolerated) — probe with `isShallow`
	 * first. Combining it with `options.depth` is refused typed, pre-spawn,
	 * exactly as git itself would reject the pair.
	 *
	 * A failure git reports as an access refusal carries
	 * `GitCommandError.access` (`"authentication"`, `"not-found"` or
	 * `"unreachable"`); every other failure leaves it unset. The run never
	 * prompts: credentials, askpass and ssh `BatchMode` are all pinned off.
	 *
	 * The `ext::` and `fd::` transports are refused by default
	 * (`protocol.ext.allow=never`, `protocol.fd.allow=never`), even where your
	 * own config allows them: `ext::` runs its URL as a command, and an address
	 * often comes from data. Opt back in with run-option `config`
	 * (`Git.withRunOptions(effect, { config: { "protocol.ext.allow": "always" } })`),
	 * whose entries land after the pins and win; see `GitRunOptions`.
	 *
	 * `options.recurseSubmodules` chooses whether the fetch recurses into
	 * submodules ({@link GitRecurseSubmodules}): `true`, `"on-demand"` or
	 * `false`. Left out, git's own default applies, except under
	 * untrusted-repository mode, where it is `false`: a recursing fetch runs
	 * git in each submodule under that submodule's own configuration, which the
	 * mode does not read. Pass it explicitly to recurse under the mode.
	 */
	readonly fetch: (
		cwd: string,
		options: {
			readonly ref: string;
			readonly remote?: string;
			readonly depth?: number;
			readonly tag?: boolean;
			readonly unshallow?: boolean;
			readonly recurseSubmodules?: GitRecurseSubmodules;
		},
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: fetches `options.ref` from `options.remote` (default
	 * `origin`) without knowing whether it names a tag — the tag form
	 * (`git fetch [--depth <n>] <remote> tag <ref>`) runs first, and when it
	 * fails as `UnknownRefError` (the typed "not a tag on the remote"
	 * signal) or any `GitCommandError`, the plain form
	 * (`git fetch [--depth <n>] <remote> <ref>`) runs as the fallback.
	 *
	 * `NotARepositoryError` from the tag attempt propagates immediately —
	 * the plain form would fail identically. When both attempts fail, the
	 * PLAIN fetch's error surfaces; the tag attempt's failure is discarded,
	 * so an access refusal is read off the plain fetch's
	 * `GitCommandError.access`, as `fetch` documents it.
	 * `options.recurseSubmodules` reaches both attempts, with `fetch`'s
	 * default.
	 */
	readonly fetchAny: (
		cwd: string,
		options: {
			readonly ref: string;
			readonly remote?: string;
			readonly depth?: number;
			readonly recurseSubmodules?: GitRecurseSubmodules;
		},
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git fetch` of several refspecs from `options.remote` (default
	 * `origin`) in one invocation, in the argv order `actions/checkout` uses
	 * (`options.protocolVersion: 2` prefixes `-c protocol.version=2`). Network
	 * touching.
	 *
	 * Refuses an empty `options.refspecs` and any refspec (or remote) that
	 * begins with `-`, as `GitCommandError` of kind `refused`, before any
	 * spawn. Refspecs pass through verbatim.
	 *
	 * A failure git reports as an access refusal carries
	 * `GitCommandError.access` (`"authentication"`, `"not-found"` or
	 * `"unreachable"`); every other failure leaves it unset. The run never
	 * prompts: credentials, askpass and ssh `BatchMode` are all pinned off.
	 *
	 * The `ext::` and `fd::` transports are refused by default
	 * (`protocol.ext.allow=never`, `protocol.fd.allow=never`), even where your
	 * own config allows them: `ext::` runs its URL as a command, and an address
	 * often comes from data. Opt back in with run-option `config`
	 * (`Git.withRunOptions(effect, { config: { "protocol.ext.allow": "always" } })`),
	 * whose entries land after the pins and win; see `GitRunOptions`.
	 */
	readonly fetchRefspecs: (
		cwd: string,
		options: {
			readonly remote?: string;
			readonly refspecs: ReadonlyArray<string>;
			readonly depth?: number;
			readonly unshallow?: boolean;
			readonly filter?: string;
			readonly noTags?: boolean;
			readonly prune?: boolean;
			readonly noRecurseSubmodules?: boolean;
			readonly protocolVersion?: 2;
		},
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git fetch --unshallow <remote>` — converts a shallow clone
	 * into a complete one by fetching all missing history from
	 * `options.remote` (default `origin`).
	 *
	 * `--unshallow` is a distinct mode, not a depth value: **git rejects it in
	 * a repository that is not shallow**, with
	 * `--unshallow on a complete repository does not make sense` — and this
	 * method deliberately does NOT tolerate that; the failure surfaces typed
	 * as `GitCommandError`, because swallowing it would also swallow every
	 * other fetch failure shape. The caller owns the guard: probe with
	 * `isShallow` first and skip the fetch when the repository is already
	 * complete.
	 *
	 * A failure git reports as an access refusal carries
	 * `GitCommandError.access` (`"authentication"`, `"not-found"` or
	 * `"unreachable"`); every other failure leaves it unset. The run never
	 * prompts: credentials, askpass and ssh `BatchMode` are all pinned off.
	 *
	 * The `ext::` and `fd::` transports are refused by default
	 * (`protocol.ext.allow=never`, `protocol.fd.allow=never`), even where your
	 * own config allows them: `ext::` runs its URL as a command, and an address
	 * often comes from data. Opt back in with run-option `config`
	 * (`Git.withRunOptions(effect, { config: { "protocol.ext.allow": "always" } })`),
	 * whose entries land after the pins and win; see `GitRunOptions`.
	 */
	readonly fetchUnshallow: (
		cwd: string,
		options?: { readonly remote?: string },
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git rev-parse --is-shallow-repository` — whether the repository is a
	 * shallow clone.
	 *
	 * A dedicated predicate, deliberately not folded into `revParse`: that
	 * method's contract is "resolve this REF"; this one takes no ref and
	 * answers a repository-shape question. The intended pairing is
	 * `isShallow` → `fetchUnshallow`.
	 */
	readonly isShallow: (cwd: string) => Effect.Effect<boolean, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: only with deepen — fetches from the remote and deepens the clone; read-only otherwise.
	 *
	 * For each of `paths`, the commit that added it, found with one
	 * `git log --diff-filter=AC --follow --max-count=1` per path (the full argv is
	 * on `GitCommand.addingCommit`). This is the lookup
	 * `@changesets/git`'s `getCommitsThatAddFiles` performs, used to credit a
	 * changeset with the commit that introduced it.
	 *
	 * @remarks
	 * The result is aligned with `paths`: entry `i` answers `paths[i]`.
	 * `Option.none()` means no commit in the history reachable from `HEAD` added
	 * the path, which includes an unborn `HEAD`. The search follows renames, so
	 * a renamed file resolves to the commit that added it under its first name.
	 * When a path was added more than once, the newest add wins. A repeated path
	 * is looked up once. At most eight lookups run at a time.
	 *
	 * Unlike upstream, the path always goes after a literal `--`. A path that has
	 * since left the working tree therefore still resolves, where upstream
	 * returns `undefined` because git rejects the ambiguous argument.
	 *
	 * **Shallow clones.** Git reports a shallow clone's boundary commit as adding
	 * every file it contains, and that commit has no parents in the clone. A hit
	 * with no parents is accepted only when the repository is complete, where it
	 * is a real root commit. In a shallow clone it is unresolved. By default the
	 * lookup then fails with `ShallowHistoryError` rather than crediting the
	 * boundary commit, which is what taking the oldest `log --follow` entry does.
	 *
	 * When `options.deepen` is set, the unresolved paths are retried
	 * after `git fetch --deepen=<by> <remote>`, round after round, until every
	 * path resolves, the clone becomes complete, or `maxRounds` rounds have run
	 * (then `ShallowHistoryError`). Deepening fetches from the network and adds
	 * history to the clone, so it is never the default. Upstream always deepens
	 * by 50, with no limit; `{ by: 50 }` gives the same steps under a 20-round
	 * cap. `by` and `maxRounds` must be positive integers, refused typed
	 * otherwise. A failed fetch surfaces as `GitCommandError`.
	 */
	readonly commitsThatAdd: (
		cwd: string,
		paths: ReadonlyArray<string>,
		options?: { readonly deepen?: GitDeepenPolicy },
	) => Effect.Effect<
		ReadonlyArray<Option.Option<string>>,
		GitCommandError | NotARepositoryError | UnknownRefError | ShallowHistoryError
	>;
	/**
	 * Mutating: `git reset --soft|--mixed|--hard [<ref>]` — moves `HEAD` (and,
	 * per `options.mode`, the index and working tree) to `options.ref`
	 * (default `HEAD`, i.e. unstage/discard against the current commit).
	 *
	 * The restore-before-retry primitive: **a failed reset fails loudly and
	 * typed** (`GitCommandError` on any non-zero exit), never a silent no-op —
	 * a reset that silently did nothing would hand a retry of a
	 * non-idempotent operation the same dirty tree. `mode` defaults to
	 * `"mixed"` (git's own default), emitted explicitly in the argv.
	 *
	 * `mode: "hard"` is destructive and legitimately reached for: after
	 * committing through an out-of-band channel (e.g. the GitHub Data API,
	 * which writes the commit server-side), `reset --hard origin/<branch>`
	 * is how the local tree is synchronized to the commit it never made.
	 */
	readonly reset: (
		cwd: string,
		options?: { readonly mode?: "soft" | "mixed" | "hard"; readonly ref?: string },
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git clean --force [-d] [-x] [-- <paths>...]` — deletes
	 * untracked files (and, with `options.directories`, untracked directories;
	 * with `options.ignored`, ignored files too), optionally scoped to
	 * `options.paths`.
	 *
	 * `--force` is unconditional: this member exists so a consumer can restore
	 * a tree to a known state before retrying a non-idempotent operation, and
	 * without it git refuses to clean under the default `clean.requireForce`
	 * config — **a clean that silently did nothing corrupts the retry**. Any
	 * non-zero exit fails loudly as `GitCommandError`. `options.nested` emits a
	 * second `--force`, which also removes untracked nested repositories.
	 */
	readonly clean: (
		cwd: string,
		options?: {
			readonly directories?: boolean;
			readonly ignored?: boolean;
			readonly paths?: ReadonlyArray<string>;
			readonly nested?: boolean;
		},
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git restore [--source <ref>] [--staged] [--worktree] -- <paths...>`
	 * — restores `paths` from the index, or from `options.source`. The
	 * `checkout -- .`-shaped operation: `restore(cwd, ["."])` discards all
	 * unstaged working-tree changes.
	 *
	 * A separate member deliberately, because `checkout`'s option-injection
	 * guard refuses `--` and option-like refs by design and stays that way.
	 * `restore`'s paths always sit behind a literal `--`, so they are
	 * injection-safe by construction; only `options.source` is a guarded ref.
	 * With neither `staged` nor `worktree` set, git restores the working tree.
	 */
	readonly restore: (
		cwd: string,
		paths: ReadonlyArray<string>,
		options?: { readonly source?: string; readonly staged?: boolean; readonly worktree?: boolean },
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git branch [-f] <name> [<start-point>]` — creates a branch,
	 * optionally from `options.startPoint`; `options.checkout` switches to it
	 * on creation (`git checkout -b <name> [<start-point>]`), and
	 * `options.force` resets the branch if it already exists (`branch -f`,
	 * or `checkout -B` with `checkout`).
	 *
	 * Branch creation is a branch-member concern, not a `checkout` option:
	 * `checkout`'s contract stays "move to an existing ref" with its
	 * option-like-ref refusal intact. Both `name` and `startPoint` are
	 * guarded — an option-like value is refused typed before any spawn.
	 *
	 * `force` with `checkout` replaces the delete-then-create longhand — a
	 * swallowed `branchDelete(force: true)` followed by a plain create —
	 * which papers over a real edge: `git branch -D` refuses to delete the
	 * currently checked-out branch, so on a runner already sitting on that
	 * branch the swallowed delete fails and the create then fails for real.
	 * `checkout -B` handles both states in one invocation.
	 */
	readonly branchCreate: (
		cwd: string,
		name: string,
		options?: { readonly startPoint?: string; readonly checkout?: boolean; readonly force?: boolean },
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git branch -d <name>` (or `-D` with `options.force`) —
	 * deletes a local branch. The default `-d` refuses a branch that is not
	 * fully merged — a typed `GitCommandError`, which is usually the honest
	 * answer; `force: true` deletes regardless. `options.remote` adds `-r` to
	 * delete a remote-tracking branch instead.
	 */
	readonly branchDelete: (
		cwd: string,
		name: string,
		options?: { readonly force?: boolean; readonly remote?: boolean },
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating:
	 * `git submodule update [--init] [--checkout] [--remote] [--no-fetch] [--recursive] [--force] [--depth <n>] [-- <paths>...]`
	 * — updates registered submodules in the working tree, optionally
	 * initializing them (`options.init`), with an optional depth limit and
	 * scoped to `options.paths`.
	 *
	 * `options.checkout` is the documented override for a
	 * `submodule.<name>.update = none` configuration — without it, updating
	 * such a submodule silently no-ops (git reports success and checks out
	 * nothing). `options.fetch` accepts only the literal `false` (emitting
	 * `--no-fetch`): the default already fetches and git has no positive
	 * spelling. `options.remote` tracks the remote branch's tip instead of
	 * the recorded sha; `options.recursive` descends into nested submodules;
	 * `options.force` discards local changes in the submodule working tree.
	 *
	 * **`options.init` resets a submodule to its pin.** A submodule whose
	 * checkout is ahead of the commit the superproject records is checked out
	 * at that commit again, detached, with no warning: the commits stay in the
	 * submodule's object database but `HEAD` no longer names them. It does not
	 * restore a sparse selection either: a submodule cloned by `--init` (a
	 * fresh clone of the superproject, say) checks out every path, whatever
	 * sparse patterns an earlier checkout of it had, so reapply them with
	 * `sparseCheckoutSet` in the submodule afterwards.
	 *
	 * **A populated path is adopted, not replaced.** When git reports a
	 * submodule uninitialised but a repository already sits at its path (a
	 * clone made by hand, a leftover checkout), `options.init` registers it
	 * and runs `checkout` inside that repository, under its configuration
	 * and hooks (a `post-checkout` hook there runs; probed, git 2.56), moving
	 * its `HEAD` to the recorded commit. Untrusted mode on the superproject
	 * does not read that repository's config. Check the path
	 * (`submoduleState`, or that it is empty) before an update you do not
	 * trust.
	 *
	 * A failure git reports as an access refusal carries
	 * `GitCommandError.access` (`"authentication"`, `"not-found"` or
	 * `"unreachable"`); every other failure leaves it unset. The run never
	 * prompts: credentials, askpass and ssh `BatchMode` are all pinned off.
	 *
	 * The `ext::` and `fd::` transports are refused by default
	 * (`protocol.ext.allow=never`, `protocol.fd.allow=never`), even where your
	 * own config allows them: `ext::` runs its URL as a command, and an address
	 * often comes from data. Opt back in with run-option `config`
	 * (`Git.withRunOptions(effect, { config: { "protocol.ext.allow": "always" } })`),
	 * whose entries land after the pins and win; see `GitRunOptions`.
	 */
	readonly submoduleUpdate: (
		cwd: string,
		options?: {
			readonly init?: boolean;
			readonly depth?: number;
			readonly paths?: ReadonlyArray<string>;
			readonly checkout?: boolean;
			readonly remote?: boolean;
			readonly fetch?: false;
			readonly recursive?: boolean;
			readonly force?: boolean;
			readonly protocolVersion?: 2;
		},
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git submodule add [-b <branch>] [--name <name>] [--depth <n>] -- <url> <path>` —
	 * registers and initializes a new submodule at `options.path`, cloned
	 * from `options.url`, optionally shallow.
	 *
	 * `options.branch` (`-b`) checks out and records the branch the submodule
	 * tracks; `options.name` (`--name`) names its `.gitmodules` section and
	 * `.git/modules/<name>` directory, which default to the path. A branch or
	 * name beginning with `-` is refused typed before any spawn.
	 *
	 * **A repository already at `options.path` is adopted.** git prints
	 * "Adding existing repo at 'vendor/docs' to the index", clones nothing, and
	 * stages a gitlink at that repository's `HEAD`, which may be a commit
	 * that exists nowhere but there (probed, git 2.56); `options.url` is only
	 * recorded. Refuse a populated path first when the gitlink must name a
	 * published commit.
	 *
	 * A failure git reports as an access refusal carries
	 * `GitCommandError.access` (`"authentication"`, `"not-found"` or
	 * `"unreachable"`); every other failure leaves it unset. The run never
	 * prompts: credentials, askpass and ssh `BatchMode` are all pinned off.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   yield* git.submoduleAdd("/work/site", {
	 *     url: "https://github.com/o/docs.git",
	 *     path: "vendor/docs",
	 *     branch: "main",
	 *     name: "docs",
	 *   });
	 * });
	 * ```
	 *
	 * The `ext::` and `fd::` transports are refused by default
	 * (`protocol.ext.allow=never`, `protocol.fd.allow=never`), even where your
	 * own config allows them: `ext::` runs its URL as a command, and an address
	 * often comes from data. Opt back in with run-option `config`
	 * (`Git.withRunOptions(effect, { config: { "protocol.ext.allow": "always" } })`),
	 * whose entries land after the pins and win; see `GitRunOptions`.
	 */
	readonly submoduleAdd: (
		cwd: string,
		options: {
			readonly url: string;
			readonly path: string;
			readonly depth?: number;
			readonly branch?: string;
			readonly name?: string;
		},
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git submodule status [--recursive] [-- <paths>...]` — one
	 * {@link SubmoduleStatusEntry} per registered submodule, decoding git's
	 * state prefix (`current` / `uninitialized` / `outOfSync` / `conflict`).
	 *
	 * The output is line-based (git offers no `-z` mode here), so a submodule
	 * path containing a newline would corrupt the parse — a git-imposed
	 * limitation, recorded on the entry class.
	 */
	readonly submoduleStatus: (
		cwd: string,
		options?: { readonly paths?: ReadonlyArray<string>; readonly recursive?: boolean },
	) => Effect.Effect<ReadonlyArray<SubmoduleStatusEntry>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git submodule init [-- <paths>...]` — registers submodules
	 * from `.gitmodules` into `.git/config` (all of them, or only
	 * `options.paths`) without cloning or checking anything out.
	 */
	readonly submoduleInit: (
		cwd: string,
		options?: { readonly paths?: ReadonlyArray<string> },
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git submodule deinit [--force] (--all | -- <paths>...)` —
	 * unregisters submodules: clears their working trees and removes their
	 * `.git/config` registration. Requires either `options.paths` or
	 * `options.all: true`; neither is refused typed before any spawn, exactly
	 * as git itself would refuse it. `options.force` discards local changes
	 * in the submodule working tree.
	 */
	readonly submoduleDeinit: (
		cwd: string,
		options: { readonly paths?: ReadonlyArray<string>; readonly all?: boolean; readonly force?: boolean },
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git submodule sync [--recursive] [-- <paths>...]` — re-copies
	 * each submodule's URL from `.gitmodules` into `.git/config` (and the
	 * submodule's own `remote.origin.url`), so a `.gitmodules` URL change
	 * actually reaches git's live configuration.
	 */
	readonly submoduleSync: (
		cwd: string,
		options?: { readonly paths?: ReadonlyArray<string>; readonly recursive?: boolean },
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git submodule set-url -- <path> <url>` — rewrites the
	 * submodule's URL in `.gitmodules` and synchronizes it into `.git/config`.
	 *
	 * The url never surfaces raw in an error — an embedded `userinfo@`
	 * credential is masked in `GitCommandError.args`/`.message` — and the
	 * method's span annotates `cwd` and `path` only.
	 */
	readonly submoduleSetUrl: (
		cwd: string,
		path: string,
		url: string,
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git submodule set-branch (--branch <branch> | --default) -- <path>`
	 * — records the branch the submodule tracks in `.gitmodules`, or clears
	 * it back to the default when `options.branch` is omitted.
	 */
	readonly submoduleSetBranch: (
		cwd: string,
		path: string,
		options?: { readonly branch?: string },
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git submodule absorbgitdirs [-- <paths>...]` — moves each
	 * submodule's embedded `.git` directory into the superproject's
	 * `.git/modules/` and leaves a gitfile pointer behind.
	 */
	readonly submoduleAbsorbgitdirs: (
		cwd: string,
		options?: { readonly paths?: ReadonlyArray<string> },
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git submodule foreach [--recursive] <command>` — runs one
	 * shell command string in every checked-out submodule and returns the
	 * collected stdout. The command can mutate anything, which is why the
	 * method is marked mutating regardless of what it runs; a command
	 * beginning with `-` is refused typed before any spawn.
	 */
	readonly submoduleForeach: (
		cwd: string,
		command: string,
		options?: { readonly recursive?: boolean },
	) => Effect.Effect<string, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git sparse-checkout set (--cone | --no-cone) <patterns...>`
	 * — rewrites which paths are checked out in the working tree to
	 * `patterns`, in cone mode or full pattern mode per `options.cone`, and
	 * answers what it left behind as a {@link SparseCheckoutSetResult}.
	 *
	 * git never refuses here: a tracked file with local changes outside the
	 * new patterns, and a directory holding untracked files, are both kept
	 * with a warning and exit 0. The result lists them (`leftBehind`,
	 * `untrackedDirectories`), so a caller can tell a clean reapply from one
	 * that left paths on disk without running `status` first.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   const result = yield* git.sparseCheckoutSet("/work/docs", ["guides", "api"], { cone: true });
	 *   if (result.leftBehind.length > 0) yield* Effect.logWarning(`kept: ${result.leftBehind.join(", ")}`);
	 * });
	 * ```
	 */
	readonly sparseCheckoutSet: (
		cwd: string,
		patterns: ReadonlyArray<string>,
		options: { readonly cone: boolean },
	) => Effect.Effect<SparseCheckoutSetResult, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git sparse-checkout disable` — restores every path to the
	 * working tree, then clears `extensions.worktreeConfig` from the local
	 * config. An unset key (git exits 5) is ignored; any other failure surfaces.
	 */
	readonly sparseCheckoutDisable: (
		cwd: string,
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git sparse-checkout list` — the worktree's sparse-checkout state as a
	 * {@link SparseCheckoutState}: whether sparse checkout is on, whether it
	 * is in cone mode (`core.sparseCheckoutCone`, unset meaning cone, read as
	 * git reads a boolean, so a bare key is cone mode too), and the
	 * directories or patterns in force.
	 *
	 * Sparse checkout off is the answer
	 * `{ enabled: false, cone: false, patterns: [] }`, never a failure,
	 * although git exits 128 with `this worktree is not sparse`. Compare
	 * `patterns` with what a reapply would set to report it as a no-op.
	 * Right after `clone` with `sparse: true` it answers
	 * `{ enabled: true, cone: true, patterns: [] }`: cone mode with no
	 * directory, which checks out the files at the repository's root only.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   const state = yield* git.sparseCheckoutList("/work/docs");
	 *   return state.enabled && state.cone ? state.patterns : [];
	 * });
	 * ```
	 */
	readonly sparseCheckoutList: (
		cwd: string,
	) => Effect.Effect<SparseCheckoutState, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git clone [--depth <n>] [--branch <b>] [--no-checkout] [--sparse] [--filter=<spec>] -- <url> <directory>`
	 * — creates `options.directory` (relative to `cwd`, which need not be a
	 * repository) as a clone of `options.url`.
	 *
	 * The literal `--` keeps `url` and `directory` positional. A `depth`
	 * that is not a positive integer, and a `branch` beginning with `-`, are
	 * refused typed before any spawn. A `branch` the remote lacks fails as
	 * `UnknownRefError`. `url`'s embedded credential never reaches an error
	 * value or a span.
	 *
	 * A failure git reports as an access refusal carries
	 * `GitCommandError.access`: `"authentication"` when credentials were
	 * demanded (the run never prompts: credentials, askpass and ssh
	 * `BatchMode` are all pinned off, so a missing credential fails at once
	 * instead of waiting for the timeout), `"not-found"` when the remote says
	 * the repository does not exist, `"unreachable"` when the host could not
	 * be resolved or connected to. A TLS failure and any other failure (a
	 * `directory` that exists and is not empty, say) leaves it unset.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   yield* git
	 *     .clone("/work", { url: "https://github.com/o/docs.git", directory: "docs", depth: 1, sparse: true })
	 *     .pipe(
	 *       Effect.catchTag("GitCommandError", (error) =>
	 *         error.access !== undefined ? Effect.logWarning(`docs unavailable: ${error.access}`) : Effect.fail(error),
	 *       ),
	 *     );
	 * });
	 * ```
	 *
	 * The `ext::` and `fd::` transports are refused by default
	 * (`protocol.ext.allow=never`, `protocol.fd.allow=never`), even where your
	 * own config allows them: `ext::` runs its URL as a command, and an address
	 * often comes from data. Opt back in with run-option `config`
	 * (`Git.withRunOptions(effect, { config: { "protocol.ext.allow": "always" } })`),
	 * whose entries land after the pins and win; see `GitRunOptions`.
	 */
	readonly clone: (
		cwd: string,
		options: {
			readonly url: string;
			readonly directory: string;
			readonly depth?: number;
			readonly branch?: string;
			readonly noCheckout?: boolean;
			readonly sparse?: boolean;
			readonly filter?: string;
		},
	) => Effect.Effect<void, GitCommandError | UnknownRefError>;
	/**
	 * `git rev-list --left-right --count <left>...<right>` — how far `left`
	 * and `right` have diverged, as an {@link AheadBehind}: `ahead` commits on
	 * `left` that `right` lacks, `behind` the reverse.
	 *
	 * A ref that does not resolve fails as `UnknownRefError` with `ref` set
	 * to the `"left...right"` range label; a ref beginning with `-` is refused
	 * typed before any spawn. It works in a shallow clone, counting up to the
	 * shallow boundary, but a later `fetch` with a `depth` rewrites that
	 * boundary, so counts taken across it are not comparable, and the merge
	 * the counts promised can then fail as
	 * `refusing to merge unrelated histories`.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   const { ahead, behind } = yield* git.aheadBehind("/work/docs", "HEAD", "origin/main");
	 *   return ahead === 0 && behind > 0 ? "fast-forward" : ahead === 0 ? "current" : "diverged";
	 * });
	 * ```
	 */
	readonly aheadBehind: (
		cwd: string,
		left: string,
		right: string,
	) => Effect.Effect<AheadBehind, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * What this checkout should follow on `origin`, and how far `HEAD` is from
	 * it, as a {@link FollowState}, or `Option.none()` when no branch can be
	 * named. Works on a detached `HEAD`, which is a submodule at its pin and
	 * the case `WorkTreeState.upstream` cannot answer (a detached `HEAD` has
	 * no upstream).
	 *
	 * The followed branch is the first of:
	 *
	 * 1. `options.branch`, when given;
	 * 2. `origin/HEAD` (`defaultBranch`);
	 * 3. the checked-out branch (`currentBranch`), none when detached;
	 * 4. the remote's own `HEAD` (`remoteHead(cwd, "origin")`, a network
	 *    read, the only rung a detached checkout cloned with `--branch` or
	 *    added as a submodule can reach), skipped when `options.offline` is
	 *    `true`.
	 *
	 * Then it counts `HEAD` against `refs/remotes/origin/<following>` as last
	 * fetched, with no fetch. Nothing to follow is `Option.none()`, an
	 * ordinary state (no `origin`, or a remote with no `HEAD`, offline or not),
	 * so it is a value rather than an error. A branch it named whose
	 * remote-tracking ref does not exist yet (never fetched) is
	 * `Option.some` of a {@link FollowStateUnfetched}, `fetched: false`, which
	 * carries the branch name and no counts: inventing `0`/`0` would read as
	 * "up to date". Telling that case apart costs one more spawn
	 * (`cat-file -e` of the tracking ref), and only on that path.
	 * `UnknownRefError` is left for a `HEAD` that does not resolve (an unborn
	 * branch) beside a tracking ref that does. A remote that refuses or cannot
	 * be reached on rung 4 is the `GitCommandError` `remoteHead` fails with.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect, Option } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   const state = yield* git.followState("/work/site/vendor/docs", { offline: true });
	 *   return Option.match(state, {
	 *     onNone: () => "nothing to follow",
	 *     onSome: (s) => (s.fetched ? `${s.following}: ${s.ahead} ahead, ${s.behind} behind` : `fetch ${s.following}`),
	 *   });
	 * });
	 * ```
	 */
	readonly followState: (
		cwd: string,
		options?: { readonly branch?: string; readonly offline?: boolean },
	) => Effect.Effect<Option.Option<FollowState>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git status --porcelain=v2 --branch -z --untracked-files=normal --ahead-behind --no-renames`
	 * — the "is it safe to move this checkout" answer in one process, as a
	 * {@link WorkTreeState}: the branch (absent when detached), the `HEAD`
	 * commit (absent on an unborn branch), the upstream with its ahead and
	 * behind counts or `gone: true` when its ref was deleted, and whether
	 * anything is staged, unstaged, unmerged or untracked. Those are booleans,
	 * with no paths: read the changed paths with `workingChanges` (or
	 * `stagedChanges`, `unstagedChanges` and `untrackedFiles` one by one).
	 *
	 * It replaces `currentBranch`, `upstream`, `status` and `aheadBehind` at a
	 * decision point, with one difference worth knowing: the counts walk
	 * history as `git status` does, so in a shallow clone they stop at the
	 * shallow boundary. It leaves `status` alone: that member's porcelain v1
	 * listing and its order are unchanged.
	 *
	 * `operation` says whether the checkout is stopped in a merge, rebase,
	 * cherry-pick, revert or bisect. It costs one more process, run beside the
	 * status (`git rev-parse` with a `--git-path` for each state file), and a
	 * stat of each answer through the `FileSystem` and `Path` `Git.layer` was
	 * built with (the member's `R` stays `never`); git reports the state in no
	 * porcelain format. Under the `reftable` ref format `CHERRY_PICK_HEAD` and
	 * `REVERT_HEAD` are ref-table entries, not files, so there one more
	 * `git for-each-ref --include-root-refs` reads them (git 2.46 or newer). A
	 * stat that fails for any reason but absence is a `GitCommandError` with
	 * `detail`. `operationInProgress` answers the same question alone, with no
	 * status.
	 *
	 * `options.ignoreSubmodules` passes `--ignore-submodules=<when>`
	 * ({@link GitIgnoreSubmodules}); left out, no flag is passed and git's
	 * config decides.
	 *
	 * **Nested repositories.** In a repository that holds submodules or nested
	 * repositories, this runs their programs: git reads each populated
	 * submodule's working tree (and that of any nested repository the index
	 * records as a gitlink) by running git there, under that repository's own
	 * configuration, so its `core.fsmonitor`, clean filters and
	 * `post-index-change` hook run (probed, git 2.56). Untrusted mode on the
	 * superproject reads none of that configuration; it stops the descent only
	 * through its read-set pin `diff.ignoreSubmodules=dirty`, and a weaker
	 * `ignoreSubmodules` passed here is raised to `"dirty"` under the mode so
	 * the pin holds. Pass `ignoreSubmodules: "all"` (or `"dirty"`) to start no
	 * process inside a submodule without the mode: a moved submodule checkout
	 * is then reported under `"dirty"` only, and nothing about submodules under
	 * `"all"`. An untracked nested repository is never entered.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   const state = yield* git.workTreeState("/work/docs");
	 *   const clean = !state.staged && !state.unstaged && !state.conflicted;
	 *   return clean && state.upstream !== undefined && state.upstream.ahead === 0 ? "safe to fast-forward" : "leave it";
	 * });
	 * ```
	 */
	readonly workTreeState: (
		cwd: string,
		options?: { readonly ignoreSubmodules?: GitIgnoreSubmodules },
	) => Effect.Effect<WorkTreeState, GitCommandError | NotARepositoryError>;
	/**
	 * The operation `cwd`'s checkout is stopped in (merge, rebase,
	 * cherry-pick, revert or bisect), with no `git status`: the same answer as
	 * {@link WorkTreeState}'s `operation`, `Option.none()` when none is.
	 *
	 * @remarks
	 * One `git rev-parse` with a `--git-path` for each state file git keeps
	 * (`MERGE_HEAD`, `rebase-apply`, `rebase-merge`, `CHERRY_PICK_HEAD`,
	 * `REVERT_HEAD`, `sequencer/todo`, `BISECT_LOG`) and `--show-ref-format`,
	 * then a stat of each answer (and a read of the todo list) through the
	 * `FileSystem` and `Path` `Git.layer` was built with. Under the `reftable`
	 * ref format `CHERRY_PICK_HEAD` and `REVERT_HEAD` live in the ref table,
	 * not as files (probed, git 2.56; `MERGE_HEAD` stays a file), so a second
	 * process, `git for-each-ref --include-root-refs`, reads both at once, and
	 * only when no earlier marker answered: a `files` repository costs one
	 * process, a `reftable` one at most two. Under `reftable` that read needs
	 * git 2.46 or newer and fails as a `GitCommandError` on 2.45. `--git-path` puts each file where git keeps
	 * it, so a linked worktree reads its own `.git/worktrees/<name>` and a
	 * repository that is itself a submodule reads the superproject's
	 * `.git/modules/<name>`. Nothing here refreshes the index or enters a
	 * submodule, so unlike `workTreeState` it runs no nested repository's
	 * program, and no `core.fsmonitor` or hook of this one.
	 *
	 * A multi-commit cherry-pick or revert whose stopped step was resolved and
	 * committed keeps only `sequencer/`; it reads `"cherry-pick"` or
	 * `"revert"` from the todo list's first command, as `git status` does. A
	 * stat or read that fails for any reason but absence is a
	 * `GitCommandError` with `detail`.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect, Option } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   const operation = yield* git.operationInProgress("/work/docs");
	 *   return Option.isSome(operation) ? `finish the ${operation.value} first` : "free to move";
	 * });
	 * ```
	 */
	readonly operationInProgress: (
		cwd: string,
	) => Effect.Effect<Option.Option<WorkTreeOperation>, GitCommandError | NotARepositoryError>;
	/**
	 * One submodule's state in one answer, as a {@link SubmoduleState}, or
	 * `Option.none()` when `path` is not registered in `.gitmodules`.
	 *
	 * `path` is relative to the superproject's root, as `.gitmodules` writes
	 * it; `cwd` is anywhere inside the superproject. The registration is read
	 * from the WORKING TREE's `.gitmodules` with the pure {@link Gitmodules}
	 * model, because that is the file git's own submodule commands read and
	 * the one a submodule write (`submoduleAdd`, say) changes before anything
	 * is committed; a superproject whose working tree has no
	 * `.gitmodules` registers nothing here (git itself would fall back to the
	 * index, then `HEAD`). The recorded commit is the index's gitlink
	 * (`git ls-files --stage`), the one `git submodule status` compares, and the
	 * checkout's `HEAD` and whether it differs come from `git submodule status`,
	 * its `-` (uninitialised), `+` (checkout moved) and `U` (conflict)
	 * prefixes decoded.
	 *
	 * `.gitmodules` is read through the `FileSystem` `Git.layer` was built
	 * with, like `infoExcludeList`; a file that does not parse is a
	 * `GitCommandError` with `detail`.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect, Option } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   const state = yield* git.submoduleState("/work/site", "vendor/docs");
	 *   return Option.match(state, {
	 *     onNone: () => "not a submodule",
	 *     onSome: (s) => (!s.initialized ? "run submodule update --init" : s.differs ? "checkout moved" : "at the pin"),
	 *   });
	 * });
	 * ```
	 */
	readonly submoduleState: (
		cwd: string,
		path: string,
	) => Effect.Effect<Option.Option<SubmoduleState>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * The base `git submodule init` resolves a relative `.gitmodules` URL
	 * against in `cwd`'s repository, chosen exactly as git chooses it: feed it
	 * to `Gitmodules.resolveUrl` to get the URL `submodule init` would write,
	 * without writing anything.
	 *
	 * @remarks
	 * The default remote is the current branch's `branch.<name>.remote` (the
	 * last value; an unborn branch counts, a detached `HEAD` has none), else
	 * the only remote when exactly one is configured (any `remote.<name>.*`
	 * key makes one, a `fetch` alone included), else `origin`. The base is that
	 * remote's raw `remote.<remote>.url`, the LAST value and with no `insteadOf`
	 * applied, unlike `remoteUrl`, because that is what `submodule init` reads.
	 * With no such URL it is the work tree root (`repoRoot`), wherever in the
	 * work tree `cwd` is. Remote names are case-sensitive (`Origin` is not
	 * `origin`). Probed against git 2.56 and held to real `git submodule init`.
	 *
	 * An empty last value is returned as `""`, the base git itself takes there
	 * (and aborts on: `BUG: invalid empty remote_url`), which
	 * `Gitmodules.resolveUrl` answers `Option.none` for. Remotes defined only
	 * by legacy `.git/remotes/` or `.git/branches/` files are not counted.
	 *
	 * Two local processes, run concurrently: `git config --list -z` and
	 * `git symbolic-ref --quiet HEAD`, plus `git rev-parse --show-toplevel`
	 * only when no URL is configured. A per-submodule field on
	 * `SubmoduleState` would repeat them for every submodule; the base is the
	 * same for all of them, so read it once.
	 *
	 * @example
	 * ```ts
	 * import { Git, Gitmodules } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   const base = yield* git.submoduleUrlBase("/work/site");
	 *   return Gitmodules.resolveUrl(base, "../docs.git");
	 * });
	 * ```
	 */
	readonly submoduleUrlBase: (cwd: string) => Effect.Effect<string, GitCommandError | NotARepositoryError>;
	/**
	 * Mutating: `git merge --ff-only --no-edit <ref> --` — moves the current
	 * branch (and the working tree) forward to `ref`, with NO fetch: a caller
	 * that already fetched, to report ahead and behind first, does not fetch
	 * twice. Already at or ahead of `ref`, it succeeds and moves nothing.
	 *
	 * A merge that is not a fast-forward fails as
	 * {@link FastForwardRefusedError}: `histories: "diverged"` when the branch
	 * has commits `ref` lacks, `histories: "unrelated"` when git finds no
	 * common ancestor. The second is how a shallow checkout fails after it is
	 * fetched again with a `depth`: the new shallow boundary shares no commit
	 * with the old tip, and fetching again with a depth only repeats it — fetch
	 * without a depth (or `fetchUnshallow`) instead. Local changes the merge
	 * would overwrite fail as {@link DirtyWorktreeError}, before anything
	 * moves; a `ref` git cannot resolve is an `UnknownRefError`, and one
	 * beginning with `-` is refused typed before any spawn.
	 *
	 * A checkout stopped in a merge, rebase, cherry-pick, revert or bisect
	 * (`WorkTreeState.operation`) fails as {@link OperationInProgressError}
	 * before the merge runs: git would move a rebase stopped at an `edit`
	 * step, which is detached and clean. The check reads the state files as
	 * `workTreeState` does, through the services `Git.layer` was built with. It
	 * runs just before the merge; an operation started between the two is not
	 * seen.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   yield* git.fetch("/work/docs", { ref: "main" });
	 *   yield* git.mergeFastForward("/work/docs", "origin/main").pipe(
	 *     Effect.catchTag("FastForwardRefusedError", (error) => Effect.logWarning(`left alone: ${error.histories}`)),
	 *   );
	 * });
	 * ```
	 */
	readonly mergeFastForward: (
		cwd: string,
		ref: string,
	) => Effect.Effect<
		void,
		| GitCommandError
		| NotARepositoryError
		| UnknownRefError
		| FastForwardRefusedError
		| DirtyWorktreeError
		| OperationInProgressError
	>;
	/**
	 * The patterns in the checkout's `info/exclude`: every line but blank
	 * lines and `#` comments, in file order, with line breaks removed. A file
	 * that does not exist yet is the empty list.
	 *
	 * The file is the one `git rev-parse --git-path info/exclude` names from
	 * `cwd`, which is not `<cwd>/.git/info/exclude` in a linked worktree (it
	 * is the common directory's) or a submodule (it is under the
	 * superproject's `.git/modules/`). It is read through the `FileSystem`
	 * `Git.layer` was built with (as `infoExcludeAdd` and `submoduleState`
	 * do); a failed read is a `GitCommandError` with `detail`.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   return yield* git.infoExcludeList("/work/site"); // ["vendor/docs/"]
	 * });
	 * ```
	 */
	readonly infoExcludeList: (
		cwd: string,
	) => Effect.Effect<ReadonlyArray<string>, GitCommandError | NotARepositoryError>;
	/**
	 * Mutating: appends `pattern` to the checkout's `info/exclude` as its own
	 * line, unless a line equal to it is already there. Answers `true` when
	 * it wrote the line and `false` when the file already had it, so calling
	 * it twice is the same as calling it once.
	 *
	 * The file is resolved as `infoExcludeList` resolves it. The existing
	 * content, a byte order mark and the file's line breaks (`\r\n` or `\n`)
	 * are kept; `info/` is created when absent, and the file is replaced
	 * atomically (a temp file and a rename, through `@effected/files`'
	 * `AtomicFile`), following a symbolic link at the file. A pattern that is
	 * blank, spans lines or begins with `#` (a comment line, which
	 * `infoExcludeList` would never report; escape it as `\#`) is refused
	 * typed before any IO. Nothing serializes two writers of the same file.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   const added = yield* git.infoExcludeAdd("/work/site", "vendor/docs/");
	 *   return added ? "excluded" : "already excluded";
	 * });
	 * ```
	 */
	readonly infoExcludeAdd: (
		cwd: string,
		pattern: string,
	) => Effect.Effect<boolean, GitCommandError | NotARepositoryError>;
	/**
	 * Mutating: `git lfs install [--local]` — installs the LFS filter, into the
	 * repository's own config when `options.local` is true.
	 */
	readonly lfsInstall: (
		cwd: string,
		options?: { readonly local?: boolean },
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git lfs fetch <remote> <ref>` — downloads the LFS objects
	 * `ref` references (network). `options.remote` defaults to `origin`.
	 */
	readonly lfsFetch: (
		cwd: string,
		options: { readonly remote?: string; readonly ref: string },
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git ls-remote --symref <remote> HEAD` (network) — the full ref the
	 * remote's `HEAD` points at (`refs/heads/main`), or `Option.none()` when
	 * the remote has no `HEAD` symref.
	 *
	 * The `ext::` and `fd::` transports are refused by default
	 * (`protocol.ext.allow=never`, `protocol.fd.allow=never`), even where your
	 * own config allows them: `ext::` runs its URL as a command, and an address
	 * often comes from data. Opt back in with run-option `config`
	 * (`Git.withRunOptions(effect, { config: { "protocol.ext.allow": "always" } })`),
	 * whose entries land after the pins and win; see `GitRunOptions`.
	 */
	readonly remoteHead: (
		cwd: string,
		remote: string,
	) => Effect.Effect<Option.Option<string>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git config [-f <file>] <key> <value>` — writes `value` for
	 * `key` into the repository config, or into `options.file` when given
	 * (e.g. `.gitmodules`).
	 *
	 * @remarks
	 * **The write is repository-LOCAL, always.** A bare
	 * `git config <key> <value>` writes the checkout's own `.git/config`, and
	 * this method emits no scope flag, so the setting applies to every later git
	 * command in that checkout and reaches nothing outside it. That asymmetry with
	 * `Git.configList` and `Git.configGet` — whose omitted `scope`
	 * means the MERGED read — is deliberate rather than an oversight: a read
	 * has a defensible "effective value" default, and a write does not. Writing
	 * global or system config would leak a setting onto a shared machine or a
	 * CI runner for every unrelated step in the job, so it is not offered here
	 * at all rather than hidden behind an option that is easy to pass by
	 * accident.
	 *
	 * The value never surfaces in an error: a failing `configSet` carries
	 * `<redacted>` in `GitCommandError.args` and `.message`, and the method's
	 * span annotates `key` and `file` only.
	 */
	readonly configSet: (
		cwd: string,
		key: string,
		value: string,
		options?: { readonly file?: string },
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git config [-f <file>] --add <key> <value>` — appends `value`
	 * to `key` without replacing the values it already has.
	 *
	 * @remarks
	 * Repository-local, like `configSet`, and the value is redacted the same
	 * way: never in an error, never in a span.
	 */
	readonly configAdd: (
		cwd: string,
		key: string,
		value: string,
		options?: { readonly file?: string },
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git init [--object-format=<f>] [--initial-branch=<b>] -- <path>`
	 * — creates an empty repository at `path`. `cwd` is only where git runs;
	 * `path` is resolved against it.
	 */
	readonly init: (
		cwd: string,
		path: string,
		options?: { readonly objectFormat?: "sha1" | "sha256"; readonly initialBranch?: string },
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git version` — the installed git's version. Fails `GitCommandError`
	 * with a `detail` when the output is not a recognisable version line.
	 */
	readonly version: (cwd: string) => Effect.Effect<GitVersion, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git add -- <paths...>` — stages `paths` in the index for
	 * the next commit.
	 *
	 * @remarks
	 * In a repository that holds submodules or nested repositories, this runs
	 * their programs: staging a gitlink path runs git inside that checkout,
	 * under its own configuration, so its `core.fsmonitor`, clean filters and
	 * `post-index-change` hook run (probed, git 2.56). Untrusted mode on the
	 * superproject reads none of that configuration: its fixed pins
	 * (`core.fsmonitor=false`, `core.hooksPath=/dev/null`) travel to the
	 * nested git, but the nested repository's own filters still run.
	 */
	readonly add: (
		cwd: string,
		paths: ReadonlyArray<string>,
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git diff --name-status -z [--relative] [--no-renames | --find-renames] [<base> | <base>...<head>]` —
	 * the changed paths with their status codes. `head` omitted diffs the
	 * working tree against `base`; `head` present diffs the merge-base range.
	 *
	 * @remarks
	 * `options.renames: false` passes `--no-renames`, so a rename reads as a `deleted` entry for the old path and an
	 * `added` one for the new, never one `renamed` entry with `oldPath`; `true` passes `--find-renames`; left out,
	 * `diff.renames` decides.
	 */
	readonly nameStatus: (
		cwd: string,
		options: {
			readonly base: string;
			readonly head?: string;
			readonly relative?: boolean;
			readonly renames?: boolean;
		},
	) => Effect.Effect<ReadonlyArray<NameStatusEntry>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git diff --name-only -z [--relative] [--ignore-submodules=<when>] [--no-renames | --find-renames]` — the
	 * unstaged working-tree paths.
	 *
	 * @remarks
	 * `options.renames` behaves as it does for {@link GitShape.changedFiles}.
	 *
	 * `options.ignoreSubmodules` passes `--ignore-submodules=<when>`
	 * ({@link GitIgnoreSubmodules}); left out, no flag is passed and git's
	 * config decides.
	 *
	 * **Nested repositories.** In a repository that holds submodules or nested
	 * repositories, this runs their programs: git reads each populated
	 * submodule's working tree (and that of any nested repository the index
	 * records as a gitlink) by running git there, under that repository's own
	 * configuration, so its `core.fsmonitor`, clean filters and
	 * `post-index-change` hook run (probed, git 2.56). Untrusted mode on the
	 * superproject reads none of that configuration; it stops the descent only
	 * through its read-set pin `diff.ignoreSubmodules=dirty`, and a weaker
	 * `ignoreSubmodules` passed here is raised to `"dirty"` under the mode so
	 * the pin holds. Pass `ignoreSubmodules: "all"` (or `"dirty"`) to start no
	 * process inside a submodule without the mode: a moved submodule checkout
	 * is then reported under `"dirty"` only, and nothing about submodules under
	 * `"all"`. An untracked nested repository is never entered.
	 */
	readonly unstagedChanges: (
		cwd: string,
		options?: {
			readonly relative?: boolean;
			readonly ignoreSubmodules?: GitIgnoreSubmodules;
			readonly renames?: boolean;
		},
	) => Effect.Effect<ReadonlyArray<string>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git diff --name-only -z [--relative] [--no-renames | --find-renames] --cached` — the staged paths.
	 *
	 * @remarks
	 * `options.renames` behaves as it does for {@link GitShape.changedFiles}.
	 *
	 * Outside a repository git refuses `--cached` as an unknown option (exit 129) without naming a repository, so a
	 * run that fails with exit 129 is followed by one `git rev-parse --absolute-git-dir` under the same run options:
	 * when git answers that there is no repository the call fails {@link NotARepositoryError}, and otherwise it fails
	 * with the diff's own {@link GitCommandError}. A successful diff spawns nothing more.
	 */
	readonly stagedChanges: (
		cwd: string,
		options?: { readonly relative?: boolean; readonly renames?: boolean },
	) => Effect.Effect<ReadonlyArray<string>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/** `git ls-files --others --exclude-standard -z [--full-name]` — the untracked paths. */
	readonly untrackedFiles: (
		cwd: string,
		options?: { readonly relative?: boolean },
	) => Effect.Effect<ReadonlyArray<string>, GitCommandError | NotARepositoryError>;
	/**
	 * `git ls-files --others --ignored --exclude-standard -z [--directory] [--full-name]`
	 * — the untracked paths git is ignoring, by `.gitignore`, `info/exclude`
	 * or `core.excludesFile`: the complement of `untrackedFiles` among the
	 * files the index does not hold.
	 *
	 * Paths are repository-root-relative unless `options.relative`, as for
	 * `untrackedFiles`. Every ignored file is listed, a wholly ignored tree
	 * (`node_modules/`) file by file; `options.directory` lists such a
	 * directory once, as `<dir>/`. A tracked file that matches an ignore
	 * pattern is not listed: it is not untracked. Nothing ignored is the
	 * empty array.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   return yield* git.ignoredFiles("/work/site", { directory: true }); // ["dist/", "node_modules/"]
	 * });
	 * ```
	 */
	readonly ignoredFiles: (
		cwd: string,
		options?: { readonly relative?: boolean; readonly directory?: boolean },
	) => Effect.Effect<ReadonlyArray<string>, GitCommandError | NotARepositoryError>;
	/**
	 * `git symbolic-ref --quiet --short refs/remotes/<remote>/HEAD` — the
	 * bare branch name, remote prefix stripped, or `Option.none` when the
	 * remote's HEAD is unset — run `git remote set-head` to set it.
	 */
	readonly defaultBranch: (
		cwd: string,
		options?: { readonly remote?: string },
	) => Effect.Effect<Option.Option<string>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git rev-parse --abbrev-ref HEAD` — the current branch name, or
	 * `Option.none` when `HEAD` is detached (the literal answer `"HEAD"`
	 * degrades to the typed absence rather than a fake branch name).
	 */
	readonly currentBranch: (
		cwd: string,
	) => Effect.Effect<Option.Option<string>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git rev-parse --show-toplevel` — the absolute repository root path, trimmed.
	 *
	 * @remarks
	 * The path is PHYSICAL: git resolves symlinks, so it need not match the
	 * spelling the caller reached the repository by (every macOS tmpdir:
	 * `/var` → `/private/var`). Bound an upward walk by it with
	 * `@effected/walker`'s `Walker.ascendWithin`, never `Walker.ascend`'s
	 * lexical `stopAt`. For identity across worktrees, use `commonDir`.
	 *
	 * In code that can run inside a git hook, pass
	 * `{ ignoreRepositoryEnv: true }` ({@link GitLocateOptions}): under an
	 * inherited `GIT_DIR`, git answers `cwd` itself as the toplevel.
	 */
	readonly repoRoot: (
		cwd: string,
		options?: GitLocateOptions,
	) => Effect.Effect<string, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git rev-parse --path-format=absolute --git-common-dir` — the absolute,
	 * symlink-resolved directory a repository shares with all of its linked
	 * worktrees, with git's terminating newline removed.
	 *
	 * @remarks
	 * Repository identity that holds across worktrees: every checkout of one
	 * repository — the main worktree, any subdirectory, any linked worktree,
	 * and any path reached through a symlink — answers the same string, so two
	 * results compare with `===`. `repoRoot` cannot serve here, because each
	 * worktree has its own toplevel. A bare repository answers its own
	 * directory. Only git's terminating newline is removed, so a path ending in
	 * whitespace keeps it.
	 *
	 * Needs git 2.31 or later. An older git echoes the unknown
	 * `--path-format` flag and exits 0; that answer fails as a
	 * `GitCommandError` (`kind: "failed"`) rather than passing as an identity.
	 *
	 * Inside a git hook, pass `{ ignoreRepositoryEnv: true }`
	 * ({@link GitLocateOptions}): under an inherited `GIT_DIR`, git answers
	 * the hook's repository whatever `cwd` is.
	 */
	readonly commonDir: (
		cwd: string,
		options?: GitLocateOptions,
	) => Effect.Effect<string, GitCommandError | NotARepositoryError>;
	/**
	 * `git rev-parse --absolute-git-dir` — the absolute, symlink-resolved
	 * repository directory THIS checkout uses, with git's terminating newline
	 * removed: `<root>/.git` in a main worktree,
	 * `<common>/worktrees/<name>` in a linked worktree, and
	 * `<superproject>/.git/modules/<name>` in a submodule whose `.git` is a
	 * gitfile.
	 *
	 * @remarks
	 * The per-checkout sibling of `commonDir`: the two answers are equal in a
	 * main worktree and differ in a linked one, where this directory holds the
	 * checkout's own `HEAD`, index and `config.worktree` while `commonDir`
	 * holds the refs and objects every worktree shares. Read state files
	 * through `git rev-parse --git-path` rather than joining onto this path:
	 * some (`info/exclude`, `hooks`) live in the common directory. Only git's
	 * terminating newline is removed, so a path ending in whitespace keeps it.
	 *
	 * Inside a git hook, pass `{ ignoreRepositoryEnv: true }`
	 * ({@link GitLocateOptions}), as for `commonDir`.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   const own = yield* git.gitDir("/work/site-feature");
	 *   const shared = yield* git.commonDir("/work/site-feature");
	 *   return own === shared ? "main worktree" : "linked worktree";
	 * });
	 * ```
	 */
	readonly gitDir: (
		cwd: string,
		options?: GitLocateOptions,
	) => Effect.Effect<string, GitCommandError | NotARepositoryError>;
	/**
	 * A cheap {@link GitStamp} of the checkout at `cwd`: the commit `HEAD` resolves to, the refname it points at, and
	 * the stat of the checkout's index file. Two stamps that differ mean `HEAD` or the index moved between the reads;
	 * meant for a cache key (`Equal.equals`, or a `Map` keyed by `GitStamp.key`).
	 *
	 * @remarks
	 * One `git rev-parse` ({@link GitCommand.stamp}) answers the index path, the commit and the refname, then one stat
	 * of the index through the `FileSystem` `Git.layer` was built with (the member's `R` stays `never`). An unborn
	 * branch costs one more process, `git symbolic-ref --quiet HEAD`, for the branch name. The index read is the
	 * checkout's own: a linked worktree's index, not the main worktree's, and `GIT_INDEX_FILE`'s when that is set.
	 * Nothing is written, and no lock is taken.
	 *
	 * Pass the {@link GitLocateOptions} you located the repository with, so the stamp reads the same one: under
	 * `{ ignoreRepositoryEnv: true }` both processes run with the repository variables removed, as `gitDir` and
	 * `treeIdentity` do, so an inherited `GIT_DIR` (a git hook's) no longer chooses the repository and
	 * `GIT_INDEX_FILE` no longer chooses the index: the checkout found from `cwd` answers with its own index.
	 *
	 * It does not see an unstaged edit, an untracked file, a configuration change or any ref but the one `HEAD`
	 * points at, and a `git status` that refreshes the index moves it with nothing staged changing. The index part is
	 * stat data: a same-size rewrite in the same millisecond on the same inode reads as unchanged. Both are spelled
	 * out on {@link GitStamp}. Needs git 2.31 or later; an older git fails as a `GitCommandError` (`kind: "failed"`).
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * const cache = new Map<string, ReadonlyArray<string>>();
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   const { key } = yield* git.stamp("/work/site");
	 *   const hit = cache.get(key);
	 *   if (hit !== undefined) return hit;
	 *   const files = (yield* git.lsFiles("/work/site")).map((entry) => entry.path);
	 *   cache.set(key, files);
	 *   return files;
	 * });
	 * ```
	 */
	readonly stamp: (
		cwd: string,
		options?: GitLocateOptions,
	) => Effect.Effect<GitStamp, GitCommandError | NotARepositoryError>;
	/**
	 * `git rev-parse --show-toplevel --path-format=absolute --git-common-dir` —
	 * the {@link TreeIdentity} of the working tree holding `cwd`, in one spawn,
	 * or `Option.none` when `cwd` is in no working tree.
	 *
	 * @remarks
	 * `Option.none` covers both a directory outside any repository and one in a
	 * repository with no working tree (a bare repository, or inside `.git`).
	 * Both paths are git's physical answers, so no realpath step is needed to
	 * compare two identities; relate them with {@link TreeIdentity.relation}.
	 * Only git's terminating newlines are removed. Needs git 2.31 or later; an
	 * older git fails as a `GitCommandError` (`kind: "failed"`).
	 *
	 * Inside a git hook, pass `{ ignoreRepositoryEnv: true }`
	 * ({@link GitLocateOptions}): under an inherited `GIT_DIR`, git reports
	 * `cwd` itself as the toplevel.
	 */
	readonly treeIdentity: (
		cwd: string,
		options?: GitLocateOptions,
	) => Effect.Effect<Option.Option<TreeIdentity>, GitCommandError>;
	/**
	 * The current branch's upstream (`branch.<name>.remote` +
	 * `branch.<name>.merge`) with its tracking state, or `Option.none` when
	 * there is none to report.
	 *
	 * @remarks
	 * Two spawns: `git symbolic-ref --quiet HEAD`, then
	 * `git for-each-ref --format=… <branch ref>` (see
	 * {@link GitCommand.upstream}). `Option.none` when `HEAD` is detached,
	 * when the branch is unborn, and when no upstream is configured. An
	 * upstream whose ref was deleted is still reported, with `gone: true`,
	 * where `git rev-parse @{upstream}` would fail as an unknown revision.
	 * `UpstreamBranch.name` is the same string
	 * `git rev-parse --abbrev-ref @{upstream}` answers. For a branch that is
	 * not checked out, use {@link GitShape.upstreamOf}.
	 */
	readonly upstream: (
		cwd: string,
	) => Effect.Effect<Option.Option<UpstreamBranch>, GitCommandError | NotARepositoryError>;
	/**
	 * The upstream of the local branch named `branch`, checked out or not, as
	 * a {@link BranchUpstream}: the remote, the tracking ref, whether that ref
	 * exists (`gone` is `false`) and how far the two have diverged.
	 *
	 * @remarks
	 * One spawn, `git for-each-ref --format=… refs/heads/<branch>`, so git
	 * itself applies `branch.<name>.remote`, `branch.<name>.merge` and the
	 * remote's fetch refspec. Nothing is fetched: the counts are against the
	 * tracking ref as last fetched. `branch` is a short name (`main`); a full
	 * refname names no branch here.
	 *
	 * `Option.none` when no upstream is configured, when the remote's fetch
	 * refspec does not cover the configured branch (a single-branch clone's
	 * other branches), and when there is no such local branch, whatever the
	 * remote holds: probe `refs/remotes/<remote>/<branch>` with `refExists`
	 * then.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect, Option } from "effect";
	 *
	 * // The ref to diff against: the upstream when the local branch is only behind it, else the local branch.
	 * const freshBase = (cwd: string, base: string) =>
	 *   Effect.gen(function* () {
	 *     const git = yield* Git;
	 *     const upstream = yield* git.upstreamOf(cwd, base);
	 *     return Option.match(upstream, {
	 *       onNone: () => base,
	 *       onSome: ({ ref, gone, ahead }) => (!gone && ahead === 0 ? ref : base),
	 *     });
	 *   });
	 * ```
	 */
	readonly upstreamOf: (
		cwd: string,
		branch: string,
	) => Effect.Effect<Option.Option<BranchUpstream>, GitCommandError | NotARepositoryError>;
	/**
	 * `git config [--<scope>] --get <key>` — the trimmed value, or `Option.none`
	 * when the key is unset.
	 *
	 * @remarks
	 * With no `scope` this reads the MERGED configuration, so a globally set key
	 * answers here even when this repository declares nothing. Pass
	 * `{ scope: "local" }` to ask what this checkout itself declares — see
	 * `Git.configList` for why the distinction matters.
	 *
	 * A scoped read skips includes: git turns `--includes` off under a scope
	 * flag, so `{ scope: "global" }` misses a key the user keeps in a file their
	 * global config `[include]`s or `[includeIf]`s. Read
	 * {@link GitShape.configListWithScope} to filter by scope with includes
	 * followed.
	 */
	readonly configGet: (
		cwd: string,
		key: string,
		options?: { readonly scope?: GitConfigScope },
	) => Effect.Effect<Option.Option<string>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git remote get-url <remote>` — the trimmed URL with `insteadOf` applied, or
	 * the URL as configured with `{ asWritten: true }`; `Option.none` when the
	 * remote has none.
	 *
	 * @remarks
	 * By default, the URL as git would fetch from it: `git remote get-url`
	 * applies the `url.<base>.insteadOf` rewrites in effect (probed against
	 * git 2.56), so a remote added as `gh:me/repo` under an `insteadOf = gh:`
	 * rule reads `https://github.com/me/repo` here, and a global rewrite (an
	 * ssh route, a CI token route) changes every remote's answer.
	 *
	 * `asWritten: true` reads `remote.<remote>.url` as configured instead
	 * (`git config --get-all`, every scope merged), with no rewrite: the first
	 * value after the last empty one, the one `get-url` starts from, since an
	 * empty `url =` clears every URL before it. The right source for anything
	 * persisted or compared with a declared URL, across machines whose rewrite
	 * rules differ. `Option.none` when no URL is left: no value, or an empty
	 * one last (where `get-url` falls back to printing the remote's name, as
	 * git uses a remote with no URL as its own address). It reads the
	 * configuration only, so a remote defined by a legacy `.git/remotes/` or
	 * `.git/branches/` file reads `Option.none`.
	 */
	readonly remoteUrl: (
		cwd: string,
		options?: { readonly remote?: string; readonly asWritten?: boolean },
	) => Effect.Effect<Option.Option<string>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git log -1 --format=%H%x00%G?%x00%B <ref>` — a single commit's sha,
	 * signature verdict and raw (untrimmed) message. `ref` defaults to `HEAD`.
	 */
	readonly commitInfo: (
		cwd: string,
		ref?: string,
	) => Effect.Effect<CommitInfo, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git log -z --format=... --name-only [flags] [-- pathspec]` — the commit
	 * history reachable from `HEAD`, newest first, each entry carrying its sha,
	 * both dates, its author identity and the paths it touched. The full argv,
	 * flag by flag, is on `GitCommand.log`.
	 *
	 * @remarks
	 * Scoped by `paths` (a git pathspec, relative to `cwd`) and, with
	 * `follow: true`, walked ACROSS renames — git's `--follow`, which requires
	 * exactly one path and is refused pre-spawn as a `"refused"`
	 * `GitCommandError` otherwise. `limit` becomes `--max-count`, so
	 * `limit: 0` is the empty listing rather than the whole history. A merge
	 * commit contributes an entry with EMPTY `paths` unless
	 * `firstParentDiffMerges` is set, which asks git for the first-parent diff
	 * and so lists a merge that actually changed something (a conflict
	 * resolution) while still hiding one TREESAME to its first parent.
	 * **`follow: true` and merge commits do not combine**: `--follow`
	 * linearizes the walk and drops merges outright (probed against git 2.54),
	 * so a followed listing is not a superset of the unfollowed one — it trades
	 * the merges away for the pre-rename history.
	 *
	 * An unborn `HEAD` and a pathspec no commit ever touched are both the
	 * EMPTY listing, not a failure — which is why `UnknownRefError` is absent
	 * from this member's error union while every other read carries it. This
	 * is the one read whose result depends on the ORDER of history rather than
	 * a single tree, and the one that decodes dates: see `CommitLogEntry` for
	 * what the UTC decoding does and does not preserve.
	 */
	readonly log: (
		cwd: string,
		options?: {
			/** A git pathspec scoping the walk; `--follow` requires exactly one entry. */
			readonly paths?: ReadonlyArray<string>;
			/** Follow the single path across renames (git's `--follow`). Default `false`. */
			readonly follow?: boolean;
			/** `--max-count`: at most this many commits. `0` is the empty listing. */
			readonly limit?: number;
			/** `--diff-merges=first-parent`: give merge commits a path listing. Default `false`. */
			readonly firstParentDiffMerges?: boolean;
			/**
			 * Rename detection for each commit's path listing: `false` passes `--no-renames`, so a move lists both its
			 * old and new path (with detection on, only the new one); `true` passes `--find-renames`; left out, neither
			 * is passed and `diff.renames` decides. `false` with `follow: true` is refused typed before any spawn:
			 * `--follow` needs rename detection, and git (2.56) accepts the pair but keeps detecting renames, listing
			 * only the new path, so the walk would silently not do what `renames: false` asks.
			 */
			readonly renames?: boolean;
		},
	) => Effect.Effect<ReadonlyArray<CommitLogEntry>, GitCommandError | NotARepositoryError>;
	/**
	 * `git status --porcelain -z --untracked-files=<mode>` — the working tree's
	 * porcelain status listing, one {@link StatusEntry} per change.
	 *
	 * `options.untrackedFiles` defaults to `"all"`: one `??` entry per
	 * untracked file, so a caller that turns entries into file changes never
	 * meets a collapsed directory. Pass `"normal"` for git's own collapsing
	 * listing (cheaper on a large untracked tree) or `"no"` to omit untracked
	 * files. The flag is always passed, so the caller's
	 * `status.showUntrackedFiles` config never changes the untracked axis;
	 * other config, such as `status.renames`, still applies.
	 *
	 * **Never build a commit from `"normal"` entries.** Under `"normal"` a
	 * directory holding only untracked files is ONE `?? dir/` entry, and
	 * reading it as a file fails: silk-release-action's release commit died on
	 * `.changeset/pre/` this way on its first prerelease. See
	 * {@link StatusEntry} for the trailing-slash rule under each mode.
	 */
	readonly status: (
		cwd: string,
		options?: {
			/** git's `--untracked-files` mode. Default `"all"`. */
			readonly untrackedFiles?: GitUntrackedFilesMode;
		},
	) => Effect.Effect<ReadonlyArray<StatusEntry>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git ls-remote [--heads] [--tags] [--symref] <remote> [<patterns>...]` —
	 * the refs `remote` advertises, as {@link LsRemoteEntry} values, optionally
	 * filtered to branch heads and/or tags and/or shell-glob patterns. With
	 * `symref`, a symbolic ref's entry carries the ref it points at, so
	 * `lsRemote(cwd, url, { symref: true, patterns: ["HEAD"] })` answers a
	 * remote's default branch (the `HEAD` entry's `symref`) and its object
	 * format (the length of any entry's `sha`) in one spawn, before any
	 * repository exists to fetch into. A remote with no commits lists nothing.
	 *
	 * The one read that talks to the NETWORK. Auth failure and an unreachable
	 * remote stay {@link GitCommandError} deliberately — no consumer branches
	 * on them, so they carry no dedicated type. The validate-before-mutate
	 * consumer story: look for the wanted ref in the listing, and on a miss
	 * hand the entries to `LsRemoteEntry.nearMatches` for a suggestion (the
	 * monorepo-prefixed-tag case, `effect@<ref>`). `remote` may be a URL; an
	 * embedded credential never surfaces in an error value.
	 *
	 * git matches each pattern against the END of a refname at a `/`, so a
	 * bare `pkg@1.0.0` also lists `refs/tags/@scope/pkg@1.0.0`. To ask whether
	 * one tag exists, pass it qualified (`refs/tags/<tag>`) or compare each
	 * entry's `LsRemoteEntry.shortName` exactly; this is the bug
	 * `@changesets/git` 4.0.2 fixed in `remoteTagExists`.
	 *
	 * A failure git reports as an access refusal carries
	 * `GitCommandError.access` (`"authentication"`, `"not-found"` or
	 * `"unreachable"`); every other failure leaves it unset. The run never
	 * prompts: credentials, askpass and ssh `BatchMode` are all pinned off.
	 *
	 * The `ext::` and `fd::` transports are refused by default
	 * (`protocol.ext.allow=never`, `protocol.fd.allow=never`), even where your
	 * own config allows them: `ext::` runs its URL as a command, and an address
	 * often comes from data. Opt back in with run-option `config`
	 * (`Git.withRunOptions(effect, { config: { "protocol.ext.allow": "always" } })`),
	 * whose entries land after the pins and win; see `GitRunOptions`.
	 */
	readonly lsRemote: (
		cwd: string,
		remote: string,
		options?: {
			readonly heads?: boolean;
			readonly tags?: boolean;
			readonly patterns?: ReadonlyArray<string>;
			readonly symref?: boolean;
		},
	) => Effect.Effect<ReadonlyArray<LsRemoteEntry>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git remote add <name> <url>` — registers a new remote.
	 * `url`'s embedded credential (if any) never surfaces in an error value,
	 * and the method's span annotates `name` only.
	 *
	 * The `ext::` and `fd::` transports are pinned to `never` here as on the
	 * members that connect, with the same run-option `config` opt-out;
	 * `git remote add` itself never connects, so the pin changes nothing today.
	 */
	readonly remoteAdd: (
		cwd: string,
		name: string,
		url: string,
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git remote remove <name>` — deletes a remote, its
	 * remote-tracking refs and its configuration. A missing remote fails
	 * loudly as {@link GitCommandError} — probe with `remoteUrl` first when
	 * idempotency is wanted.
	 */
	readonly remoteRemove: (
		cwd: string,
		name: string,
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git remote set-url <name> <url>` — rewrites a remote's fetch
	 * URL. `url`'s embedded credential (if any) never surfaces in an error
	 * value, and the method's span annotates `name` only.
	 */
	readonly remoteSetUrl: (
		cwd: string,
		name: string,
		url: string,
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git stash push [--include-untracked] [-m <message>] [-- <paths>...]`
	 * — saves the working-tree (and index) state onto the stash stack and
	 * resets the tree to `HEAD`.
	 */
	readonly stashPush: (
		cwd: string,
		options?: {
			readonly message?: string;
			readonly includeUntracked?: boolean;
			readonly paths?: ReadonlyArray<string>;
		},
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git stash pop [stash@{n}]` — applies a stash entry
	 * (`options.index`, default the latest) and drops it on success.
	 *
	 * The two branchable failures are typed: {@link DirtyWorktreeError} when
	 * local changes would be overwritten (the tree is untouched), and
	 * {@link MergeConflictError} when the apply stopped on conflicts — in
	 * that case the stash entry is KEPT, and the caller owns resolving. A
	 * non-integer index is refused typed before any spawn.
	 */
	readonly stashPop: (
		cwd: string,
		options?: { readonly index?: number },
	) => Effect.Effect<
		void,
		GitCommandError | NotARepositoryError | UnknownRefError | MergeConflictError | DirtyWorktreeError
	>;
	/**
	 * Mutating: `git stash apply [stash@{n}]` — applies a stash entry and
	 * keeps it on the stack. Fails exactly like `stashPop`
	 * ({@link DirtyWorktreeError} / {@link MergeConflictError} are the
	 * branchable shapes).
	 */
	readonly stashApply: (
		cwd: string,
		options?: { readonly index?: number },
	) => Effect.Effect<
		void,
		GitCommandError | NotARepositoryError | UnknownRefError | MergeConflictError | DirtyWorktreeError
	>;
	/**
	 * Mutating: `git stash drop [stash@{n}]` — deletes a stash entry
	 * (`options.index`, default the latest) without applying it.
	 */
	readonly stashDrop: (
		cwd: string,
		options?: { readonly index?: number },
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git stash list -z --format=%gd%x1f%H%x1f%gs` — every stash entry as a
	 * {@link StashEntry} (reflog selector, sha, subject). The entry's
	 * position in the returned array IS its current index — `entries[2]` is
	 * `stash@{2}` — which is what the index-taking stash methods consume.
	 */
	readonly stashList: (
		cwd: string,
	) => Effect.Effect<ReadonlyArray<StashEntry>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git branch --list [--remotes | --all]` — every branch as a
	 * {@link BranchEntry} (short name, tip sha, current marker), via the
	 * NUL-separated for-each-ref format. `all` wins when both flags are set.
	 */
	readonly branchList: (
		cwd: string,
		options?: { readonly remotes?: boolean; readonly all?: boolean },
	) => Effect.Effect<ReadonlyArray<BranchEntry>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git tag [--force] [-m <message>] <name> [<ref>]` — creates a
	 * lightweight tag at `options.ref` (default `HEAD`), or an annotated one
	 * when `options.message` is given. An existing tag fails loudly unless
	 * `options.force` is set.
	 */
	readonly tagCreate: (
		cwd: string,
		name: string,
		options?: { readonly ref?: string; readonly message?: string; readonly force?: boolean },
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/** Mutating: `git tag --delete <name>` — deletes a local tag. */
	readonly tagDelete: (
		cwd: string,
		name: string,
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git tag --list [<pattern>]` — tag names, optionally filtered by a
	 * shell-glob `options.pattern`.
	 */
	readonly tagList: (
		cwd: string,
		options?: { readonly pattern?: string },
	) => Effect.Effect<ReadonlyArray<string>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git for-each-ref [<patterns>...]` — every matching ref as a
	 * {@link RefEntry} (full refname, sha, object type), via this package's
	 * fixed `%(refname)%00%(objectname)%00%(objecttype)` format.
	 */
	readonly forEachRef: (
		cwd: string,
		options?: { readonly patterns?: ReadonlyArray<string> },
	) => Effect.Effect<ReadonlyArray<RefEntry>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git rev-list [--max-count=<n>] [--first-parent] <ref>` — the commit
	 * shas reachable from `ref` (which may be a range, `main..feat`), newest
	 * first. A non-integer `options.limit` is refused typed before any spawn.
	 */
	readonly revList: (
		cwd: string,
		ref: string,
		options?: { readonly limit?: number; readonly firstParent?: boolean },
	) => Effect.Effect<ReadonlyArray<string>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git commit [--all] [--allow-empty] [--amend] [--author=<author>] [--gpg-sign | --no-gpg-sign] -m <message>`
	 * — records a commit. The message rides argv; committer identity comes
	 * from the caller's ENVIRONMENT (the pins this service applies are the
	 * locale and the non-interactive set — never an identity), and
	 * `options.author` is the explicit `--author=`
	 * override. "Nothing to commit" fails loudly as {@link GitCommandError}.
	 *
	 * @remarks
	 * `options.sign` decides signing whatever the repository's config says:
	 * `true` signs (`--gpg-sign`, with the configured `user.signingKey` and
	 * `gpg.format`), `false` never signs (`--no-gpg-sign`, over a
	 * `commit.gpgSign`), and left out, git's config decides. A signature that
	 * could not be made fails typed as {@link SigningFailedError}, with no
	 * commit written, so a caller can tell "signing is not set up" from any
	 * other failure. The signing key and program come from config: read them
	 * from the user's scopes with `configListWithScope` (a scoped `configGet`
	 * skips the user's `[include]` files) and pass them with
	 * `Git.withRunOptions({ config })` to sign in a checkout whose own config
	 * is not trusted. Pass every program key, `gpg.program`,
	 * `gpg.openpgp.program`, `gpg.x509.program` and `gpg.ssh.program`: git
	 * keeps whichever of the first two it reads last, and untrusted mode pins
	 * each one the repository sets to your value for that same key or git's
	 * default (see `GitRunOptions.config`).
	 *
	 * @example
	 * ```ts
	 * import { Git, SigningFailedError } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   yield* git.commit("/work/notes", "docs: record the decision", { sign: true });
	 * }).pipe(
	 *   Effect.catchTag("SigningFailedError", (error: SigningFailedError) =>
	 *     Effect.logError(`signing is required and is not set up: ${error.stderr}`),
	 *   ),
	 * );
	 * ```
	 */
	readonly commit: (
		cwd: string,
		message: string,
		options?: {
			readonly all?: boolean;
			readonly allowEmpty?: boolean;
			readonly amend?: boolean;
			readonly author?: string;
			readonly sign?: boolean;
		},
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError | SigningFailedError>;
	/**
	 * `git diff --binary <ref>` over the whole working tree, untracked files included — the working tree's changes
	 * against `ref` as a patch {@link GitShape.apply} replays in another checkout, read without touching this one.
	 *
	 * @remarks
	 * The patch holds every tracked change (staged or not, deletions included) and every untracked file git does not
	 * ignore, as a new file, under the `options.include` roots and outside the `options.exclude` patterns. Binary files travel as git binary patches and
	 * text as its raw bytes, which is why the answer is a `Uint8Array`: a file that is not UTF-8 would not survive a
	 * string. No change at all is an empty array. Paths are relative to the work tree's root wherever `cwd` is in it.
	 *
	 * **The checkout is not touched.** An untracked file only enters a diff through an intent-to-add index entry,
	 * and `git add --intent-to-add` writes the index. This member copies the index to a temporary file, points
	 * `GIT_INDEX_FILE` at the copy for its two spawns (`add --intent-to-add`, then `diff`) and removes the copy when
	 * it ends. The real index is only ever read, so it stays byte-identical. The one write in the repository's
	 * directory is git's empty blob (`e69de29b…`, the object every intent-to-add entry names, the same in every
	 * repository), added to the object database once if it is missing; no file's content is stored, and
	 * `core.splitIndex=false` keeps git from writing a shared index file beside the copy. The patch reflects the
	 * index as it was at the copy.
	 *
	 * Each `exclude` entry is a glob relative to the work tree's root, where `*` stops at `/` and `**` crosses it:
	 * `**\/index.md` leaves out every `index.md`, `docs` the directory and everything under it. An exclude pattern
	 * that is empty or holds a newline or NUL is refused typed before any spawn.
	 *
	 * Each `include` entry is a root: a path relative to the work tree's root, matched literally (`*`, `?` and `[`
	 * are ordinary characters), naming a file or a directory and everything under it. Left out, the whole work tree
	 * is carried. Include narrows first and exclude subtracts from what it kept: a path travels only when it is under
	 * some root and matches no exclude pattern, so a path the caller did not name never travels. The list fails
	 * closed, typed before any spawn: an empty `include` is refused rather than read as "everything", and so is a
	 * root that is not a plain relative path (empty, absolute, holding a newline or NUL, or with an empty, `.` or
	 * `..` segment; one trailing `/` is allowed), which git would otherwise match against nothing. A rename across a
	 * root's edge travels as the half inside it: a file moved into a root is a new file, and the deletion outside
	 * it is not in the patch. A root that matches nothing is an empty patch, not a failure.
	 *
	 * An index holding unmerged entries (a conflict not yet resolved, whatever stopped there) fails typed as
	 * {@link UnmergedPathsError} with the paths, before anything is written: their working copies hold conflict
	 * markers, which would otherwise ship as ordinary lines.
	 *
	 * **Nested repositories.** An untracked directory that is itself a git repository (a clone made inside the work
	 * tree, not a submodule) is recorded by the intent-to-add step as a gitlink, so the patch carries it as
	 * `new file mode 160000` with that repository's `HEAD` commit, never its files; applying it adds a gitlink to
	 * the other checkout's index (with `index` or `threeWay`), not the content. Exclude such a directory when its
	 * files are not part of the change.
	 *
	 * The patch format is pinned against configuration (no colour, external diff or textconv, `a/` and `b/`
	 * prefixes, root-relative paths, rename detection on, full blob ids), so `apply` reads it whatever the user's
	 * `diff.*` settings. Under `Git.withRunOptions` both spawns carry the run options, `untrusted: true` included:
	 * under the mode no fsmonitor, hook or repository filter runs, so a file a repository's clean filter would
	 * rewrite is diffed as it is on disk.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * // Carry an agent's edits onto origin/main in a fresh worktree, leaving the checkout as it was.
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   const patch = yield* git.workTreePatch("/work/notes", "HEAD", {
	 *     include: ["notes", "journal"],
	 *     exclude: ["**\/index.md", "**\/log.md"],
	 *   });
	 *   yield* git.worktreeAdd("/work/notes", "/tmp/submit", { ref: "origin/main", detach: true });
	 *   yield* git.apply("/tmp/submit", patch, { threeWay: true });
	 * });
	 * ```
	 */
	readonly workTreePatch: (
		cwd: string,
		ref: string,
		options?: { readonly include?: ReadonlyArray<string>; readonly exclude?: ReadonlyArray<string> },
	) => Effect.Effect<Uint8Array, GitCommandError | NotARepositoryError | UnknownRefError | UnmergedPathsError>;
	/**
	 * {@link GitShape.workTreePatch}, answered with one {@link GitPatchEntry} per file the patch covers: its path,
	 * what happens to it, and the id of the blob the patch produces there (`postimage`).
	 *
	 * @remarks
	 * The arguments, the patch and the failures are `workTreePatch`'s own. The entries are read from the patch's
	 * headers (the pure `GitPatch.entries`), so each `postimage` is the id git computed for the working file as it
	 * wrote the patch. Comparing it with {@link GitShape.hashFile} of a file elsewhere says whether that file
	 * already holds exactly what the patch would write, with nothing applied.
	 *
	 * git writes no blob ids for a file whose content the patch leaves alone (a mode-only change, a rename with no
	 * edit). For those this member reads the tree at `ref` once and fills `preimage` and `postimage` with the blob
	 * the file already is, so every entry but a deletion carries a `postimage`. A deletion produces no blob and
	 * has none.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect, Option } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   const { entries } = yield* git.workTreePatchEntries("/work/notes", "HEAD");
	 *   // Which files of another checkout already hold what the patch would write.
	 *   return yield* Effect.filter(entries, (entry) =>
	 *     Effect.map(git.hashFile("/tmp/other", entry.path), (id) => Option.getOrUndefined(id) === entry.postimage),
	 *   );
	 * });
	 * ```
	 */
	readonly workTreePatchEntries: (
		cwd: string,
		ref: string,
		options?: { readonly include?: ReadonlyArray<string>; readonly exclude?: ReadonlyArray<string> },
	) => Effect.Effect<WorkTreePatch, GitCommandError | NotARepositoryError | UnknownRefError | UnmergedPathsError>;
	/**
	 * What a forced move of the work tree to `ref` (`git checkout -f <ref>`, `git reset --hard <ref>`) would replace or
	 * remove that cannot be got back from `HEAD`: an {@link OverwriteEntry} per path, sorted by path. Empty means the
	 * move loses nothing. Paths are relative to the work tree's root wherever `cwd` is in it.
	 *
	 * @remarks
	 * Read without touching anything: `ls-tree` of `HEAD` and of `ref`, the staged and unstaged changes with rename
	 * detection off, the untracked and ignored listings, then an `lstat` of each path the move would write or remove
	 * and of its parents, on the host. Every tracked change is reported as `"modified"`, since the move resets them
	 * all; an unborn `HEAD` tracks nothing, so a staged new file is one too.
	 *
	 * **What the result names.** Every entry carries a `reason` ({@link OverwriteEntry}), and a path is named once,
	 * under the first of these that finds it:
	 *
	 * 1. A tracked change: `"modified"`, a local edit to a file `ref` removes included.
	 * 2. A changed submodule: `"submodule-modified"`, for a gitlink whose checked-out commit moved or whose work
	 *    tree holds changes or untracked files. It costs one more `git diff-files`, which runs git inside each
	 *    submodule. Under untrusted mode that descent is not made (the mode raises it to `dirty`), so only a
	 *    submodule whose commit moved is named. `options.submodules: false` leaves the case out, for a caller that
	 *    counts only what the move itself writes.
	 * 3. A path `ref` removes: a parent of it that is no longer a directory is a `"kind-change"` (a symbolic link
	 *    where the tracked directory was, `found: "symlink"`), and the path itself a `"fold-collision"` or
	 *    `"unreadable"` as for a written path.
	 * 4. A path `ref` writes (its entry differs from `HEAD`'s): the cases the next paragraph describes, and
	 *    `"untracked-parent"` or `"ignored-parent"` for the outermost real directory above it that `HEAD` does not
	 *    track under exactly that name, whatever it holds. git itself checks out into such a directory without a
	 *    word, so `options.untrackedParents: false` leaves the case out, for a caller that means to write beside
	 *    the user's own files.
	 *
	 * For each path whose entry differs between `HEAD` and `ref` and that `ref` tracks, the filesystem is asked
	 * rather than the names compared, so the volume's own folding applies. A parent the move needs as a directory
	 * that is a file or a link `HEAD` does not track there is a `"kind-change"`. At the path itself, anything `HEAD`
	 * does not track under that kind is reported: an `"untracked"` or `"ignored"` file or link, or a
	 * `"kind-change"` when `ref` puts a file, link or submodule where a directory is, unless that directory is one
	 * `HEAD` tracks and holds nothing untracked or ignored. A new submodule over an existing directory is no loss:
	 * git leaves the directory's content where it is.
	 *
	 * **Links are never followed.** Every lookup is an `lstat`, so a symbolic link where the move needs a directory
	 * is reported as a `"kind-change"` with `found: "symlink"`, and nothing behind a link is looked at.
	 *
	 * **Folding.** When `lstat` finds an entry but the parent's listing holds no entry spelled exactly so, the name
	 * collides only under the volume's case or Unicode folding (`README.md` against `Readme.md` on APFS or NTFS), and
	 * the entry is a `"fold-collision"` with `onDisk` naming the listed spelling. The volume decides, not
	 * `core.ignorecase`, which can be wrong for a repository copied between volumes; `core.precomposeunicode` is
	 * read so a decomposed spelling git itself reads as the precomposed one is not reported. It is read as git reads
	 * a boolean (`git config --type=bool`): `yes`, `on`, `1` and a bare key are true. A value git refuses as no
	 * boolean fails the member as a `GitCommandError`, as git itself fails on it. A lookup that fails
	 * other than by absence is `"unreadable"`: what cannot be checked is reported, never assumed safe.
	 *
	 * Under `Git.withRunOptions` every spawn carries the run options, `untrusted: true` included.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * // Move the checkout onto origin/main only when nothing there would be lost.
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   const lost = yield* git.wouldOverwrite("/work/notes", "origin/main");
	 *   if (lost.length > 0) return lost.map((entry) => `${entry.reason}: ${entry.path}`);
	 *   yield* git.reset("/work/notes", { mode: "hard", ref: "origin/main" });
	 *   return [];
	 * });
	 * ```
	 */
	readonly wouldOverwrite: (
		cwd: string,
		ref: string,
		options?: { readonly untrackedParents?: boolean; readonly submodules?: boolean },
	) => Effect.Effect<ReadonlyArray<OverwriteEntry>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git apply [--3way] [--index] [--check] [-R]` — applies `patch` (a {@link GitShape.workTreePatch}
	 * answer, or any `git diff` output) to the working tree at `cwd`, and with `options.index` to the index as well.
	 * With `options.check` it writes nothing and only answers whether the patch would apply.
	 *
	 * @remarks
	 * git applies a patch all or nothing. A patch some part of which does not apply fails typed as
	 * {@link PatchDoesNotApplyError}, the paths git named, with nothing written. `options.threeWay` (`--3way`) falls
	 * back, file by file, to a three-way merge against the preimage blobs the patch names, which must be in this
	 * repository (a worktree of the repository the patch was read in has them); a merge that conflicts fails typed as
	 * {@link ApplyConflictError} with the conflicted paths, after git has written every file, conflict markers
	 * included. `threeWay` implies `index`, as git's rule: the applied files are staged, the conflicted ones at
	 * stages 1 to 3. A patch git cannot parse is a {@link GitCommandError}; an empty patch applies nothing and
	 * spawns nothing.
	 *
	 * `options.check` (`--check`) asks without writing: success means the patch would apply, and the same two typed
	 * errors say why it would not, with the working tree and the index untouched either way. With `threeWay` too, a
	 * patch that would merge with conflicts fails as {@link ApplyConflictError}, though git itself exits 0 for it.
	 * `options.reverse` (`-R`) applies the patch backwards, undoing it. The two together answer "is this patch
	 * already applied here": a patch whose reversal would apply is one whose changes the working tree holds.
	 *
	 * A file git cannot merge three-way (a binary file both sides changed) is reported conflicted with no marker
	 * written and the checkout's own content left in place; {@link ApplyConflictError} names those in `keptOurs`.
	 * {@link GitShape.applyReport} answers one result per file instead of an error.
	 *
	 * Run it at the work tree's root: from a subdirectory git skips every path outside it. `apply.whitespace` is
	 * overridden (`--whitespace=nowarn`), so a patch is never refused or rewritten for its whitespace. The patch rides
	 * stdin, never argv. It runs under `Git.withRunOptions` like every member, `untrusted: true` included (no
	 * fsmonitor, no hook, no repository filter or merge driver: a repository-defined driver merges as git's text
	 * merge).
	 *
	 * **`options.builtinMergeDrivers`: no configured merge driver for this call.** A three-way merge runs, through
	 * the shell, the driver the checkout's `.gitattributes` names for a file (`*.md merge=<name>`) when any config
	 * scope defines `merge.<name>.driver`. Untrusted mode replaces only a driver the repository's own config defines;
	 * one your global or system config defines still runs, on whichever files the repository's attributes route to
	 * it. With this option the apply first reads the merged configuration (`git config --list --show-scope`) and
	 * pins every `merge.<name>.driver` it lists, at any scope, to git's own text merge (`git merge-file`, the same
	 * conflict markers) for that one spawn, whatever a config file or run option says. A defined driver name cannot
	 * be removed by config, so each is replaced rather than dropped: a name that shadows git's `binary` or `union`
	 * driver merges as text too. It costs that one read, applies only with `threeWay` (nothing else merges), and
	 * works with or without untrusted mode.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * // Replay a patch into a checkout whose .gitattributes is not yours: no merge driver of yours runs on it.
	 * const replay = (tree: string, patch: Uint8Array) =>
	 *   Effect.gen(function* () {
	 *     const git = yield* Git;
	 *     yield* git.apply(tree, patch, { threeWay: true, builtinMergeDrivers: true });
	 *   }).pipe(Git.withRunOptions({ untrusted: true }));
	 * ```
	 */
	readonly apply: (
		cwd: string,
		patch: Uint8Array | string,
		options?: {
			readonly threeWay?: boolean;
			readonly index?: boolean;
			readonly check?: boolean;
			readonly reverse?: boolean;
			readonly builtinMergeDrivers?: boolean;
		},
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | ApplyConflictError | PatchDoesNotApplyError>;
	/**
	 * Mutating: {@link GitShape.apply} answering what happened to each file of the patch, as a value
	 * ({@link ApplyReport}) in place of the two typed errors. With `options.check` it writes nothing.
	 *
	 * @remarks
	 * It takes `apply`'s options and runs the same `git apply`, after one `git apply --numstat -z` that lists the
	 * files the patch covers. Each file is then one of:
	 *
	 * - `"clean"`: its change is in the file.
	 * - `"conflicted"`: under `threeWay`, the merge wrote conflict markers into it.
	 * - `"kept-ours"`: under `threeWay`, git could not merge it (a binary file both sides changed), reported it
	 *   conflicted and left the checkout's own content in the working copy with no marker. Nothing in the file
	 *   says the patch's side is missing; it is in the index at stage 3.
	 * - `"rejected"`: git named it as a reason for refusing the patch.
	 * - `"not-applied"`: the patch was refused for another file's sake. git applies all or nothing, so this
	 *   file was not written, whether or not its own change would have applied.
	 *
	 * `ApplyReport.outcome` is `"applied"`, `"conflicted"` or `"refused"` for the patch as a whole, and under
	 * `"conflicted"` the state is as real as {@link ApplyConflictError} describes. An empty patch is `"applied"`
	 * with no paths and no spawn. A patch git cannot parse still fails as a {@link GitCommandError}.
	 *
	 * The results are read from git's own report, one line per path, so a path holding a newline cannot be told
	 * apart there (as for {@link ApplyConflictError}); the list of files itself is read NUL-terminated and is exact.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   const patch = yield* git.workTreePatch("/work/notes", "HEAD");
	 *   const report = yield* git.applyReport("/tmp/replay", patch, { threeWay: true });
	 *   return report.paths.filter((file) => file.result !== "clean").map((file) => `${file.result}: ${file.path}`);
	 * });
	 * ```
	 */
	readonly applyReport: (
		cwd: string,
		patch: Uint8Array | string,
		options?: {
			readonly threeWay?: boolean;
			readonly index?: boolean;
			readonly check?: boolean;
			readonly reverse?: boolean;
			readonly builtinMergeDrivers?: boolean;
		},
	) => Effect.Effect<ApplyReport, GitCommandError | NotARepositoryError>;
	/**
	 * Mutating: `git <args>` — one git subcommand this service does not wrap, run the way every member is: the same
	 * environment pins, timeout and `Git.withRunOptions` scope, untrusted mode included. Answers what git printed and
	 * its exit code ({@link GitRawResult}), whatever that code is.
	 *
	 * @remarks
	 * `args` is the argv after `git`, as an array: `args[0]` is the subcommand, and nothing is joined, split or read
	 * by a shell. `options.stdin` is fed to git and closed. It exists so a caller that needs one more subcommand
	 * (`write-tree`, `commit-tree`, `update-ref`, `read-tree`) does not leave the hardened path to run it: a
	 * subcommand a member already wraps is better run through that member, which parses and classifies its answer.
	 *
	 * **What it shares with every member.** The locale, prompt and askpass pins, the run options' `env`, `config`,
	 * `timeout` and `unset`, and under untrusted mode the work-tree check, the allow-list and every override, as a
	 * mutating member gets them (the write set, and a reuse scope's cache is cleared after it). `protocol.ext.allow`
	 * and `protocol.fd.allow` are pinned to `never` by default, since any argument may be a remote address; opt back
	 * in through run-option `config`. A `fetch` or `pull` argv gets `--no-recurse-submodules` under the mode unless it
	 * carries a recursion flag, as the fetch members do. `options.network` adds what a member that reaches a remote
	 * adds: `ssh` pinned to batch mode, so it fails instead of prompting. Leave it off for a local subcommand, which
	 * would pay two config reads for nothing.
	 *
	 * **What it does not do.** It classifies nothing: a non-zero exit is a result to read, never a typed error, so
	 * `not a git repository` is exit 128 with that text in `stderr`. It fails, as a {@link GitCommandError}, only when
	 * git did not run or did not finish: a spawn failure, the timeout, an untrusted-mode refusal, or an argv it
	 * refuses. It refuses, before any spawn, an argv whose first argument is not a subcommand name (a lowercase
	 * word): an option there is git's own (`-c`, `-C`, `--git-dir`, `--exec-path`), read after the pins, and could
	 * undo any of them. It refuses an argument holding a NUL. Every other argument is yours: none is checked, so
	 * validate a value that came from outside, and put it after `--` where the subcommand takes one. The pins hold
	 * against what the repository configures, not against what you pass (`--upload-pack`, `--exec`, a `!` alias of
	 * your own).
	 *
	 * `stdout` is decoded as UTF-8. `stderr` and the `args` of a failure are stored with credential-shaped tokens
	 * masked; the argv is never written to a span, only its subcommand.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * // Write the index as a tree in a checkout that is not yours, under the same pins as every other call.
	 * const writeTree = (checkout: string) =>
	 *   Effect.gen(function* () {
	 *     const git = yield* Git;
	 *     const result = yield* git.raw(checkout, ["write-tree"]);
	 *     if (result.exitCode !== 0) return yield* Effect.fail(`write-tree exited ${result.exitCode}`);
	 *     return result.stdout.trim();
	 *   }).pipe(Git.withRunOptions({ untrusted: true }));
	 * ```
	 */
	readonly raw: (
		cwd: string,
		args: ReadonlyArray<string>,
		options?: { readonly stdin?: string | Uint8Array; readonly network?: boolean },
	) => Effect.Effect<GitRawResult, GitCommandError>;
	/**
	 * `git cat-file --batch-check` — whether `object` names an object in the repository, and its id, type and
	 * size. A name that resolves to nothing is `Option.none()`, never a failure.
	 *
	 * @remarks
	 * `object` is any name git resolves: a full or abbreviated id, a ref, or a revision expression. A peel answers
	 * "is it a commit" in one read (`<name>^{commit}` is none unless the name leads to a commit), and a parent
	 * expression answers whether a commit has that parent (`<id>^2` is none for a commit with one parent). The
	 * name rides stdin, never argv, so a leading `-` is a name like any other; an empty one, or one holding a line
	 * break or NUL, is refused before any spawn. An abbreviation that matches several objects fails as a
	 * {@link GitCommandError}.
	 *
	 * The object itself is read, never a `refs/replace/` stand-in. git does not check the object's bytes against
	 * its id here: {@link GitShape.readObject} does.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect, Option } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   const info = yield* git.objectInfo("/work/notes", "refs/heads/main");
	 *   return Option.exists(info, (found) => found.isCommit);
	 * });
	 * ```
	 */
	readonly objectInfo: (
		cwd: string,
		object: string,
	) => Effect.Effect<Option.Option<GitObjectInfo>, GitCommandError | NotARepositoryError>;
	/**
	 * `git cat-file --batch`, then `git hash-object` — the raw bytes of the object `oid` names, proven to hash to
	 * `oid`. An id the repository holds no object for is `Option.none()`.
	 *
	 * @remarks
	 * git trusts an object's name when it reads one, so a loose object file planted under another id is read back
	 * as that object by `cat-file`, `log` and `rev-parse` alike. This member hashes the bytes it read again, as the
	 * type git reported and in the repository's own object format (SHA-1 or SHA-256), and fails with
	 * {@link ObjectHashMismatchError} when they do not hash to `oid`. A {@link GitObject} is therefore proof of
	 * its own content, which is what a caller needs before trusting a commit's message, trailers or parents from
	 * an object store it did not write.
	 *
	 * `oid` must be a full lowercase hex id (40 or 64 digits): a ref or an abbreviation is refused before any
	 * spawn, since it names whatever it resolves to. The object itself is read, never a `refs/replace/` stand-in.
	 * The second step is git's own hash, with nothing written. git refuses to hash a commit, tree or tag whose
	 * format is malformed, so such an object fails as a {@link GitCommandError} rather than being answered.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect, Option } from "effect";
	 *
	 * const program = Effect.fn("message")(function* (commit: string) {
	 *   const git = yield* Git;
	 *   const object = yield* git.readObject("/work/notes", commit);
	 *   return Option.map(
	 *     Option.filter(object, (found) => found.type === "commit"),
	 *     (found) => found.text,
	 *   );
	 * });
	 * ```
	 */
	readonly readObject: (
		cwd: string,
		oid: string,
	) => Effect.Effect<Option.Option<GitObject>, GitCommandError | NotARepositoryError | ObjectHashMismatchError>;
	/**
	 * Mutating: only with `write` — writes the object into the repository's object database; read-only otherwise.
	 * `git hash-object --stdin` — the id git gives `content` as an object: a blob unless `options.type` says
	 * otherwise.
	 *
	 * @remarks
	 * The content is hashed exactly as given, with no filter and no end-of-line conversion, unless `options.path`
	 * is set: git then converts it as it would a file at that path (`.gitattributes`, `core.autocrlf`), and the id
	 * is the one `git add` would record there. A string is hashed as its UTF-8 bytes. The id is in the
	 * repository's object format. The content rides stdin.
	 */
	readonly hashObject: (
		cwd: string,
		content: Uint8Array | string,
		options?: {
			readonly type?: "blob" | "commit" | "tree" | "tag";
			readonly write?: boolean;
			readonly path?: string;
		},
	) => Effect.Effect<string, GitCommandError | NotARepositoryError>;
	/**
	 * Mutating: only with `write` — writes the blob into the repository's object database; read-only otherwise.
	 * `git hash-object -- <path>` — the blob id the index would record for the file at `path`, or `Option.none()`
	 * when nothing is there.
	 *
	 * @remarks
	 * `path` is relative to `cwd` (or absolute). The file is converted as `git add` would convert it, so the id
	 * compares with a tree's or an index entry's, and with a patch's postimage id
	 * ({@link GitShape.workTreePatchEntries}): equal ids mean the working file already holds exactly that blob. A
	 * symbolic link is never followed: its id is the blob of its target text, as the index records a link. A
	 * directory fails as a {@link GitCommandError}.
	 */
	readonly hashFile: (
		cwd: string,
		path: string,
		options?: { readonly write?: boolean },
	) => Effect.Effect<Option.Option<string>, GitCommandError | NotARepositoryError>;
	/**
	 * `git grep` for conflict-marker lines — every tracked file of the working tree that holds a line opening with a
	 * conflict marker, with the lines ({@link ConflictMarkerEntry}), in path order.
	 *
	 * @remarks
	 * {@link UnmergedPathsError} and {@link GitShape.lsFiles} read the index, which forgets a conflict the moment
	 * its path is staged. This reads the files: a path resolved with its markers still in place is reported with
	 * `unmerged: false`, and one the index still holds unmerged with `unmerged: true`.
	 *
	 * A marker line is git's own: `<`, `=`, `>` or `|` exactly seven times at the start of a line, then whitespace
	 * or the line's end (the pure `ConflictMarker.scan` reads the same rule from a text). Each line carries its
	 * `kind`, because a line of seven `=` is also an ordinary heading underline in Markdown: a caller counting
	 * unresolved conflicts in prose counts the `"ours"` and `"theirs"` lines. Binary files are skipped, and so are
	 * submodules. `options.untracked` also reads the untracked files git does not ignore. `options.paths` narrows
	 * the scan to those files or directories, each a plain path relative to the work tree's root, matched literally;
	 * an empty list scans nothing.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   const found = yield* git.conflictMarkers("/work/notes");
	 *   return found
	 *     .filter((entry) => entry.markers.some((marker) => marker.kind === "ours" || marker.kind === "theirs"))
	 *     .map((entry) => entry.path);
	 * });
	 * ```
	 */
	readonly conflictMarkers: (
		cwd: string,
		options?: { readonly paths?: ReadonlyArray<string>; readonly untracked?: boolean },
	) => Effect.Effect<ReadonlyArray<ConflictMarkerEntry>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git push [--force | --force-with-lease[=<ref>:<sha>]] [--tags] [--set-upstream] <remote> [<refspec>]`
	 * — updates remote refs.
	 *
	 * A rejected push — the remote moved (`fetch first` /
	 * `non-fast-forward`), or a `--force-with-lease` lease failure
	 * (`stale info`) — fails typed as {@link NonFastForwardError}, the signal
	 * a fetch-then-retry fallback branches on. Every other failure stays
	 * {@link GitCommandError}. `remote` may be a URL; an embedded credential
	 * never surfaces in an error value.
	 *
	 * `options.expect` is an explicit lease, `--force-with-lease=<ref>:<sha>`:
	 * the push goes through only if the remote ref `ref` still holds `sha`, or,
	 * with `sha` left out, only if the remote has no such ref yet. The bare
	 * `forceWithLease` measures against a remote-tracking ref, which a URL
	 * remote has none of, so git refuses every such push as stale; `expect`
	 * needs no tracking ref and works against a URL. It takes the place of
	 * `forceWithLease` when both are set. `ref` is the remote ref as the
	 * refspec's destination names it (`refs/heads/topic`); `sha` must be a full
	 * lowercase hex object id, which the local repository need not hold. A
	 * `ref` holding a colon, a space or a control character, or a `sha` that is
	 * no full id, is refused before any spawn. A lease the remote does not meet
	 * fails as {@link NonFastForwardError}, like any other.
	 *
	 * Under untrusted mode, a push to a remote NAME first asks git where it
	 * pushes (`git remote get-url --push --all`), and is refused before it
	 * spawns, as a `GitCommandError` with `reason: "repository-local-remote"`,
	 * when a destination is a local path or a `file://` URL, or when git knows
	 * no remote by that name: the receiving repository would run its own hooks
	 * under its own config. An address passed as `remote` still pushes unless
	 * a rewrite the repository defines redirects it to a local repository. It
	 * costs one more git process under the mode.
	 */
	readonly push: (
		cwd: string,
		options?: {
			readonly remote?: string;
			readonly refspec?: string;
			readonly force?: boolean;
			readonly forceWithLease?: boolean;
			readonly expect?: { readonly ref: string; readonly sha?: string };
			readonly tags?: boolean;
			readonly setUpstream?: boolean;
		},
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError | NonFastForwardError>;
	/**
	 * Mutating: `git [-c pull.rebase=false] pull [--rebase] [--ff-only] <remote> [<ref>]` — fetches
	 * and integrates.
	 *
	 * `options.rebase` decides how, always: `true` passes `--rebase`, and
	 * `false` or left out sets `pull.rebase=false` on the command line (a
	 * merge), so the repository's `pull.rebase` never chooses, `interactive`
	 * included. Divergent histories therefore merge rather than failing git's
	 * "need to specify how to reconcile" refusal, unless the config sets
	 * `pull.ff=only`, which still holds: git would downgrade it to `--ff` for a
	 * `--no-rebase` flag, never for the config form.
	 *
	 * The two branchable failures are typed: {@link DirtyWorktreeError} when
	 * local modifications block the merge before it starts (the tree is
	 * untouched — commit or stash first), and {@link MergeConflictError} when
	 * the merge stopped on conflicts (markers are in the tree; resolve or
	 * abort). `remote` may be a URL; an embedded credential never surfaces in
	 * an error value.
	 *
	 * `options.recurseSubmodules` is `fetch`'s option, with the same default:
	 * git's own, or `false` under untrusted-repository mode.
	 */
	readonly pull: (
		cwd: string,
		options?: {
			readonly remote?: string;
			readonly ref?: string;
			readonly rebase?: boolean;
			readonly ffOnly?: boolean;
			readonly recurseSubmodules?: GitRecurseSubmodules;
		},
	) => Effect.Effect<
		void,
		GitCommandError | NotARepositoryError | UnknownRefError | MergeConflictError | DirtyWorktreeError
	>;
	/**
	 * `git config [-f <file>] [--<scope>] --list -z` — every configuration entry
	 * in scope (or in `options.file` only) as {@link ConfigListEntry} values.
	 * `-z` keeps multi-line values lossless.
	 *
	 * @remarks
	 * **With no `scope`, this reads the MERGED configuration** — repository-local
	 * plus global plus system. That is right for "what is the effective value"
	 * and wrong for "what does this checkout declare": a globally set key
	 * otherwise shadows a decision that is really about one repository, and an
	 * enumerate-then-remove flow reads more broadly than
	 * `Git.configRemoveSection` writes, which defaults to the local file.
	 * Pass `{ scope: "local" }` for the precise read.
	 *
	 * **A scoped read skips includes.** git turns `--includes` off under a scope
	 * flag, so `{ scope: "global" }` misses every key the global file pulls in
	 * through `[include]` or `[includeIf]`. To know which scope set a key, with
	 * includes followed, read {@link GitShape.configListWithScope}.
	 *
	 * `file` and `scope` both select a source and git accepts only one — passing
	 * both fails typed as a {@link GitCommandError} rather than silently
	 * preferring either.
	 *
	 * `{ scope: "worktree" }` in a repository with `extensions.worktreeConfig`
	 * on and no `config.worktree` yet (git creates it on the first
	 * worktree-scope write) answers the empty array, although git exits 128
	 * with `unable to read config file '<gitdir>/config.worktree'`. Every other
	 * failure of a worktree-scope read, `extensions.worktreeConfig` off
	 * included, still fails.
	 */
	readonly configList: (
		cwd: string,
		options?: { readonly file?: string; readonly scope?: GitConfigScope },
	) => Effect.Effect<ReadonlyArray<ConfigListEntry>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git config --list --includes --show-scope -z` — every entry of the merged configuration, includes followed,
	 * each with the scope it came from, as {@link ScopedConfigEntry} values in git's order.
	 *
	 * @remarks
	 * The read for "what does the user's own configuration say", wherever it is kept. A scoped read
	 * (`configGet(cwd, key, { scope: "global" })`, `configList` with a `scope`) runs git with a scope flag, which turns
	 * includes off, so a key the user keeps in a file their global config `[include]`s or `[includeIf]`s is missing
	 * from it. Here an included entry carries the scope of the file that included it, so keeping the `global` and
	 * `system` entries answers what the user set, and no repository can supply a value. `--includes` is pinned, so
	 * no run-option config can turn includes off.
	 *
	 * A repeated key is one entry per value, in git's order. What repeats mean depends on the key: a single-valued key
	 * such as `user.signingKey` takes the last, while `credential.helper` accumulates every value until an empty one
	 * resets the list, so keep them all. `-z` keeps a
	 * value holding a newline whole. `command` is a `-c` pair or a `GIT_CONFIG_COUNT` entry (run-option `config`
	 * included). An `includeIf "gitdir:…"` follows the repository at `cwd`, and when `cwd` is in no repository its
	 * condition is false and the file is not read (config.c, probed against git 2.56). Origins (which file set an
	 * entry) are not reported. Every value is answered, secrets included: never log the result.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * // The user's signing key, from global or system scope only, includes followed.
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   const entries = yield* git.configListWithScope("/work/notes");
	 *   return entries
	 *     .filter((entry) => entry.key === "user.signingkey" && (entry.scope === "global" || entry.scope === "system"))
	 *     .at(-1)?.value;
	 * });
	 * ```
	 */
	readonly configListWithScope: (
		cwd: string,
	) => Effect.Effect<ReadonlyArray<ScopedConfigEntry>, GitCommandError | NotARepositoryError>;
	/**
	 * `git config [-f <file>] --get-all -z <key>` — every value of a
	 * (possibly multi-valued) key, in order, an empty value (`key =`) kept as
	 * `""`: git gives some keys a meaning for it (an empty
	 * `remote.<name>.url` clears the URLs before it). An unset key degrades to
	 * the empty array, never an error — the multi-valued sibling of
	 * `configGet`'s `Option.none`.
	 */
	readonly configGetAll: (
		cwd: string,
		key: string,
		options?: { readonly file?: string },
	) => Effect.Effect<ReadonlyArray<string>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git config [-f <file>] (--unset | --unset-all) <key>` —
	 * removes `key` (or, with `options.all`, every value of a multi-valued
	 * key). Unsetting a key that was never set fails LOUDLY (git exits 5) —
	 * an unset that silently did nothing is indistinguishable from one that
	 * worked; probe with `configGet` first when idempotency is wanted.
	 */
	readonly configUnset: (
		cwd: string,
		key: string,
		options?: { readonly file?: string; readonly all?: boolean },
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git config [-f <file>] --remove-section <section>` — removes
	 * a whole configuration section (every key under it, and the header) from
	 * the live config, or from `options.file`. The section-level sibling of
	 * `configUnset` — clearing a stale `submodule.<name>` registration is one
	 * invocation instead of a key-by-key probe-and-unset. Removing a section
	 * that does not exist fails LOUDLY (git exits 128,
	 * `fatal: no such section`) — the `configUnset` posture; probe with
	 * `configList` first when idempotency is wanted.
	 */
	readonly configRemoveSection: (
		cwd: string,
		section: string,
		options?: { readonly file?: string },
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git config [-f <file>] --rename-section <old> <new>` —
	 * renames a configuration section, carrying every key under it across.
	 * Renaming a section that does not exist fails LOUDLY (git exits 128,
	 * `fatal: no such section`) — the same posture as `configRemoveSection`.
	 */
	readonly configRenameSection: (
		cwd: string,
		oldName: string,
		newName: string,
		options?: { readonly file?: string },
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git rm [--cached] [-r] [--force] -- <paths...>` — removes
	 * `paths` from the index and (without `options.cached`) the working tree.
	 * `cached: true` is the unstage-but-keep-file form a submodule removal
	 * sequence needs.
	 */
	readonly rm: (
		cwd: string,
		paths: ReadonlyArray<string>,
		options?: { readonly cached?: boolean; readonly recursive?: boolean; readonly force?: boolean },
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git mv [--force] -- <source> <destination>` — moves or
	 * renames a tracked path, updating the index and the working tree
	 * together.
	 */
	readonly mv: (
		cwd: string,
		source: string,
		destination: string,
		options?: { readonly force?: boolean },
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git check-ignore -z --stdin` — the subset of `paths` git would ignore,
	 * predicate-shaped: paths in, the ignored ones back. Paths are fed via
	 * STDIN (NUL-separated both directions), so nothing caller-controlled
	 * enters the argv and special-character paths survive unquoted. No path
	 * ignored degrades to the empty array, never an error.
	 */
	readonly checkIgnore: (
		cwd: string,
		paths: ReadonlyArray<string>,
	) => Effect.Effect<ReadonlyArray<string>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git worktree add [--force] [--detach] <path> [<ref>]` —
	 * creates a linked working tree at `path`, checked out at `options.ref`
	 * (or a branch named after `path`'s basename).
	 */
	readonly worktreeAdd: (
		cwd: string,
		path: string,
		options?: { readonly ref?: string; readonly detach?: boolean; readonly force?: boolean },
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git worktree list --porcelain -z` — every working tree (the main one
	 * first) as a {@link WorktreeEntry}.
	 */
	readonly worktreeList: (
		cwd: string,
	) => Effect.Effect<ReadonlyArray<WorktreeEntry>, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * Mutating: `git worktree remove [--force] <path>` — removes a linked
	 * working tree. A dirty worktree fails loudly unless `options.force` is
	 * set.
	 */
	readonly worktreeRemove: (
		cwd: string,
		path: string,
		options?: { readonly force?: boolean },
	) => Effect.Effect<void, GitCommandError | NotARepositoryError | UnknownRefError>;
	/**
	 * `git ls-files --stage -v -z [-- <pathspec>...]` — every INDEX entry as an
	 * {@link LsFilesEntry} (mode, oid, merge stage, path, index flags),
	 * optionally scoped to `options.pathspec`.
	 *
	 * The index-side sibling of `lsTree`: the only read that sees a
	 * staged-but-uncommitted gitlink (`160000 <oid> 0 <path>`) — the state a
	 * stage-without-commit window (a submodule pin/add) deliberately
	 * produces, which a HEAD-side `lsTree` misreports.
	 *
	 * Each entry also carries its index flags, read in the same spawn (`-v`):
	 * `skipWorktree` (`git update-index --skip-worktree`, or outside a sparse
	 * checkout's patterns) and `assumeUnchanged`
	 * (`git update-index --assume-unchanged`). Both hide a working-tree change
	 * from `status` and the diffs, so a caller about to trust a clean report
	 * checks them here. An unmerged entry reports `skipWorktree: false`
	 * whatever its bit, because git tags it as unmerged instead.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   const entries = yield* git.lsFiles("/work/site");
	 *   return entries.filter((entry) => entry.skipWorktree || entry.assumeUnchanged).map((entry) => entry.path);
	 * });
	 * ```
	 */
	readonly lsFiles: (
		cwd: string,
		options?: { readonly pathspec?: ReadonlyArray<string> },
	) => Effect.Effect<ReadonlyArray<LsFilesEntry>, GitCommandError | NotARepositoryError | UnknownRefError>;
}

/**
 * The default for every {@link Git.makeTest} method a test did not stub: a
 * defect naming the method, so an unexercised call fails loudly instead of
 * succeeding with a lie or failing with a dishonest typed error.
 */
const notStubbed = (method: string) => () =>
	Effect.die(
		new Error(
			`Git.makeTest: ${method}() was called but not stubbed — no honest default exists for a test double; pass a \`${method}\` override.`,
		),
	);

/**
 * The `--ignore-submodules` value a status or working-tree diff runs with. Under untrusted-repository mode a
 * choice weaker than `dirty` is raised to `dirty`: the flag beats the mode's `-c diff.ignoreSubmodules=dirty`
 * pin, and `none` or `untracked` would run git inside each submodule under that submodule's own config.
 */
const ignoreSubmodulesFor = (requested: GitIgnoreSubmodules | undefined) =>
	Effect.map(Effect.service(CurrentRunOptions), (options): GitIgnoreSubmodules | undefined =>
		isUntrusted(options.untrusted) && (requested === "none" || requested === "untracked") ? "dirty" : requested,
	);

/**
 * The default for a {@link Git.makeNotARepository} member whose live answer outside a repository depends on
 * something besides the directory: a defect naming the member and what its answer depends on.
 */
const unmodelledOutside = (method: string, dependsOn: string) => () =>
	Effect.die(
		new Error(
			`Git.makeNotARepository: ${method}() was called but not stubbed — outside a repository its answer depends on ${dependsOn}, which this double does not model; pass a \`${method}\` override.`,
		),
	);

/** What every repository-bound member answers outside a repository, as `Git.layer` does. */
const outsideRepository = (cwd: string) => Effect.fail(NotARepositoryError.make({ cwd }));

/** Whether a config read is scoped to the repository itself, which git refuses outside one. */
const isRepositoryScope = (scope: GitConfigScope | undefined): scope is "local" | "worktree" =>
	scope === "local" || scope === "worktree";

/**
 * Typed git introspection over core's `ChildProcessSpawner`: read a
 * repository's state at any ref without checking it out (including the
 * network read `lsRemote` and the index read `lsFiles`), plus the mutating
 * tier — checkout/fetch, the working-tree restore trio and stash, branches
 * and tags, remotes, worktrees, commit/push/pull, submodules,
 * sparse-checkout, config writes and staging — that changes it. Every
 * mutating method's TSDoc opens with the literal word `Mutating:`.
 *
 * @remarks
 * Every method takes `cwd` explicitly and classifies git's stderr/exit-code
 * taxonomy exactly once, in this module's private `classify` step — a
 * spawn-level `PlatformError` and `Cause.TimeoutError` never escape a `Git`
 * method; every failure surfaces as {@link GitCommandError},
 * {@link NotARepositoryError}, {@link UnknownRefError}, or an error class of
 * its own where a caller branches on the case ({@link NonFastForwardError},
 * say; each such class names the members that fail with it), or degrades to
 * the documented non-error (`Option.none`, `false`, the empty array).
 *
 * Every method whose TSDoc opens "Mutating:" changes the working tree,
 * `HEAD`, the index, the repository config, the object database and
 * remote-tracking refs (`fetch`), or a submodule. None of it is
 * safe to run concurrently against the same `cwd`; nothing here serializes
 * that — a caller running two mutating calls (or a mutating call alongside a
 * read) against one `cwd` at once owns the race.
 *
 * **Every spawn already runs under a 30 s timeout** (this module's
 * `GIT_TIMEOUT`): a command that has not answered in time fails as a
 * {@link GitCommandError} with `detail` set to `"timed out after 30s"`.
 * `Git.withRunOptions` replaces that ceiling for a scope, and the `detail`
 * then names the duration actually used. A run stopped by its timeout or an
 * interrupt is sent `SIGTERM`, then `SIGKILL` five seconds later if it has
 * not exited (`GitRunOptions.forceKillAfter` replaces the grace), so a `git`
 * that ignores `SIGTERM` cannot hold the call open.
 *
 * That ceiling is per run, not per member call. A member that contacts a remote (`raw` with
 * `network: true` included, and `commitsThatAdd` for each deepen round)
 * first resolves its ssh command with up to two concurrent local `git config` reads, each
 * bounded separately, so its worst case is 60 s (`commitsThatAdd` 60 s per deepen round);
 * `fetchAny`, which runs `fetch` twice, is 120 s. A consumer merely
 * duplicating a 30 s layer buys nothing but two ceilings racing each other;
 * one whose budget is tighter than the figures above still needs its own.
 *
 * **Transcript.** Every spawn emits one `Effect.logDebug` entry, silent at
 * the default log level: the message is `git <redacted argv>`, annotated with
 * `effected.git.exit_code` (a number, `"spawn-failed"` or `"timeout"`) and
 * `effected.git.duration_ms`, followed by a `stdout:` and a `stderr:` line when the
 * stream is not empty, each stating its size as `<n bytes, m lines>`. What git
 * printed is never logged: core's default loggers write a log line emitted inside
 * a span to that span as an event, so the text would reach the trace. A raw argv,
 * a token and a config value are never logged either.
 *
 * **Redaction policy (documented, not just convention).** Error values
 * persist only the constructor's REDACTED argv (see `GitCommandError.args`),
 * and span annotations carry stable identifiers only — refs, keys,
 * repository-relative paths, remote names — never config values and never URLs, which can embed
 * userinfo. No span or log annotation records a filesystem location: not the working
 * directory, a clone target, a worktree path or a config file given with `file`.
 *
 * **The shape.** The service's members are the exported {@link GitShape} interface (also `typeof Git.Service`):
 * type a test double, a wrapper or a field holding the service with it, and provide a double with
 * `Layer.succeed(Git, double)`.
 *
 * @example
 * ```ts
 * import { Git } from "@effected/git";
 * import * as NodeServices from "@effect/platform-node/NodeServices";
 * import { Effect, Option } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const git = yield* Git;
 *   const root = yield* git.repoRoot(process.cwd());
 *   const branch = yield* git.currentBranch(root); // Option.none() when detached
 *   const changed = yield* git.changedFiles(root, { base: "origin/main", head: "HEAD" });
 *   return { root, branch: Option.getOrNull(branch), changed };
 * });
 *
 * Effect.runPromise(program.pipe(Effect.provide(Git.layer), Effect.provide(NodeServices.layer)));
 * ```
 *
 * @public
 */
export class Git extends Context.Service<Git, GitShape>()("@effected/git/Git") {
	/**
	 * The names of the {@link GitShape} members that change a repository, its
	 * configuration, its index or a working tree: the members whose TSDoc
	 * opens `Mutating:`. Every other member only reads.
	 *
	 * @remarks
	 * This is the classification the service itself acts on: in untrusted mode
	 * a mutating member's spawns get the write set rather than the read set,
	 * and inside a reuse scope it clears the cached discovery. A tool that
	 * records, replays or gates git calls (a recorder that stores only writes,
	 * a policy that allows reads alone) reads it here rather than keeping a
	 * second list that drifts as members are added.
	 *
	 * A fresh copy of the service's own list: changing it changes nothing the
	 * service does. A member's name being absent means it reads, including a
	 * member added after a consumer last checked.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 *
	 * console.log(Git.mutatingMembers.has("commit"), Git.mutatingMembers.has("status"));
	 * // => true false
	 * ```
	 */
	static readonly mutatingMembers: ReadonlySet<keyof GitShape> = new Set<keyof GitShape>(MUTATING_MEMBERS);

	/**
	 * The failure a span may see in place of a `Git` member's error: for a {@link GitCommandError}, one of the same
	 * `kind`, redacted argv, working directory, exit code, `access`, `reason` and `displayDetail` with `stderr`
	 * emptied and no `detail`, `keys` or `workTree` (each holds text git printed); for a {@link SigningFailedError}, one with `stderr` emptied; any other value
	 * as it is.
	 *
	 * @remarks
	 * Every `effected.git.Git.*` span already ends with a stand-in: its success value is withheld and its failure is
	 * this, while the caller still receives the real value and error. A span of your own that encloses a `Git` call ends
	 * with whatever your code made of it, so veil it with `OutputVeil.veil` from `@effected/commands` and pass this as
	 * the stand-in, or fall back to it from your own. The stand-in's `message` reads as the original's, which never
	 * holds git's output. Every other `Git` error carries structured fields only and passes as it is.
	 *
	 * @example
	 * ```ts
	 * import { OutputVeil } from "@effected/commands";
	 * import { Git } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * // The span sees neither the file's text nor git's stderr; the caller receives both.
	 * const readme = OutputVeil.unveiled(
	 *   Effect.fn("Docs.readme")(function* (cwd: string) {
	 *     const git = yield* Git;
	 *     return yield* git.show(cwd, "HEAD", "README.md");
	 *   }, OutputVeil.veil(Git.standIn)),
	 * );
	 * ```
	 */
	static readonly standIn: (error: unknown) => unknown = gitStandIn;

	/**
	 * Runs `self` with {@link GitRunOptions} applied to every `git` spawn it
	 * makes, network and non-network members alike.
	 *
	 * @remarks
	 * Nested calls merge: `env` and `config` key by key with the inner call
	 * winning, and the inner `timeout` winning. Run options never undo the
	 * service's own pins (locale, prompt, askpass), and a per-call
	 * `GIT_SSH_COMMAND` is still pinned to batch mode on a network member. A
	 * locating read with `ignoreRepositoryEnv` drops `config`, because
	 * `GIT_CONFIG_COUNT` is part of the repository environment it unsets.
	 *
	 * `untrusted: { reuse: "scope" }` gives this call's scope its own discovery
	 * cache, made fresh each time the returned effect runs; a nested `true`
	 * turns reuse off for its own scope, and a nested call that leaves
	 * `untrusted` out shares the enclosing cache (see `GitRunOptions.untrusted`).
	 *
	 * **Never re-provide a captured context inside the scope.** The run options
	 * travel in the fiber's context, so `Effect.provide(context)` of a context
	 * captured outside this call (`yield* Effect.context()` at startup, or
	 * under `Git.layerRunOptions`) puts the captured run options back over
	 * this scope's for everything it wraps, `untrusted` included. It
	 * typechecks and runs, and the mode is silently off: a consumer provided
	 * `FileSystem` and `Path` to `workTreeState` that way inside
	 * `withRunOptions({ untrusted: true })`, and a repository's own
	 * `core.fsmonitor` ran. No member needs a per-call provide, because
	 * {@link Git.layer} resolves its platform services when it is built; when
	 * a program does need to provide one service, `Effect.provideService`
	 * replaces that key alone.
	 */
	static readonly withRunOptions: {
		(options: GitRunOptions): <A, E, R>(self: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>;
		<A, E, R>(self: Effect.Effect<A, E, R>, options: GitRunOptions): Effect.Effect<A, E, R>;
	} = dual(2, <A, E, R>(self: Effect.Effect<A, E, R>, options: GitRunOptions): Effect.Effect<A, E, R> => {
		const scoped = Effect.updateService(self, CurrentRunOptions, (outer) => mergeRunOptions(outer, options));
		const untrusted = options.untrusted;
		// A nested scope narrows reuse, never widens it: a reuse object starts its own cache, `true` re-reads, and
		// `false` or no `untrusted` keeps the enclosing cache. Every cache joins the chain a mutating member clears.
		if (typeof untrusted === "object" && untrusted?.reuse === "scope") {
			return Effect.flatMap(SynchronizedRef.make(EMPTY_DISCOVERY), (cache) =>
				Effect.updateService(scoped, CurrentDiscovery, (outer) => ({
					active: cache,
					chain: [...outer.chain, cache],
					mutating: outer.mutating,
				})),
			);
		}
		return isUntrusted(untrusted)
			? Effect.updateService(scoped, CurrentDiscovery, (outer) => ({ ...outer, active: undefined }))
			: scoped;
	});

	/**
	 * A layer that installs {@link GitRunOptions} for every `git` spawn made by
	 * the program it is provided to: the layer-level form of
	 * {@link Git.withRunOptions}, for options that hold across a whole
	 * program or test suite.
	 *
	 * @remarks
	 * The layer merges `options` over the run options in force where it is
	 * built, with the same rules as `withRunOptions`: `env` and `config` key by
	 * key, `timeout` replaced. A `withRunOptions` call inside the program
	 * merges over the layer's options in turn, so it overrides them key by key
	 * and keeps the rest. Without the layer or a `withRunOptions` call, every
	 * spawn runs with the defaults. The service's pins (locale, prompt,
	 * askpass, the batch-mode ssh pin) still win over anything installed here.
	 *
	 * `untrusted` takes a boolean or `{ repositoryConfig }`: reuse
	 * (`{ reuse: "scope" }`) is refused by the type, and a cast one dies when the layer is built,
	 * because a program-wide cache would trust a configuration read at
	 * startup for the whole life of a long-lived process. Install
	 * `untrusted: true` here and pass reuse to {@link Git.withRunOptions}
	 * around each command.
	 *
	 * A context captured where this layer is in force carries its run
	 * options: re-providing it inside a {@link Git.withRunOptions} scope
	 * (`Effect.provide(context)`) puts these options back over the scope's,
	 * `untrusted` included, with no error. Provide single services with
	 * `Effect.provideService` instead; no `Git` member needs one per call.
	 *
	 * The layer provides no service of its own, so it composes beside
	 * {@link Git.layer} in any order. Each call returns a new layer, and layers
	 * memoize by reference: bind the result to a `const` and reuse it.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import * as NodeServices from "@effect/platform-node/NodeServices";
	 * import { Effect, Layer } from "effect";
	 *
	 * const Isolated = Git.layerRunOptions({ env: { GIT_CONFIG_GLOBAL: "/dev/null" } });
	 * const AppLayer = Layer.mergeAll(Git.layer, Isolated).pipe(Layer.provideMerge(NodeServices.layer));
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   return yield* git.revParse(process.cwd(), "HEAD");
	 * });
	 *
	 * Effect.runPromise(program.pipe(Effect.provide(AppLayer)));
	 * ```
	 */
	static readonly layerRunOptions = (
		options: Omit<GitRunOptions, "untrusted"> & {
			readonly untrusted?: boolean | Omit<GitUntrustedOptions, "reuse">;
		},
	): Layer.Layer<never> =>
		Layer.effect(
			CurrentRunOptions,
			typeof options.untrusted === "object" &&
				options.untrusted !== null &&
				(options.untrusted as GitUntrustedOptions).reuse !== undefined
				? Effect.die(
						new Error(
							'Git.layerRunOptions: untrusted reuse is per scope only; install `untrusted: true` here and pass `{ reuse: "scope" }` to Git.withRunOptions',
						),
					)
				: Effect.map(Effect.service(CurrentRunOptions), (outer) => mergeRunOptions(outer, options)),
		);

	/**
	 * The live service: resolves `ChildProcessSpawner`, `FileSystem` and `Path` once, at construction, so every
	 * member's `R` is `never`.
	 *
	 * @remarks
	 * The members that read or write a file themselves (`checkoutExpecting`, `workTreeState`, `operationInProgress`,
	 * `submoduleState`, `mergeFastForward`, `infoExcludeList`, `infoExcludeAdd`, `stamp`, `workTreePatch`,
	 * `workTreePatchEntries`, `wouldOverwrite`, `hashFile`) use the `FileSystem` and `Path` this layer was built with. Provide one
	 * platform layer at the edge (`NodeServices.layer` from `@effect/platform-node` provides all three) and never
	 * provide either service to a member call: see {@link Git.withRunOptions} for what re-providing a captured
	 * context does to a scope's run options.
	 *
	 * The layer also reads the environment variables it honours once, at construction, through `Config`:
	 * `GIT_SSH_COMMAND`, `GIT_SSH`, `GIT_SSH_VARIANT`, `GIT_CONFIG_COUNT`, `GIT_PROXY_COMMAND`, and `GIT_DIR` and
	 * `GIT_WORK_TREE` (which untrusted mode's work-tree check counts as the caller's). Under Effect's default
	 * `ConfigProvider` that is the environment as of the first `Config` read anywhere in the process, not as of
	 * building this layer, so a test or a long-lived host that changes these variables after any `Config` read must
	 * provide its own provider (`ConfigProvider.fromEnvRecord({ ...process.env })`) when it builds the layer.
	 */
	static readonly layer: Layer.Layer<
		Git,
		never,
		ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path
	> = Layer.effect(
		this,
		Effect.gen(function* () {
			const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
			const fileSystem = yield* FileSystem.FileSystem;
			const paths = yield* Path.Path;
			// The AMBIENT ENVIRONMENT is read ONCE, here, and never again — it
			// cannot change under a running service. The read goes through
			// ConfigProvider (whose default is `fromEnv()`) rather than
			// `process.env`, so a test provides a provider instead of mutating the
			// environment and `src/` keeps its zero-`node:` boundary. A blank value
			// is treated as absent — an exported-but-empty GIT_SSH_COMMAND is not
			// an ssh configuration worth preserving.
			//
			// `core.sshCommand` is NOT read here: it is repository-local, so it
			// belongs to a cwd rather than to the service, and is resolved per
			// network-touching call instead.
			// A source-level ConfigError degrades to "absent" rather than escaping:
			// the layer's error channel is `never` by contract, and an unreadable
			// provider is answered with the pin that cannot hang.
			const read = (name: string) =>
				Config.String(name).pipe(
					Config.option,
					Effect.catch(() => Effect.succeed(Option.none<string>())),
					// A blank value is treated as absent — an exported-but-empty
					// variable is not a configuration worth preserving.
					Effect.map(Option.filter((value) => value.trim() !== "")),
				);
			const [command, program, variant, count, proxy, gitDir, workTree] = yield* Effect.all(
				[
					read("GIT_SSH_COMMAND"),
					read("GIT_SSH"),
					read("GIT_SSH_VARIANT"),
					read("GIT_CONFIG_COUNT"),
					read("GIT_PROXY_COMMAND"),
					read("GIT_DIR"),
					read("GIT_WORK_TREE"),
				],
				{ concurrency: "unbounded" },
			);
			return make(spawner, fileSystem, paths, {
				command,
				program,
				variant,
				configCount: configCount(Option.getOrUndefined(count)),
				proxyCommand: Option.isSome(proxy),
				repository: {
					...(Option.isSome(gitDir) ? { GIT_DIR: gitDir.value } : {}),
					...(Option.isSome(workTree) ? { GIT_WORK_TREE: workTree.value } : {}),
				},
			});
		}),
	);

	/**
	 * An in-memory test double of the service shape: stub only the methods the
	 * test exercises, every other method **dies** with a defect naming itself.
	 *
	 * @remarks
	 * Unlike `WorkspaceDiscovery.makeTest`, **no method here has an honest
	 * default** — the shape is unrelated git operations, and a
	 * fabricated answer for any of them (an empty tree, a made-up sha, a silent
	 * no-op `checkout`) would leak into consumer logic as fact. So every
	 * unstubbed method fails loudly as a defect
	 * (`Git.makeTest: <name>() was called but not stubbed`) rather than
	 * succeeding with a lie or failing with a dishonest typed error — which is
	 * also what makes the double a proof that a test touches *nothing but* the
	 * methods it stubbed.
	 *
	 * The double deliberately models **none** of the live service's semantics:
	 * no stderr classification, no option-injection guard (an option-like ref a
	 * stub accepts would be refused live), no environment pinning, no timeout,
	 * and no `./`-vs-bare path resolution on `show` — a stub answers exactly
	 * what it is told and nothing else. A suite exercising any of those wants
	 * `Git.layer` over a mocked `ChildProcessSpawner` (or real git) instead.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect, Option } from "effect";
	 *
	 * const double = Git.makeTest({
	 *   show: (_cwd, _ref, path) =>
	 *     Effect.succeed(path === "./package.json" ? Option.some("{}") : Option.none()),
	 * });
	 * // `double.show(...)` answers; `double.status(...)` dies, named.
	 * ```
	 */
	static readonly makeTest = (overrides: Partial<GitShape> = {}): GitShape => ({
		show: notStubbed("show"),
		diffFile: notStubbed("diffFile"),
		lsTree: notStubbed("lsTree"),
		refExists: notStubbed("refExists"),
		mergeBase: notStubbed("mergeBase"),
		mergeBaseOption: notStubbed("mergeBaseOption"),
		isAncestor: notStubbed("isAncestor"),
		changedFiles: notStubbed("changedFiles"),
		workingChanges: notStubbed("workingChanges"),
		revParse: notStubbed("revParse"),
		checkout: notStubbed("checkout"),
		checkoutExpecting: notStubbed("checkoutExpecting"),
		fetch: notStubbed("fetch"),
		fetchAny: notStubbed("fetchAny"),
		fetchRefspecs: notStubbed("fetchRefspecs"),
		fetchUnshallow: notStubbed("fetchUnshallow"),
		isShallow: notStubbed("isShallow"),
		commitsThatAdd: notStubbed("commitsThatAdd"),
		reset: notStubbed("reset"),
		clean: notStubbed("clean"),
		restore: notStubbed("restore"),
		branchCreate: notStubbed("branchCreate"),
		branchDelete: notStubbed("branchDelete"),
		submoduleUpdate: notStubbed("submoduleUpdate"),
		submoduleAdd: notStubbed("submoduleAdd"),
		submoduleStatus: notStubbed("submoduleStatus"),
		submoduleInit: notStubbed("submoduleInit"),
		submoduleDeinit: notStubbed("submoduleDeinit"),
		submoduleSync: notStubbed("submoduleSync"),
		submoduleSetUrl: notStubbed("submoduleSetUrl"),
		submoduleSetBranch: notStubbed("submoduleSetBranch"),
		submoduleAbsorbgitdirs: notStubbed("submoduleAbsorbgitdirs"),
		submoduleForeach: notStubbed("submoduleForeach"),
		sparseCheckoutSet: notStubbed("sparseCheckoutSet"),
		sparseCheckoutDisable: notStubbed("sparseCheckoutDisable"),
		sparseCheckoutList: notStubbed("sparseCheckoutList"),
		clone: notStubbed("clone"),
		aheadBehind: notStubbed("aheadBehind"),
		followState: notStubbed("followState"),
		workTreeState: notStubbed("workTreeState"),
		operationInProgress: notStubbed("operationInProgress"),
		submoduleState: notStubbed("submoduleState"),
		submoduleUrlBase: notStubbed("submoduleUrlBase"),
		mergeFastForward: notStubbed("mergeFastForward"),
		infoExcludeList: notStubbed("infoExcludeList"),
		infoExcludeAdd: notStubbed("infoExcludeAdd"),
		lfsInstall: notStubbed("lfsInstall"),
		lfsFetch: notStubbed("lfsFetch"),
		remoteHead: notStubbed("remoteHead"),
		configSet: notStubbed("configSet"),
		configAdd: notStubbed("configAdd"),
		init: notStubbed("init"),
		version: notStubbed("version"),
		add: notStubbed("add"),
		nameStatus: notStubbed("nameStatus"),
		unstagedChanges: notStubbed("unstagedChanges"),
		stagedChanges: notStubbed("stagedChanges"),
		untrackedFiles: notStubbed("untrackedFiles"),
		ignoredFiles: notStubbed("ignoredFiles"),
		defaultBranch: notStubbed("defaultBranch"),
		currentBranch: notStubbed("currentBranch"),
		repoRoot: notStubbed("repoRoot"),
		commonDir: notStubbed("commonDir"),
		gitDir: notStubbed("gitDir"),
		stamp: notStubbed("stamp"),
		treeIdentity: notStubbed("treeIdentity"),
		upstream: notStubbed("upstream"),
		upstreamOf: notStubbed("upstreamOf"),
		configGet: notStubbed("configGet"),
		remoteUrl: notStubbed("remoteUrl"),
		commitInfo: notStubbed("commitInfo"),
		log: notStubbed("log"),
		status: notStubbed("status"),
		lsRemote: notStubbed("lsRemote"),
		remoteAdd: notStubbed("remoteAdd"),
		remoteRemove: notStubbed("remoteRemove"),
		remoteSetUrl: notStubbed("remoteSetUrl"),
		stashPush: notStubbed("stashPush"),
		stashPop: notStubbed("stashPop"),
		stashApply: notStubbed("stashApply"),
		stashDrop: notStubbed("stashDrop"),
		stashList: notStubbed("stashList"),
		branchList: notStubbed("branchList"),
		tagCreate: notStubbed("tagCreate"),
		tagDelete: notStubbed("tagDelete"),
		tagList: notStubbed("tagList"),
		forEachRef: notStubbed("forEachRef"),
		revList: notStubbed("revList"),
		commit: notStubbed("commit"),
		workTreePatch: notStubbed("workTreePatch"),
		workTreePatchEntries: notStubbed("workTreePatchEntries"),
		wouldOverwrite: notStubbed("wouldOverwrite"),
		apply: notStubbed("apply"),
		applyReport: notStubbed("applyReport"),
		raw: notStubbed("raw"),
		objectInfo: notStubbed("objectInfo"),
		readObject: notStubbed("readObject"),
		hashObject: notStubbed("hashObject"),
		hashFile: notStubbed("hashFile"),
		conflictMarkers: notStubbed("conflictMarkers"),
		push: notStubbed("push"),
		pull: notStubbed("pull"),
		configList: notStubbed("configList"),
		configListWithScope: notStubbed("configListWithScope"),
		configGetAll: notStubbed("configGetAll"),
		configUnset: notStubbed("configUnset"),
		configRemoveSection: notStubbed("configRemoveSection"),
		configRenameSection: notStubbed("configRenameSection"),
		rm: notStubbed("rm"),
		mv: notStubbed("mv"),
		checkIgnore: notStubbed("checkIgnore"),
		worktreeAdd: notStubbed("worktreeAdd"),
		worktreeList: notStubbed("worktreeList"),
		worktreeRemove: notStubbed("worktreeRemove"),
		lsFiles: notStubbed("lsFiles"),
		...overrides,
	});

	/**
	 * The test layer: {@link Git.makeTest} behind `Layer.succeed`, so a suite
	 * provides only the methods it exercises.
	 *
	 * @remarks
	 * A parameterized layer factory mints a **fresh reference per call**, and
	 * layers memoize by reference — bind the result to a `const` and reuse it
	 * rather than calling `layerTest(...)` at each composition site.
	 *
	 * @example
	 * ```ts
	 * import { Git, LsTreeEntry } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * const TestGit = Git.layerTest({
	 *   lsTree: () =>
	 *     Effect.succeed([
	 *       LsTreeEntry.make({ mode: "100644", type: "blob", oid: "0".repeat(40), path: "package.json" }),
	 *     ]),
	 * });
	 * // program.pipe(Effect.provide(TestGit))
	 * ```
	 */
	static readonly layerTest = (overrides: Partial<GitShape> = {}): Layer.Layer<Git> =>
		Layer.succeed(Git, Git.makeTest(overrides));

	/**
	 * A test double of the service run in a directory that is not inside a git repository: each member fails or
	 * answers as {@link Git.layer} does there, with the same error class and field values, so a test of code that
	 * must cope outside a repository takes the error path the live layer takes.
	 *
	 * @remarks
	 * Every error names the `cwd` the call was given, as the live layer's do. What each member does:
	 *
	 * - **Fails with {@link NotARepositoryError}** — every member that needs a repository and is not listed below,
	 *   `repoRoot`, `commonDir`, `gitDir`, `status`, `revParse`, `log`, the fetch, push and pull members and the whole
	 *   mutating tier included. That covers the diff reads not listed below, every config write with no `file`, and
	 *   `configGet` or `configList` with `scope` `"local"` or `"worktree"`. `hashObject` with `write: true` fails the
	 *   same way.
	 * - **Answers** — `treeIdentity` answers `Option.none()`.
	 * - **Dies, naming the member,** where the live answer depends on something besides the directory: `version`
	 *   (the installed git), `raw` (the arguments), `init` and `clone` (create a repository), `lsRemote` and
	 *   `remoteHead` (a URL needs no repository), `lfsInstall` and `lfsFetch` (whether git-lfs is installed),
	 *   `apply` and `applyReport` (git applies a patch to plain files), `diffFile` (git falls back to comparing the ref
	 *   and the path as two files), `hashFile` (the file), `hashObject` without `write` (the content alone),
	 *   `configGetAll`, `configListWithScope`, and `configGet` and `configList` at any other scope (the user's and the
	 *   system's configuration), and the config writes (`configSet`, `configAdd`, `configUnset`, `configRemoveSection`
	 *   and `configRenameSection`) given a `file` (that file).
	 *
	 * The double models a call that reaches git: a call the live layer refuses before spawning (an option-like ref,
	 * an empty `fetchRefspecs` list) or answers without spawning (`conflictMarkers` with no paths, an empty patch)
	 * still gets the answer above, and no answer depends on the run options in force.
	 *
	 * `overrides` replace members by name, so a test can still stub one. Unlike {@link Git.makeTest}, an unstubbed
	 * member here does not die by default: it fails as live git does outside a repository.
	 *
	 * @example
	 * ```ts
	 * import { Git, NotARepositoryError } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * const outside = Git.makeNotARepository();
	 * const program = Effect.flip(outside.repoRoot("/tmp/plain"));
	 * // fails with NotARepositoryError { cwd: "/tmp/plain" }, as Git.layer does
	 * ```
	 */
	static readonly makeNotARepository = (overrides: Partial<GitShape> = {}): GitShape => ({
		show: outsideRepository,
		diffFile: unmodelledOutside("diffFile", "whether the ref and the path name two files git can compare"),
		lsTree: outsideRepository,
		refExists: outsideRepository,
		mergeBase: outsideRepository,
		mergeBaseOption: outsideRepository,
		isAncestor: outsideRepository,
		changedFiles: outsideRepository,
		workingChanges: outsideRepository,
		revParse: outsideRepository,
		checkout: outsideRepository,
		checkoutExpecting: outsideRepository,
		fetch: outsideRepository,
		fetchAny: outsideRepository,
		fetchRefspecs: outsideRepository,
		fetchUnshallow: outsideRepository,
		isShallow: outsideRepository,
		commitsThatAdd: outsideRepository,
		reset: outsideRepository,
		clean: outsideRepository,
		restore: outsideRepository,
		branchCreate: outsideRepository,
		branchDelete: outsideRepository,
		submoduleUpdate: outsideRepository,
		submoduleAdd: outsideRepository,
		submoduleStatus: outsideRepository,
		submoduleInit: outsideRepository,
		submoduleDeinit: outsideRepository,
		submoduleSync: outsideRepository,
		submoduleSetUrl: outsideRepository,
		submoduleSetBranch: outsideRepository,
		submoduleAbsorbgitdirs: outsideRepository,
		submoduleForeach: outsideRepository,
		sparseCheckoutSet: outsideRepository,
		sparseCheckoutDisable: outsideRepository,
		sparseCheckoutList: outsideRepository,
		clone: unmodelledOutside("clone", "the URL, and it creates a repository"),
		aheadBehind: outsideRepository,
		followState: outsideRepository,
		workTreeState: outsideRepository,
		operationInProgress: outsideRepository,
		submoduleState: outsideRepository,
		submoduleUrlBase: outsideRepository,
		mergeFastForward: outsideRepository,
		infoExcludeList: outsideRepository,
		infoExcludeAdd: outsideRepository,
		lfsInstall: unmodelledOutside("lfsInstall", "whether git-lfs is installed"),
		lfsFetch: unmodelledOutside("lfsFetch", "whether git-lfs is installed"),
		remoteHead: unmodelledOutside("remoteHead", "the remote, since a URL needs no repository"),
		configSet: (cwd, _key, _value, options) =>
			options?.file === undefined ? outsideRepository(cwd) : unmodelledOutside("configSet", "the file it names")(),
		configAdd: (cwd, _key, _value, options) =>
			options?.file === undefined ? outsideRepository(cwd) : unmodelledOutside("configAdd", "the file it names")(),
		init: unmodelledOutside("init", "the path, and it creates a repository"),
		version: unmodelledOutside("version", "the installed git"),
		add: outsideRepository,
		nameStatus: outsideRepository,
		unstagedChanges: outsideRepository,
		stagedChanges: outsideRepository,
		untrackedFiles: outsideRepository,
		ignoredFiles: outsideRepository,
		defaultBranch: outsideRepository,
		currentBranch: outsideRepository,
		repoRoot: outsideRepository,
		commonDir: outsideRepository,
		gitDir: outsideRepository,
		stamp: outsideRepository,
		treeIdentity: () => Effect.succeed(Option.none()),
		upstream: outsideRepository,
		upstreamOf: outsideRepository,
		configGet: (cwd, _key, options) =>
			isRepositoryScope(options?.scope)
				? outsideRepository(cwd)
				: unmodelledOutside("configGet", "the user's and the system's configuration")(),
		remoteUrl: outsideRepository,
		commitInfo: outsideRepository,
		log: outsideRepository,
		status: outsideRepository,
		lsRemote: unmodelledOutside("lsRemote", "the remote, since a URL needs no repository"),
		remoteAdd: outsideRepository,
		remoteRemove: outsideRepository,
		remoteSetUrl: outsideRepository,
		stashPush: outsideRepository,
		stashPop: outsideRepository,
		stashApply: outsideRepository,
		stashDrop: outsideRepository,
		stashList: outsideRepository,
		branchList: outsideRepository,
		tagCreate: outsideRepository,
		tagDelete: outsideRepository,
		tagList: outsideRepository,
		forEachRef: outsideRepository,
		revList: outsideRepository,
		commit: outsideRepository,
		workTreePatch: outsideRepository,
		workTreePatchEntries: outsideRepository,
		wouldOverwrite: outsideRepository,
		apply: unmodelledOutside("apply", "the patch, which git applies to plain files"),
		applyReport: unmodelledOutside("applyReport", "the patch, which git applies to plain files"),
		raw: unmodelledOutside("raw", "the arguments"),
		objectInfo: outsideRepository,
		readObject: outsideRepository,
		hashObject: (cwd, _content, options) =>
			options?.write === true
				? outsideRepository(cwd)
				: unmodelledOutside("hashObject", "the content alone when write is off")(),
		hashFile: unmodelledOutside("hashFile", "the file"),
		conflictMarkers: outsideRepository,
		push: outsideRepository,
		pull: outsideRepository,
		configList: (cwd, options) =>
			options?.file === undefined && isRepositoryScope(options?.scope)
				? outsideRepository(cwd)
				: unmodelledOutside("configList", "the user's and the system's configuration, or the file it names")(),
		configListWithScope: unmodelledOutside("configListWithScope", "the user's and the system's configuration"),
		configGetAll: unmodelledOutside("configGetAll", "the user's and the system's configuration, or the file it names"),
		configUnset: (cwd, _key, options) =>
			options?.file === undefined ? outsideRepository(cwd) : unmodelledOutside("configUnset", "the file it names")(),
		configRemoveSection: (cwd, _section, options) =>
			options?.file === undefined
				? outsideRepository(cwd)
				: unmodelledOutside("configRemoveSection", "the file it names")(),
		configRenameSection: (cwd, _oldName, _newName, options) =>
			options?.file === undefined
				? outsideRepository(cwd)
				: unmodelledOutside("configRenameSection", "the file it names")(),
		rm: outsideRepository,
		mv: outsideRepository,
		checkIgnore: outsideRepository,
		worktreeAdd: outsideRepository,
		worktreeList: outsideRepository,
		worktreeRemove: outsideRepository,
		lsFiles: outsideRepository,
		...overrides,
	});

	/**
	 * {@link Git.makeNotARepository} behind `Layer.succeed`: the service as `Git.layer` behaves in a directory that is
	 * not inside a git repository, for a test of code that must cope there.
	 *
	 * @remarks
	 * Each call returns a new layer, and layers memoize by reference: bind the result to a `const` and reuse it.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { Effect, Option } from "effect";
	 *
	 * // Every member fails as live git does outside a repository, except the merged config read stubbed here.
	 * const OutsideGit = Git.layerNotARepository({ configGet: () => Effect.succeed(Option.none()) });
	 * // program.pipe(Effect.provide(OutsideGit))
	 * ```
	 */
	static readonly layerNotARepository = (overrides: Partial<GitShape> = {}): Layer.Layer<Git> =>
		Layer.succeed(Git, Git.makeNotARepository(overrides));
}
