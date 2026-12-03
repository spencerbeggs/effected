// Paths as a report shows and links them. Pure string work: a mapper has no `Path` service.

const ABSOLUTE = /^(?:\/|[A-Za-z]:[\\/])/;

/** How far above the directory a path may sit and still be shown relative; further, the absolute path reads better. */
const MAX_CLIMB = 3;

const segments = (path: string): ReadonlyArray<string> => path.split(/[\\/]/).filter((part) => part !== "");

/**
 * A path as a report shows it: relative to `cwd` when both are absolute and share a root, climbing at most three
 * directories, and as given otherwise.
 *
 * @param cwd - the directory the command ran in
 * @param file - a path the engine reported
 */
export const shown = (cwd: string, file: string): string => {
	if (!ABSOLUTE.test(file) || !ABSOLUTE.test(cwd)) return file;
	const from = segments(cwd);
	const to = segments(file);
	// A drive letter is the first segment, so two drives share nothing.
	const drive = (path: string): string => (path.startsWith("/") ? "" : path.slice(0, 2).toLowerCase());
	if (drive(cwd) !== drive(file)) return file;
	let shared = 0;
	while (shared < from.length && shared < to.length && from[shared] === to[shared]) shared++;
	const climb = from.length - shared;
	if (climb > MAX_CLIMB) return file;
	const relative = [...Array.from({ length: climb }, () => ".."), ...to.slice(shared)].join("/");
	return relative === "" ? "." : relative;
};

/** Where a path is on disk: itself when absolute, and under `cwd` otherwise. */
export const onDisk = (cwd: string, file: string): string => (ABSOLUTE.test(file) ? file : `${cwd}/${file}`);
