// The downward walk, written ONCE as a generator that yields filesystem
// requests.
//
// `descend` / `descendEntries` answer each request with core's `FileSystem`;
// `descendSync` / `descendEntriesSync` answer it from a caller-supplied
// synchronous port. Every rule — the literal fast path, the enumeration
// prefix, prune, boundaries, the per-branch symlink cycle guard, the
// unreadable-directory posture, the depth cap, the sort — lives here, so the
// two worlds cannot disagree about what a pattern matches (the move
// `WorkspacesSync` makes with one traversal state machine for both).
// Pure: no IO, no platform. Path joining and the absoluteness test are
// caller-supplied functions, not requests, because they are pure in both worlds.

import type * as GlobPattern from "@effected/glob/GlobPattern";
import { isPinnedAbsolute } from "./absolute.js";
import { matchesByBasename, segmentBound, skipsHiddenDirectories } from "./patternBounds.js";
import { resolveSegments } from "./segments.js";
import { trimTrailing } from "./trimTrailing.js";

/** What a stat answers: the resolved kind (links followed) and the raw info, or `undefined` when it does not resolve. */
export type StatAnswer<S> = { readonly kind: "File" | "Directory" | "Other"; readonly info: S } | undefined;

/**
 * What an lstat answers: the entry's own kind. A link carries no info — the
 * walk follows it with a `Stat` when it needs to. `undefined` when nothing is there.
 */
export type LstatAnswer<S> =
	{ readonly kind: "File" | "Directory" | "Other"; readonly info: S } | { readonly kind: "SymbolicLink" } | undefined;

/** A read that distinguishes the benign vanished-path race from a real failure. */
export type ReadAnswer<T, C> =
	| { readonly _tag: "Ok"; readonly value: T }
	| { readonly _tag: "NotFound" }
	| { readonly _tag: "Failed"; readonly cause: C };

/** One filesystem request the walk makes of its driver. */
export type DescendRequest =
	| { readonly _tag: "Stat"; readonly path: string }
	| { readonly _tag: "Lstat"; readonly path: string }
	| { readonly _tag: "RealPath"; readonly path: string }
	| { readonly _tag: "ReadDirectory"; readonly path: string }
	| { readonly _tag: "ReadLink"; readonly path: string };

/** The driver's answer to each request kind. */
export interface DescendResponses<S, C> {
	readonly Stat: StatAnswer<S>;
	readonly Lstat: LstatAnswer<S>;
	readonly RealPath: ReadAnswer<string, C>;
	readonly ReadDirectory: ReadAnswer<ReadonlyArray<string>, C>;
	/** The link's own target text, or `undefined` when it cannot be read (or the driver cannot read links). */
	readonly ReadLink: string | undefined;
}

/** The walk's settings, already defaulted. */
export interface DescendMachineOptions {
	readonly cwd: string;
	readonly maxDepth?: number | undefined;
	readonly prune?: ReadonlyArray<string> | undefined;
	readonly boundaries?: ReadonlyArray<string> | undefined;
	readonly onUnreadable?: "fail" | "skip" | "record" | undefined;
	readonly followSymlinks?: boolean | undefined;
	readonly match?: "file" | "directory" | "any" | undefined;
}

/** The pure path operations the walk uses. */
export interface DescendPathOps {
	readonly sep: string;
	readonly join: (directory: string, name: string) => string;
	readonly isAbsolute: (path: string) => boolean;
}

/** One matched entry. */
export interface MachineEntry<S> {
	readonly path: string;
	readonly info: S;
}

/**
 * A symbolic link the walk passed over: one to a directory it did not enter, one that does not resolve, or one
 * that resolves to neither a file nor a directory.
 */
export interface MachineLink {
	readonly path: string;
	readonly target: string;
	readonly kind: "directory" | "dangling" | "special";
}

/** How the walk ended. The driver builds the typed error / defect from the description. */
export type DescendMachineResult<S, C> =
	| {
			readonly _tag: "Done";
			readonly entries: ReadonlyArray<MachineEntry<S>>;
			readonly unreadable: ReadonlyArray<{ readonly path: string; readonly cause: C }>;
			readonly links: ReadonlyArray<MachineLink>;
	  }
	| {
			readonly _tag: "Fail";
			readonly reason: "unreadableDirectory" | "depthExceeded";
			readonly path: string;
			readonly limit?: number;
	  }
	| { readonly _tag: "Defect"; readonly message: string };

