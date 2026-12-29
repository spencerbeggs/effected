// The typed failure of catalog *assembly* — reading and validating whatever
// declares a workspace's catalogs — defined here so the `CatalogResolver`
// contract can name it in its error channel and every consumer can branch on
// it without `_tag`-sniffing an untyped defect.
//
// It lives in its own module (rather than beside `CatalogResolver`) for the
// same reason `DependencyResolutionError` lives in `WorkspaceResolver.ts`:
// both resolver modules must be able to reference it without creating an
// import cycle (`noImportCycles` is an error here).

import * as CauseMessage from "@effected/telemetry/CauseMessage";
import * as Schema from "effect/Schema";
import { CAUSE_DEPTH, isCommandError, read, tail, withheldText } from "./internal/resolverOutput.js";
import { DependencyResolutionError } from "./WorkspaceResolver.js";

/**
 * Raised when a workspace's catalogs cannot be assembled — a `pnpm-workspace.yaml`
 * that is unreadable or not valid YAML, a root `package.json` `workspaces` field
 * whose shape or catalog blocks are malformed in a way pnpm itself rejects
 * (including the default catalog declared twice), or a config dependency whose
 * `pnpmfile.cjs` cannot be loaded or replayed.
 *
 * @remarks
 * A *missing* `pnpm-workspace.yaml`, an *absent* `workspaces` field, or one
 * explicitly `null` is not an error: there is simply nothing to misread, so
 * assembly yields the empty set. The reader is otherwise **hard-fail by design** —
 * a silently-empty catalog read is the "every dependency looks newly added" bug,
 * because catalog output is load-bearing for snapshot diffing.
 *
 * Defined next to the {@link CatalogResolver} contract that raises it, so a
 * consumer tells an assembly failure from a resolution failure by catching the
 * tag (`Effect.catchTag("CatalogAssemblyError", ...)`) rather than inspecting an
 * untyped defect `cause`.
 *
 * @public
 */
