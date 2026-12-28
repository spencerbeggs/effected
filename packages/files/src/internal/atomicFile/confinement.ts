// The confinement engine: where a target sits below its root, which rule refuses
// it, where a target that does not resolve would land, and the missing parents
// created under the same rules. Its checks answer data; only `refusing` and
// `makeParentsConfined` fail with a refusal.

import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Result from "effect/Result";
import type {
	AtomicFileConfinement,
	AtomicFileConfinementReason,
	AtomicFileLinkLeads,
	AtomicFileReadRefusalReason,
	AtomicFileRefusalReason,
} from "../../AtomicFileConfinement.js";
import { lstatOrAbsent } from "./absent.js";
import type { Refused } from "./refusal.js";
import { refuse } from "./refusal.js";

/**
 * A refusal as data: what {@link AtomicFile.checkConfined} and {@link AtomicFile.checkReadable} report, and the write
 * and the read turn into their `PlatformError`.
 */
interface Refusal<Reason extends AtomicFileReadRefusalReason = AtomicFileRefusalReason> {
	readonly reason: Reason;
	readonly description: string;
	readonly path: string;
	/** Where the refusing entry leads, when the check already resolved it (`resolved-elsewhere`, `resolves-outside`). */
	readonly target?: string;
	/** The target's real path, when the check already resolved it (`resolves-outside`). */
	readonly resolved?: string;
	/** Where an absent target would land, when the check already walked it (`resolves-outside` of an absent target). */
	readonly landed?: Landing;
	/** Where the link behind the refusal leads, when the check already knows (`resolves-outside`). */
	readonly linkLeads?: AtomicFileLinkLeads;
	/** The dangling link that kept the target from resolving, when the check already walked it. */
	readonly danglingLink?: string | undefined;
}

/**
 * One run of a confined check: the refusal, if any, whether the check found no entry at the target (`undefined` when it
 * did not look, under `links: "replace"`), and what the entry it found is.
 */
interface Verdict {
	readonly refusal: Refusal | undefined;
	readonly absent: boolean | undefined;
	readonly info?: FileSystem.File.Info;
}

/** The refusals whose link is judged by where the whole target leads, which the check that raised them never resolved. */
const LINKED: ReadonlySet<AtomicFileConfinementReason> = new Set([
	"linked-target",
	"linked-directory",
	"resolved-elsewhere",
]);

/**
 * {@link AtomicFileLinkLeads}' rule over a target already placed: its real path (`resolved`), else where it would land
 * (`landed`), which a dangling link on the way, or no landing at all, makes `"outside"`.
 */
const leadsOf = (
	path: Path.Path,
	realRoot: string,
	resolved: string | undefined,
	landed: Landing | undefined,
): AtomicFileLinkLeads => {
	const location = resolved ?? (landed?.danglingLink === undefined ? landed?.path : undefined);
	return location !== undefined && inside(path, realRoot, location) !== undefined ? "inside" : "outside";
};

/** `realPath` of `entry`, or `undefined` when it fails: the reporting steps never fail on a lookup they only add. */
const realOrUndefined = (fs: FileSystem.FileSystem, path: Path.Path, entry: string) =>
	Effect.map(Effect.result(fs.realPath(path.resolve(entry))), (result) =>
		Result.isSuccess(result) ? result.success : undefined,
	);

/** `landing` of `target`, or `undefined` when the walk fails. */
const landingOrUndefined = (fs: FileSystem.FileSystem, path: Path.Path, target: string) =>
	Effect.map(Effect.result(landing(fs, path, path.resolve(target))), (result) =>
		Result.isSuccess(result) ? result.success : undefined,
	);

/**
 * The refusal a running operation fails with: `refuse`, after a `LINKED` refusal learns where its link leads. That is
 * one `realPath` of the target, and `landing` only when it fails, made here on the way to the failure and never in the
 * check the operation repeats. Every other refusal already carries what it knows, and costs nothing.
 */
