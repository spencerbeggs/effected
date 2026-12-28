// KIT EXTENSION (call recording). A full spy map that appends every member
// call, with its path arguments, to one trace. It rides `wrapFaulty`'s spies,
// so it records over ANY `FileSystem` — a memory volume or the node adapter.
//
// `pathExtractors` is the ONE member list: `makeSpiesWith` (behind
// `MemoryFileSystem.spiesWith`) iterates its keys, and the recorder is built
// on `makeSpiesWith`, so the two cannot disagree on which members they spy.

import type * as FileSystem from "effect/FileSystem";
import type {
	MemoryFileSystemCall,
	MemoryFileSystemFaultMethod,
	MemoryFileSystemOnCall,
	MemoryFileSystemRecorder,
	MemoryFileSystemRecorderOptions,
	MemoryFileSystemSpies,
} from "../MemoryFileSystem.js";

// One path extractor per member. The mapped type is complete (no `?`), so a
// member core adds to `FileSystem` later fails the typecheck here until it is
// given one, rather than escaping the recording.
type PathExtractors = {
	readonly [Method in MemoryFileSystemFaultMethod]: (
		...args: Parameters<FileSystem.FileSystem[Method]>
	) => ReadonlyArray<string>;
};

const one = (path: string): ReadonlyArray<string> => [path];
const two = (from: string, to: string): ReadonlyArray<string> => [from, to];
// A glob's input is a `PathFilter.Input`: a pattern, a list of patterns and
// rules, or a built `PathFilter`. Only pattern strings are path-like, so a
// string is recorded, a list contributes its strings, and a filter or a rule
// contributes nothing. A list is read only when it is an array: an arbitrary
// iterable may be one-shot, and reading it here would drain it before `glob`.
const globPatterns = (input: Parameters<FileSystem.FileSystem["glob"]>[0]): ReadonlyArray<string> =>
	typeof input === "string"
		? [input]
		: Array.isArray(input)
			? input.filter((entry): entry is string => typeof entry === "string")
			: [];

const tempIn = (options?: { readonly directory?: string | undefined }): ReadonlyArray<string> =>
	options?.directory === undefined ? [] : [options.directory];

const pathExtractors: PathExtractors = {
	access: one,
	chmod: one,
	chown: one,
	copy: two,
	copyFile: two,
	exists: one,
	glob: (input, options) => [...globPatterns(input), ...(options?.root === undefined ? [] : [options.root])],
	link: two,
	lstat: one,
	makeDirectory: one,
	makeTempDirectory: tempIn,
	makeTempDirectoryScoped: tempIn,
	makeTempFile: tempIn,
	makeTempFileScoped: tempIn,
	open: one,
	readDirectory: one,
	readDirectoryEntries: one,
	readFile: one,
	readFileString: one,
	readLink: one,
	realPath: one,
	remove: one,
	rename: two,
	sink: one,
	stat: one,
	stream: one,
	symlink: two,
	truncate: one,
	utimes: one,
	watch: one,
	writeFile: one,
	writeFileString: one,
};

type ErasedExtractor = (...args: ReadonlyArray<unknown>) => ReadonlyArray<string>;

/** The path arguments among one call's arguments: what a recorded call's `paths` holds. */
export const callPaths = (method: MemoryFileSystemFaultMethod, args: ReadonlyArray<unknown>): ReadonlyArray<string> =>
	(pathExtractors[method] as ErasedExtractor)(...args);

/** Every member the recorder spies, from its complete path table: every function-valued `FileSystem` member. */
export const recordedMembers = Object.keys(pathExtractors) as ReadonlyArray<MemoryFileSystemFaultMethod>;

export const makeSpiesWith = (onCall: MemoryFileSystemOnCall): MemoryFileSystemSpies => {
	const spies: Record<string, (...args: ReadonlyArray<unknown>) => void> = {};
	for (const method of recordedMembers) {
		spies[method] = (...args) => {
			onCall(method, callPaths(method, args), args);
		};
	}
	return spies as MemoryFileSystemSpies;
};

export const makeRecorder = (options?: MemoryFileSystemRecorderOptions): MemoryFileSystemRecorder => {
	const calls: Array<MemoryFileSystemCall> = [];
	const onCall = options?.onCall;
	const spies = makeSpiesWith((method, paths, args) => {
		onCall?.(method, paths, args);
		calls.push({ method, args, paths } as MemoryFileSystemCall);
	});
	return {
		spies,
		get calls() {
			return calls.slice();
		},
		paths: (...methods) =>
			calls.filter((call) => methods.length === 0 || methods.includes(call.method)).flatMap((call) => call.paths),
		clear: () => {
			calls.length = 0;
		},
	};
};
