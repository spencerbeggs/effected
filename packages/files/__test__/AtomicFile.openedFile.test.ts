// The check a confined call makes on the file it opened. A directory above the target becomes a link just before the
// `open` and a real directory again just after it, so every check of the path itself answers "inside". Two things say
// otherwise: the open file's own true path, which only Linux gives, and the file at the path, which is another one.
// `onLinux` stands in for the first over a memory volume. `twice` makes the directory a link again for the comparison
// with the file at the path, which is the gap that stays open where the platform gives no true path. The same races on
// a real disk are in `integration/opened-file.int.test.ts`.

import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemFaultsFactory, MemoryFileSystemSpies } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import type { Path } from "effect";
import { Effect, FileSystem, Layer, Option } from "effect";
import type {
	AtomicFileBytesError,
	AtomicFileCreateError,
	AtomicFileReadError,
	AtomicFileWriteError,
} from "../src/index.js";
import { AtomicFile } from "../src/index.js";
import { onLinux } from "./openedFiles.js";

const ROOT = "/root";
const TARGET = "/root/sub/a.md";
const seed = { [TARGET]: "inside", "/outside/a.md": "OUTSIDE" };
const confine = { confineTo: ROOT } as const;
const resolve = { confineTo: ROOT, links: "resolve" } as const;

/**
 * Around the first `open` (the first `races` of them) at or under `/root/sub`: the directory is a link to `/outside` for that call alone, or under
 * `twice` for each later `lstat` below it too, the one that finds the file at the path included.
 */
const swapped = (twice = false, races = 1) => {
	const state = { raced: 0 };
	const faults: MemoryFileSystemFaultsFactory = (base) => {
		const linked = <A, E, R>(call: Effect.Effect<A, E, R>) =>
			Effect.acquireUseRelease(
				Effect.andThen(base.rename("/root/sub", "/root/aside"), base.symlink("/outside", "/root/sub")),
				() => call,
				() => Effect.orDie(Effect.andThen(base.remove("/root/sub"), base.rename("/root/aside", "/root/sub"))),
			);
		return {
			open: (path, options) => {
				if (state.raced >= races || !path.startsWith("/root/sub/")) return undefined;
				state.raced += 1;
				return linked(base.open(path, options));
			},
			lstat: (path) =>
				twice && state.raced > 0 && path.startsWith("/root/sub/") ? linked(base.lstat(path)) : undefined,
		};
	};
	return { state, faults };
};

const REFUSED = /^the open file is \/outside\/.+, outside confineTo \(\/root\)$/;

type Services = FileSystem.FileSystem | Path.Path;
type Refusable = AtomicFileReadError | AtomicFileBytesError | AtomicFileWriteError | AtomicFileCreateError;

/** The text a read answered, so the bounded read and the text read are one shape. */
const textOf = (
	read: ReturnType<typeof AtomicFile.readBytes> | ReturnType<typeof AtomicFile.readPrefix>,
): Effect.Effect<string, Refusable, Services> =>
	read.pipe(
		Effect.catchTag("AtomicFileNotRegularError", Effect.die),
		Effect.map(({ bytes }) => new TextDecoder().decode(bytes)),
	);
const text = (read: ReturnType<typeof AtomicFile.readText>): Effect.Effect<string, Refusable, Services> =>
	Effect.map(read, (answer) => answer.text);

const reads: ReadonlyArray<readonly [string, Effect.Effect<string, Refusable, Services>]> = [
	["readText", text(AtomicFile.readText(TARGET, confine))],
	["readText, resolve", text(AtomicFile.readText(TARGET, resolve))],
	["readBytes", textOf(AtomicFile.readBytes(TARGET, { maxBytes: 100, ...confine }))],
	["readBytes, resolve", textOf(AtomicFile.readBytes(TARGET, { maxBytes: 100, ...resolve }))],
	["readPrefix", textOf(AtomicFile.readPrefix(TARGET, { maxBytes: 100, ...confine }))],
	["readPrefix, resolve", textOf(AtomicFile.readPrefix(TARGET, { maxBytes: 100, ...resolve }))],
];

