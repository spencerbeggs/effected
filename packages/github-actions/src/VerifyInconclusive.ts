import * as Data from "effect/Data";

/**
 * What a `verify` fails with to say "I could not check this entry": the call fails, and the entry is kept.
 *
 * @remarks
 * A `verify` on `ToolInstaller`'s `provisionFile`, `provisionArchive` or `provisionBuild`, or on
 * `PackageManagerInstaller.install`, has two endings besides a pass. Any other failure says the entry is bad: a hit
 * is evicted and installed once more, and a fresh install is evicted and the call fails. This one says nothing about
 * the entry, only that the check itself could not run (no scratch directory, no shell): the installer evicts nothing
 * and installs nothing more, and the call fails with this error, unchanged. That holds on a hit and on a fresh
 * install alike, so a fresh entry that could not be checked stays in the cache, and the next call checks it again.
 *
 * `cause` is the caller's own error, typed, so the caller keeps its own error channel: the call's error carries
 * `VerifyInconclusive<A>`, and `Effect.catchTag("VerifyInconclusive", ...)` hands `cause` back as it was failed with.
 * `message` is fixed text and never reads `cause`, which may hold what the check printed.
 *
 * A `Data.TaggedError` rather than a schema class, because `cause` is the caller's own value, of the caller's own
 * type: there is nothing for a schema to describe.
 *
 * @example
 * ```ts
 * import { ToolInstaller, VerifyInconclusive } from "@effected/github-actions";
 * import { Data, Effect } from "effect";
 *
 * class CheckFailed extends Data.TaggedError("CheckFailed")<{ readonly code: number }> {}
 * class CheckNotRun extends Data.TaggedError("CheckNotRun") {}
 *
 * declare const runCheck: (prefix: string) => Effect.Effect<number, CheckNotRun>;
 *
 * const program = Effect.gen(function* () {
 *   const installer = yield* ToolInstaller;
 *   return yield* installer.provisionBuild({
 *     tool: "silk-build-jq",
 *     version: "1.7.1",
 *     build: () => Effect.void,
 *     verify: (entry) =>
 *       runCheck(entry.directory).pipe(
 *         // The check could not start: fail the call, keep the entry.
 *         Effect.mapError((cause) => new VerifyInconclusive({ cause })),
 *         // The check ran and failed: the entry is bad, so it is evicted and built again.
 *         Effect.flatMap((code) => (code === 0 ? Effect.void : Effect.fail(new CheckFailed({ code })))),
 *       ),
 *   });
 * });
 * ```
 *
 * @public
 */
export class VerifyInconclusive<A = unknown> extends Data.TaggedError("VerifyInconclusive")<{
	/** The caller's own error: why the check could not run. */
	readonly cause: A;
}> {
	/** Fixed text: never what `cause` says, which may hold the check's output. */
	override get message(): string {
		return "The verify check could not be run, so the entry was kept and the call failed";
	}
}