export const refusing = (
	fs: FileSystem.FileSystem,
	path: Path.Path,
	realRoot: string,
	target: string,
	refusal: Refused,
	method: string,
): Effect.Effect<never, PlatformError.PlatformError> =>
	Effect.gen(function* () {
		if (refusal.linkLeads !== undefined || !LINKED.has(refusal.reason))
			return yield* Effect.fail(refuse(target, refusal, method));
		const resolved = yield* realOrUndefined(fs, path, target);
		const landed = resolved === undefined ? yield* landingOrUndefined(fs, path, target) : undefined;
		return yield* Effect.fail(
			refuse(
				target,
				{ ...refusal, linkLeads: leadsOf(path, realRoot, resolved, landed), danglingLink: landed?.danglingLink },
				method,
			),
		);
	});

/**
 * `target` as it lies below the root, rebuilt under the root's real path: where it resolves when no link is in the
 * way. `undefined` when it is not inside the root as passed (as given or real; the root itself is not inside).
 */
export const lexicalUnder = (
	path: Path.Path,
	confineTo: string,
	realRoot: string,
	absolute: string,
): string | undefined => {
	const relative = relativeUnder(path, confineTo, realRoot, absolute);
	return relative === undefined ? undefined : path.join(realRoot, relative);
};

/** `absolute` relative to the root as given or as real, the one rule for "inside the root as passed". */
const relativeUnder = (path: Path.Path, confineTo: string, realRoot: string, absolute: string): string | undefined =>
	inside(path, path.resolve(confineTo), absolute) ?? inside(path, realRoot, absolute);

// The refusals, built in one place so the write, checkConfined and makeParents word each the same way.
const outside = (target: string, confineTo: string): Refusal => ({
	reason: "outside",
	description: `the target is not inside confineTo (${confineTo})`,
	path: target,
});
const linkedDirectory = (entry: string): Refusal => ({
	reason: "linked-directory",
	description: `a directory below confineTo is a symbolic link (${entry})`,
	path: entry,
});
const resolvedElsewhere = (real: string, directory: string): Refusal => ({
	reason: "resolved-elsewhere",
	description: `the target's directory resolves to ${real}, not ${directory} inside confineTo`,
	path: directory,
	target: real,
});
// The links: "resolve" read's refusals: the real target is outside the real root, or moved between the read's resolves.
// A target inside the root as passed can only be taken out by a link, so `placed` decides `linkLeads` there.
const resolvesOutside = (
	target: string,
	real: string,
	confineTo: string,
	placed: boolean,
): Refusal<"resolves-outside"> => ({
	reason: "resolves-outside",
	description: `the target resolves to ${real}, outside confineTo (${confineTo})`,
	path: target,
	target: real,
	resolved: real,
	...(placed ? { linkLeads: "outside" } : {}),
});
const wouldResolveOutside = (
	target: string,
	would: Landing,
	confineTo: string,
	placed: boolean,
): Refusal<"resolves-outside"> => ({
	reason: "resolves-outside",
	description: `the target does not exist and would resolve to ${would.path}, outside confineTo (${confineTo})`,
	path: target,
	target: would.path,
	landed: would,
	danglingLink: would.danglingLink,
	...(placed ? { linkLeads: "outside" } : {}),
});

/** What a read of a target that does not resolve fails with: the resolve's own failure, and the dangling link behind it. */
export const unresolved = (plan: { readonly notFound: PlatformError.PlatformError; readonly landed: Landing }) => ({
	cause: plan.notFound,
	...(plan.landed.danglingLink === undefined ? {} : { danglingLink: plan.landed.danglingLink }),
});

/** `absolute` relative to `base` when strictly inside it (never `base` itself), else `undefined`. */
export const inside = (path: Path.Path, base: string, absolute: string): string | undefined => {
	const relative = path.relative(base, absolute);
	return relative === "" || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)
		? undefined
		: relative;
};

/**
 * Where a confined target sits: the root resolved once with `realPath`, the target taken lexically inside the root (as
 * given or real; the root itself is not inside), and every directory from the root down to the target's, rebuilt under
 * the root's real path. `placed` is `undefined` when the target is not inside; `realRoot` is always there.
 */
