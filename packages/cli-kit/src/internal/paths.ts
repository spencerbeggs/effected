// Path arithmetic on strings alone, for `CliPath` and for a link target that names a file under a base. Nothing here
// reads the working directory, the host or a `Path` service, and nothing throws: a path is text a program was handed.

import * as Option from "effect/Option";
import { DRIVE, UNC } from "./linkTarget.js";

/** How the separators of a path are read: `/` alone, or `/` and `\` with a drive or UNC root. */
type Flavour = "posix" | "win32";

interface Parsed {
	/** The root the path hangs from, comparable: `""` for a relative path, `/`, `//` for UNC, or a lowercased `c:`. */
	readonly root: string;
	/** The drive as it was written (`C:`), for a drive root; `""` otherwise. */
	readonly drive: string;
	/** How many directories a relative path climbs above where it starts. Always 0 for an absolute path. */
	readonly up: number;
	/** The names below the root, or below the climb, with `.`, `..` and empty segments resolved away. */
	readonly segments: ReadonlyArray<string>;
}

const SLASH = 47;
const BACKSLASH = 92;

const isSeparator = (code: number): boolean => code === SLASH || code === BACKSLASH;

/** A path spelled as only Windows spells an absolute one: a drive and a separator, or two leading backslashes. */
const isWin32Absolute = (path: string): boolean =>
	DRIVE.test(path) || (path.charCodeAt(0) === BACKSLASH && path.charCodeAt(1) === BACKSLASH);

/**
 * The flavour the paths are read in: the one `separator` names, else win32 when any path is spelled as a Windows
 * absolute path, else POSIX. It depends on the arguments alone.
 */
const flavourOf = (separator: string | undefined, paths: ReadonlyArray<string>): Flavour =>
	separator === "/" ? "posix" : separator === "\\" || paths.some(isWin32Absolute) ? "win32" : "posix";

const parse = (path: string, flavour: Flavour): Parsed => {
	let root = "";
	let drive = "";
	let rest = path;
	if (flavour === "win32") {
		if (DRIVE.test(path)) {
			drive = path.slice(0, 2);
			root = drive.toLowerCase();
			rest = path.slice(2);
		} else if (isSeparator(path.charCodeAt(0))) {
			root = isSeparator(path.charCodeAt(1)) ? "//" : "/";
		}
	} else if (path.charCodeAt(0) === SLASH) {
		root = "/";
	}
	const segments: Array<string> = [];
	let up = 0;
	for (const part of flavour === "win32" ? rest.split(/[\\/]/) : rest.split("/")) {
		if (part === "" || part === ".") continue;
		if (part !== "..") segments.push(part);
		// An absolute path clamps at its root; a relative one keeps the climb.
		else if (segments.length > 0) segments.pop();
		else if (root === "") up += 1;
	}
	return { root, drive, up, segments };
};

/** `climb` `..` segments, then `names`. */
const climbing = (climb: number, names: ReadonlyArray<string>): ReadonlyArray<string> => [
	...Array.from({ length: climb }, () => ".."),
	...names,
];

const format = (parsed: Parsed, flavour: Flavour): string => {
	const sep = flavour === "win32" ? "\\" : "/";
	const body = climbing(parsed.up, parsed.segments).join(sep);
	if (parsed.root === "") return body === "" ? "." : body;
	if (parsed.root === "/") return `${sep}${body}`;
	if (parsed.root === "//") return `${sep}${sep}${body}`;
	return `${parsed.drive}${sep}${body}`;
};

/**
 * The `/`-joined path from `base` to `path`, `.` when they are the same place, or `None` when no relative path can be
 * named or it climbs more than `climb` directories.
 *
 * @internal
 */
export const relative = (
	base: string,
	path: string,
	options?: { readonly separator?: string | undefined; readonly climb?: number | undefined },
): Option.Option<string> => {
	const flavour = flavourOf(options?.separator, [base, path]);
	const from = parse(base, flavour);
	const to = parse(path, flavour);
	// Two roots (two drives, a drive and a share, an absolute and a relative path) share no directory.
	if (from.root !== to.root) return Option.none();
	let climb: number;
	let rest: ReadonlyArray<string>;
	if (from.up === to.up) {
		let shared = 0;
		while (
			shared < from.segments.length &&
			shared < to.segments.length &&
			from.segments[shared] === to.segments[shared]
		) {
			shared += 1;
		}
		climb = from.segments.length - shared;
		rest = to.segments.slice(shared);
	} else if (to.up > from.up && from.segments.length === 0) {
		climb = to.up - from.up;
		rest = to.segments;
	} else {
		// The names of the directories a relative path climbs past are unknown, so the way back down cannot be named.
		return Option.none();
	}
	const requested = options?.climb;
	// `Math.max` alone would let a NaN through, and a NaN limit refuses nothing.
	const limit =
		requested === undefined ? Number.POSITIVE_INFINITY : Number.isNaN(requested) ? 0 : Math.max(requested, 0);
	if (climb > limit) return Option.none();
	const joined = climbing(climb, rest).join("/");
	return Option.some(joined === "" ? "." : joined);
};

/**
 * `path` itself when it is absolute, and `path` under `base` otherwise, normalized, in the flavour's own separator.
 *
 * @internal
 */
export const resolve = (base: string, path: string, options?: { readonly separator?: string | undefined }): string => {
	const flavour = flavourOf(options?.separator, [base, path]);
	const to = parse(path, flavour);
	if (to.root !== "") return format(to, flavour);
	const from = parse(base, flavour);
	const kept = Math.max(0, from.segments.length - to.up);
	// What `path` climbs beyond `base`'s own names: kept as a climb when `base` is relative, dropped at a root.
	const up = from.root === "" ? from.up + (to.up - (from.segments.length - kept)) : 0;
	return format({ ...from, up, segments: [...from.segments.slice(0, kept), ...to.segments] }, flavour);
};

/**
 * The file a link target names: `file` as it is, or `file` under `base` when the target has one. `undefined` when a
 * target with a `base` names a file that is not at or under it (an absolute path elsewhere, a `..` that climbs out),
 * which has no link, and so has any file under a UNC `base`, which a POSIX reading would take for a local directory.
 *
 * @internal
 */
export const linkedFile = (target: { readonly file: string; readonly base?: string }): string | undefined => {
	if (target.base === undefined) return target.file;
	if (UNC.test(target.base)) return undefined;
	const resolved = resolve(target.base, target.file);
	return Option.isSome(relative(target.base, resolved, { climb: 0 })) ? resolved : undefined;
};
