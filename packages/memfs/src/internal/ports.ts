// KIT EXTENSION (ports). The read-only `node:fs` sync port and `node:fs/promises`
// port over the literal inspection view (resolving paths through
// `./resolve.js`), the fault wrapper, and the synchronous-run helpers behind `makeSync`. Failure is
// a node-shaped error built by `nodeErrno` — the only channel a synchronous
// signature has.

import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import type * as PlatformError from "effect/PlatformError";
import type {
	MemoryFileSystemDirent,
	MemoryFileSystemPortStats,
	MemoryFileSystemPromisesFileSystem,
	MemoryFileSystemReadFileEncoding,
	MemoryFileSystemSyncFileSystem,
	MemoryFileSystemVolume,
	MemoryFileSystemVolumeStat,
} from "../MemoryFileSystem.js";
import { fallbackErrnoForTag, nodeErrno } from "./errno.js";
import { assertKnownFaultKeys } from "./faults.js";
import { realPathOf, resolvePath } from "./resolve.js";

// The type predicates node's `Stats` and `Dirent` share, from a literal kind.
const kindPredicates = (s: MemoryFileSystemVolumeStat | undefined) => ({
	isFile: () => s?.kind === "file",
	isDirectory: () => s?.kind === "directory",
	isSymbolicLink: () => s?.kind === "symlink",
	isCharacterDevice: () => s?.special === "CharacterDevice",
	isBlockDevice: () => s?.special === "BlockDevice",
	isFIFO: () => s?.special === "FIFO",
	isSocket: () => s?.special === "Socket",
});

const portStats = (s: MemoryFileSystemVolumeStat): MemoryFileSystemPortStats => ({
	...kindPredicates(s),
	mtimeMs: s.mtimeMs,
	size: s.size,
	dev: s.dev,
	ino: s.ino,
});

const statOf = (volume: MemoryFileSystemVolume, path: string, syscall: "stat" | "lstat", follow: boolean) => {
	const r = resolvePath(volume, path, follow);
	if ("code" in r) throw nodeErrno(r.code, syscall, path);
	const s = volume.lstat(r.path);
	if (s === undefined) throw nodeErrno("ENOENT", syscall, path);
	return portStats(s);
};

const isEncoded = (options: unknown): boolean =>
	typeof options === "string" ||
	(typeof options === "object" &&
		options !== null &&
		typeof (options as { readonly encoding?: unknown }).encoding === "string");

const settle = <A>(f: () => A): Promise<Awaited<A>> => {
	try {
		return Promise.resolve(f()) as Promise<Awaited<A>>;
	} catch (e) {
		return Promise.reject(e);
	}
};

/**
 * Wraps each named member of `port` so its handler runs first: a handler may
 * throw, return a replacement, or return `undefined` to delegate. An unknown
 * member name throws `RangeError` at construction. With `async`, the whole
 * interception runs inside `settle`, so a handler that throws synchronously
 * REJECTS — as a real `fs/promises` call does — instead of throwing.
 */
export const withFaults = <Port extends object>(
	port: Port,
	faults: Partial<Record<keyof Port, (...args: ReadonlyArray<unknown>) => unknown>> | undefined,
	subject: string,
	async = false,
): Port => {
	if (faults === undefined) return port;
	assertKnownFaultKeys(faults, port, subject);
	const out = Object.assign({}, port) as unknown as Record<string, unknown>;
	for (const [name, handler] of Object.entries(faults)) {
		const original = (port as Record<string, (...args: ReadonlyArray<unknown>) => unknown>)[name];
		if (handler === undefined || original === undefined) continue;
		const intercept = (...args: ReadonlyArray<unknown>) => {
			const replaced = (handler as (...a: ReadonlyArray<unknown>) => unknown)(...args);
			return replaced === undefined ? original(...args) : replaced;
		};
		out[name] = async ? (...args: ReadonlyArray<unknown>) => settle(() => intercept(...args)) : intercept;
	}
	return out as Port;
};

// KIT EXTENSION (win32 path spelling). The volume is POSIX; a win32 port
// rewrites each path argument onto it — backslashes become slashes and a
// drive-letter root `C:` becomes the top-level directory `/C:` — and rethrows
// a path-carrying errno with the caller's OWN spelling, as node on Windows
// reports it. Only the spelling is translated: no case folding, no UNC.
export const win32ToVolume = (path: string): string => {
	const slashed = path.replace(/\\/g, "/");
	return /^[A-Za-z]:(\/|$)/.test(slashed) ? `/${slashed}` : slashed;
};