const locate = Effect.fnUntraced(function* (
	fs: FileSystem.FileSystem,
	path: Path.Path,
	target: string,
	confineTo: string,
) {
	const realRoot = yield* fs.realPath(path.resolve(confineTo));
	const relative = relativeUnder(path, confineTo, realRoot, path.resolve(target));
	if (relative === undefined) return { realRoot, placed: undefined } as const;
	const segments = relative.split(path.sep);
	const placed = {
		directories: segments.slice(0, -1).map((_, index) => path.join(realRoot, ...segments.slice(0, index + 1))),
		directory: path.join(realRoot, ...segments.slice(0, -1)),
		final: path.join(realRoot, relative),
	} as const;
	return { realRoot, placed } as const;
});

/**
 * Plans a confined write: the real final path and the check to repeat before each path call on the temp. Every
 * directory below the root is walked with `lstat` (never followed), and the directory's `realPath` must equal the path
 * built from the root's real path, which also catches a link swapped in above the root. A refusal is data (`Refusal`);
 * a filesystem failure is the error. The write and `checkConfined` both run exactly this, so the rule has one
 * implementation. `missingParents` (`checkConfined`'s alone) ends the walk at the first missing directory, and judges
 * the one above it as the target's own would be: nothing below a missing directory can be a link.
 */
export const planConfined = Effect.fnUntraced(function* (
	fs: FileSystem.FileSystem,
	path: Path.Path,
	target: string,
	confineTo: string,
	replaceLink: boolean,
	missingParents = false,
) {
	const { realRoot, placed } = yield* locate(fs, path, target, confineTo);
	if (placed === undefined) {
		return {
			realRoot,
			final: path.resolve(target),
			check: Effect.succeed<Verdict>({ refusal: outside(target, confineTo), absent: undefined }),
		} as const;
	}
	const { directories, directory, final } = placed;

	const refused = (refusal: Refusal): Verdict => ({ refusal, absent: undefined });
	const check: Effect.Effect<Verdict, PlatformError.PlatformError> = Effect.gen(function* () {
		let nearest = realRoot;
		for (const entry of directories) {
			const info = yield* missingParents ? lstatOrAbsent(fs, entry) : fs.lstat(entry);
			if (info === undefined) break;
			if (info.type === "SymbolicLink") return refused(linkedDirectory(entry));
			nearest = entry;
		}
		const real = yield* fs.realPath(nearest);
		if (real !== nearest) return refused(resolvedElsewhere(real, nearest));
		if (nearest !== directory) return { refusal: undefined, absent: true };
		if (replaceLink) return { refusal: undefined, absent: undefined };
		const info = yield* lstatOrAbsent(fs, final);
		if (info === undefined) return { refusal: undefined, absent: true };
		if (info.type !== "SymbolicLink") return { refusal: undefined, absent: false, info };
		return refused({ reason: "linked-target", description: "the target is a symbolic link", path: target });
	});
	return { realRoot, final, check } as const;
});

/**
 * Runs a confined write's check once and answers it as data: `checkConfined`'s answer, and `checkReadable`'s without
 * `links`. The reporting calls happen here, after the verdict, never in the check the write repeats.
 */
export const answerConfined = Effect.fnUntraced(function* (
	fs: FileSystem.FileSystem,
	path: Path.Path,
	target: string,
	confineTo: string,
	replaceLink: boolean,
	missingParents = false,
) {
	const plan = yield* planConfined(fs, path, target, confineTo, replaceLink, missingParents);
	const { refusal, absent } = yield* plan.check;
	if (refusal !== undefined) return yield* reportRefusal(fs, path, target, plan.realRoot, refusal);
	// The check verified every directory down to the target's, so an absent target lands at plan.final: what landing
	// would answer, without walking again. Under links: "replace" the check did not look, so the answer looks once.
	const missing = absent ?? (yield* lstatOrAbsent(fs, plan.final)) === undefined;
	return missing
		? ({ _tag: "Confined", path: plan.final, root: plan.realRoot, wouldResolve: plan.final } as const)
		: ({ _tag: "Confined", path: plan.final, root: plan.realRoot } as const);
});

/**
 * Plans a `links: "resolve"` read: the root's and the target's real paths, and the refusal when the real target is not
 * strictly inside the real root. When the target's `realPath` fails `NotFound`, `landing` says where it would resolve,
 * and that is judged the same way: `real` is then `undefined`, `notFound` the resolve's own failure (what `readText`
 * fails with) and `landed` the landing with the first dangling link it followed. `readText` and `checkReadable` both
 * run exactly this. Any other filesystem failure is the error.
 */
