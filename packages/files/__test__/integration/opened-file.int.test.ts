// @module-tag int
// `@effected/files` over the real disk through Effect's Node file system: the descriptor an open file carries, and the
// race a confined call meets when a directory above its target is a link for the length of one `open`.
//
// The refusals run on Linux only, the one platform that says where an open file is; the same race elsewhere is the
// documented gap, which the last test pins so the documentation stays true.

import { mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, FileSystem, Layer, Option } from "effect";
import { AtomicFile, OpenFile } from "../../src/index.js";

const LINUX = process.platform === "linux";

const scene = Effect.acquireRelease(
	Effect.promise(async () => {
		const base = await realpath(await mkdtemp(join(tmpdir(), "effected-opened-file-")));
		const root = join(base, "root");
		const sub = join(root, "sub");
		const outside = join(base, "outside");
		await mkdir(sub, { recursive: true });
		await mkdir(outside);
		await writeFile(join(sub, "a.md"), "inside");
		await writeFile(join(outside, "a.md"), "OUTSIDE");
		return { base, root, sub, outside, target: join(sub, "a.md") };
	}),
	({ base }) => Effect.promise(() => rm(base, { recursive: true, force: true })),
);

/** The Node file system whose first `open` under `sub` runs while `sub` is a link to `outside`, and only that. */
const racing = ({ root, sub, outside }: Effect.Success<typeof scene>) => {
	const state = { raced: 0 };
	const aside = join(root, "aside");
	const layer = MemoryFileSystem.layerFaulty((base) => ({
		open: (path, options) => {
			if (state.raced > 0 || !path.startsWith(sub)) return undefined;
			state.raced += 1;
			return Effect.gen(function* () {
				yield* Effect.promise(async () => {
					await rename(sub, aside);
					await symlink(outside, sub);
				});
				const file = yield* base.open(path, options);
				yield* Effect.promise(async () => {
					await rm(sub);
					await rename(aside, sub);
				});
				return file;
			});
		},
	})).pipe(Layer.provideMerge(NodeServices.layer));
	return { state, layer };
};

describe("an open file on the real disk", () => {
	it.effect("carries its descriptor, and says where it is on Linux alone", () =>
		Effect.gen(function* () {
			const { sub, target } = yield* scene;
			const link = join(sub, "link.md");
			yield* Effect.promise(() => symlink("a.md", link));
			const file = yield* Effect.flatMap(FileSystem.FileSystem, (fs) => fs.open(link));
			assert.isTrue(Option.isSome(OpenFile.descriptor(file)));
			assert.deepStrictEqual(yield* OpenFile.truePath(file), LINUX ? Option.some(target) : Option.none());
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	);

	it.effect("control: confined reads and writes under the root succeed", () =>
		Effect.gen(function* () {
			const { root, target } = yield* scene;
			yield* AtomicFile.write(target, "new", { confineTo: root });
			assert.strictEqual((yield* AtomicFile.readText(target, { confineTo: root })).text, "new");
			const resolved = yield* AtomicFile.readText(target, { confineTo: root, links: "resolve" });
			assert.strictEqual(resolved.text, "new");
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	);
});

describe.runIf(LINUX)("Linux: a directory above the target is a link for the length of the open", () => {
	for (const links of [undefined, "resolve"] as const) {
		it.effect(`a confined read${links === undefined ? "" : ' with links: "resolve"'} refuses`, () =>
			Effect.gen(function* () {
				const place = yield* scene;
				const { state, layer } = racing(place);
				const options = { confineTo: place.root, ...(links === undefined ? {} : { links }) };
				const error = yield* AtomicFile.readText(place.target, options).pipe(Effect.flip, Effect.provide(layer));
				assert.strictEqual(state.raced, 1);
				assert.isTrue(error.isConfinementRefusal);
			}).pipe(Effect.scoped),
		);
	}

	it.effect("a confined write refuses, and no content left the root", () =>
		Effect.gen(function* () {
			const place = yield* scene;
			const { state, layer } = racing(place);
			const write = AtomicFile.write(place.target, "new", { confineTo: place.root });
			const error = yield* write.pipe(Effect.flip, Effect.provide(layer));
			assert.strictEqual(state.raced, 1);
			assert.isTrue(error.isConfinementRefusal);
			const left = (yield* Effect.promise(() => readdir(place.outside))).filter((name) => name !== "a.md");
			for (const name of left) {
				assert.strictEqual(yield* Effect.promise(() => readFile(join(place.outside, name), "utf8")), "");
			}
			assert.strictEqual(yield* Effect.promise(() => readFile(place.target, "utf8")), "inside");
		}).pipe(Effect.scoped),
	);
});

describe.runIf(process.platform === "darwin")("macOS: the same race is the documented gap", () => {
	it.effect("a confined read returns the outside file", () =>
		Effect.gen(function* () {
			const place = yield* scene;
			const { state, layer } = racing(place);
			const read = AtomicFile.readText(place.target, { confineTo: place.root });
			assert.strictEqual((yield* read.pipe(Effect.provide(layer))).text, "OUTSIDE");
			assert.strictEqual(state.raced, 1);
		}).pipe(Effect.scoped),
	);
});
