// @module-tag int
// A dangling link whose text leads back to itself, on the real disk through Effect's Node file system:
// `alias -> missing/../alias` with `missing` absent. Node's realpath answers ENOENT for it, not ELOOP, which memfs
// cannot play without a fault. A confined write and read must refuse it rather than walk it forever, so every
// realPath is counted and dies past a cap: a walk that never ends fails the test instead of hanging it.

import { mkdir, mkdtemp, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, Layer, Option } from "effect";
import { AtomicFile } from "../../src/index.js";

const CAP = 200;

const scene = Effect.acquireRelease(
	Effect.promise(async () => {
		const base = await realpath(await mkdtemp(join(tmpdir(), "effected-looping-link-")));
		const root = join(base, "root");
		await mkdir(root);
		await symlink("missing/../alias", join(root, "alias"));
		await symlink("missing/../dir", join(root, "dir"));
		return { base, root };
	}),
	({ base }) => Effect.promise(() => rm(base, { recursive: true, force: true })),
);

const counted = () => {
	const state = { calls: 0 };
	const layer = MemoryFileSystem.layerFaulty(() => ({
		realPath: () => (++state.calls > CAP ? Effect.die(new Error(`realPath called more than ${CAP} times`)) : undefined),
	})).pipe(Layer.provideMerge(NodeServices.layer));
	return { state, layer };
};

describe("a dangling link back to itself on the real disk", () => {
	it.effect("a confined write and read refuse it, leading outside", () => {
		const { state, layer } = counted();
		return Effect.gen(function* () {
			const { root } = yield* scene;
			for (const [target, reason] of [
				[join(root, "alias"), "linked-target"],
				[join(root, "dir", "file.md"), "linked-directory"],
			] as const) {
				const write = yield* Effect.flip(AtomicFile.write(target, "x", { confineTo: root }));
				const read = yield* Effect.flip(AtomicFile.readText(target, { confineTo: root }));
				for (const error of [write, read]) {
					assert.isTrue(error.isConfinementRefusal, error.message);
					assert.deepStrictEqual(error.refusalReason, Option.some(reason));
					assert.deepStrictEqual(error.linkLeads, Option.some("outside"));
				}
			}
			assert.isAbove(state.calls, 0);
		}).pipe(Effect.provide(layer));
	});
});
