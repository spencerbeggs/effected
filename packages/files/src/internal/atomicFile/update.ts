import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as Schedule from "effect/Schedule";
import { AtomicFileLockConflictError } from "../../AtomicFileLock.js";
import { AtomicFileReadError } from "../../AtomicFileRead.js";
import type { AtomicFileUpdateError, AtomicFileUpdateOptions, AtomicFileUpdateStep } from "../../AtomicFileUpdate.js";
import {
	AtomicFileChangedError,
	AtomicFileGoneError,
	AtomicFileLockedError,
	AtomicFileStepError,
} from "../../AtomicFileUpdate.js";
import type { AtomicFileOptions } from "../../AtomicFileWrite.js";
import { AtomicFileWriteError } from "../../AtomicFileWrite.js";
import { absentAsNone } from "./absent.js";
import { confineLock } from "./confinedLock.js";
import { readText } from "./readText.js";
import { sameBytes } from "./sameBytes.js";
import { validate, validateMode } from "./validate.js";
import { writeWith } from "./write.js";

/**
 * The body of {@link AtomicFile.(update:1)}: take the lock, read, transform, write with the changed-underneath check as
 * the write's `beforeRename`, and release the lock when the scope closes. The caller opened the span.
 */
export const updateWith = <E, R>(
	target: string,
	mayCreate: boolean,
	transform: (text: Option.Option<string>) => Effect.Effect<string, E, R>,
	options: AtomicFileUpdateOptions | undefined,
): Effect.Effect<void, E | AtomicFileUpdateError, R | FileSystem.FileSystem | Path.Path> =>
	Effect.gen(function* () {
		const confineTo: unknown = options?.confineTo;
		const given: unknown = options?.mayCreate;
		if (given !== undefined && typeof given !== "boolean") {
			return yield* Effect.die(
				new Error(`AtomicFile.update: mayCreate must be a boolean, received ${JSON.stringify(given)}`),
			);
		}
		yield* validate("AtomicFile.update", confineTo, undefined);
		const mode = options?.mode;
		yield* validateMode("AtomicFile.update", mode);
		const confine = typeof confineTo === "string" ? { confineTo } : undefined;
		const written: AtomicFileOptions = {
			...confine,
			...(mode === undefined ? {} : { mode }),
			syncDirectory: options?.syncDirectory === true,
		};
		const fs = yield* FileSystem.FileSystem;
		const lock = options?.lock?.path ?? `${target}.lock`;

		/**
		 * Name the step a filesystem failure came from, a `readText` or `write` error unwrapped to its `PlatformError`;
		 * any other error passes through.
		 */
		const inStep = <A, E2, R2>(
			operation: AtomicFileUpdateStep,
			effect: Effect.Effect<A, E2 | PlatformError.PlatformError | AtomicFileReadError | AtomicFileWriteError, R2>,
		): Effect.Effect<
			A,
			Exclude<E2, PlatformError.PlatformError | AtomicFileReadError | AtomicFileWriteError> | AtomicFileStepError,
			R2
		> =>
			Effect.mapError(effect, (error) =>
				error instanceof PlatformError.PlatformError
					? AtomicFileStepError.make({ operation, path: target, cause: error })
					: error instanceof AtomicFileReadError || error instanceof AtomicFileWriteError
						? AtomicFileStepError.make({
								operation,
								innerOperation: error.operation,
								...(error instanceof AtomicFileWriteError && error.replaced === true ? { replaced: true } : {}),
								path: target,
								cause: error.cause,
							})
						: (error as Exclude<E2, PlatformError.PlatformError | AtomicFileReadError | AtomicFileWriteError>),
			);
		const conflict = (entry: typeof AtomicFileLockConflictError.Type.entry) =>
			AtomicFileLockConflictError.make({ path: target, lock, entry });

		// Under confineTo the check runs again before each attempt to create the lock and before its removal. The lock holds
		// no token, so after a directory above it was linked elsewhere nothing else tells it from another holder's.
		const { file, checkLock, checkDirectory } = yield* inStep(
			"lock",
			confineLock(fs, yield* Path.Path, lock, confine?.confineTo, {
				failed: (cause) => cause,
				method: "update",
				owned: target,
			}),
		);
		const schedule = (options?.lock?.retry ?? Schedule.spaced("25 millis")).pipe(
			Schedule.upTo({ duration: options?.lock?.timeout ?? "5 seconds" }),
		);
		// A taken lock path is a held lock only while a regular file holds it; any other entry is no lock another
		// writer will release, so it fails at once instead of being retried until the timeout.
		const held = (
			error: PlatformError.PlatformError,
		): Effect.Effect<never, PlatformError.PlatformError | AtomicFileLockConflictError> =>
			Effect.matchEffect(fs.lstat(file), {
				// Gone between the create and the lstat: released, so the retry may take it.
				onFailure: (failure) => Effect.fail(failure.reason._tag === "NotFound" ? error : failure),
				onSuccess: (info) => Effect.fail(info.type === "File" ? error : conflict(info.type)),
			});
		// acquireRelease arms the removal in the same uninterruptible step as the exclusive create, so a lock we made is
		// removed, unless its directory now leads elsewhere, and one another writer made never is. The retry sits outside it,
		// so the wait stays interruptible.
		const taken = (error: unknown): error is PlatformError.PlatformError =>
			error instanceof PlatformError.PlatformError && error.reason._tag === "AlreadyExists";
		yield* inStep(
			"lock",
			Effect.acquireRelease(Effect.andThen(checkLock, fs.writeFile(file, new Uint8Array(0), { flag: "wx" })), () =>
				checkDirectory.pipe(Effect.andThen(fs.remove(file)), Effect.ignore),
			).pipe(
				Effect.catchIf(taken, held),
				Effect.retry({ schedule, while: taken }),
				Effect.catchIf(taken, () => Effect.fail(AtomicFileLockedError.make({ path: target, lock }))),
			),
		);

		const read = yield* inStep(
			"read",
			readText(target, confine).pipe(
				Effect.map(({ text }) => Option.some(text)),
				Effect.catch((error) =>
					error.cause.reason._tag === "NotFound" ? Effect.succeed(Option.none<string>()) : Effect.fail(error),
				),
			),
		);
		if (Option.isNone(read) && !mayCreate) return yield* AtomicFileGoneError.make({ path: target });
		const next = yield* transform(read);
		// readText decodes fatally, so encoding its text gives back exactly the bytes it read.
		const expected = Option.map(read, (text) => new TextEncoder().encode(text));
		yield* inStep(
			"write",
			writeWith(target, next, written, (final) =>
				inStep("write", absentAsNone(fs.readFile(final))).pipe(
					Effect.flatMap((now): Effect.Effect<void, AtomicFileChangedError | AtomicFileGoneError> => {
						if (Option.isNone(now)) {
							return Option.isSome(expected) ? Effect.fail(AtomicFileGoneError.make({ path: target })) : Effect.void;
						}
						return Option.isSome(expected) && sameBytes(expected.value, now.value)
							? Effect.void
							: Effect.fail(AtomicFileChangedError.make({ path: target }));
					}),
				),
			),
		);
	}).pipe(Effect.scoped);
