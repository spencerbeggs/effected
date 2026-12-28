import { sealSpan } from "@effected/telemetry";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import type { AtomicFileConfineOptions, AtomicFileConfinement } from "../../AtomicFileConfinement.js";
import { answerConfined } from "./confinement.js";
import { validate } from "./validate.js";

/** The body and the span of {@link AtomicFile.checkConfined}. */
export const checkConfined: (
	target: string,
	options: AtomicFileConfineOptions,
) => Effect.Effect<AtomicFileConfinement, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> = Effect.fn(
	"effected.files.AtomicFile.checkConfined",
)(function* (target: string, options: AtomicFileConfineOptions) {
	const confineTo: string | undefined = options?.confineTo;
	const given: string | undefined = options?.links;
	if (confineTo === undefined) {
		return yield* Effect.die(new Error("AtomicFile.checkConfined: confineTo is required"));
	}
	yield* validate("AtomicFile.checkConfined", confineTo, given);
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	return yield* answerConfined(fs, path, target, confineTo, given === "replace", options.missingParents === true);
}, sealSpan);