export class CatalogAssemblyError extends Schema.TaggedError<CatalogAssemblyError>()("CatalogAssemblyError", {
	/**
	 * Which input failed: `manifest` for a file-level or top-level shape problem,
	 * `catalog` for a malformed catalog block or the double-default duplication,
	 * `hooks` for a config-dependency `pnpmfile.cjs` load or replay failure.
	 */
	source: Schema.Literals(["manifest", "catalog", "hooks"]),
	/** The file, the catalog name, or the config dependency name. */
	path: Schema.String,
	/** The originating failure. */
	cause: Schema.Defect(),
	/**
	 * Why a `hooks`-source failure could not resolve a config dependency at its
	 * declared version, when that is what failed. Absent for every other
	 * failure, including a pnpmfile that resolved but failed to load or replay.
	 *
	 * - `notInstalled` — the declared version is in neither
	 *   `node_modules/.pnpm-config` nor any pnpm store, and the replaying layer
	 *   does not fetch. Typical of the base side of a diff across a
	 *   config-dependency bump: that side declares a version this checkout never
	 *   installed.
	 * - `ambiguous` — one store holds the declared version more than once, and
	 *   nothing records which copy the declaration pinned.
	 * - `fetchFailed` — the replaying layer tried to fetch the declared version
	 *   into the store and the fetch failed. The package manager's own integrity
	 *   check rejecting the download lands here too.
	 * - `integrityMismatch` — the inline `configDependencies` integrity and the
	 *   lockfile's recorded integrity disagree, so nothing was fetched.
	 * - `integrityUnavailable` — a fetch was needed but the declaring side records
	 *   no integrity to verify it against (no inline integrity, and no lockfile
	 *   entry, or a lockfile that could not be read), so nothing was fetched.
	 */
	reason: Schema.optionalKey(
		Schema.Literals(["notInstalled", "ambiguous", "fetchFailed", "integrityMismatch", "integrityUnavailable"]),
	),
	/**
	 * The raising layer's own account of the failure: what was declared, what it found and searched, and what to do
	 * about it, such as the `pnpm add --config` run that populates a store. Never a child's text, so `message` renders
	 * it after the summary even where it withholds `cause`. Absent where `cause` is the whole account.
	 */
	detail: Schema.optionalKey(Schema.String),
}) {
	/**
	 * Names the failing source, its path and, for a `hooks` failure, its `reason`, then `detail` when there is one;
	 * for a `manifest` or `catalog` failure, the cause's own message follows. Never a `hooks` cause's text.
	 *
	 * @remarks
	 * A `hooks` cause is where a config dependency's load, replay or fetch fails, and under a subprocess catalog
	 * resolver that is what a child printed: a pnpmfile's serialized error, a command error holding the child's
	 * streams, or a fetch diagnosis quoting the package manager's stderr. A message is what every span, log line and
	 * report the error reaches renders, so that text stays on `cause`, read on purpose, and
	 * {@link CatalogAssemblyError.messageWithOutput} renders its tail for a caller that wants it in its own log.
	 *
	 * A `manifest` or `catalog` cause is a read or parse failure of the file `path` names (an unreadable or malformed
	 * `pnpm-workspace.yaml` or `package.json`, a malformed catalog block), so its message, which is where the position
	 * of the fault lives, still follows the summary. It is withheld too when anything along its cause chain could hold
	 * output: a `hooks` assembly error, a command error, or a `DependencyResolutionError` with a cause. A cause that is
	 * itself a `CatalogAssemblyError` (a nested assembly error) already renders its own summary, so its message is used
	 * as it is rather than prefixed a second time.
	 */
	override get message(): string {
		if (this.cause instanceof CatalogAssemblyError) return this.cause.message;
		const named = `Failed to assemble catalogs from ${this.source} ${this.path}${this.reason === undefined ? "" : ` (${this.reason})`}`;
		const summary = this.detail === undefined ? named : `${named}: ${this.detail}`;
		if (withholdsCause(this)) return summary;
		const detail = CauseMessage.fromUnknown(this.cause);
		return detail === undefined ? summary : `${summary}: ${detail}`;
	}

	/**
	 * The `message` followed by the last 2000 characters of the cause's text the message withholds, for a caller that
	 * writes the failure to its own log; the `message` alone when it withholds nothing.
	 *
	 * @remarks
	 * The withheld text is the cause's own `messageWithOutput()` when it has one (a command error renders its captured
	 * stderr or stdout that way), else every message along its chain. When it is longer than 2000 characters its head
	 * is cut and the cut counted (`...[N chars truncated from head]...`), as `@effected/commands`' errors render theirs.
	 * It may be what a child printed, so it belongs only where the caller chose to put it.
	 */
	messageWithOutput(): string {
		if (this.cause instanceof CatalogAssemblyError) return this.cause.messageWithOutput();
		if (!withholdsCause(this)) return this.message;
		const withheld = withheldText(this.cause);
		return withheld === undefined || withheld.trim() === "" ? this.message : `${this.message}:\n${tail(withheld)}`;
	}

	/**
	 * `error` as a span may see it: the failure with a `cause` its message withholds replaced by a fixed explanatory
	 * error, keeping its source, path, reason and detail; any other failure as it is.
	 *
	 * @remarks
	 * A span ends with the exit of the effect it wraps, and a tracer may render, serialize or walk that exit, not only
	 * its message. So the cause {@link CatalogAssemblyError.message} withholds (a `hooks` cause, or a `manifest` or
	 * `catalog` cause whose chain could hold a child's output) is withheld from the span too. Every span that encloses
	 * a {@link CatalogResolver} call ends holding that cause unless it swaps the error for this stand-in, because a veil
	 * protects only the span that applies it. A nested assembly error is replaced the same way. A `manifest` or
	 * `catalog` cause that is a read or parse failure is kept.
	 *
	 * The stand-in is a new error and the original is untouched: the caller still receives the original, with its
	 * cause. Returns `error` itself when there is nothing to withhold. For a span that can also see a resolver's other
	 * failures, {@link CatalogResolver.standIn} covers this one and those.
	 *
	 * @param error - The failure to stand in for.
	 * @returns the failure without a cause that could hold output, or `error` itself
	 */
	static standIn(error: CatalogAssemblyError): CatalogAssemblyError {
		const cause =
			error.cause instanceof CatalogAssemblyError
				? CatalogAssemblyError.standIn(error.cause)
				: withholdsCause(error)
					? new Error(`the ${error.source} failure's cause is withheld from this span; the caller's error carries it`)
					: error.cause;
		if (cause === error.cause) return error;
		return CatalogAssemblyError.make({
			source: error.source,
			path: error.path,
			cause,
			...(error.reason === undefined ? {} : { reason: error.reason }),
			...(error.detail === undefined ? {} : { detail: error.detail }),
		});
	}
}

/**
 * Whether anything along `cause`'s chain could hold what a child printed: a `hooks` assembly error, a command error
 * (by its tag), or a resolution error with a cause. Bounded, so a cyclic chain cannot spin.
 */
export const chainHoldsOutput = (cause: unknown): boolean => {
	let node = cause;
	for (let depth = 0; depth < CAUSE_DEPTH && node !== undefined && node !== null; depth++) {
		if (node instanceof CatalogAssemblyError && node.source === "hooks") return true;
		if (isCommandError(node)) return true;
		if (node instanceof DependencyResolutionError && node.cause !== undefined) return true;
		node = read(node, "cause");
	}
	return false;
};

/** Whether `error`'s message withholds its cause: a `hooks` cause always, any other when its chain could hold output. */
const withholdsCause = (error: CatalogAssemblyError): boolean =>
	error.cause !== undefined && (error.source === "hooks" || chainHoldsOutput(error.cause));