describe("a confined read checks the file it opened", () => {
	for (const [name, read] of reads) {
		it.effect(`${name}: refuses a file opened outside the root, where the platform says where it is`, () => {
			const { state, faults } = swapped();
			return Effect.gen(function* () {
				const error = yield* Effect.flip(read);
				assert.strictEqual(state.raced, 1);
				assert.strictEqual(error.operation, "confine");
				assert.deepStrictEqual(error.refusalReason, Option.some("opened-outside"));
				assert.isTrue(error.isConfinementRefusal);
				assert.match(error.cause.reason.description ?? "", REFUSED);
			}).pipe(Effect.provide(onLinux(seed, faults)));
		});

		it.effect(`${name}: where the platform does not say, the same race once is read again from inside`, () => {
			const { state, faults } = swapped();
			return Effect.gen(function* () {
				assert.strictEqual(yield* read, "inside");
				assert.strictEqual(state.raced, 1);
			}).pipe(Effect.provide(MemoryFileSystem.layerWithPath(seed, { faults })));
		});

		it.effect(`${name}: and the same race twice in a row is refused, by the file at the path`, () => {
			const { state, faults } = swapped(false, 2);
			return Effect.gen(function* () {
				const error = yield* Effect.flip(read);
				assert.strictEqual(state.raced, 2);
				assert.strictEqual(error.operation, "confine");
				assert.deepStrictEqual(error.refusalReason, Option.some("changed"));
				assert.deepStrictEqual(error.linkLeads, Option.none());
				assert.strictEqual(error.cause.reason.description, "the file that was opened is not the one at the path");
			}).pipe(Effect.provide(MemoryFileSystem.layerWithPath(seed, { faults })));
		});

		it.effect(`${name}: the documented gap, the link back again when the file at the path is looked up`, () => {
			const { state, faults } = swapped(true);
			return Effect.gen(function* () {
				assert.strictEqual(yield* read, "OUTSIDE");
				assert.strictEqual(state.raced, 1);
			}).pipe(Effect.provide(MemoryFileSystem.layerWithPath(seed, { faults })));
		});

		it.effect(`${name}: control, with no race the same platform reads the file`, () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* read, "inside");
			}).pipe(Effect.provide(onLinux(seed))),
		);
	}

	const opened = (truePath: string) => onLinux(seed, undefined, () => truePath);

	it.effect("a true path the kernel marks (deleted) is still inside, so the comparison by inode decides", () =>
		Effect.gen(function* () {
			assert.strictEqual((yield* AtomicFile.readText(TARGET, confine)).text, "inside");
		}).pipe(Effect.provide(opened(`${TARGET} (deleted)`))),
	);

	for (const truePath of ["/root-sibling/sub/a.md", "/root", "(unreachable)/root/sub/a.md"]) {
		it.effect(`a true path of ${truePath} is not inside /root`, () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(AtomicFile.readText(TARGET, confine));
				assert.isTrue(error.isConfinementRefusal);
			}).pipe(Effect.provide(opened(truePath))),
		);
	}

	it.effect("a root that is a link is compared by its real path", () =>
		Effect.gen(function* () {
			const linked = { confineTo: "/alias" };
			assert.strictEqual((yield* AtomicFile.readText("/alias/sub/a.md", linked)).text, "inside");
		}).pipe(Effect.provide(onLinux({ ...seed, "/alias": MemoryFileSystem.symlink(ROOT) }))),
	);

	it.effect("unconfined, the true path is never asked for", () => {
		const recorder = MemoryFileSystem.recorder();
		return Effect.gen(function* () {
			yield* AtomicFile.readText(TARGET);
			yield* AtomicFile.readBytes(TARGET, { maxBytes: 10 });
			yield* AtomicFile.write(TARGET, "new");
			assert.isAbove(recorder.calls.length, 0);
			assert.deepStrictEqual(
				recorder.calls.filter((call) => call.method === "readLink"),
				[],
			);
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath(seed, { spies: recorder.spies })));
	});
});

