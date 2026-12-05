// KIT EXTENSION (errno fidelity, #1284). node's win32 `fs.realpath` and
// `fs.realpathSync` fold the path lexically (`path.resolve`) before resolving a
// single link, and fold every link target joined with the rest of the path the
// same way, so there `file/..` is the directory holding `file`, `link/..` the
// directory holding `link`, and a missing parent of a `..` is never visited.
// The POSIX walk does not (node 26.14.0's `lib/fs.js` is the reference): it
// keeps `.` and `..` and applies `..` to the prefix resolved so far, as
// realpath(3) does. This fold is the win32 port's alone (./resolve.js,
// `realPathOf` with `lexical`); every other path-taking operation walks the
// path as given.

/**
 * `path` with `.`, `..` and repeated or trailing separators folded lexically,
 * as `path.posix.resolve` from the virtual root folds them. A path the
 * resolver must reject (empty, or holding a NUL byte) is returned untouched so
 * it still fails there.
 *
 * @internal
 */
export const lexicallyNormalized = (path: string): string => {
	if (path.length === 0 || path.includes("\0")) return path;
	const parts: Array<string> = [];
	for (const part of path.split("/")) {
		if (part === "" || part === ".") continue;
		if (part === "..") parts.pop();
		else parts.push(part);
	}
	return `/${parts.join("/")}`;
};
