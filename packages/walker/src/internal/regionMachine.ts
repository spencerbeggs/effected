// Confinement by region: does any link on the way to a path lead out of the
// directory tree that stores it? A generator over the upward machine's
// requests and drivers, so both forms run these rules and no others.
//
// A region that is not recognised is a region whose links are trusted, so a
// directory is told by its device and inode, never by how a path spells it. The
// walk keeps the directories it stands in as a chain, and "inside" means that a
// region's directory is a link of that chain.

import { isCurrentDriveRooted, isPinnedAbsolute } from "./absolute.js";
import type { PathOps, UpwardResult, Walk } from "./upwardMachine.js";
import {
	childOf,
	defect,
	done,
	entryAt,
	isWin32Reserved,
	readLink,
	realPath,
	segmentsOf,
	splitRoot,
} from "./upwardMachine.js";

/** A directory tree whose links must not lead out of it. */
export interface MachineRegion {
	readonly name: string;
	readonly real: string;
}

/** Where a path leads, or the link or segment that stopped the walk. */
export type RegionOutcome<C> =
	| {
			readonly _tag: "Ok";
			readonly value: { readonly real: string; readonly exists: boolean; readonly within: ReadonlyArray<string> };
	  }
	| {
			readonly _tag: "Refused";
			readonly reason: "leaves" | "unresolvable" | "unreadable";
			readonly region?: string;
			readonly link: string;
			readonly cause?: C;
	  };

/** The most links one walk follows, Linux's `MAXSYMLINKS`. */
const MAX_LINKS = 40;

/** A win32 device path, `\\?\C:\x` or `\\.\x`: a second spelling of every path, which no region is written in. */
const DEVICE_PATH = /^[\\/]{2}[?.](?:[\\/]|$)/;

/** An entry the walk stands in, and the directories above it as the walk reached them. */
interface Place {
	/** The path walked, which holds no link. */
	readonly path: string;
	readonly name: string;
	readonly parent: Place | undefined;
	readonly kind: "directory" | "file" | "missing";
	/** The device and inode the platform reports, `undefined` when it reports none. */
	readonly reported: string | undefined;
	/** `reported`, unless the parent reports the same: no directory is its own parent, so that number means nothing. */
	readonly id: string | undefined;
	/** The regions whose directory this is, in the caller's order. */
	readonly regions: ReadonlyArray<FoundRegion>;
}

/** A region whose directory exists. */
interface FoundRegion {
	readonly name: string;
	/** The paths that name it whatever the platform says about identity. */
	readonly paths: ReadonlyArray<string>;
	/** `paths` folded, for a region without an `id`: a directory spelled like one of them may be the region. */
	readonly alike: ReadonlyArray<string>;
	readonly id: string | undefined;
}

/** A link stored in `region`, whose end must lie in or under `place`, the region's directory. */
interface HeldLink {
	readonly region: FoundRegion;
	readonly place: Place;
	readonly link: string;
}

/** What is left to walk: a name, a root to start again from, or the end of a region's link. */
type Step = string | { readonly root: string; readonly resolved: boolean } | HeldLink;

/** The steps a path or a link's text spells, or `undefined` when it names nothing the walk can hold to account. */
const stepsOf = (text: string, path: PathOps): Array<Step> | undefined => {
	const win32 = path.sep === "\\";
	if (text === "" || text.includes("\0")) return undefined;
	if (win32 && (DEVICE_PATH.test(text) || isCurrentDriveRooted(text, path.sep))) return undefined;
	const { root, segments } = path.isAbsolute(text)
		? splitRoot(text, path)
		: { root: undefined, segments: segmentsOf(text, path) };
	// A `:` is among what win32 reserves, so a drive-relative `C:x` is refused here.
	if (win32 && segments.some((segment) => segment !== "." && segment !== ".." && isWin32Reserved(segment))) {
		return undefined;
	}
	// A trailing separator asks for a directory, as a last `.` does.
	const last = text.at(-1);
	if (segments.length > 0 && (last === "/" || last === path.sep)) segments.push(".");
	return root === undefined ? segments : [{ root, resolved: false }, ...segments];
};

/** Why `real` cannot name a region, `undefined` when it can. Each is a mistake only the caller can make. */
const regionFault = (real: string, path: PathOps): string | undefined => {
	if (real.includes("\0")) return "must not hold a NUL character";
	if (path.sep === "\\" && DEVICE_PATH.test(real)) return "must not be a device path";
	if (!isPinnedAbsolute(real, path)) return "must be an absolute path";
	return segmentsOf(real, path).includes("..") ? 'must not hold a ".." segment' : undefined;
};

