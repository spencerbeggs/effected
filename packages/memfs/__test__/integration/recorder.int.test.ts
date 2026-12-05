// @module-tag int
// The call recorder over the real disk (#1471): `layerSpied` over
// @effect/platform-node's NodeFileSystem, in an os.tmpdir() fixture with a
// real symlink, records the paths a program touched — and the same program
// over a memory volume seeded with the same tree records the same trace, so a
// test can move between the two unchanged.

import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import { afterAll, assert, beforeAll, describe, it } from "@effect/vitest";
import { Effect, FileSystem, Layer } from "effect";
import type { MemoryFileSystemRecorder } from "../../src/index.js";
import { MemoryFileSystem } from "../../src/index.js";

// realpath'd, so on macOS the fixture is spelled /private/var/..., the
// spelling the program passes and the trace keeps.
let root: string;
beforeAll(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "memfs-recorder-")));
	mkdirSync(join(root, "pkg"));
	writeFileSync(join(root, "pkg", "index.ts"), "export {}\n");
	writeFileSync(join(root, "secret.txt"), "s");
	symlinkSync("pkg", join(root, "linked"));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

// Lists the linked directory and reads through the link. It must never touch
// `secret.txt` unless asked to: the control run reads it on purpose.
const program = (base: string, readSecret: boolean) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const linked = `${base}/linked`;
		const info = yield* fs.lstat(linked);
		assert.strictEqual(info.type, "SymbolicLink");
		const names = yield* fs.readDirectory(linked);
		assert.deepStrictEqual(names, ["index.ts"]);
		yield* fs.readFileString(`${linked}/index.ts`);
		if (readSecret) yield* fs.readFileString(`${base}/secret.txt`);
	});

const traced = (recorder: MemoryFileSystemRecorder, base: string) =>
	recorder.calls.map((call) => `${call.method} ${call.paths.map((path) => path.replace(base, "<root>")).join(" ")}`);

// The node adapter beneath the recorder's spies.
const onDisk = (recorder: MemoryFileSystemRecorder) =>
	MemoryFileSystem.layerSpied(recorder.spies).pipe(Layer.provide(NodeFileSystem.layer));

describe("the recorder over NodeFileSystem", () => {
	it.effect("records the paths a program touches on a real disk through a real symlink", () => {
		const recorder = MemoryFileSystem.recorder();
		return Effect.gen(function* () {
			yield* program(root, false).pipe(Effect.provide(onDisk(recorder)));
			assert.deepStrictEqual(traced(recorder, root), [
				"lstat <root>/linked",
				"readDirectory <root>/linked",
				"readFileString <root>/linked/index.ts",
				"readFile <root>/linked/index.ts",
			]);
			assert.notInclude(recorder.paths(), `${root}/secret.txt`, "the secret was never stat'ed, read or listed");
		});
	});

	it.effect("positive control: a program that does read the secret shows it in the trace", () => {
		const recorder = MemoryFileSystem.recorder();
		return Effect.gen(function* () {
			yield* program(root, true).pipe(Effect.provide(onDisk(recorder)));
			assert.deepStrictEqual(recorder.paths("readFile"), [`${root}/linked/index.ts`, `${root}/secret.txt`]);
		});
	});

	it.effect("the same program over a memory volume with the same tree records the same trace", () => {
		const host = MemoryFileSystem.recorder();
		const memory = MemoryFileSystem.recorder();
		const volume = "/fixture";
		const Memory = MemoryFileSystem.layerWith(
			{
				"/fixture/pkg/index.ts": "export {}\n",
				"/fixture/secret.txt": "s",
				"/fixture/linked": MemoryFileSystem.symlink("pkg"),
			},
			{ spies: memory.spies },
		);
		return Effect.gen(function* () {
			yield* program(root, false).pipe(Effect.provide(onDisk(host)));
			yield* program(volume, false).pipe(Effect.provide(Memory));
			assert.isNotEmpty(host.calls);
			assert.deepStrictEqual(traced(memory, volume), traced(host, root));
		});
	});
});
