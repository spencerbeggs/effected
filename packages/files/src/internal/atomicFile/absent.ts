import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import type * as PlatformError from "effect/PlatformError";

/** A `NotFound` failure as `Option.none()`, every other failure kept. */
export const absentAsNone = <A, R>(
	effect: Effect.Effect<A, PlatformError.PlatformError, R>,
): Effect.Effect<Option.Option<A>, PlatformError.PlatformError, R> =>
	effect.pipe(
		Effect.map(Option.some),
		Effect.catch((error) => (error.reason._tag === "NotFound" ? Effect.succeed(Option.none()) : Effect.fail(error))),
	);

/** `lstat` of `entry`, or `undefined` when nothing is there. */
export const lstatOrAbsent = (fs: FileSystem.FileSystem, entry: string) =>
	Effect.map(absentAsNone(fs.lstat(entry)), Option.getOrUndefined);
