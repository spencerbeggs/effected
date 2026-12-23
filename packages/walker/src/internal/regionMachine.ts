// Confinement by region: does any link on the way to a path lead out of the
// directory tree that stores it? A generator over the upward machine's
// requests and drivers, so both forms run these rules and no others.
//
// Containment is decided by comparing real paths as text, so a region that is
// not recognised is a region whose links are trusted. Whatever could hide one
// (a spelling, a device prefix, a failed read) is settled or refused here.

import { isCurrentDriveRooted, isPinnedAbsolute } from "./absolute.js";
import { trimTrailing } from "./trimTrailing.js";
import type { PathOps, UpwardResult, Walk } from "./upwardMachine.js";
import {
	childOf,
	defect,
	done,
	isWin32Reserved,
	present,
	readLink,
	realPath,
	segmentsOf,
	separatorOf,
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

/** A link stored in `region`, whose end must lie inside it. */
interface HeldLink {
	readonly region: MachineRegion;
	readonly link: string;
}

/** What is left to walk: a name, a root to start again from, or the end of a region's link. */
type Step = string | { readonly root: string } | HeldLink;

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
	return root === undefined ? segments : [{ root }, ...segments];
};

/**
 * A path without what a filesystem may ignore in it, case and Unicode
 * normalization. Two paths alike here MAY be one entry; their `id`s say.
 */
const foldSpelling = (path: string): string => path.normalize("NFC").toUpperCase().toLowerCase().normalize("NFC");

/**
 * `confineByRegion`: walk `target` one segment at a time from its root, always
 * standing in a directory whose real path is known, and follow every link by
 * its text. `realPath` on a link would pass through another region's link
 * unseen. A region's link leaves an end marker under its text, so its end is
 * judged when the walk reaches it, and the links on the way before it.
 */
export function* confineByRegionMachine<C>(
	name: string,
	target: string,
	declared: ReadonlyArray<MachineRegion>,
	path: PathOps,
): Walk<UpwardResult<RegionOutcome<C>>> {
	const win32 = path.sep === "\\";
	if (!isPinnedAbsolute(target, path)) {
		return defect(`${name}: target must be an absolute path, received ${JSON.stringify(target)}`);
	}
	for (const { real } of declared) {
		if (real.includes("\0") || !isPinnedAbsolute(real, path) || (win32 && DEVICE_PATH.test(real))) {
			return defect(`${name}: a region's real must be an absolute path, received ${JSON.stringify(real)}`);
		}
	}
	const isSep = separatorOf(path);
	/** A directory as every comparison spells it: no trailing separator, so the filesystem root is `""`. */
	const bare = (directory: string): string => trimTrailing(directory, isSep);
	const isInside = (real: string, region: MachineRegion): boolean =>
		`${bare(real)}${path.sep}`.startsWith(`${bare(region.real)}${path.sep}`);
	// Outermost first; the sort is stable, so regions with one directory keep the caller's order.
	const regions = declared
		.map((region) => ({ name: region.name, real: path.resolve(region.real) }))
		.sort((a, b) => a.real.length - b.real.length);
	const innermost = (real: string): MachineRegion | undefined => regions.findLast((region) => isInside(real, region));

	const refuse = (
		reason: Extract<RegionOutcome<C>, { _tag: "Refused" }>["reason"],
		link: string,
		region: MachineRegion | undefined,
		failure?: { readonly cause: C },
	) =>
		done<RegionOutcome<C>>({
			_tag: "Refused",
			reason,
			link,
			...(region === undefined ? {} : { region: region.name }),
			...(failure === undefined ? {} : { cause: failure.cause }),
		});

	const first = stepsOf(target, path);
	if (first === undefined) return refuse("unresolvable", target, undefined);
	/** The steps left, the next one last. */
	const pending: Array<Step> = first.reverse();
	/** The region links being followed, the latest last. */
	const held: Array<HeldLink> = [];
	let current = "";
	/** How many trailing segments of `current` do not exist. */
	let missing = 0;
	/** The last entry reached that is neither a directory nor a link: nothing lives under it. */
	let leaf: string | undefined;
	let followed = 0;

	/** Refuses at `next`, blaming the region that stores it, else the region link that led there, else the caller. */
	const refuseAt = (reason: "unresolvable" | "unreadable", next: string, failure?: { readonly cause: C }) => {
		const region = innermost(current);
		if (region !== undefined) return refuse(reason, next, region, failure);
		const through = held.at(-1);
		return refuse(reason, through?.link ?? next, through?.region, failure);
	};

	while (true) {
		const step = pending.pop();
		if (step === undefined) break;
		if (step === ".") continue;
		if (step === "..") {
			// `current` holds no link, so its lexical parent is its physical one.
			current = path.dirname(current);
			if (missing > 0) missing -= 1;
			continue;
		}
		if (typeof step === "object" && "link" in step) {
			held.pop();
			if (!isInside(current, step.region)) return refuse("leaves", step.link, step.region);
			continue;
		}
		if (typeof step === "object") {
			current = path.resolve(step.root);
			// A POSIX root is its own real path. A win32 one may be a substituted drive, or absent.
			if (!win32) continue;
			const answer = yield* realPath<C>(step.root);
			if (answer._tag === "Failed") return refuseAt("unreadable", current, answer);
			if (answer._tag === "NotFound") {
				// No `..` climbs out of an absent drive.
				missing = Number.POSITIVE_INFINITY;
				continue;
			}
			// Drive letters and server names ignore case, whatever the filesystem on them does.
			const real = answer.value;
			current = regions.find((region) => foldSpelling(region.real) === foldSpelling(real))?.real ?? real;
			continue;
		}

		const next = childOf(current, step, path);
		const entry = missing > 0 || current === leaf ? undefined : yield* present<C>(next);
		if (entry === undefined || entry._tag === "NotFound") {
			// A region's link that leads to nothing: a write through it would create its target.
			const through = held.at(-1);
			if (through !== undefined) return refuse("unresolvable", through.link, through.region, entry);
			current = next;
			missing += 1;
			continue;
		}
		if (entry._tag === "Failed") return refuseAt("unreadable", next, entry);
		if (entry.kind === "Other") {
			current = next;
			leaf = next;
			continue;
		}
		if (entry.kind === "SymbolicLink") {
			followed += 1;
			if (followed > MAX_LINKS) return refuseAt("unresolvable", next);
			const text = yield* readLink<C>(next);
			if (text._tag === "Failed") return refuseAt("unreadable", next, text);
			const steps = stepsOf(text.value, path);
			if (steps === undefined) return refuseAt("unresolvable", next);
			const region = innermost(current);
			if (region !== undefined) {
				const link: HeldLink = { region, link: next };
				held.push(link);
				pending.push(link);
			}
			pending.push(...steps.reverse());
			continue;
		}
		// A directory. Where the filesystem ignores case, `next` may be a region
		// under another spelling, which the comparison by text would not see.
		current = next;
		if (regions.some((region) => region.real === next)) continue;
		for (const region of regions) {
			if (foldSpelling(region.real) !== foldSpelling(next)) continue;
			const other = yield* present<C>(region.real);
			if (other._tag === "Failed") return refuse("unreadable", next, region, other);
			if (other._tag === "NotFound") continue;
			if (entry.id === undefined || other.id === undefined) return refuse("unresolvable", next, region);
			if (entry.id === other.id) {
				current = region.real;
				break;
			}
		}
	}
	return done<RegionOutcome<C>>({
		_tag: "Ok",
		value: {
			real: current,
			exists: missing === 0,
			within: regions.filter((region) => isInside(current, region)).map((region) => region.name),
		},
	});
}
