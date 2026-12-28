import { ByteOrderMark } from "@effected/source";
import { sealSpan } from "@effected/telemetry";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import type { AtomicFileReadOptions, AtomicFileReadStep, AtomicFileText } from "../../AtomicFileRead.js";
import { AtomicFileReadError } from "../../AtomicFileRead.js";
import { drain } from "./cappedRead.js";
import { planConfined, planResolved, refusing, unresolved } from "./confinement.js";
import type { Replaced } from "./openedFile.js";
import { checkOpened, movedSince, replaced, settle, twiceIfReplaced } from "./openedFile.js";
import type { Refused } from "./refusal.js";
import { danglingLinkOf } from "./refusal.js";
import { validateRead } from "./validate.js";

/** The body and the span of {@link AtomicFile.readText}, which `update` reads its target with too. */
export const readText: (
	target: string,
	options?: AtomicFileReadOptions,
) => Effect.Effect<AtomicFileText, AtomicFileReadError, FileSystem.FileSystem | Path.Path> = Effect.fn(
	"effected.files.AtomicFile.readText",
)(function* (target: string, options?: AtomicFileReadOptions) {
	const confineTo: unknown = options?.confineTo;
	const links: unknown = options?.links;
	yield* validateRead("AtomicFile.readText", confineTo, links);
	const fs = yield* FileSystem.FileSystem;
	const at = <A, R>(operation: AtomicFileReadStep, effect: Effect.Effect<A, PlatformError.PlatformError, R>) =>
		Effect.mapError(effect, (cause) =>
			AtomicFileReadError.make({ operation, path: target, cause, ...danglingLinkOf(cause) }),
		);
	const refuseRead = (path: Path.Path, realRoot: string, refusal: Refused) =>
		at("confine", refusing(fs, path, realRoot, target, refusal, "readText"));
	// A confined read holds the file open, so the platform can be asked where the bytes really come from.
	// `settled` compares it with the one at its path while it is still open, so its inode cannot be given to another.
	const readOpened = (
		file: string,
		realRoot: string,
		path: Path.Path,
		root: string,
		settled: (opened: FileSystem.File.Info) => Effect.Effect<void, AtomicFileReadError | Replaced<AtomicFileReadError>>,
	) =>
		Effect.scoped(
			Effect.gen(function* () {
				const handle = yield* at("read", fs.open(file, { flag: "r" }));
				yield* at("confine", checkOpened(fs, path, handle, realRoot, { target, confineTo: root, method: "readText" }));
				const opened = yield* at("confine", handle.stat);
				const read = yield* drain((ask) => at("read", handle.readAlloc(ask)), Number.POSITIVE_INFINITY, 0);
				yield* settled(opened);
				return read.bytes;
			}),
		);
	const attempt = Effect.gen(function* () {
		if (typeof confineTo !== "string") return yield* at("read", fs.readFile(target));
		const path = yield* Path.Path;
		if (links === "resolve") {
			const plan = yield* at("confine", planResolved(fs, path, target, confineTo));
			if (plan.refusal !== undefined) return yield* refuseRead(path, plan.realRoot, plan.refusal);
			// An absent target that would resolve inside the root: the read fails as the resolve did.
			if (plan.real === undefined) {
				return yield* AtomicFileReadError.make({ operation: "read", path: target, ...unresolved(plan) });
			}
			const resolved = { ...plan, real: plan.real };
			return yield* readOpened(plan.real, plan.realRoot, path, confineTo, (opened) =>
				Effect.flatMap(at("confine", movedSince(fs, path, confineTo, resolved, opened)), (moved) =>
					settle(moved, (refusal) => refuseRead(path, plan.realRoot, refusal)),
				),
			);
		}
		// A read never replaces a link, so a link at the target is refused, as on a confined write with links unset.
		const plan = yield* at("confine", planConfined(fs, path, target, confineTo, false));
		const enforce = (opened?: FileSystem.File.Info) =>
			Effect.flatMap(at("confine", plan.check), (verdict) =>
				settle(verdict.refusal ?? (opened && replaced(opened, verdict.info)), (refusal) =>
					refuseRead(path, plan.realRoot, refusal),
				),
			);
		yield* enforce();
		// A link swapped in between the check and the read could have redirected it: check again before answering.
		return yield* readOpened(plan.final, plan.realRoot, path, confineTo, enforce);
	});
	const bytes = yield* twiceIfReplaced(attempt);
	const bom = ByteOrderMark.detectBytes(bytes);
	const text = yield* at(
		"decode",
		Effect.try({
			try: () => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
			catch: (cause) =>
				PlatformError.systemError({
					_tag: "InvalidData",
					module: "AtomicFile",
					method: "readText",
					pathOrDescriptor: target,
					description: "the file is not valid UTF-8",
					cause,
				}),
		}),
	);
	return { text, bom };
}, sealSpan);
