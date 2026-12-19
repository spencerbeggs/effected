// A stand-in for Linux's `/proc/self/fd` over a memory volume: it records where each file really was when it was
// opened, every link resolved, and answers `readLink("/proc/self/fd/<fd>")` with that. A real kernel also follows
// later renames and marks a removed file ` (deleted)`; a test that needs either passes `rename`.

import type { MemoryFileSystemFaultsFactory, MemoryFileSystemSeed } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, Layer, Option } from "effect";
import { OpenFile } from "../src/index.js";

const PROC = "/proc/self/fd/";

/** A layer over `seed` whose opened files have a true path. `faults` run above it, so they can stage a swap. */
export const onLinux = (
	seed: MemoryFileSystemSeed,
	faults: MemoryFileSystemFaultsFactory = () => ({}),
	rename: (truePath: string) => string = (truePath) => truePath,
) =>
	MemoryFileSystem.layerFaulty(faults).pipe(
		Layer.provideMerge(
			MemoryFileSystem.layerWithPath(seed, {
				faults: (base) => {
					const opened = new Map<string, string>();
					return {
						open: (path, options) =>
							Effect.gen(function* () {
								const file = yield* base.open(path, options);
								const at = yield* base.realPath(path);
								opened.set(`${PROC}${Option.getOrThrow(OpenFile.descriptor(file))}`, rename(at));
								return file;
							}),
						readLink: (path) => {
							const at = opened.get(path);
							return at === undefined ? undefined : Effect.succeed(at);
						},
					};
				},
			}),
		),
	);
