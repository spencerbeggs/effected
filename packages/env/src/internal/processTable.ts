// The process table, read two ways: Linux's /proc/<pid>/stat files and the `ps -A -o pid=,ppid=,comm=` table
// macOS and the BSDs print. Both parsers are pure; the walk takes its lookup as an argument.

import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import type { ChildProcessSpawner } from "effect/process";
import { ChildProcess } from "effect/process";
import * as Stream from "effect/Stream";

/**
 * One process as the walk sees it: its parent's pid and its program name (the basename of the executable).
 *
 * @internal
 */
export interface ProcessEntry {
	readonly pid: number;
	readonly ppid: number;
	readonly name: string;
}

/**
 * The basename of a program as `ps` or `/proc` spells it: the last path segment, without the leading `-` a login
 * shell carries (`-zsh`).
 *
 * @internal
 */
export const programName = (command: string): string => {
	const base = command.slice(command.lastIndexOf("/") + 1);
	return base.startsWith("-") ? base.slice(1) : base;
};

const positiveInt = (text: string): number | undefined => {
	if (!/^\d+$/.test(text)) return undefined;
	const value = Number(text);
	return Number.isSafeInteger(value) && value > 0 ? value : undefined;
};

/**
 * One `/proc/<pid>/stat` line: `pid (comm) state ppid ...`. The name sits between the first `(` and the LAST `)`,
 * because a program may name itself with spaces and parentheses; `undefined` for anything else.
 *
 * @internal
 */
export const parseProcStat = (text: string): ProcessEntry | undefined => {
	const open = text.indexOf("(");
	const close = text.lastIndexOf(")");
	if (open < 0 || close < open) return undefined;
	const pid = positiveInt(text.slice(0, open).trim());
	const fields = text
		.slice(close + 1)
		.trim()
		.split(/\s+/);
	// fields[0] is the state, fields[1] the parent pid; pid 1's parent is 0.
	const ppidText = fields[1];
	if (pid === undefined || ppidText === undefined || !/^\d+$/.test(ppidText)) return undefined;
	return { pid, ppid: Number(ppidText), name: programName(text.slice(open + 1, close)) };
};

/**
 * The `ps -A -o pid=,ppid=,comm=` table, keyed by pid. A line that is not `pid ppid command` is skipped; the
 * command keeps its spaces (macOS prints full paths, such as `/Applications/iTerm.app/Contents/MacOS/iTerm2`).
 *
 * @internal
 */
export const parsePsTable = (text: string): ReadonlyMap<number, ProcessEntry> => {
	const table = new Map<number, ProcessEntry>();
	for (const line of text.split("\n")) {
		const match = /^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/.exec(line);
		if (match === null) continue;
		const pid = positiveInt(match[1] ?? "");
		if (pid === undefined) continue;
		table.set(pid, { pid, ppid: Number(match[2]), name: programName(match[3] ?? "") });
	}
	return table;
};

/** How many ancestors the walk visits before it gives up: far deeper than any real process tree. */
const MAX_DEPTH = 64;

/**
 * Walks up from `start` (inclusive), returning the first answer `match` gives. Stops at pid 1, at a pid `lookup`
 * cannot answer, at a pid seen before, or after {@link MAX_DEPTH} steps.
 *
 * @internal
 */
export const findAncestor = <A, E, R>(
	start: number,
	lookup: (pid: number) => Effect.Effect<Option.Option<ProcessEntry>, E, R>,
	match: (entry: ProcessEntry) => Option.Option<A>,
): Effect.Effect<Option.Option<A>, E, R> =>
	Effect.gen(function* () {
		const seen = new Set<number>();
		let pid = start;
		for (let depth = 0; depth < MAX_DEPTH && pid > 1 && !seen.has(pid); depth++) {
			seen.add(pid);
			const entry = yield* lookup(pid);
			if (Option.isNone(entry)) return Option.none();
			const found = match(entry.value);
			if (Option.isSome(found)) return found;
			pid = entry.value.ppid;
		}
		return Option.none();
	});

/** Linux's own-process stat file. */
const PROC_SELF = "/proc/self/stat";

/**
 * The parent of this process and a lookup for any pid, from `/proc` (Linux), or `None` where it is absent.
 *
 * @internal
 */
export const procTable = (fs: FileSystem.FileSystem) =>
	Effect.gen(function* () {
		if (!(yield* fs.exists(PROC_SELF))) return Option.none();
		const self = parseProcStat(yield* fs.readFileString(PROC_SELF));
		if (self === undefined) return Option.none();
		const lookup = (pid: number) =>
			fs.readFileString(`/proc/${pid}/stat`).pipe(
				Effect.map((text) => Option.fromNullishOr(parseProcStat(text))),
				Effect.orElseSucceed(() => Option.none<ProcessEntry>()),
			);
		return Option.some({ start: self.ppid, lookup });
	});

/**
 * The parent of this process and a lookup for any pid, from one `ps -A` table (macOS, the BSDs, a Linux without
 * `/proc`). The spawned `ps` is this process's child, so its own row names this process as its parent.
 *
 * @internal
 */
export const psTable = (spawner: ChildProcessSpawner.ChildProcessSpawner["Service"]) =>
	Effect.scoped(
		Effect.gen(function* () {
			const handle = yield* spawner.spawn(
				ChildProcess.make("ps", ["-A", "-o", "pid=,ppid=,comm="], { stdin: "ignore", stderr: "ignore" }),
			);
			const [text, exitCode] = yield* Effect.all(
				[handle.stdout.pipe(Stream.decodeText(), Stream.mkString), handle.exitCode],
				{ concurrency: 2 },
			);
			if (exitCode !== 0) return Option.none();
			const table = parsePsTable(text);
			// The row for `ps` itself names this process as its parent; the walk starts at this process's parent.
			const self = table.get(table.get(handle.pid)?.ppid ?? 0);
			if (self === undefined) return Option.none();
			const lookup = (pid: number) => Effect.succeed(Option.fromNullishOr(table.get(pid)));
			return Option.some({ start: self.ppid, lookup });
		}),
	);