/**
 * A spelling without what a filesystem may ignore in it, case and Unicode
 * normalization. Lower, upper, then lower brings `\u1e9e`, `\u00df` and `ss`
 * together. Alike here MAY be one entry; it never proves it.
 */
const foldSpelling = (text: string): string =>
	text.normalize("NFC").toLowerCase().toUpperCase().toLowerCase().normalize("NFC");

/** `place` and the directories above it, the nearest first. */
function* lineage(place: Place): Generator<Place> {
	for (let at: Place | undefined = place; at !== undefined; at = at.parent) yield at;
}

/**
 * Whether two places count as one directory. One path does. Two paths do when
 * their identities agree, their parents' do and their names are alike, so that
 * one number given twice does not turn a link that leaves into one that stays.
 * Two directories that agree in all of it, as in a snapshot, still pass for one.
 */
const isSamePlace = (a: Place, b: Place): boolean =>
	a.path === b.path ||
	(a.id !== undefined &&
		a.id === b.id &&
		a.parent?.reported !== undefined &&
		a.parent.reported === b.parent?.reported &&
		foldSpelling(a.name) === foldSpelling(b.name));

/** The region that holds `place` most closely, the last listed among those that share a directory. */
const innermost = (place: Place): Omit<HeldLink, "link"> | undefined => {
	for (const at of lineage(place)) {
		const region = at.regions.at(-1);
		if (region !== undefined) return { region, place: at };
	}
	return undefined;
};

/** The names of the regions `place` lies in, outermost first. */
const regionsAround = (place: Place): ReadonlyArray<string> => {
	const around = Array.from(lineage(place), (at) => at.regions).reverse();
	return Array.from(new Set(around.flat()), (region) => region.name);
};

type Refused<C> = Extract<RegionOutcome<C>, { _tag: "Refused" }>;

const refuse = <C>(
	reason: Refused<C>["reason"],
	link: string,
	region: { readonly name: string } | undefined,
	failure?: { readonly cause: C },
): Refused<C> => ({
	_tag: "Refused",
	reason,
	link,
	...(region === undefined ? {} : { region: region.name }),
	...(failure === undefined ? {} : { cause: failure.cause }),
});

/** Where a walk ended, and how many links it followed to get there. */
interface Arrival {
	readonly _tag: "Arrived";
	readonly place: Place;
	readonly followed: number;
}

/** A directory a later walk may start in, under the steps that lead to it. */
interface Start extends Arrival {
	readonly steps: ReadonlyArray<Step>;
}

/** What the walks of one confiner share: the regions as they were found, and where to start. */
export interface PreparedRegions<C> {
	readonly regions: ReadonlyArray<FoundRegion>;
	/** Set when a region cannot be used, which refuses every path. */
	readonly refusal: Refused<C> | undefined;
	/** The deepest first. */
	readonly starts: ReadonlyArray<Start>;
}

/** The steps of a path the caller gave. No region's link is being followed there, so a `.` asks nothing. */
const callerSteps = (text: string, path: PathOps) => stepsOf(text, path)?.filter((step) => step !== ".");

/** Whether two steps of the caller's are spelled the same. */
const isSameStep = (a: Step, b: Step | undefined): boolean =>
	a === b || (typeof a === "object" && typeof b === "object" && "root" in a && "root" in b && a.root === b.root);

const targetFault = (name: string, target: string, path: PathOps) =>
	isPinnedAbsolute(target, path)
		? undefined
		: defect(`${name}: target must be an absolute path, received ${JSON.stringify(target)}`);

const regionsFault = (name: string, declared: ReadonlyArray<MachineRegion>, path: PathOps) => {
	for (const { real } of declared) {
		const fault = regionFault(real, path);
		if (fault !== undefined) return defect(`${name}: a region's real ${fault}, received ${JSON.stringify(real)}`);
	}
	return undefined;
};

/**
 * `confineByRegion`: look the regions up, then walk `target` from its root.
 */
export function* confineByRegionMachine<C>(
	name: string,
	target: string,
	declared: ReadonlyArray<MachineRegion>,
	path: PathOps,
): Walk<UpwardResult<RegionOutcome<C>>> {
	const fault = targetFault(name, target, path) ?? regionsFault(name, declared, path);
	if (fault !== undefined) return fault;
	// Before any lookup: a path that names nothing asks the filesystem nothing.
	if (callerSteps(target, path) === undefined) return done(refuse<C>("unresolvable", target, undefined));
	const found = yield* findRegions<C>(declared, path);
	return yield* confinePreparedMachine<C>(name, target, { ...found, starts: [] }, path);
}