export const planResolved = Effect.fnUntraced(function* (
	fs: FileSystem.FileSystem,
	path: Path.Path,
	target: string,
	confineTo: string,
) {
	const realRoot = yield* fs.realPath(path.resolve(confineTo));
	const absolute = path.resolve(target);
	const placed = lexicalUnder(path, confineTo, realRoot, absolute) !== undefined;
	const resolved = yield* Effect.result(fs.realPath(absolute));
	if (Result.isSuccess(resolved)) {
		const real = resolved.success;
		const refusal =
			inside(path, realRoot, real) === undefined ? resolvesOutside(target, real, confineTo, placed) : undefined;
		return { realRoot, absolute, real, refusal } as const;
	}
	if (resolved.failure.reason._tag !== "NotFound") return yield* Effect.fail(resolved.failure);
	const landed = yield* landing(fs, path, absolute);
	const refusal =
		inside(path, realRoot, landed.path) === undefined
			? wouldResolveOutside(target, landed, confineTo, placed)
			: undefined;
	return { realRoot, absolute, real: undefined, notFound: resolved.failure, landed, refusal } as const;
});

/**
 * Where `absolute`, which does not resolve, would land: the one resolver behind every `wouldResolve`. It walks up with
 * `realPath` to the nearest ancestor that resolves, then `lstat`s the first missing entry below it. No entry there means
 * the rest is missing too, and the answer is that real ancestor joined with the remaining segments. A symbolic link
 * there is dangling (else the ancestor walk would have resolved it): its text is read and taken against the real
 * ancestor, the remaining segments are appended, and that path is resolved, walking again when it too does not
 * resolve. Every step is the filesystem's own resolution; a cycle fails with its `ELOOP`, so there is no hop budget.
 * A cycle the filesystem does not see is the walk meeting a dangling link it already followed (`alias ->
 * missing/../alias` with `missing` absent answers `NotFound`, and its text taken lexically is the link again): from
 * there the walk can only repeat, so it fails with the `NotFound` that sent it back. `danglingLink` is the first such
 * link the walk followed, named by its entry (the real ancestor joined with its own name), never by its text; a deeper
 * link in the same chain is not reported.
 */
const landing = (
	fs: FileSystem.FileSystem,
	path: Path.Path,
	absolute: string,
): Effect.Effect<Landing, PlatformError.PlatformError> =>
	Effect.gen(function* () {
		const followed = new Set<string>();
		let target = absolute;
		let danglingLink: string | undefined;
		let notFound: PlatformError.PlatformError | undefined;
		while (true) {
			const rest: Array<string> = [];
			let ancestor = target;
			let real: string | undefined;
			while (real === undefined) {
				const parent = path.dirname(ancestor);
				rest.unshift(path.basename(ancestor));
				const result = yield* Effect.result(fs.realPath(parent));
				if (Result.isSuccess(result)) real = result.success;
				else if (result.failure.reason._tag !== "NotFound" || parent === path.dirname(parent)) {
					return yield* Effect.fail(result.failure);
				}
				ancestor = parent;
			}
			const [first = "", ...below] = rest;
			const entry = path.join(real, first);
			const info = yield* Effect.result(fs.lstat(entry));
			if (Result.isFailure(info) && info.failure.reason._tag !== "NotFound") return yield* Effect.fail(info.failure);
			if (Result.isFailure(info) || info.success.type !== "SymbolicLink") {
				return { path: path.join(real, ...rest), danglingLink };
			}
			// Only a failed realPath of the previous target leads back here, so `notFound` is set whenever this fires.
			if (notFound !== undefined && followed.has(entry)) return yield* Effect.fail(notFound);
			followed.add(entry);
			danglingLink ??= entry;
			const next = path.join(path.resolve(real, yield* fs.readLink(entry)), ...below);
			const resolved = yield* Effect.result(fs.realPath(next));
			if (Result.isSuccess(resolved)) return { path: resolved.success, danglingLink };
			if (resolved.failure.reason._tag !== "NotFound") return yield* Effect.fail(resolved.failure);
			notFound = resolved.failure;
			target = next;
		}
	});