/** Directory names never descended into unless the caller overrides `prune`. */
export const DEFAULT_PRUNE: ReadonlyArray<string> = ["node_modules", ".git"];

/** A glob pattern's one separator: its backslash is an escape, never a separator. */
const isSlash = (character: string): boolean => character === "/";

/** A segment a stat resolves physically and a join folds lexically: empty, `.` or `..`. */
const isDotSegment = (segment: string): boolean => segment === "" || segment === "." || segment === "..";

/** The number of segments in a canonical, cwd-relative POSIX path. */
const segmentCount = (relative: string): number => {
	let count = 1;
	for (const character of relative) if (character === "/") count += 1;
	return count;
};

/** Shared empty ancestor chain: frames under `followSymlinks: false` never consult theirs. */
const NO_ANCESTORS: ReadonlyArray<string> = Object.freeze([]);

/**
 * A directory queued for reading: its cwd-relative POSIX path, its absolute
 * path, its depth below the base, and — only under `followSymlinks` — the
 * real paths of this branch's ancestors (`@actions/glob`'s `traversalChain`,
 * carried per branch, never walk-global).
 */
interface Frame {
	readonly relative: string;
	readonly absolute: string;
	readonly depth: number;
	readonly ancestors: ReadonlyArray<string>;
}

type Walk<A> = Generator<DescendRequest, A, unknown>;