describe("a confined write checks the temp it opened", () => {
	const writes: ReadonlyArray<readonly [string, string, Effect.Effect<void, Refusable, Services>]> = [
		["write", TARGET, AtomicFile.write(TARGET, "new", confine)],
		[
			"create",
			"/root/sub/new.md",
			AtomicFile.create("/root/sub/new.md", "new", confine).pipe(Effect.catchTag("AtomicFileExistsError", Effect.die)),
		],
	];
	for (const [name, target, write] of writes) {
		it.effect(`${name}: refuses a temp opened outside the root before any content is written to it`, () => {
			const { state, faults } = swapped();
			return Effect.gen(function* () {
				const error = yield* Effect.flip(write);
				assert.strictEqual(state.raced, 1);
				assert.strictEqual(error.operation, "confine");
				assert.isTrue(error.isConfinementRefusal);
				assert.deepStrictEqual(error.refusalReason, Option.some("opened-outside"));
				const volume = yield* MemoryFileSystem.Volume;
				// The directory was put back, so the removal by path finds nothing: what is left outside is empty.
				const left = volume.paths().filter((path) => path.startsWith("/outside/.effected-"));
				assert.deepStrictEqual(
					left.map((path) => volume.text(path)),
					[""],
				);
				assert.strictEqual(volume.text(target), name === "write" ? "inside" : undefined);
			}).pipe(Effect.provide(onLinux(seed, faults)));
		});

		it.effect(`${name}: refuses the same race where the platform does not say, and nothing was written outside`, () => {
			const { state, faults } = swapped();
			return Effect.gen(function* () {
				const error = yield* Effect.flip(write);
				assert.strictEqual(state.raced, 1);
				assert.strictEqual(error.operation, "confine");
				assert.deepStrictEqual(error.refusalReason, Option.some("changed"));
				const volume = yield* MemoryFileSystem.Volume;
				const left = volume.paths().filter((path) => path.startsWith("/outside/.effected-"));
				assert.deepStrictEqual(
					left.map((path) => volume.text(path)),
					[""],
				);
				assert.strictEqual(volume.text(target), name === "write" ? "inside" : undefined);
			}).pipe(Effect.provide(MemoryFileSystem.layerWithPath(seed, { faults })));
		});

		it.effect(`${name}: a directory that stays a link is refused before any content is written through it`, () => {
			const link = MemoryFileSystem.interleave(
				(fs) => Effect.andThen(fs.rename("/root/sub", "/root/aside"), fs.symlink("/outside", "/root/sub")),
				{ when: (paths) => paths.some((path) => path.startsWith("/root/sub/.effected-")) },
			);
			const writes: Array<number> = [];
			const layer = MemoryFileSystem.layerFaulty({ open: link }).pipe(
				Layer.provideMerge(
					MemoryFileSystem.layerWithPath(seed, {
						faults: (base) => ({
							open: (path, options) =>
								Effect.map(base.open(path, options), (file) =>
									MemoryFileSystem.wrapFile(file, {
										writeAll: (bytes) => {
											writes.push(bytes.length);
											return undefined;
										},
									}),
								),
						}),
					}),
				),
			);
			return Effect.gen(function* () {
				const error = yield* Effect.flip(write);
				assert.strictEqual(link.ran, 1);
				assert.deepStrictEqual(error.refusalReason, Option.some("linked-directory"));
				assert.deepStrictEqual(writes, []);
				const volume = yield* MemoryFileSystem.Volume;
				assert.deepStrictEqual(
					volume.paths().filter((path) => path.includes(".effected-")),
					[],
				);
			}).pipe(Effect.provide(layer));
		});

		it.effect(`${name}: control, with no race the same platform writes the file`, () =>
			Effect.gen(function* () {
				yield* write;
				assert.strictEqual((yield* MemoryFileSystem.Volume).text(target), "new");
			}).pipe(Effect.provide(onLinux(seed))),
		);
	}
});

