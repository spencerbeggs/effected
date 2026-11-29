// KIT EXTENSION (call recording). A full spy map that appends every member
// call, with its path arguments, to one trace. It rides `wrapFaulty`'s spies,
// so it records over ANY `FileSystem` — a memory volume or the node adapter.

import type { FileSystem } from "effect";
import type {
	MemoryFileSystemCall,
	MemoryFileSystemFaultMethod,
	MemoryFileSystemRecorder,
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
const tempIn = (options?: { readonly directory?: string | undefined }): ReadonlyArray<string> =>
	options?.directory === undefined ? [] : [options.directory];

const pathExtractors: PathExtractors = {
	access: one,
	chmod: one,
	chown: one,
	copy: two,
	copyFile: two,
	exists: one,
	glob: (pattern, options) => (options?.root === undefined ? [pattern] : [pattern, options.root]),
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

export const makeRecorder = (): MemoryFileSystemRecorder => {
	const calls: Array<MemoryFileSystemCall> = [];
	const spies: Record<string, (...args: ReadonlyArray<unknown>) => void> = {};
	for (const method of Object.keys(pathExtractors) as Array<MemoryFileSystemFaultMethod>) {
		const extract = pathExtractors[method] as ErasedExtractor;
		spies[method] = (...args) => {
			calls.push({ method, args, paths: extract(...args) } as MemoryFileSystemCall);
		};
	}
	return {
		spies: spies as MemoryFileSystemSpies,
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
