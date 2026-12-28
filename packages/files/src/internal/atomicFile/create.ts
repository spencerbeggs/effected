import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Random from "effect/Random";
import type { AtomicFileCreateOptions, AtomicFileCreateStep } from "../../AtomicFileCreate.js";
import { AtomicFileCreateError, AtomicFileExistsError } from "../../AtomicFileCreate.js";
import { syncEntry } from "../syncEntry.js";
import { planConfined, refusing } from "./confinement.js";
import { checkOpened, checkTemp } from "./openedFile.js";
import { validate, validateMode } from "./validate.js";

/**
 * The body of {@link AtomicFile.create}, which a lock's creates share: write a synced temp beside the target and
 * publish it with a hard link, which fails when the name is taken. The temp is removed on every exit once our `open`
 * made it. `method` names the entry point in a defect and in a refusal.
 */
export const createWith = (
	method: "create" | "withLock",
	target: string,
	content: string | Uint8Array,
	options: AtomicFileCreateOptions | undefined,
): Effect.Effect<void, AtomicFileCreateError | AtomicFileExistsError, FileSystem.FileSystem | Path.Path> =>
	Effect.gen(function* () {
		const confineTo: unknown = options?.confineTo;
		const mode = options?.mode;
		yield* validate(`AtomicFile.${method}`, confineTo, undefined);
		yield* validateMode(`AtomicFile.${method}`, mode);
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const at = <A, R>(operation: AtomicFileCreateStep, effect: Effect.Effect<A, PlatformError.PlatformError, R>) =>
			Effect.mapError(effect, (cause) => AtomicFileCreateError.make({ operation, path: target, cause }));
		const exists = AtomicFileExistsError.make({ path: target });
		const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;

		let final = target;
		let confined: Effect.Effect<void, AtomicFileCreateError | AtomicFileExistsError> = Effect.void;
		let checked: (
			handle: FileSystem.File,
			temp: string,
		) => Effect.Effect<void, AtomicFileCreateError | AtomicFileExistsError> = () => Effect.void;
		if (typeof confineTo === "string") {
			const plan = yield* at("confine", planConfined(fs, path, target, confineTo, false));
			final = plan.final;
			// A link at the target is an entry that exists, as it is unconfined, where the hard link refuses it.
			const again = at("confine", plan.check).pipe(
				Effect.flatMap(({ refusal }): Effect.Effect<void, AtomicFileCreateError | AtomicFileExistsError> => {
					if (refusal === undefined) return Effect.void;
					if (refusal.reason === "linked-target") return Effect.fail(exists);
					return at("confine", refusing(fs, path, plan.realRoot, target, refusal, method));
				}),
			);
			confined = again;
			const named = { target, confineTo, method };
			checked = (handle, temp) =>
				at("confine", checkOpened(fs, path, handle, plan.realRoot, named)).pipe(
					Effect.andThen(again),
					Effect.andThen(at("confine", checkTemp(fs, handle, temp, named))),
				);
		}
		const suffix = yield* Random.nextIntBetween(0, 0x7fffffff);
		const temp = path.join(path.dirname(final), `.effected-${suffix.toString(36)}.tmp`);

		// As in the write: the temp is ours to remove only once our open made it, and the removal waits until it is closed.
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
					yield* at("write", file.writeAll(bytes));
					yield* at("sync", file.sync);
				}),
			);
			if (mode !== undefined) {
				yield* confined;
				yield* at("chmod", fs.chmod(temp, mode));
			}
			yield* confined;
			// link(2) never replaces and never follows a link at the new name, so this is the exclusive step.
			yield* fs
				.link(temp, final)
				.pipe(
					Effect.catch(
						(error): Effect.Effect<never, AtomicFileCreateError | AtomicFileExistsError> =>
							error.reason._tag === "AlreadyExists" ? Effect.fail(exists) : at("link", Effect.fail(error)),
					),
				);
		}).pipe(
			Effect.ensuring(
				Effect.suspend(() => (opened ? fs.remove(temp, { force: true }).pipe(Effect.ignore) : Effect.void)),
			),
		);

		// As in the write: the file is there by now, so a failure here says so.
		if (options?.syncDirectory === true) {
			yield* syncEntry(fs, path.dirname(final)).pipe(
				Effect.mapError((cause) =>
					AtomicFileCreateError.make({ operation: "sync", replaced: true, path: target, cause }),
				),
			);
		}
	});
