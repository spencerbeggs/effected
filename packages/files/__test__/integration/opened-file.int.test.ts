// @module-tag int
// `@effected/files` over the real disk through Effect's Node file system: the descriptor an open file carries, and the
// race a confined call meets when a directory above its target is a link for the length of one `open`.
//
// Linux says where an open file is; every platform says which file it is, by device and inode number, and which one is at
// the path. The race that beats the second check, a link back again for that one look, is refused on Linux alone: the
// last tests pin that gap elsewhere so the documentation stays true.

import { link, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, FileSystem, Layer, Option, Result } from "effect";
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

/**
 * The Node file system whose first `open` under `sub` (its first `races`) runs while `sub` is a link to `outside`, and
 * only that, or under `twice` each later `lstat` under it too.
 */
const racing = ({ root, sub, outside }: Effect.Success<typeof scene>, twice = false, races = 1) => {
	const state = { raced: 0 };
	const aside = join(root, "aside");
	const linked = <A, E, R>(call: Effect.Effect<A, E, R>) =>
		Effect.acquireUseRelease(
			Effect.promise(async () => {
				await rename(sub, aside);
				await symlink(outside, sub);
			}),
			() => call,
			() =>
				Effect.promise(async () => {
					await rm(sub);
					await rename(aside, sub);
				}),
		);
	const layer = MemoryFileSystem.layerFaulty((base) => ({
		open: (path, options) => {
			if (state.raced >= races || !path.startsWith(sub)) return undefined;
			state.raced += 1;
			return linked(base.open(path, options));
		},
		lstat: (path) =>
			twice && state.raced > 0 && path.startsWith(join(sub, "/")) ? linked(base.lstat(path)) : undefined,
	})).pipe(Layer.provideMerge(NodeServices.layer));
	return { state, layer };
};

