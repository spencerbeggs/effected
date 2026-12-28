import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import type { AtomicFileBytesStep, AtomicFileReadBytesOptions } from "../../AtomicFileRead.js";
import { AtomicFileBytesError, AtomicFileNotRegularError } from "../../AtomicFileRead.js";
import type { Capped } from "./cappedRead.js";
import { readCapped } from "./cappedRead.js";
import { planConfined, planResolved, refusing, unresolved } from "./confinement.js";
import type { Replaced } from "./openedFile.js";
import { checkOpened, movedSince, replaced, settle, twiceIfReplaced } from "./openedFile.js";
import type { Refused } from "./refusal.js";
import { danglingLinkOf } from "./refusal.js";
import { validateRead } from "./validate.js";

/**
 * The one body of {@link AtomicFile.readBytes} and {@link AtomicFile.readPrefix}: the options checked, the confinement
 * of `readText` (`planConfined` around the read, or `planResolved` and the re-resolve, and one more attempt for a file
 * replaced during the read), and `readCapped`. `method` names
 * the entry point in a defect and in a refusal; `prefix` is `readCapped`'s, so the two differ only in how far they read.
 */
export const readBounded = (
	method: "readBytes" | "readPrefix",
	target: string,
	options: AtomicFileReadBytesOptions,
	prefix = false,
): Effect.Effect<
	Extract<Capped, { readonly _tag: "Bytes" }>,
	AtomicFileBytesError | AtomicFileNotRegularError,
	FileSystem.FileSystem | Path.Path
> =>
	Effect.gen(function* () {
		type Refusable = AtomicFileBytesError | Replaced<AtomicFileBytesError>;
		const confineTo: unknown = options?.confineTo;
		const links: unknown = options?.links;
		const maxBytes: unknown = options?.maxBytes;
		yield* validateRead(`AtomicFile.${method}`, confineTo, links);
		if (typeof maxBytes !== "number" || !Number.isSafeInteger(maxBytes) || maxBytes < 0) {
			return yield* Effect.die(
				new Error(
					`AtomicFile.${method}: maxBytes must be a non-negative safe integer, received ${JSON.stringify(maxBytes)}`,
				),
			);
		}
		const fs = yield* FileSystem.FileSystem;
		const at = <A, R>(operation: AtomicFileBytesStep, effect: Effect.Effect<A, PlatformError.PlatformError, R>) =>
			Effect.mapError(effect, (cause) =>
				AtomicFileBytesError.make({ operation, path: target, cause, ...danglingLinkOf(cause) }),
			);
		const refuseRead = (path: Path.Path, realRoot: string, refusal: Refused) =>
			at("confine", refusing(fs, path, realRoot, target, refusal, method));
		const opened = (path: Path.Path, realRoot: string, root: string) => (handle: FileSystem.File) =>
			at("confine", checkOpened(fs, path, handle, realRoot, { target, confineTo: root, method }));
		const attempt = Effect.gen(function* () {
			if (typeof confineTo !== "string") return yield* readCapped(fs, target, maxBytes, true, at, { prefix });
			const path = yield* Path.Path;
			if (links === "resolve") {
				const plan = yield* at("confine", planResolved(fs, path, target, confineTo));
				if (plan.refusal !== undefined) return yield* refuseRead(path, plan.realRoot, plan.refusal);
				if (plan.real === undefined) {
					return yield* AtomicFileBytesError.make({ operation: "stat", path: target, ...unresolved(plan) });
				}
				const resolved = { ...plan, real: plan.real };
				return yield* readCapped<Refusable>(fs, plan.real, maxBytes, true, at, {
					checked: opened(path, plan.realRoot, confineTo),
					settled: (info) =>
						Effect.flatMap(at("confine", movedSince(fs, path, confineTo, resolved, info)), (moved) =>
							settle(moved, (refusal) => refuseRead(path, plan.realRoot, refusal)),
						),
					prefix,
				});
			}
			const plan = yield* at("confine", planConfined(fs, path, target, confineTo, false));
			const enforce = (info?: FileSystem.File.Info) =>
				Effect.flatMap(at("confine", plan.check), (verdict) =>
					settle(verdict.refusal ?? (info && replaced(info, verdict.info)), (refusal) =>
						refuseRead(path, plan.realRoot, refusal),
					),
				);
			yield* enforce();
			// A link swapped in between the check and the read could have redirected it: check again before answering.
			return yield* readCapped<Refusable>(fs, plan.final, maxBytes, false, at, {
				checked: opened(path, plan.realRoot, confineTo),
				settled: enforce,
				prefix,
			});
		});
		const read = yield* twiceIfReplaced(attempt);
		if (read._tag === "NotRegular") {
			return yield* AtomicFileNotRegularError.make({ path: target, entry: read.entry });
		}
		return read;
	});