describe("the opened file and the one at its path", () => {
	/** `change` runs once the file is open, before anything asks for the file at the path, for the first `times` opens. */
	const afterOpen = (change: (fs: FileSystem.FileSystem) => Effect.Effect<unknown, unknown>, times = 1) => {
		const race = MemoryFileSystem.interleave(change, { at: "after", times });
		const recorder = MemoryFileSystem.recorder();
		return {
			race,
			opens: () => recorder.paths("open").length,
			layer: MemoryFileSystem.layerWithPath(seed, { faults: { open: race }, spies: recorder.spies }),
		};
	};
	const save = (fs: FileSystem.FileSystem) =>
		Effect.andThen(fs.writeFileString("/root/sub/new", "saved"), fs.rename("/root/sub/new", TARGET));

	for (const [name, read] of reads) {
		const NOT_THE_ONE = "the file that was opened is not the one at the path";

		it.effect(`${name}: a file replaced once while it is read answers the new content`, () => {
			const { race, opens, layer } = afterOpen(save);
			return Effect.gen(function* () {
				assert.strictEqual(yield* read, "saved");
				assert.strictEqual(race.ran, 1);
				assert.strictEqual(opens(), 2);
			}).pipe(Effect.provide(layer));
		});

		it.effect(`${name}: a file replaced during both attempts is refused, and there is no third`, () => {
			const { race, opens, layer } = afterOpen(save, 5);
			return Effect.gen(function* () {
				const error = yield* Effect.flip(read);
				assert.strictEqual(race.ran, 2);
				assert.strictEqual(opens(), 2);
				assert.strictEqual(error.operation, "confine");
				assert.deepStrictEqual(error.refusalReason, Option.some("changed"));
				assert.strictEqual(error.cause.reason.description, NOT_THE_ONE);
			}).pipe(Effect.provide(layer));
		});

		it.effect(`${name}: a file removed while it is read is not found, never answered`, () => {
			const { race, opens, layer } = afterOpen((fs) => fs.remove(TARGET));
			return Effect.gen(function* () {
				const error = yield* Effect.flip(read);
				assert.strictEqual(race.ran, 1);
				assert.strictEqual(error.cause.reason._tag, "NotFound");
				assert.strictEqual(error.operation, name.startsWith("readText") ? "read" : "stat");
				// The bounded reads look before they open; without `links`, `readText` learns it from the `open`.
				assert.strictEqual(opens(), name === "readText" ? 2 : 1);
			}).pipe(Effect.provide(layer));
		});

		it.effect(`${name}: a replace that removes the file and then puts the new one there is read again`, () => {
			const removed = MemoryFileSystem.interleave((fs) => fs.remove(TARGET), { at: "after" });
			// The second attempt starts with the root's `realPath`.
			const back = MemoryFileSystem.interleave((fs) => fs.writeFileString(TARGET, "saved"), { path: ROOT, nth: 2 });
			return Effect.gen(function* () {
				assert.strictEqual(yield* read, "saved");
				assert.strictEqual(removed.ran, 1);
				assert.strictEqual(back.ran, 1);
			}).pipe(Effect.provide(MemoryFileSystem.layerWithPath(seed, { faults: { open: removed, realPath: back } })));
		});

		it.effect(`${name}: a file swapped for a link is refused with no second open`, () => {
			const { race, opens, layer } = afterOpen((fs) =>
				Effect.andThen(fs.rename(TARGET, "/root/sub/b.md"), fs.symlink("b.md", TARGET)),
			);
			return Effect.gen(function* () {
				const error = yield* Effect.flip(read);
				assert.strictEqual(race.ran, 1);
				assert.strictEqual(opens(), 1);
				const reason = name.endsWith("resolve") ? "changed" : "linked-target";
				assert.deepStrictEqual(error.refusalReason, Option.some(reason));
				assert.deepStrictEqual(error.linkLeads, Option.some("inside"));
			}).pipe(Effect.provide(layer));
		});

		it.effect(`${name}: a file edited in place while it is read is the same file`, () => {
			const { race, layer } = afterOpen((fs) => fs.writeFileString(TARGET, "edited"));
			return Effect.gen(function* () {
				assert.strictEqual(yield* read, "edited");
				assert.strictEqual(race.ran, 1);
			}).pipe(Effect.provide(layer));
		});

		/** A volume whose answers for the open file and for the one at the path are rewritten. */
		const answering = (
			opened: (info: FileSystem.File.Info) => FileSystem.File.Info,
			named: (info: FileSystem.File.Info) => FileSystem.File.Info,
			spies: MemoryFileSystemSpies = {},
		) =>
			MemoryFileSystem.layerWithPath(seed, {
				spies,
				faults: (base) => ({
					open: (path, options) =>
						Effect.map(base.open(path, options), (file) =>
							MemoryFileSystem.wrapFile(file, { stat: () => Effect.map(file.stat, opened) }),
						),
					lstat: (path) => Effect.map(base.lstat(path), named),
				}),
			});
		const same = (info: FileSystem.File.Info) => info;
		const none = (info: FileSystem.File.Info) => ({ ...info, ino: Option.none() });
		const zero = (info: FileSystem.File.Info) => ({ ...info, ino: Option.some(0n) });
		for (const [what, opened, named] of [
			["the open file has no inode number", none, same],
			["the file at the path has no inode number", same, none],
			["neither has one, which is never a match", none, none],
			["both are 0, which is no inode number", zero, zero],
		] as const) {
			it.effect(`${name}: refused as not comparable when ${what}, with no second attempt`, () => {
				const recorder = MemoryFileSystem.recorder();
				return Effect.gen(function* () {
					const error = yield* Effect.flip(read);
					assert.strictEqual(recorder.paths("open").length, 1);
					assert.deepStrictEqual(error.refusalReason, Option.some("changed"));
					assert.include(error.cause.reason.description, "cannot be compared");
				}).pipe(Effect.provide(answering(opened, named, recorder.spies)));
			});
		}

		it.effect(`${name}: the same inode number on another device is another file`, () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(read);
				assert.deepStrictEqual(error.refusalReason, Option.some("changed"));
				assert.notInclude(error.cause.reason.description, "cannot be compared");
			}).pipe(Effect.provide(answering(same, (info) => ({ ...info, dev: info.dev + 1n })))),
		);
	}

	it.effect("under resolve, a file replaced behind a link inside the root says where that link leads", () => {
		const { layer } = afterOpen(save, 2);
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			yield* fs.symlink(TARGET, "/root/alias.md");
			const error = yield* Effect.flip(AtomicFile.readText("/root/alias.md", resolve));
			assert.deepStrictEqual(error.refusalReason, Option.some("changed"));
			assert.deepStrictEqual(error.linkLeads, Option.some("inside"));
		}).pipe(Effect.provide(layer));
	});

	it.effect("under resolve, a link put there after the target resolved again is refused with no second open", () => {
		// The comparison's `lstat` is the only one of the target, so the link appears after the second `realPath`.
		const link = MemoryFileSystem.interleave(
			(fs) => Effect.andThen(fs.rename(TARGET, "/root/sub/b.md"), fs.symlink("b.md", TARGET)),
			{ path: TARGET },
		);
		const recorder = MemoryFileSystem.recorder();
		return Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.readText(TARGET, resolve));
			assert.strictEqual(link.ran, 1);
			assert.strictEqual(recorder.paths("open").length, 1);
			assert.deepStrictEqual(error.refusalReason, Option.some("changed"));
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath(seed, { faults: { lstat: link }, spies: recorder.spies })));
	});

	it.effect("the byte cap applies to the second attempt afresh", () => {
		const longer = (fs: FileSystem.FileSystem) =>
			Effect.andThen(fs.writeFileString("/root/sub/new", "saved!!"), fs.rename("/root/sub/new", TARGET));
		const { opens, layer } = afterOpen(longer);
		return Effect.gen(function* () {
			const read = yield* AtomicFile.readBytes(TARGET, { maxBytes: 6, ...confine });
			assert.strictEqual(opens(), 2);
			assert.strictEqual(new TextDecoder().decode(read.bytes), "saved!");
			assert.isTrue(read.truncated);
			assert.strictEqual(read.size, 7);
		}).pipe(Effect.provide(layer));
	});

	it.effect("update hands its transform the new content of a file replaced during its read", () => {
		const race = MemoryFileSystem.interleave(save, { at: "after", path: TARGET });
		return Effect.gen(function* () {
			const seen: Array<string> = [];
			yield* AtomicFile.update(
				TARGET,
				(text) =>
					Effect.sync(() => {
						seen.push(text);
						return `${text}, edited`;
					}),
				confine,
			);
			assert.strictEqual(race.ran, 1);
			assert.deepStrictEqual(seen, ["saved"]);
			assert.strictEqual((yield* MemoryFileSystem.Volume).text(TARGET), "saved, edited");
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath(seed, { faults: { open: race } })));
	});

	it.effect("unconfined, a file replaced while it is read is answered as opened", () => {
		const { race, layer } = afterOpen(save);
		return Effect.gen(function* () {
			assert.strictEqual(yield* textOf(AtomicFile.readBytes(TARGET, { maxBytes: 100 })), "inside");
			assert.strictEqual(race.ran, 1);
		}).pipe(Effect.provide(layer));
	});
});