describe("an open file on the real disk", () => {
	it.effect("carries its descriptor, and says where it is on Linux alone", () =>
		Effect.gen(function* () {
			const { sub, target } = yield* scene;
			const alias = join(sub, "link.md");
			yield* Effect.promise(() => symlink("a.md", alias));
			const file = yield* Effect.flatMap(FileSystem.FileSystem, (fs) => fs.open(alias));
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

describe("a directory above the target is a link for the length of the open", () => {
	const reason = Option.some(LINUX ? "opened-outside" : "changed");
	for (const links of [undefined, "resolve"] as const) {
		it.effect(`a confined read${links === undefined ? "" : ' with links: "resolve"'} refuses`, () =>
			Effect.gen(function* () {
				const place = yield* scene;
				// Linux refuses at the first open; elsewhere the read tries once more, so the race has to win twice.
				const { state, layer } = racing(place, false, 2);
				const options = { confineTo: place.root, ...(links === undefined ? {} : { links }) };
				const error = yield* AtomicFile.readText(place.target, options).pipe(Effect.flip, Effect.provide(layer));
				assert.strictEqual(state.raced, LINUX ? 1 : 2);
				assert.deepStrictEqual(error.refusalReason, reason);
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
			assert.deepStrictEqual(error.refusalReason, reason);
			const left = (yield* Effect.promise(() => readdir(place.outside))).filter((name) => name !== "a.md");
			for (const name of left) {
				assert.strictEqual(yield* Effect.promise(() => readFile(join(place.outside, name), "utf8")), "");
			}
			assert.strictEqual(yield* Effect.promise(() => readFile(place.target, "utf8")), "inside");
		}).pipe(Effect.scoped),
	);
});

describe("a confined read compares the file it opened with the one at the path", () => {
	for (const links of [undefined, "resolve"] as const) {
		const options = (root: string) => ({ confineTo: root, maxBytes: 100, ...(links === undefined ? {} : { links }) });
		const named = links === undefined ? "" : ' with links: "resolve"';

		for (const replaces of [1, 2]) {
			const answer = replaces === 1 ? "answers the new content" : "is refused";
			it.effect(`readBytes${named}: a file replaced by a rename during ${replaces} of 2 attempts ${answer}`, () =>
				Effect.gen(function* () {
					const { root, sub, target } = yield* scene;
					const save = MemoryFileSystem.makeInterleave(
						() =>
							Effect.promise(async () => {
								await writeFile(join(sub, "new"), "saved");
								await rename(join(sub, "new"), target);
							}),
						{ at: "after", times: replaces },
					);
					const layer = MemoryFileSystem.layerFaulty({ open: save }).pipe(Layer.provideMerge(NodeServices.layer));
					const read = yield* AtomicFile.readBytes(target, options(root)).pipe(Effect.result, Effect.provide(layer));
					assert.strictEqual(save.ran, replaces);
					if (Result.isSuccess(read)) {
						assert.strictEqual(replaces, 1);
						return assert.strictEqual(new TextDecoder().decode(read.success.bytes), "saved");
					}
					assert.strictEqual(replaces, 2);
					if (read.failure._tag !== "AtomicFileBytesError") return assert.fail(read.failure._tag);
					assert.deepStrictEqual(read.failure.refusalReason, Option.some("changed"));
				}).pipe(Effect.scoped),
			);
		}

		it.effect(`readBytes${named}: a hard link to a file under the root reads`, () =>
			Effect.gen(function* () {
				const { root, sub, target } = yield* scene;
				yield* Effect.promise(() => link(target, join(sub, "hard.md")));
				const { bytes } = yield* AtomicFile.readBytes(join(sub, "hard.md"), options(root));
				assert.strictEqual(new TextDecoder().decode(bytes), "inside");
			}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
		);
	}
});

describe("the link is back when the file at the path is looked up", () => {
	it.effect(LINUX ? "Linux refuses it" : "the documented gap: the outside file is read", () =>
		Effect.gen(function* () {
			const place = yield* scene;
			const { state, layer } = racing(place, true);
			const read = AtomicFile.readText(place.target, { confineTo: place.root }).pipe(Effect.result);
			const answer = yield* read.pipe(Effect.provide(layer));
			assert.strictEqual(state.raced, 1);
			if (LINUX) {
				if (Result.isSuccess(answer)) return assert.fail("the read answered");
				assert.deepStrictEqual(answer.failure.refusalReason, Option.some("opened-outside"));
			} else {
				assert.strictEqual(Result.getOrThrow(answer).text, "OUTSIDE");
			}
		}).pipe(Effect.scoped),
	);
});

describe("links to nothing, and directories that do not exist yet", () => {
	it.effect("a read names the dangling link behind a NotFound, and names none for a missing file", () =>
		Effect.gen(function* () {
			const { root, sub } = yield* scene;
			yield* Effect.promise(() => symlink("later.md", join(sub, "gone.md")));
			const failed = (name: string) =>
				Effect.flip(AtomicFile.readText(join(sub, name), { confineTo: root, links: "resolve" }));
			const dangling = yield* failed("gone.md");
			assert.strictEqual(dangling.cause.reason._tag, "NotFound");
			assert.strictEqual(dangling.danglingLink, join(sub, "gone.md"));
			const missing = yield* failed("missing.md");
			assert.strictEqual(missing.cause.reason._tag, "NotFound");
			assert.isUndefined(missing.danglingLink);
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	);

	it.effect("checkConfined with missingParents judges the nearest directory that exists", () =>
		Effect.gen(function* () {
			const { root, sub, outside } = yield* scene;
			const options = { confineTo: root, missingParents: true };
			const fresh = join(sub, "x", "y", "new.md");
			assert.deepStrictEqual(yield* AtomicFile.checkConfined(fresh, options), {
				_tag: "Confined",
				path: fresh,
				root,
				wouldResolve: fresh,
			});
			yield* Effect.promise(() => symlink(outside, join(root, "out")));
			const refused = yield* AtomicFile.checkConfined(join(root, "out", "x", "new.md"), options);
			if (refused._tag !== "Refused") return assert.fail(refused._tag);
			assert.strictEqual(refused.reason, "linked-directory");
			assert.strictEqual(refused.linkLeads, "outside");
		}).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
	);
});