/** The walk. */
export function* descendMachine<S, C>(
	pattern: GlobPattern.GlobPattern,
	options: DescendMachineOptions,
	path: DescendPathOps,
): Walk<DescendMachineResult<S, C>> {
	const join = path.join;
	/** Yields one request; the answer is typed by the request's tag. */
	function* ask<R extends DescendRequest>(request: R): Walk<DescendResponses<S, C>[R["_tag"]]> {
		return (yield request) as DescendResponses<S, C>[R["_tag"]];
	}
	const maxDepth = options.maxDepth ?? 256;
	if (!Number.isInteger(maxDepth) || maxDepth < 1) {
		return { _tag: "Defect", message: `Walker.descend: maxDepth must be a positive integer, received ${maxDepth}` };
	}
	// A relative `cwd` — the empty string above all — would resolve against the
	// process working directory, and on win32 `join("", "C:/x")` is `C:\x`: a
	// walk rooted nowhere the caller named. A win32 `\repo` is absolute to
	// `isAbsolute` yet rooted on the current drive, process-dependent the same
	// way. Statically wrong at the call site, so it dies exactly as an invalid
	// `maxDepth` does.
	if (options.cwd.includes("\0") || !isPinnedAbsolute(options.cwd, path)) {
		return {
			_tag: "Defect",
			message: `Walker.descend: cwd must be an absolute path, received ${JSON.stringify(options.cwd)}`,
		};
	}
	const match = options.match ?? "file";
	if (match !== "file" && match !== "directory" && match !== "any") {
		return {
			_tag: "Defect",
			message: `Walker.descend: match must be "file", "directory" or "any", received ${JSON.stringify(match)}`,
		};
	}
	const matchFiles = match !== "directory";
	const matchDirectories = match !== "file";
	/** Canonical paths of the directories already answered: a root's base may also be an entry of another root. */
	const answeredDirectories = new Set<string>();
	const prune = new Set(options.prune ?? DEFAULT_PRUNE);
	const boundaries = options.boundaries ?? [];
	const onUnreadable = options.onUnreadable ?? "fail";
	const followSymlinks = options.followSymlinks ?? false;
	const unreadable: Array<{ readonly path: string; readonly cause: C }> = [];
	// Links are collected only under "record": no other mode returns them, so no other mode pays the readLink.
	const recordLinks = onUnreadable === "record";
	const links: Array<MachineLink> = [];
	const done = (entries: Array<MachineEntry<S>>): DescendMachineResult<S, C> => {
		entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
		return { _tag: "Done", entries, unreadable, links };
	};
	/**
	 * Records the link at `absolute` (answered as `path`) when its target text reads; a link whose target cannot
	 * be read — it vanished, or the driver has no way to read links — is not reported.
	 */
	function* recordLink(absolute: string, path: string, kind: MachineLink["kind"]): Walk<void> {
		const target = yield* ask({ _tag: "ReadLink", path: absolute });
		if (target !== undefined) links.push({ path, target, kind });
	}
	const unreadableFail = (path: string): DescendMachineResult<S, C> => ({
		_tag: "Fail",
		reason: "unreadableDirectory",
		path,
	});

	/**
	 * Whether the directory at `absolute` is a boundary: it holds a marker
	 * FILE. `listing`, when the directory was just read, spares the stat for
	 * every marker it does not name; a directory named like a marker is not one.
	 */
	function* isBoundary(absolute: string, listing: ReadonlyArray<string> | undefined): Walk<boolean> {
		for (const marker of boundaries) {
			if (listing !== undefined && !listing.includes(marker)) continue;
			const answer = yield* ask({ _tag: "Stat", path: join(absolute, marker) });
			if (answer?.kind === "File") return true;
		}
		return false;
	}

	/**
	 * Whether the way down `segments` (below `cwd`) is closed: a directory among
	 * the first `boundaryCount` is a boundary, or — without followSymlinks,
	 * where a symlinked directory is never entered — a link is among the first
	 * `directoryCount`. Either way the answer is nothing.
	 */
	function* blocked(segments: ReadonlyArray<string>, directoryCount: number, boundaryCount: number): Walk<boolean> {
		if (boundaries.length === 0 && followSymlinks) return false;
		let absolute = options.cwd;
		for (let index = 0; index < directoryCount; index += 1) {
			absolute = join(absolute, segments[index] ?? "");
			if (index < boundaryCount && (yield* isBoundary(absolute, undefined))) return true;
			if (!followSymlinks && (yield* ask({ _tag: "Lstat", path: absolute }))?.kind === "SymbolicLink") return true;
		}
		return false;
	}

	/**
	 * Whether a spelling's `.`, `..` and empty segments resolve as a real stat resolves them: the stat joins its
	 * path, and joining normalizes them lexically, so `f.js/x/..` would reach `f.js` where the kernel fails it
	 * ENOTDIR (and `x/../f.js` would reach `f.js` with no `x`). Each such segment must follow a directory. A `..`
	 * must follow a real one, never a link, because the kernel resolves that `..` from the link's target, not
	 * lexically. A `.` or empty segment after a link under `followSymlinks` names the link's target itself, so
	 * that directory need only `stat` as one (`link/./*.js` reads `link`'s target). Without `followSymlinks`, no
	 * directory the spelling passes through may be a link at all: `link/e/..` folds to `link`, but reaches it
	 * THROUGH the link (#1290), which `blocked` cannot see from the folded segments. A spelling with no such segment folds to itself, so it
	 * needs no request here (the stat, and `blocked` on the folded segments, cover it). A leading empty segment is
	 * a root and a leading `.` is `cwd`, a directory already. Each directory is asked about once.
	 */
	function* resolvesPhysically(raw: ReadonlyArray<string>): Walk<boolean> {
		if (!raw.slice(1).some(isDotSegment)) return true;
		const asked = new Set<string>();
		for (let index = 0; index < raw.length - 1; index += 1) {
			const before = resolveSegments(raw.slice(0, index + 1));
			if (before === undefined) return false;
			if (before.length === 0) continue;
			const next = raw[index + 1] ?? "";
			// Under followSymlinks a link may be passed through: a plain segment needs no request (the final stat
			// crosses it), and a `.` or empty segment needs only a directory, link or not. Only a `..` needs a real
			// one. Without followSymlinks every directory passed through must be a real one.
			if (followSymlinks && !isDotSegment(next)) continue;
			const real = !followSymlinks || next === "..";
			const directory = before.join("/");
			const key = `${real ? "lstat" : "stat"}:${directory}`;
			if (asked.has(key)) continue;
			asked.add(key);
			// `lstat` sees a link as no directory; `stat` follows it. A file or a missing name is neither.
			const answer = yield* ask({ _tag: real ? "Lstat" : "Stat", path: join(options.cwd, directory) });
			if (answer?.kind !== "Directory") return false;
		}
		return true;
	}

	/** The real path of a directory the cycle guard must identify, or `undefined` when the walk must not enter it. */
	function* realPathOf(absolute: string, relative: string): Walk<string | undefined | { readonly fail: true }> {
		const answer = yield* ask({ _tag: "RealPath", path: absolute });
		if (answer._tag === "Ok") return answer.value;
		if (answer._tag === "NotFound") return undefined;
		if (onUnreadable === "fail") return { fail: true };
		if (onUnreadable === "record") unreadable.push({ path: relative, cause: answer.cause });
		return undefined;
	}

	// Literal pattern: a single stat decides. Missing is zero matches, and so is
	// a literal that climbs above `cwd`, one inside a boundary, or — without
	// followSymlinks — one reached through a symlinked directory. Braces count
	// as magic here: `hasMagic` ignores a brace group, but `src/{a,b}.ts` is
	// not a path — stat-ing its source would match nothing. Nor is a literal that
	// `matchBase` matches by basename: `a.js` matches `b/a.js` too, so it walks.
	//
	// The path is the one glob matches, never the source: a literal pattern compiles to one row of strings, escapes
	// undone (`src/\x/f.js` is `src/x/f.js`) and `<p>/..` popped at optimization level 1 and up, and its
	// `enumerationPrefix` is that whole row, slash-terminated. Only that spelling can match, so it is the answer,
	// and an answer that does not match as spelled (a row portion holding an escaped `/`) is none.
	if (!pattern.hasMagic && !pattern.negated && !/[{}]/.test(pattern.source) && !matchesByBasename(pattern)) {
		const spelled = pattern.enumerationPrefix.slice(0, -1);
		const raw = spelled.split("/");
		const segments = resolveSegments(raw);
		if (segments === undefined || !pattern.matches(spelled)) return done([]);
		if (yield* blocked(segments, segments.length - 1, segments.length - 1)) return done([]);
		if (!(yield* resolvesPhysically(raw))) return done([]);
		const answer = yield* ask({ _tag: "Stat", path: join(options.cwd, spelled) });
		// `cwd` itself (a literal that resolves to no segment) is never a match.
		const wanted =
			(answer?.kind === "File" && matchFiles) ||
			(answer?.kind === "Directory" && matchDirectories && segments.length > 0);
		return done(answer !== undefined && wanted ? [{ path: spelled, info: answer.info }] : []);
	}

	// What the pattern itself rules out, so the walk never reads a directory no
	// match can lie in: deeper than any match's segment count (no globstar), or
	// hidden when the pattern cannot match inside a hidden directory (`dot: false`
	// and no segment naming one). Both only ever skip READS, never a match.
	const bound = segmentBound(pattern);
	const skipHidden = skipsHiddenDirectories(pattern);
	const results: Array<MachineEntry<S>> = [];

	/**
	 * Walks one root: the literal directory `base` and everything below it a
	 * match can lie in — one level, or all of it when `deep`. An absent base,
	 * one that climbs above `cwd`, or one behind a boundary or a link is
	 * skipped; a `Fail` aborts the walk.
	 *
	 * The walk itself is canonical (`cwd` is `""`, never `.`), so each directory
	 * is read once however many spellings name it. What it answers is spelled
	 * the way the pattern spells it: a file matches when its path, re-spelled
	 * through one of the root's spellings, matches the pattern, and it is
	 * answered ONCE, in the first such spelling — the earliest brace
	 * alternative's, since spellings come in pattern order. A directory the
	 * walk reports (unreadable, too deep) is spelled through the root's own
	 * earliest spelling.
	 */
	function* walkRoot(
		rawBase: string,
		deep: boolean,
		spellings: ReadonlyArray<string>,
	): Walk<DescendMachineResult<S, C> | undefined> {
		// Each spelling paired with the canonical prefix it stands for; a spelling
		// that is already canonical is the path itself.
		// A spelling that does not resolve physically (`f.js/../` past a file, `link/e/../` through a link the walk
		// does not follow) names nothing a real filesystem reaches, so nothing is answered through it (#1290).
		const spelled: Array<{ readonly spelling: string; readonly canonical: string }> = [];
		for (const spelling of spellings) {
			if (!(yield* resolvesPhysically(trimTrailing(spelling, isSlash).split("/")))) continue;
			const canonical = resolveSegments(spelling.split("/"))?.join("/") ?? "";
			spelled.push({ spelling, canonical: canonical === "" ? "" : `${canonical}/` });
		}
		if (spelled.length === 0) return undefined;
		/** The entry at canonical `relative`, in the first spelling the pattern matches it under, or `undefined`. */
		const matchedAs = (relative: string): string | undefined => {
			for (const { spelling, canonical } of spelled) {
				if (canonical !== "" && !relative.startsWith(canonical)) continue;
				const candidate = spelling + relative.slice(canonical.length);
				if (pattern.matches(candidate)) return candidate;
			}
			return undefined;
		};
		/**
		 * The directory at canonical `relative`, in the first spelling the pattern
		 * matches it under — bare, or with a trailing `/` (a glob's directory-only
		 * form) — or `undefined`. Each directory is answered once.
		 */
		const matchedDirectoryAs = (relative: string): string | undefined => {
			if (answeredDirectories.has(relative)) return undefined;
			const answer = matchedAs(relative) ?? matchedAs(`${relative}/`);
			if (answer !== undefined) answeredDirectories.add(relative);
			return answer;
		};
		// A base that lexically climbs above `cwd` can match no walked path (none holds `..`): zero matches, and no
		// filesystem access outside `cwd`.
		const baseSegments = resolveSegments(rawBase.split("/"));
		if (baseSegments === undefined) return undefined;
		// The base in canonical form: `cwd` itself is `""`, never `.`, so it is never mistaken for a boundary below it.
		const base = baseSegments.join("/");
		const baseCanonical = base === "" ? "" : `${base}/`;
		// The root's own earliest spelling, for the directories it reports: the base as the pattern spells it
		// (`./` reports `.`), and a directory below it as that spelling plus the rest.
		const own = spelled.find(({ canonical }) => canonical === baseCanonical)?.spelling ?? baseCanonical;
		const shown = (relative: string): string =>
			relative === base ? trimTrailing(own, isSlash) : own + relative.slice(baseCanonical.length);
		const absoluteBase = base === "" ? options.cwd : join(options.cwd, base);
		const baseStat = yield* ask({ _tag: "Stat", path: absoluteBase });
		if (baseStat?.kind !== "Directory") return undefined;
		if (yield* blocked(baseSegments, baseSegments.length, baseSegments.length - 1)) return undefined;
		let baseAncestors: ReadonlyArray<string> = NO_ANCESTORS;
		if (followSymlinks) {
			const real = yield* realPathOf(absoluteBase, shown(base));
			if (typeof real === "object") return unreadableFail(shown(base));
			if (real === undefined) return undefined;
			baseAncestors = [real];
		}
		// The base itself is a directory the walk reached, so it can match too — `cwd` never does.
		if (matchDirectories && base !== "") {
			const answer = matchedDirectoryAs(base);
			if (answer !== undefined) results.push({ path: answer, info: baseStat.info });
		}

		const frames: Array<Frame> = [{ relative: base, absolute: absoluteBase, depth: 0, ancestors: baseAncestors }];
		// A head index, never Array.shift(): shift() re-indexes the whole array on
		// every dequeue, turning a large walk quadratic.
		for (let head = 0; head < frames.length; head += 1) {
			const frame = frames[head];
			if (frame === undefined) break;

			// A vanished directory is a benign race — empty, never recorded. Any
			// other failure is a subtree we were asked to enumerate and cannot.
			const read = yield* ask({ _tag: "ReadDirectory", path: frame.absolute });
			let entries: ReadonlyArray<string> = [];
			if (read._tag === "Ok") entries = read.value;
			else if (read._tag === "Failed") {
				if (onUnreadable === "fail") return unreadableFail(shown(frame.relative));
				if (onUnreadable === "record") unreadable.push({ path: shown(frame.relative), cause: read.cause });
			}

			// A boundary below `cwd` contributes nothing: neither its files nor its
			// subtree. `cwd` itself is never a boundary.
			if (frame.relative !== "" && (yield* isBoundary(frame.absolute, entries))) continue;

			for (const entry of entries) {
				const relative = frame.relative === "" ? entry : `${frame.relative}/${entry}`;
				const absolute = join(frame.absolute, entry);

				// One lstat classifies the entry; only a link pays a stat to resolve it.
				const own = yield* ask({ _tag: "Lstat", path: absolute });
				const link = own?.kind === "SymbolicLink";
				const stat = link ? yield* ask({ _tag: "Stat", path: absolute }) : own;
				if (stat === undefined) {
					// A link that lstat sees and stat cannot resolve dangles: it is neither file nor directory.
					if (link && recordLinks) yield* recordLink(absolute, shown(relative), "dangling");
					continue;
				}
				if (stat.kind === "Other") {
					// A link to a device, FIFO or socket is neither matched nor entered, so it too is passed over.
					if (link && recordLinks) yield* recordLink(absolute, shown(relative), "special");
					continue;
				}
				if (stat.kind === "File") {
					const answer = matchFiles ? matchedAs(relative) : undefined;
					if (answer !== undefined) results.push({ path: answer, info: stat.info });
					continue;
				}
				// A directory matches as an entry of its parent, so prune, a boundary
				// and an unentered link withhold only what lies BELOW it.
				if (stat.kind === "Directory" && matchDirectories) {
					const answer = matchedDirectoryAs(relative);
					if (answer !== undefined) results.push({ path: answer, info: stat.info });
				}
				if (stat.kind !== "Directory" || !deep) continue;
				// Prune suppresses DIRECTORIES only — a FILE named `.git` stays matchable.
				if (prune.has(entry)) continue;
				// A directory the pattern cannot reach into is never read. Checked
				// before `maxDepth`, which governs only directories the walk reads.
				if (skipHidden && entry.startsWith(".")) continue;
				if (bound !== undefined && segmentCount(relative) >= bound) continue;
				// Symlinked directories: skipped unless followSymlinks; when followed,
				// the per-branch real-path chain detects a cycle. Only a LINK pays a
				// realPath — a plain directory's real path is its parent's plus its name.
				let ancestors = frame.ancestors;
				if (followSymlinks) {
					const parentReal = frame.ancestors[frame.ancestors.length - 1] ?? frame.absolute;
					const real = link ? yield* realPathOf(absolute, shown(relative)) : join(parentReal, entry);
					if (typeof real === "object") return unreadableFail(shown(relative));
					if (real === undefined) continue;
					if (frame.ancestors.includes(real)) {
						// A link closing a cycle is a directory link the walk refuses to enter.
						if (link && recordLinks) yield* recordLink(absolute, shown(relative), "directory");
						continue;
					}
					ancestors = [...frame.ancestors, real];
				} else if (link) {
					// Reached only when the walk would have entered the directory had it not been a link.
					if (recordLinks) yield* recordLink(absolute, shown(relative), "directory");
					continue;
				}
				// Depth exhaustion is a typed failure, not a truncation.
				if (frame.depth + 1 > maxDepth) {
					return { _tag: "Fail", reason: "depthExceeded", path: shown(frame.relative), limit: maxDepth };
				}
				frames.push({ relative, absolute, depth: frame.depth + 1, ancestors });
			}
		}
		return undefined;
	}

	// Magic pattern: walk each root of its brace alternatives (a NEGATED pattern
	// walks from `cwd`, since its matches can land anywhere). The roots' prefixes
	// are canonical and distinct and none lies inside a deep one, so no directory
	// is read twice and no file is found by two roots.
	const roots = pattern.negated ? [{ prefix: "", deep: true, spellings: [""] }] : pattern.enumerationRoots;
	for (const root of roots) {
		const failed = yield* walkRoot(trimTrailing(root.prefix, isSlash), root.deep, root.spellings);
		if (failed !== undefined) return failed;
	}
	return done(results);
}

/** The typed error a `Fail` result describes — the one conversion both drivers share. */
export const failureOf = <S, C>(
	pattern: GlobPattern.GlobPattern,
	result: Extract<DescendMachineResult<S, C>, { readonly _tag: "Fail" }>,
): {
	readonly pattern: string;
	readonly reason: typeof result.reason;
	readonly path: string;
	readonly limit?: number;
} => ({
	pattern: pattern.source,
	reason: result.reason,
	path: result.path,
	...(result.limit === undefined ? {} : { limit: result.limit }),
});