/**
 * What `makeRegionConfiner` does once: look the regions up, and walk to each
 * directory in `from`. The caller's word for where one really is would not do,
 * because a region above it is recognised only by walking past it. One that is
 * refused or is no directory is left out, so a path under it is walked from
 * the root and gets its own answer.
 */
export function* prepareRegionsMachine<C>(
	name: string,
	declared: ReadonlyArray<MachineRegion>,
	from: ReadonlyArray<string>,
	path: PathOps,
): Walk<UpwardResult<PreparedRegions<C>>> {
	const fault = regionsFault(name, declared, path);
	if (fault !== undefined) return fault;
	for (const start of from) {
		if (!isPinnedAbsolute(start, path)) {
			return defect(`${name}: a start must be an absolute path, received ${JSON.stringify(start)}`);
		}
	}
	const found = yield* findRegions<C>(declared, path);
	const starts: Array<Start> = [];
	if (found.refusal === undefined) {
		for (const start of from) {
			const steps = callerSteps(start, path);
			if (steps === undefined) continue;
			const end = yield* walkSteps<C>(steps, found.regions, path);
			if (end._tag === "Arrived" && end.place.kind === "directory") starts.push({ ...end, steps });
		}
	}
	return done({ ...found, starts: starts.sort((a, b) => b.steps.length - a.steps.length) });
}

/** One path of a prepared confiner: `target`, walked from the deepest start that spells its beginning. */
export function* confinePreparedMachine<C>(
	name: string,
	target: string,
	{ regions, refusal, starts }: PreparedRegions<C>,
	path: PathOps,
): Walk<UpwardResult<RegionOutcome<C>>> {
	const fault = targetFault(name, target, path);
	if (fault !== undefined) return fault;
	const steps = callerSteps(target, path);
	if (steps === undefined) return done(refuse<C>("unresolvable", target, undefined));
	if (refusal !== undefined) return done(refusal);
	const start = starts.find((candidate) => candidate.steps.every((step, index) => isSameStep(step, steps[index])));
	const end = yield* walkSteps<C>(start === undefined ? steps : steps.slice(start.steps.length), regions, path, start);
	if (end._tag === "Refused") return done(end);
	return done({
		_tag: "Ok",
		value: { real: end.place.path, exists: end.place.kind !== "missing", within: regionsAround(end.place) },
	});
}

/** Looks each declared region's directory up, or answers the refusal that stands for every path. */
function* findRegions<C>(
	declared: ReadonlyArray<MachineRegion>,
	path: PathOps,
): Walk<{ readonly regions: ReadonlyArray<FoundRegion>; readonly refusal: Refused<C> | undefined }> {
	const regions: Array<FoundRegion> = [];
	for (const region of declared) {
		// `resolve` drops a trailing separator, which would make `lstat` follow a link.
		const real = path.resolve(region.real);
		const entry = yield* entryAt<C>(real);
		if (entry._tag === "Failed") return { regions, refusal: refuse("unreadable", real, region, entry) };
		if (entry._tag === "NotFound" || entry.kind === "Other") continue;
		// Data, not a mistake: a mounted tree can commit a link where another tree is mounted inside it.
		if (entry.kind === "SymbolicLink") return { regions, refusal: refuse<C>("unresolvable", real, region) };
		const parent = path.dirname(real) === real ? undefined : yield* entryAt<C>(childOf(real, "..", path));
		const id = parent === undefined || (parent._tag === "Entry" && parent.id !== entry.id) ? entry.id : undefined;
		if (id !== undefined) {
			regions.push({ name: region.name, paths: [real], alike: [], id });
			continue;
		}
		// Only its path can tell this region, so a link on the way to it must not hide it.
		const resolved = yield* realPath<C>(real);
		if (resolved._tag === "Failed") return { regions, refusal: refuse("unreadable", real, region, resolved) };
		if (resolved._tag === "NotFound") continue;
		const paths = [real, resolved.value];
		regions.push({ name: region.name, paths, alike: paths.map(foldSpelling), id });
	}
	return { regions, refusal: undefined };
}

/**
 * The walk: one segment at a time, always standing in a directory whose real
 * path is known, and every link followed by its text. `realPath` on a link
 * would pass through another region's link unseen. A region's link leaves an
 * end marker under its text, so its end is judged when the walk reaches it, and
 * the links on the way before it. Without a `start`, the first step is a root.
 */
