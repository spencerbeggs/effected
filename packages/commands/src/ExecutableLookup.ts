// Which file does `PATH` name for this executable, leaving out files inside
// given directories? Answered by reading the filesystem, never by a spawn.
//
// Containment is judged here rather than through `@effected/walker`:
// `Confine.relativeWithin` answers one `None` for "outside" and for "could not tell",
// which an EXCLUSION must keep apart, both walker checks open a span per call,
// and an edge to it would give every consumer of this package the `glob` peer.

import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";
import { Attr } from "./internal/telemetry.js";

/**
 * Options for {@link ExecutableLookup.find}.
 *
 * @public
 */
export interface ExecutableLookupOptions {
	/**
	 * The environment to read `PATH` from: `process.env`, or the environment the
	 * child will be given. On Windows the key matches in any case (`Path`), and
	 * of two spellings the first in sort order is read, as Node's own spawn does.
	 */
	readonly env: Readonly<Record<string, string | undefined>>;
	/**
	 * Absolute directories whose files are refused, such as every workspace
	 * folder an editor has open. Defaults to none.
	 */
	readonly exclude?: ReadonlyArray<string> | undefined;
}

const LOOKUP_PROBLEMS = {
	emptyName: "The executable name is empty",
	flagName: 'The executable name starts with "-", which would be read as a flag',
	pathName: "The executable name is a path, not a bare name",
	relativeExclude: "An excluded directory is not an absolute path",
};

/**
 * An {@link ExecutableLookup.find} call that names nothing it could look for.
 *
 * @remarks
 * `reason` routes: `"emptyName"`; `"flagName"`, a name that starts with `-`;
 * `"pathName"`, a name that holds a path separator or a NUL, or is `.` or `..`
 * (and on Windows one that holds a `:`); `"relativeExclude"`, an `exclude`
 * entry that is not an absolute path, which would be read against the current
 * directory. The message never quotes the name or the directory.
 *
 * @public
 */
export class ExecutableLookupError extends Schema.TaggedError<ExecutableLookupError>()("ExecutableLookupError", {
	/** What is wrong with the call. */
	reason: Schema.Literals(["emptyName", "flagName", "pathName", "relativeExclude"]),
}) {
	override get message(): string {
		return LOOKUP_PROBLEMS[this.reason];
	}
}

/**
 * The executable a lookup answered with.
 *
 * @public
 */
export class FoundExecutable extends Schema.Class<FoundExecutable>("FoundExecutable")({
	/**
	 * The absolute path to spawn, as `PATH` spells it. Links are kept, because a
	 * shim that serves several tools reads the name it was started by.
	 */
	path: Schema.String,
	/** The file behind {@link FoundExecutable.path}, every link resolved. */
	realPath: Schema.String,
}) {}

/**
 * A file `PATH` names for the executable that the lookup did not accept.
 *
 * @public
 */
export class RefusedExecutable extends Schema.Class<RefusedExecutable>("RefusedExecutable")({
	/** The absolute path, as `PATH` spells it. */
	path: Schema.String,
	/**
	 * Why. `"excluded"`: it lies in an excluded directory. `"notAFile"`: a
	 * directory or another non-file has the name. `"notExecutable"`: no execute
	 * bit is set. `"unreadable"`: it is there, or may be, and reading it or its
	 * location failed. `"excludeUnreadable"`: an excluded directory could not be
	 * read, so nothing could be shown to lie outside it.
	 */
	reason: Schema.Literals(["excluded", "notAFile", "notExecutable", "unreadable", "excludeUnreadable"]),
}) {}

/**
 * What {@link ExecutableLookup.find} learned: the executable, or why there is none.
 *
 * @public
 */
export class ExecutableSearch extends Schema.Class<ExecutableSearch>("ExecutableSearch")({
	/** The first executable that was accepted. */
	found: Schema.Option(FoundExecutable),
	/** What was refused before it, in `PATH` order. The search ends at the first accepted file. */
	refused: Schema.Array(RefusedExecutable),
	/** How many `PATH` entries, up to the accepted one, were skipped unread because they are not absolute (an empty entry included). */
	skippedEntries: Schema.Number,
}) {}

/** An excluded directory, in every form a location is compared with. */
interface Root {
	readonly paths: ReadonlyArray<string>;
	readonly identity: string | undefined;
}

type Refusal = (typeof RefusedExecutable.Type)["reason"];

/** Core's `Path` is the platform the lookup answers for: only win32's separator is a backslash. */
const isWin32 = (path: Path.Path): boolean => path.sep === "\\";

/** An absolute path that no current directory or current drive completes: win32 calls `\bin` absolute too. */
const isPinned = (path: Path.Path, value: string): boolean =>
	path.isAbsolute(value) && (!isWin32(path) || /^(?:[A-Za-z]:[\\/]|[\\/]{2})/.test(value));

