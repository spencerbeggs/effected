// KIT EXTENSION (the dying filesystem). Every `FileSystem` member dies with a
// defect naming itself and its path arguments, for a test that proves a
// program touches no file. Not `FileSystem.layerNoop`: that one answers
// `exists` with `false` and `remove` with success, so a program that probes
// or deletes passes it silently.

import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import type { MemoryFileSystemFaultMethod } from "../MemoryFileSystem.js";
import type { DerivedMember } from "./faults.js";
import { callPaths } from "./recorder.js";

const defect = (method: MemoryFileSystemFaultMethod, args: ReadonlyArray<unknown>): Error => {
	const paths = callPaths(method, args);
	const named = paths.length === 0 ? "" : ` with ${paths.map((path) => JSON.stringify(path)).join(", ")}`;
	return new Error(
		`MemoryFileSystem.layerDying: FileSystem.${method} was called${named}, and this program must not touch the filesystem`,
	);
};

// Built per call, so the defect names the arguments of the call that died.
const dies =
	(method: MemoryFileSystemFaultMethod) =>
	(...args: ReadonlyArray<unknown>) =>
		Effect.die(defect(method, args));
const diesStream =
	(method: "stream" | "watch") =>
	(...args: ReadonlyArray<unknown>) =>
		Stream.die(defect(method, args));

// Each object is checked against a COMPLETE mapped type, so a member core adds
// to `FileSystem` fails the typecheck here until it dies too.
const core = {
	access: dies("access"),
	chmod: dies("chmod"),
	chown: dies("chown"),
	copy: dies("copy"),
	copyFile: dies("copyFile"),
	link: dies("link"),
	lstat: dies("lstat"),
	makeDirectory: dies("makeDirectory"),
	makeTempDirectory: dies("makeTempDirectory"),
	makeTempDirectoryScoped: dies("makeTempDirectoryScoped"),
	makeTempFile: dies("makeTempFile"),
	makeTempFileScoped: dies("makeTempFileScoped"),
	open: dies("open"),
	readDirectory: dies("readDirectory"),
	readDirectoryEntries: dies("readDirectoryEntries"),
	readFile: dies("readFile"),
	readLink: dies("readLink"),
	realPath: dies("realPath"),
	remove: dies("remove"),
	rename: dies("rename"),
	stat: dies("stat"),
	symlink: dies("symlink"),
	truncate: dies("truncate"),
	utimes: dies("utimes"),
	watch: diesStream("watch"),
	writeFile: dies("writeFile"),
} satisfies {
	readonly [Method in Exclude<MemoryFileSystemFaultMethod, DerivedMember>]: FileSystem.FileSystem[Method];
};

// The derived members die under their own names, never as the core member
// `FileSystem.make` would run them through.
const derived = {
	exists: dies("exists"),
	glob: dies("glob"),
	readFileString: dies("readFileString"),
	sink: (...args: ReadonlyArray<unknown>) => Sink.die(defect("sink", args)),
	stream: diesStream("stream"),
	writeFileString: dies("writeFileString"),
} satisfies { readonly [Method in DerivedMember]: FileSystem.FileSystem[Method] };

export const dyingFileSystem: FileSystem.FileSystem = FileSystem.FileSystem.of({
	...FileSystem.make(core),
	...derived,
});
