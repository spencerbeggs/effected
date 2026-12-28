import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Random from "effect/Random";
import * as Result from "effect/Result";
import type { AtomicFileOptions, AtomicFileWriteStep } from "../../AtomicFileWrite.js";
import { AtomicFileWriteError } from "../../AtomicFileWrite.js";
import { syncEntry } from "../syncEntry.js";
import { planConfined, refusing } from "./confinement.js";
import { checkOpened, checkTemp } from "./openedFile.js";
import type { Refused } from "./refusal.js";
import { validate, validateMode } from "./validate.js";

/**
 * The body of {@link AtomicFile.write}, with a hook `update` uses: `beforeRename` runs with the path the rename will
 * replace immediately before the last confinement check and the `rename` (or before the write-through `writeFile`),
 * and a failure from it removes the temp as any other failure does and passes through unwrapped. `write` passes none.
 */
export const writeWith = <E = never>(
	target: string,
	content: string | Uint8Array,
	options: AtomicFileOptions | undefined,
	beforeRename: ((final: string) => Effect.Effect<void, E>) | undefined,
): Effect.Effect<void, E | AtomicFileWriteError, FileSystem.FileSystem | Path.Path> =>
	Effect.gen(function* () {
		const confineTo = options?.confineTo;
		const given = options?.links;
		const asked = options?.mode;
		yield* validate("AtomicFile.write", confineTo, given);
		yield* validateMode("AtomicFile.write", asked);
		// Unset under confineTo, a link at the target is refused rather than followed or replaced.
		const links = given ?? (confineTo === undefined ? "follow" : "refuse");
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		/** Name the step a filesystem failure came from. */
		const at = <A, R>(operation: AtomicFileWriteStep, effect: Effect.Effect<A, PlatformError.PlatformError, R>) =>
			Effect.mapError(effect, (cause) => AtomicFileWriteError.make({ operation, path: target, cause }));
		const refuseWrite = (realRoot: string, refusal: Refused) =>
			at("confine", refusing(fs, path, realRoot, target, refusal, "write"));

		const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;

		let final = target;
		// Under confineTo, the check to repeat before each path call on the temp.
		let verify: Effect.Effect<void, AtomicFileWriteError> | undefined;
		// And the check of the temp itself once it is open, before any content goes into it.
		let checked: (handle: FileSystem.File, temp: string) => Effect.Effect<void, AtomicFileWriteError> = () =>
			Effect.void;
		if (confineTo !== undefined) {
			const plan = yield* at("confine", planConfined(fs, path, target, confineTo, links === "replace"));
			const { refusal } = yield* at("confine", plan.check);
			if (refusal !== undefined) return yield* refuseWrite(plan.realRoot, refusal);
			final = plan.final;
			const again = at("confine", plan.check).pipe(
				Effect.flatMap(({ refusal }) => (refusal === undefined ? Effect.void : refuseWrite(plan.realRoot, refusal))),
			);
			verify = again;
			const named = { target, confineTo, method: "write" };
			checked = (handle, temp) =>
				at("confine", checkOpened(fs, path, handle, plan.realRoot, named)).pipe(
					Effect.andThen(again),
					Effect.andThen(at("confine", checkTemp(fs, handle, temp, named))),
				);
		} else if (links === "follow") {
			// The rename must land on the file behind any symlinks, so the link survives. A link realPath cannot follow is
			// written through, which leaves its resolution to the filesystem. That is a dangling one, or one whose text a
			// realPath applies lexically.
			const real = yield* Effect.result(fs.realPath(target));
			if (Result.isFailure(real)) {
				if (real.failure.reason._tag !== "NotFound") return yield* at("resolve", Effect.fail(real.failure));
				const link = yield* Effect.result(fs.readLink(target));
				if (Result.isSuccess(link)) {
					if (beforeRename !== undefined) yield* beforeRename(target);
					if (asked === undefined) return yield* at("write-through", fs.writeFile(target, bytes));
					// The file may exist with looser bits, which neither writeFile's mode nor open's changes, so they are set before
					// it is emptied: a chmod that is refused has then lost nothing. "r+" is the one flag that neither truncates nor
					// appends (Windows does not truncate a file opened to append), and it creates nothing, so an absent file is
					// opened a second time. The second chmod is the temp's, below.
					return yield* at(
						"write-through",
						Effect.scoped(
							Effect.gen(function* () {
								const file = yield* fs.open(target, { flag: "r+" }).pipe(
									Effect.catchIf(
										(error) => error.reason._tag === "NotFound",
										() => fs.open(target, { flag: "w", mode: asked }),
									),
								);
								yield* fs.chmod(target, asked);
								yield* file.truncate();
								yield* file.writeAll(bytes);
								yield* fs.chmod(target, asked);
							}),
						),
					);
				}
			} else {
				final = real.success;
			}
		}

		// The existing mode comes from the inode the rename replaces: the resolved file under "follow" (stat), the entry at
		// the target itself otherwise (lstat). A link being replaced is not a file whose mode or writability matters, so it
		// contributes neither, and the file it points to is never consulted.
		const existing = yield* at(
			"stat",
			(links === "follow" ? fs.stat(final) : fs.lstat(final)).pipe(
				Effect.map((info): number | undefined => (info.type === "SymbolicLink" ? undefined : info.mode & 0o7777)),
				Effect.catch((error) => (error.reason._tag === "NotFound" ? Effect.succeed(undefined) : Effect.fail(error))),
			),
		);
		// A rename needs only the directory's permission, so without this a read-only file would be replaced where a plain
		// write refuses. Ask the platform, never the mode bits: ACLs and ownership decide too.
		if (existing !== undefined) yield* at("access", fs.access(final, { writable: true }));
		const mode = asked ?? existing;
		const suffix = yield* Random.nextIntBetween(0, 0x7fffffff);
		const temp = path.join(path.dirname(final), `.effected-${suffix.toString(36)}.tmp`);

		// The temp is ours to remove only once our open made it: `wx` failing means it is another writer's. Uninterruptible
		// so an interrupt cannot land between the open and arming the cleanup, which would leak the temp. Under confineTo the
		// checks run again before every path call that follows planning: the open, the chmod and the rename. A refusal after
		// the open still removes the temp: its random name was created exclusively, so the path reaches our temp or nothing.
		const confined = verify ?? Effect.void;
		let opened = false;
		yield* Effect.gen(function* () {
			yield* confined;
			yield* Effect.scoped(
				Effect.gen(function* () {
					const file = yield* at(
						"open",
						fs.open(temp, mode === undefined ? { flag: "wx" } : { flag: "wx", mode }),
					).pipe(
						Effect.tap(() =>
							Effect.sync(() => {
								opened = true;
							}),
						),
						Effect.uninterruptible,
					);
					yield* checked(file, temp);
					// No byte goes into a file whose bits are not the ones asked for.
					if (asked !== undefined) yield* at("chmod", fs.chmod(temp, asked));
					yield* at("write", file.writeAll(bytes));
					yield* at("sync", file.sync);
				}),
			);
			// open's mode is subject to umask, so it can land narrower than the original. Bits asked for were set before the
			// write too, and are set again here because a write by an unprivileged process clears setuid and setgid.
			if (mode !== undefined) {
				yield* confined;
				yield* at("chmod", fs.chmod(temp, mode));
			}
			if (beforeRename !== undefined) yield* beforeRename(final);
			yield* confined;
			yield* at("rename", fs.rename(temp, final));
		}).pipe(Effect.onError(() => (opened ? fs.remove(temp, { force: true }).pipe(Effect.ignore) : Effect.void)));

		// The rename is an entry in the directory, so only the directory's own sync makes it durable. It has happened by
		// now, so a failure here says the target was replaced.
		if (options?.syncDirectory === true) {
			yield* syncEntry(fs, path.dirname(final)).pipe(
				Effect.mapError((cause) =>
					AtomicFileWriteError.make({ operation: "sync", replaced: true, path: target, cause }),
				),
			);
		}
	});