/** Where `landing` places a target, and the first dangling link it followed to get there. */
interface Landing {
	readonly path: string;
	readonly danglingLink: string | undefined;
}

/**
 * A refusal as the `Refused` answer: the root's real path, where the refusing entry leads (`target`) and where the
 * whole target leads (`resolved`). Each is one `realPath`, made only when the check has not already found it; a failed
 * one (a dangling link, an absent file) omits the field, since the refusal stands either way. When `resolved` is
 * absent, `landing` places the target (`wouldResolve`, `danglingLink`), unless the check already walked it.
 */
export const reportRefusal = <Reason extends AtomicFileReadRefusalReason>(
	fs: FileSystem.FileSystem,
	path: Path.Path,
	target: string,
	root: string,
	refusal: Refusal<Reason>,
): Effect.Effect<AtomicFileConfinement<Reason>> =>
	Effect.gen(function* () {
		const real = (entry: string) => realOrUndefined(fs, path, entry);
		const leads = refusal.reason === "outside" ? undefined : (refusal.target ?? (yield* real(refusal.path)));
		// A linked target's entry is the target itself, so the one realPath answers both. A refusal that already walked
		// an absent target knows it does not resolve.
		const resolved =
			refusal.landed !== undefined
				? undefined
				: refusal.reason === "linked-target"
					? leads
					: (refusal.resolved ?? (yield* real(target)));
		const landed = refusal.landed ?? (resolved === undefined ? yield* landingOrUndefined(fs, path, target) : undefined);
		const wouldResolve = landed?.path;
		const danglingLink = landed?.danglingLink;
		// Derived from what this answer already resolved, so it costs no call of its own.
		const linkLeads =
			refusal.linkLeads ?? (LINKED.has(refusal.reason) ? leadsOf(path, root, resolved, landed) : undefined);
		return {
			_tag: "Refused",
			reason: refusal.reason,
			description: refusal.description,
			path: refusal.path,
			root,
			...(leads === undefined ? {} : { target: leads }),
			...(resolved === undefined ? {} : { resolved }),
			...(wouldResolve === undefined ? {} : { wouldResolve }),
			...(danglingLink === undefined ? {} : { danglingLink }),
			...(linkLeads === undefined ? {} : { linkLeads }),
		} as const;
	});

/**
 * Creates the missing directories between a confined root and the target's directory, one level at a time, refusing
 * with the same descriptions the confinement check uses. Each existing level is `lstat`ed and must not be a link; each
 * missing level is created with a non-recursive `makeDirectory` (an `AlreadyExists` race is accepted), then `lstat`ed
 * and `realPath`ed again, so a link swapped in at that level or above it is refused before anything deeper is created.
 */
export const makeParentsConfined = Effect.fnUntraced(function* (
	fs: FileSystem.FileSystem,
	path: Path.Path,
	target: string,
	confineTo: string,
) {
	const { realRoot, placed: located } = yield* locate(fs, path, target, confineTo);
	const fail = (refusal: Refusal) => refusing(fs, path, realRoot, target, refusal, "makeParents");
	if (located === undefined) return yield* fail(outside(target, confineTo));
	for (const entry of located.directories) {
		const before = yield* Effect.result(fs.lstat(entry));
		if (Result.isSuccess(before)) {
			if (before.success.type === "SymbolicLink") return yield* fail(linkedDirectory(entry));
			continue;
		}
		if (before.failure.reason._tag !== "NotFound") return yield* Effect.fail(before.failure);
		yield* fs
			.makeDirectory(entry)
			.pipe(Effect.catch((error) => (error.reason._tag === "AlreadyExists" ? Effect.void : Effect.fail(error))));
		const after = yield* fs.lstat(entry);
		if (after.type === "SymbolicLink") return yield* fail(linkedDirectory(entry));
		const real = yield* fs.realPath(entry);
		if (real !== entry) return yield* fail(resolvedElsewhere(real, entry));
	}
	const real = yield* fs.realPath(located.directory);
	if (real !== located.directory) return yield* fail(resolvedElsewhere(real, located.directory));
});
