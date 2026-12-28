import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

/** The manifest fields the build reads of another package; none is trusted to have its type. */
export interface PackageManifest {
	readonly name?: unknown;
	readonly version?: unknown;
	readonly license?: unknown;
}

/** The directory and manifest of the package owning `directory`, walking up to the nearest named package. */
export const packageOwnerOf = (
	directory: string,
): Effect.Effect<Option.Option<readonly [string, PackageManifest]>, never, FileSystem.FileSystem | Path.Path> =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const text = yield* fs.readFileString(path.join(directory, "package.json")).pipe(Effect.option);
		if (Option.isSome(text)) {
			const manifest = yield* Effect.try(() => JSON.parse(text.value) as PackageManifest).pipe(Effect.option);
			if (Option.isSome(manifest) && typeof manifest.value.name === "string") {
				return Option.some([directory, manifest.value] as const);
			}
		}
		const parent = path.dirname(directory);
		return parent === directory ? Option.none() : yield* packageOwnerOf(parent);
	});