function* walkSteps<C>(
	steps: ReadonlyArray<Step>,
	regions: ReadonlyArray<FoundRegion>,
	path: PathOps,
	start?: Start,
): Walk<Arrival | Refused<C>> {
	const win32 = path.sep === "\\";
	/** The steps left, the next one last. */
	const pending: Array<Step> = [...steps].reverse();
	/** The region links being followed, the latest last. */
	const held: Array<HeldLink> = [];
	const nowhere = { reported: undefined, id: undefined, regions: [] };
	// Without a start, replaced by the first step.
	let current: Place = start?.place ?? { ...nowhere, path: "", name: "", parent: undefined, kind: "missing" };
	let followed = start?.followed ?? 0;

	/** Refuses at `next`, blaming the region that stores it, else the region link that led there, else the caller. */
	const refuseAt = (reason: "unresolvable" | "unreadable", next: string, failure?: { readonly cause: C }) => {
		const holder = innermost(current);
		if (holder !== undefined) return refuse(reason, next, holder.region, failure);
		const through = held.at(-1);
		return refuse(reason, through?.link ?? next, through?.region, failure);
	};

	/** Steps into the directory `at`, or answers the region it cannot be told from. */
	const enter = (at: string, segment: string, parent: Place | undefined, reported: string | undefined) => {
		const id = reported === parent?.reported ? undefined : reported;
		const folded = foldSpelling(at);
		const recognised: Array<FoundRegion> = [];
		for (const region of regions) {
			if (region.paths.includes(at) || (id !== undefined && id === region.id)) recognised.push(region);
			else if (region.alike.includes(folded)) return region;
		}
		current = { path: at, name: segment, parent, kind: "directory", reported, id, regions: recognised };
		return undefined;
	};

	while (true) {
		const step = pending.pop();
		if (step === undefined) break;
		if (step === "." || step === "..") {
			// A region's link through `file/`, `file/.` or `file/..` cannot be opened, so it leads to nothing.
			const through = held.at(-1);
			if (through !== undefined && current.kind === "file") {
				return refuse("unresolvable", through.link, through.region);
			}
			if (step === ".") continue;
			current = current.parent ?? current;
			continue;
		}
		if (typeof step === "object" && "link" in step) {
			held.pop();
			if (!Array.from(lineage(current)).some((at) => isSamePlace(at, step.place))) {
				return refuse("leaves", step.link, step.region);
			}
			continue;
		}
		if (typeof step === "object") {
			const root = path.resolve(step.root);
			const through = held.at(-1);
			// A win32 root may be a substituted drive, whose real path is a directory of another.
			const real = win32 && !step.resolved ? yield* realPath<C>(step.root) : undefined;
			if (real?._tag === "Ok") {
				const actual = splitRoot(real.value, path);
				pending.push(...actual.segments.reverse(), { root: actual.root, resolved: true });
				continue;
			}
			const entry = real ?? (yield* entryAt<C>(root));
			if (entry._tag === "Failed") return refuse("unreadable", through?.link ?? root, through?.region, entry);
			if (entry._tag === "NotFound") {
				current = { ...nowhere, path: root, name: "", parent: undefined, kind: "missing" };
				continue;
			}
			const unsure = enter(root, "", undefined, entry.id);
			if (unsure !== undefined) return refuse("unresolvable", root, unsure);
			continue;
		}

		const next = childOf(current.path, step, path);
		// Nothing lives under a file or a missing entry.
		const entry = current.kind === "directory" ? yield* entryAt<C>(next) : undefined;
		if (entry === undefined || entry._tag === "NotFound") {
			// A region's link that leads to nothing: a write through it would create its target.
			const through = held.at(-1);
			if (through !== undefined) return refuse("unresolvable", through.link, through.region, entry);
			current = { ...nowhere, path: next, name: step, parent: current, kind: "missing" };
			continue;
		}
		if (entry._tag === "Failed") return refuseAt("unreadable", next, entry);
		if (entry.kind === "Other") {
			current = { ...nowhere, path: next, name: step, parent: current, kind: "file" };
			continue;
		}
		if (entry.kind === "Directory") {
			const unsure = enter(next, step, current, entry.id);
			if (unsure !== undefined) return refuse("unresolvable", next, unsure);
			continue;
		}
		followed += 1;
		if (followed > MAX_LINKS) return refuseAt("unresolvable", next);
		const text = yield* readLink<C>(next);
		if (text._tag === "Failed") return refuseAt("unreadable", next, text);
		const onward = stepsOf(text.value, path);
		if (onward === undefined) return refuseAt("unresolvable", next);
		const holder = innermost(current);
		if (holder !== undefined) {
			const link: HeldLink = { ...holder, link: next };
			held.push(link);
			pending.push(link);
		}
		pending.push(...onward.reverse());
	}
	return { _tag: "Arrived", place: current, followed };
}