// The inverse of `win32ToVolume`, for the one port answer that IS a path
// (`realPath`): the top-level `/C:` becomes the drive root `C:\` and every
// slash a backslash. The drive letter is the volume's own spelling of it,
// which is the caller's (the walk builds the answer from the components it was
// given, and keeps the queried spelling on a case-insensitive volume) unless an
// absolute link target replaced the prefix — node's win32 `realpath` resolves
// a target against the previous path the same way, so this is its casing too.
// A drive-less answer stays drive-less: the port models no current drive.
export const volumeToWin32 = (path: string): string => {
	const drive = /^\/([A-Za-z]:)(?:\/|$)/.exec(path);
	if (drive === null) return path.replace(/\//g, "\\");
	const rest = path.slice(drive[0].length).replace(/\//g, "\\");
	return `${drive[1]}\\${rest}`;
};

// Port members whose ANSWER is a volume path, respelled under win32. Every
// other answer is a name, a dirent, a stats record, bytes or a boolean, none
// of which carries a path.
const pathAnswers: ReadonlySet<string> = new Set(["realPath"]);

// Every other member's error names the caller's path, in the caller's spelling.
// A path-ANSWERING member's error names the path it failed at instead: node's
// win32 `realpathSync` (read from node 26's own `fs.realpathSync` source) runs
// the same walk as on POSIX over `path.resolve(p)` — folding a link's target
// with `path.resolve` too, where POSIX keeps its `..` for the walk — so a
// failing `lstat` or `stat` reports the backslashed PREFIX it built, a link's
// target included — never the caller's path (#1339; #1328 is the POSIX half).
// The prefix is respelled back like an answer.
const respell = (error: unknown, path: string, failedAt?: (volumePath: string) => string): unknown => {
	const e = error as { code?: unknown; syscall?: unknown; path?: unknown } | null;
	if (e === null || typeof e !== "object" || typeof e.code !== "string" || typeof e.syscall !== "string") return error;
	if (typeof e.path !== "string") return error;
	return nodeErrno(e.code, e.syscall, failedAt === undefined ? path : failedAt(e.path));
};

export const withPathStyle = <Port extends object>(
	port: Port,
	style: "posix" | "win32" | undefined,
	async = false,
): Port => {
	if (style !== "win32") return port;
	const out: Record<string, unknown> = {};
	for (const [name, member] of Object.entries(port)) {
		const original = member as (path: string, ...rest: ReadonlyArray<unknown>) => unknown;
		const answersPath = pathAnswers.has(name);
		const answer = answersPath ? (value: unknown) => volumeToWin32(value as string) : (value: unknown) => value;
		const failedAt = answersPath ? volumeToWin32 : undefined;
		out[name] = async
			? (path: string, ...rest: ReadonlyArray<unknown>) =>
					(original(win32ToVolume(path), ...rest) as Promise<unknown>).then(answer, (error: unknown) => {
						throw respell(error, path, failedAt);
					})
			: (path: string, ...rest: ReadonlyArray<unknown>) => {
					let value: unknown;
					try {
						value = original(win32ToVolume(path), ...rest);
					} catch (error) {
						throw respell(error, path, failedAt);
					}
					return answer(value);
				};
	}
	return out as Port;
};

const decoder = new TextDecoder();

// `readFileSync(path)`: the bytes of the regular file `path` resolves to, or
// node's error — never fabricated content.
const readBytes = (volume: MemoryFileSystemVolume, path: string): Uint8Array => {
	const r = resolvePath(volume, path);
	if ("code" in r) throw nodeErrno(r.code, "open", path);
	const bytes = volume.bytes(r.path);
	if (bytes === undefined) {
		// Reading a directory as a file is EISDIR in `readFileSync`; a special
		// entry cannot be opened (ENXIO, KIT EXTENSION: special entries);
		// anything else that is not a regular file is ENOTDIR. `read` works on a
		// descriptor, so node's EISDIR carries no path.
		if (volume.isDirectory(r.path)) throw nodeErrno("EISDIR", "read", undefined);
		throw nodeErrno(volume.lstat(r.path)?.kind === "special" ? "ENXIO" : "ENOTDIR", "open", path);
	}
	return bytes;
};

// The `syscall` on each thrown error is the one node reports for the same call:
// `open` for readFile (`read` when the target is a directory), `scandir` for
// readDirectory, `stat`/`lstat` for the stat pair, and for realPath the
// `lstat` or `stat` the JS `realpathSync` failed in, and `readlink` for readLink.
// `lexical` selects node's win32 `realpath` walk, which folds `.` and `..`
// lexically; the default is the POSIX one, which applies them to the resolved
// prefix (./resolve.js). A `pathStyle: "win32"` port is built with it on.
export const makeSyncFileSystem = (volume: MemoryFileSystemVolume, lexical = false): MemoryFileSystemSyncFileSystem => {
	// `readdirSync`: the directory is reached through links; with
	// `withFileTypes` its entries are reported literally — a link is a link,
	// as node's dirents are.
	function readDirectory(path: string): ReadonlyArray<string>;
	function readDirectory(
		path: string,
		options: { readonly withFileTypes: true },
	): ReadonlyArray<MemoryFileSystemDirent>;
	function readDirectory(
		path: string,
		options?: { readonly withFileTypes?: boolean },
	): ReadonlyArray<string> | ReadonlyArray<MemoryFileSystemDirent> {
		const r = resolvePath(volume, path);
		if ("code" in r) throw nodeErrno(r.code, "scandir", path);
		const names = volume.readDirectory(r.path);
		if (names === undefined) throw nodeErrno("ENOTDIR", "scandir", path);
		if (options?.withFileTypes !== true) return names;
		const base = r.path === "/" ? "" : r.path;
		return names.map((name): MemoryFileSystemDirent => {
			return { name, ...kindPredicates(volume.lstat(`${base}/${name}`)) };
		});
	}
	return {
		exists: (path) => !("code" in resolvePath(volume, path)),
		readFile: (path) => decoder.decode(readBytes(volume, path)),
		readDirectory,
		isDirectory: (path) => {
			const r = resolvePath(volume, path);
			return !("code" in r) && volume.isDirectory(r.path);
		},
		stat: (path) => statOf(volume, path, "stat", true),
		lstat: (path) => statOf(volume, path, "lstat", false),
		realPath: (path) => {
			const r = realPathOf(volume, path, lexical);
			if ("code" in r) throw nodeErrno(r.code, r.syscall, r.path);
			return r.path;
		},
		// `readlinkSync`: the parent is reached through links, the final link is
		// not followed; anything that is not a link is EINVAL.
		readLink: (path) => {
			const r = resolvePath(volume, path, false);
			if ("code" in r) throw nodeErrno(r.code, "readlink", path);
			const target = volume.readLink(r.path);
			if (target === undefined) throw nodeErrno("EINVAL", "readlink", path);
			return target;
		},
	};
};

export const makePromisesFileSystem = (volume: MemoryFileSystemVolume): MemoryFileSystemPromisesFileSystem => {
	const sync = makeSyncFileSystem(volume);
	function readdir(path: string): Promise<ReadonlyArray<string>>;
	function readdir(
		path: string,
		options: { readonly withFileTypes: true },
	): Promise<ReadonlyArray<MemoryFileSystemDirent>>;
	function readdir(
		path: string,
		options?: { readonly withFileTypes?: boolean },
	): Promise<ReadonlyArray<string> | ReadonlyArray<MemoryFileSystemDirent>> {
		// Literal dirents come from the sync port, so the two ports cannot disagree.
		return settle(() =>
			options?.withFileTypes === true ? sync.readDirectory(path, { withFileTypes: true }) : sync.readDirectory(path),
		);
	}
	// node's overloads: bytes without an encoding, a string with one.
	function readFile(path: string): Promise<Uint8Array>;
	function readFile(path: string, encoding: MemoryFileSystemReadFileEncoding): Promise<string>;
	function readFile(path: string, encoding?: MemoryFileSystemReadFileEncoding): Promise<Uint8Array | string> {
		// Only a string encoding, or `{ encoding: string }`, selects the string
		// form — as node does; `{ flag: "r" }`, `null` or `undefined` read bytes.
		return settle(() => (isEncoded(encoding) ? sync.readFile(path) : readBytes(volume, path)));
	}
	return {
		readdir,
		stat: (path) => settle(() => sync.stat(path)),
		lstat: (path) => settle(() => sync.lstat(path)),
		readFile,
	};
};

// The syscall node reports for the `FileSystem` method a handle mutator or a
// seed step runs — the thrown error carries it, never the Effect method name.
// `rmSync` fails in the `lstat` it opens with (host-probed), not in "rm".
const methodSyscall: { readonly [method: string]: string | undefined } = {
	writeFile: "open",
	makeDirectory: "mkdir",
	symlink: "symlink",
	makeSpecial: "mknod",
	chmod: "chmod",
	utimes: "utime",
	remove: "lstat",
};

/** node's syscall for a `FileSystem` method; a method with no node twin (the seed's own `root` check) keeps its name. */
export const syscallForMethod = (method: string): string => methodSyscall[method] ?? method;

/**
 * Runs an effect synchronously. A typed `PlatformError` failure is rethrown as
 * the node-shaped error a `node:fs` call would throw (`code`, `syscall`,
 * `path`) — never a `FiberFailure` wrapper — and a defect is rethrown
 * unchanged, never converted into an errno. The code is the failure's own
 * errno when it carries one, else derived from its tag (`BadArgument` is
 * `EINVAL`).
 */
export const runNode = <A>(
	effect: Effect.Effect<A, PlatformError.PlatformError>,
	describe: (error: PlatformError.PlatformError) => { readonly syscall: string; readonly path: string },
): A => {
	const exit = Effect.runSyncExit(effect);
	if (Exit.isSuccess(exit)) return exit.value;
	const error = Cause.findErrorOption(exit.cause);
	if (Option.isNone(error)) throw Cause.squash(exit.cause);
	const reason = error.value.reason;
	const code =
		reason._tag === "BadArgument"
			? "EINVAL"
			: ((reason.cause as { code?: string } | undefined)?.code ?? fallbackErrnoForTag(reason._tag));
	const { syscall, path } = describe(error.value);
	throw nodeErrno(code, syscall, path);
};

/** {@link runNode} for a handle mutator: node's syscall for the `FileSystem` method and the CALLER's path. */
export const runMutation = (
	effect: Effect.Effect<void, PlatformError.PlatformError>,
	method: "writeFile" | "makeDirectory" | "remove" | "symlink",
	path: string,
): void => runNode(effect, () => ({ syscall: syscallForMethod(method), path }));
