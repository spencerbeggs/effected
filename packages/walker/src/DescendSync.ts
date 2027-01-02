/**
 * The downward walk without an Effect runtime, over a file port the caller supplies.
 *
 * @remarks
 * Config evaluation and a Node SEA sidecar run before, or without, any Effect runtime. {@link descendSync} matches
 * exactly what `Descend.descend` matches: the same prefix, prune, boundary, symlink and error rules, from the same
 * code. `@effected/walker/node` binds the port to `node:fs` and `node:path`.
 *
 * @packageDocumentation
 */

import type * as GlobPattern from "@effected/glob/GlobPattern";
import * as Result from "effect/Result";
import * as Descend from "./Descend.js";
import type { DescendRequest, LstatAnswer, ReadAnswer, StatAnswer } from "./internal/descendMachine.js";
import { descendMachine, failureOf } from "./internal/descendMachine.js";
import type * as SyncPort from "./SyncPort.js";

/**
 * Options for `descendSync` / `descendEntriesSync`: every `Descend.Options`
 * field, plus the platform.
 *
 * @public
 */
export interface Options extends Descend.Options, SyncPort.Ops {}

/**
 * {@link Options} under `onUnreadable: "record"`.
 *
 * @public
 */
export interface RecordOptions extends Descend.RecordOptions, SyncPort.Ops {}

type AnySyncOptions = Omit<Options, "onUnreadable"> & {
	readonly onUnreadable?: "fail" | "skip" | "record";
};

const isNotFound = (error: unknown): boolean =>
	typeof error === "object" && error !== null && (error as { readonly code?: unknown }).code === "ENOENT";

const kindOf = (stats: SyncPort.Stats): "File" | "Directory" | "Other" =>
	stats.isFile() ? "File" : stats.isDirectory() ? "Directory" : "Other";

/** The sync driver of the shared walk. Throws only for a defect (an invalid `maxDepth`). */
const walkSync = (
	pattern: GlobPattern.GlobPattern,
	options: AnySyncOptions,
): Result.Result<
	{
		readonly entries: ReadonlyArray<Descend.Entry<SyncPort.Stats>>;
		readonly unreadable: ReadonlyArray<Descend.UnreadableDirectory<unknown>>;
		readonly links: ReadonlyArray<Descend.SkippedLink>;
	},
	Descend.DescendError
> => {
	const { fileSystem, path } = options;
	const read = <T>(f: () => T): ReadAnswer<T, unknown> => {
		try {
			return { _tag: "Ok", value: f() };
		} catch (cause) {
			return isNotFound(cause) ? { _tag: "NotFound" } : { _tag: "Failed", cause };
		}
	};
	const answer = (request: DescendRequest): unknown => {
		switch (request._tag) {
			case "Stat":
				try {
					const info = fileSystem.stat(request.path);
					return { kind: kindOf(info), info } satisfies StatAnswer<SyncPort.Stats>;
				} catch {
					return undefined;
				}
			case "Lstat":
				try {
					const info = fileSystem.lstat(request.path);
					return (
						info.isSymbolicLink() ? { kind: "SymbolicLink" } : { kind: kindOf(info), info }
					) satisfies LstatAnswer<SyncPort.Stats>;
				} catch {
					return undefined;
				}
			case "RealPath":
				return read(() => fileSystem.realPath(request.path));
			case "ReadDirectory":
				return read(() => fileSystem.readDirectory(request.path));
			case "ReadLink":
				try {
					return fileSystem.readLink?.(request.path);
				} catch {
					return undefined;
				}
		}
	};

	const machine = descendMachine<SyncPort.Stats, unknown>(pattern, options, {
		sep: path.sep,
		join: (a, b) => path.join(a, b),
		isAbsolute: (p) => path.isAbsolute(p),
	});
	let step = machine.next();
	while (step.done !== true) step = machine.next(answer(step.value));
	const result = step.value;
	if (result._tag === "Defect") throw new Error(result.message);
	if (result._tag === "Fail") {
		return Result.fail(new Descend.DescendError(failureOf(pattern, result)));
	}
	return Result.succeed({
		entries: result.entries,
		unreadable: result.unreadable,
		links: result.links,
	});
};

/**
 * `Descend.descend` under `onUnreadable: "record"`, synchronously over a caller-supplied port.
 *
 * @public
 */
export function descendSync(
	pattern: GlobPattern.GlobPattern,
	options: RecordOptions,
): Result.Result<Descend.Result<unknown>, Descend.DescendError>;
/**
 * `Descend.descend`, synchronously, over a caller-supplied file port: matching FILE
 * paths relative to `cwd` (POSIX separators), sorted.
 *
 * @remarks
 * The same walk as `Descend.descend` — it drives the same traversal, so every rule
 * holds identically: the literal fast path, the enumeration prefix, `prune`,
 * `boundaries`, the symlink posture and per-branch cycle guard under
 * `followSymlinks`, `onUnreadable` and the `maxDepth` failure. Failures are a
 * `Result` failure typed as `Descend.DescendError`; an invalid `maxDepth` is a defect
 * and throws. For a caller with no Effect runtime (config evaluation, a Node
 * SEA sidecar); inside Effect, use `Descend.descend`.
 *
 * @example
 * ```ts
 * import { GlobPattern } from "@effected/glob";
 * import { DescendSync } from "@effected/walker";
 * import { NodeSyncPort } from "@effected/walker/node";
 * import { Result } from "effect";
 *
 * const pattern = Result.getOrThrow(GlobPattern.compileResult("src/**"));
 * const files = DescendSync.descendSync(pattern, { cwd: "/repo", boundaries: ["package.json"], ...NodeSyncPort.ops });
 * ```
 *
 * @public
 */
export function descendSync(
	pattern: GlobPattern.GlobPattern,
	options: Options,
): Result.Result<ReadonlyArray<string>, Descend.DescendError>;
export function descendSync(
	pattern: GlobPattern.GlobPattern,
	options: Options | RecordOptions,
): Result.Result<ReadonlyArray<string> | Descend.Result<unknown>, Descend.DescendError> {
	return Result.map(walkSync(pattern, options), ({ entries, unreadable, links }) => {
		const matches = entries.map((entry) => entry.path);
		return options.onUnreadable === "record"
			? ({ matches, unreadable, links } satisfies Descend.Result<unknown>)
			: matches;
	});
}

/**
 * `Descend.descendEntries` under `onUnreadable: "record"`, synchronously over a caller-supplied port.
 *
 * @public
 */
export function descendEntriesSync(
	pattern: GlobPattern.GlobPattern,
	options: RecordOptions,
): Result.Result<Descend.EntriesResult<SyncPort.Stats, unknown>, Descend.DescendError>;
/**
 * `Descend.descendEntries`, synchronously: `descendSync`'s matches, each with
 * the stat the walk already read for it.
 *
 * @public
 */
export function descendEntriesSync(
	pattern: GlobPattern.GlobPattern,
	options: Options,
): Result.Result<ReadonlyArray<Descend.Entry<SyncPort.Stats>>, Descend.DescendError>;
export function descendEntriesSync(
	pattern: GlobPattern.GlobPattern,
	options: Options | RecordOptions,
): Result.Result<
	ReadonlyArray<Descend.Entry<SyncPort.Stats>> | Descend.EntriesResult<SyncPort.Stats, unknown>,
	Descend.DescendError
> {
	return Result.map(walkSync(pattern, options), ({ entries, unreadable, links }) =>
		options.onUnreadable === "record"
			? ({ matches: entries, unreadable, links } satisfies Descend.EntriesResult<SyncPort.Stats, unknown>)
			: entries,
	);
}