const nameProblem = (name: string, win32: boolean): ExecutableLookupError["reason"] | undefined => {
	if (name === "") return "emptyName";
	if (name.startsWith("-")) return "flagName";
	const isPath = name === "." || name === ".." || name.includes("\0") || (win32 ? /[\\/:]/ : /\//).test(name);
	return isPath ? "pathName" : undefined;
};

const pathValue = (env: ExecutableLookupOptions["env"], win32: boolean): string => {
	if (!win32) return (Object.hasOwn(env, "PATH") ? env.PATH : undefined) ?? "";
	const key = Object.keys(env)
		.filter((each) => each.toUpperCase() === "PATH" && env[each] !== undefined)
		.sort()[0];
	return (key === undefined ? undefined : env[key]) ?? "";
};

/** `PATH` as its distinct entries. Windows lets an entry be quoted, and a quoted `;` does not separate. */
const entriesOf = (value: string, win32: boolean): ReadonlySet<string> => {
	if (value === "") return new Set();
	if (!win32) return new Set(value.split(":"));
	const entries = [""];
	let quoted = false;
	for (const character of value) {
		if (character === '"') quoted = !quoted;
		else if (character === ";" && !quoted) entries.push("");
		else entries[entries.length - 1] += character;
	}
	return new Set(entries);
};

const isWithin = (path: Path.Path, root: string, child: string): boolean => {
	const relative = path.relative(root, child);
	return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
};

/** A file's identity on this machine; `undefined` where the filesystem reports none. */
const identityOf = (info: FileSystem.File.Info): string | undefined =>
	Option.isSome(info.ino) && info.ino.value !== 0n ? `${info.dev}:${info.ino.value}` : undefined;

/** `None` when nothing is there. Every other failure stays a failure: it does not show that nothing is. */
const absentAsNone = <A>(self: Effect.Effect<A, PlatformError.PlatformError>) =>
	Effect.asSome(self).pipe(
		Effect.catch((error) => (error.reason._tag === "NotFound" ? Effect.succeedNone : Effect.fail(error))),
	);

/** Reads an excluded directory. One that does not exist holds no file, and its spelling still counts. */
const readRoot = Effect.fnUntraced(function* (fs: FileSystem.FileSystem, path: Path.Path, directory: string) {
	const real = yield* absentAsNone(fs.realPath(directory));
	const info = yield* absentAsNone(fs.stat(directory));
	return {
		paths: [directory, ...Option.toArray(real)].map((each) => path.normalize(each)),
		identity: Option.isSome(info) ? identityOf(info.value) : undefined,
	} satisfies Root;
});

/** Whether any of `locations` lies in a root: by spelling first, then by the identity of every directory above it. */
const isExcluded = Effect.fnUntraced(function* (
	fs: FileSystem.FileSystem,
	path: Path.Path,
	roots: ReadonlyArray<Root>,
	locations: ReadonlyArray<string>,
) {
	if (roots.some((root) => root.paths.some((each) => locations.some((location) => isWithin(path, each, location))))) {
		return true;
	}
	// Two spellings can name one directory with no link between them: another case on a case-insensitive disk (which
	// `realPath` keeps as spelled on macOS), a bind mount.
	const identities = new Set(roots.flatMap((root) => root.identity ?? []));
	if (identities.size === 0) return false;
	const above = new Set<string>();
	for (const location of locations) {
		for (let each = location; !above.has(each); each = path.dirname(each)) above.add(each);
	}
	for (const each of above) {
		const identity = identityOf(yield* fs.stat(each));
		if (identity !== undefined && identities.has(identity)) return true;
	}
	return false;
});

/**
 * Finds the executable `PATH` names, without running anything.
 *
 * @remarks
 * For a program that must choose the file itself before it starts it, such as
 * an editor extension that must not run a `node` its workspace supplies. To
 * learn whether a tool works and which version it is, use `ToolDiscovery`,
 * which runs it.
 *
 * @example
 * ```ts
 * import { ExecutableLookup } from "@effected/commands";
 * import { Effect, Option } from "effect";
 *
 * const nodeOutside = (env: Record<string, string | undefined>, workspaceFolders: ReadonlyArray<string>) =>
 *   Effect.gen(function* () {
 *     const search = yield* ExecutableLookup.find("node", { env, exclude: workspaceFolders });
 *     if (Option.isSome(search.found)) return search.found.value.path;
 *     const excluded = search.refused.filter((each) => each.reason === "excluded").length;
 *     return yield* Effect.fail(`no node on PATH (${excluded} inside the workspace)`);
 *   });
 * ```
 *
 * @public
 */
export class ExecutableLookup {
	private constructor() {}

	/**
	 * The first executable file called `name` on `PATH` that lies outside every
	 * `exclude` directory, with what was refused before it.
	 *
	 * @remarks
	 * The platform is the one the `Path` service describes.
	 *
	 * - **Entries.** An entry that is not absolute is skipped unread, an empty or
	 *   `.` entry included, because the current directory completes it. On
	 *   Windows so is an entry with no drive (`\bin`). An unset `PATH` finds
	 *   nothing: no system default is assumed.
	 * - **Names.** Windows looks for `name.exe`, or for `name` as spelled when it
	 *   ends in `.exe` or `.com`. `PATHEXT` is not read, and a `.cmd` or `.bat`
	 *   shim is never answered or reported: it runs only through `cmd.exe`, which
	 *   parses its arguments again.
	 * - **Executable** means a regular file, links followed, with any execute bit
	 *   set. Whether this user may run it is known only when it is spawned.
	 *   Windows has no such bit, so there a regular file is enough.
	 * - **Excluded** compares the path as spelled, its real path and its
	 *   directory's real path with each excluded directory as spelled and
	 *   resolved, then the identity (device and inode) of every directory above
	 *   them, which catches a second spelling such as another letter case.
	 * - **A failed read is never "outside".** The file is refused as
	 *   `"unreadable"`, or `"excludeUnreadable"` when the excluded directory is
	 *   what could not be read, and the search goes on.
	 *
	 * What it does not cover: the answer describes the moment it was read, and
	 * the file, or a link on the way to it, can be replaced before the spawn. A
	 * link that leaves an excluded directory again (`/usr/local/bin/node` to
	 * `/repo/node` to `/opt/node`) is judged by its two ends, so whoever controls
	 * the middle can redirect it. A network path to a local excluded directory
	 * has another identity and is not recognised.
	 *
	 * Spawn `found.path` itself, never the bare name, or the operating system
	 * searches again by its own rules.
	 */
	static readonly find: (
		name: string,
		options: ExecutableLookupOptions,
	) => Effect.Effect<ExecutableSearch, ExecutableLookupError, FileSystem.FileSystem | Path.Path> = Effect.fn(
		"effected.commands.ExecutableLookup.find",
	)(function* (name: string, options: ExecutableLookupOptions) {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const win32 = isWin32(path);
		const exclude = options.exclude ?? [];
		const problem =
			nameProblem(name, win32) ?? (exclude.every((each) => isPinned(path, each)) ? undefined : "relativeExclude");
		if (problem !== undefined) return yield* Effect.fail(new ExecutableLookupError({ reason: problem }));
		yield* Effect.annotateCurrentSpan({ [Attr.toolName]: name });

		// `None` when any excluded directory could not be read: nothing can then be shown to lie outside them all.
		const roots = yield* Effect.option(Effect.forEach(exclude, (each) => readRoot(fs, path, each)));

		/** Judges one path: `None` when nothing is there, else its real path or why it is refused. */
		const judge = Effect.fnUntraced(function* (candidate: string) {
			const info = yield* absentAsNone(fs.stat(candidate));
			if (Option.isNone(info)) return Option.none<{ readonly realPath: string } | Refusal>();
			if (info.value.type !== "File") return Option.some<Refusal>("notAFile");
			if (!win32 && (info.value.mode & 0o111) === 0) return Option.some<Refusal>("notExecutable");
			if (Option.isNone(roots)) return Option.some<Refusal>("excludeUnreadable");
			const realPath = yield* fs.realPath(candidate);
			const realDirectory = yield* fs.realPath(path.dirname(candidate));
			return (yield* isExcluded(fs, path, roots.value, [candidate, realPath, realDirectory]))
				? Option.some<Refusal>("excluded")
				: Option.some({ realPath });
		});

		const file = win32 && !/\.(?:exe|com)$/i.test(name) ? `${name}.exe` : name;
		const refused: Array<RefusedExecutable> = [];
		let skippedEntries = 0;
		for (const entry of entriesOf(pathValue(options.env, win32), win32)) {
			if (!isPinned(path, entry)) {
				skippedEntries += 1;
				continue;
			}
			const candidate = path.join(entry, file);
			const verdict = yield* judge(candidate).pipe(Effect.catch(() => Effect.succeedSome<Refusal>("unreadable")));
			if (Option.isNone(verdict)) continue;
			if (typeof verdict.value === "string") {
				refused.push(RefusedExecutable.make({ path: candidate, reason: verdict.value }));
				continue;
			}
			const found = FoundExecutable.make({ path: candidate, realPath: verdict.value.realPath });
			return ExecutableSearch.make({ found: Option.some(found), refused, skippedEntries });
		}
		return ExecutableSearch.make({ found: Option.none(), refused, skippedEntries });
	}, SpanSeal.seal);
}
