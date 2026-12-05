// AtomicFile.readBytes over a real in-memory volume: at most maxBytes of a regular file, as bytes, confined like
// readText. A FIFO, a device or a directory is refused without being opened.

import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemFaultsFactory, MemoryFileSystemSeed, MemoryFileSystemSpies } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, PlatformError } from "effect";
import { AtomicFile } from "../src/index.js";

const TARGET = "/work/blob.bin";
const utf8 = (text: string) => new TextEncoder().encode(text);

const seeded = (
	seed: MemoryFileSystemSeed,
	options: { readonly faults?: MemoryFileSystemFaultsFactory; readonly spies?: MemoryFileSystemSpies } = {},
) => MemoryFileSystem.layerWithPath(seed, options);

const failure = (method: string) =>
	PlatformError.systemError({ _tag: "PermissionDenied", module: "FileSystem", method, pathOrDescriptor: TARGET });

describe("AtomicFile.readBytes", () => {
	it.effect("reads a file under the cap whole", () =>
		Effect.gen(function* () {
			const read = yield* AtomicFile.readBytes(TARGET, { maxBytes: 100 });
			assert.deepStrictEqual(read.bytes, utf8("hello"));
			assert.isFalse(read.truncated);
			assert.strictEqual(read.size, 5);
		}).pipe(Effect.provide(seeded({ [TARGET]: "hello" }))),
	);

	it.effect("over the cap it answers the first maxBytes and truncated", () =>
		Effect.gen(function* () {
			const read = yield* AtomicFile.readBytes(TARGET, { maxBytes: 4 });
			assert.deepStrictEqual(read.bytes, utf8("0123"));
			assert.isTrue(read.truncated);
			assert.strictEqual(read.size, 10);
		}).pipe(Effect.provide(seeded({ [TARGET]: "0123456789" }))),
	);

	it.effect("a file of exactly the cap is not truncated", () =>
		Effect.gen(function* () {
			const read = yield* AtomicFile.readBytes(TARGET, { maxBytes: 10 });
			assert.deepStrictEqual(read.bytes, utf8("0123456789"));
			assert.isFalse(read.truncated);
		}).pipe(Effect.provide(seeded({ [TARGET]: "0123456789" }))),
	);

	it.effect("a cap of zero reads nothing and still tells an empty file from one with content", () =>
		Effect.gen(function* () {
			const full = yield* AtomicFile.readBytes(TARGET, { maxBytes: 0 });
			assert.strictEqual(full.bytes.length, 0);
			assert.isTrue(full.truncated);
			const empty = yield* AtomicFile.readBytes("/work/empty", { maxBytes: 0 });
			assert.strictEqual(empty.bytes.length, 0);
			assert.isFalse(empty.truncated);
		}).pipe(Effect.provide(seeded({ [TARGET]: "x", "/work/empty": "" }))),
	);

	it.effect("bytes that are not UTF-8 are answered as they are", () => {
		const raw = new Uint8Array([0xff, 0xfe, 0x00, 0x61, 0xc3]);
		return Effect.gen(function* () {
			const read = yield* AtomicFile.readBytes(TARGET, { maxBytes: 100 });
			assert.deepStrictEqual(read.bytes, raw);
		}).pipe(Effect.provide(seeded({ [TARGET]: raw })));
	});

	it.effect("a file longer than one read is read to the cap across reads", () => {
		const big = new Uint8Array(200 * 1024).map((_, index) => index % 251);
		return Effect.gen(function* () {
			const capped = yield* AtomicFile.readBytes(TARGET, { maxBytes: 150 * 1024 });
			assert.deepStrictEqual(capped.bytes, big.subarray(0, 150 * 1024));
			assert.isTrue(capped.truncated);
			const whole = yield* AtomicFile.readBytes(TARGET, { maxBytes: 1024 * 1024 });
			assert.deepStrictEqual(whole.bytes, big);
			assert.isFalse(whole.truncated);
		}).pipe(Effect.provide(seeded({ [TARGET]: big })));
	});

	it.effect("an absent target fails at stat with NotFound", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.readBytes(TARGET, { maxBytes: 10 }));
			assert.strictEqual(error._tag, "AtomicFileBytesError");
			if (error._tag !== "AtomicFileBytesError") return;
			assert.strictEqual(error.operation, "stat");
			assert.strictEqual(error.path, TARGET);
			assert.strictEqual(error.cause.reason._tag, "NotFound");
		}).pipe(Effect.provide(seeded({ "/work": MemoryFileSystem.directory() }))),
	);

	describe("only a regular file is opened", () => {
		const cases = [
			["FIFO", MemoryFileSystem.special("FIFO")],
			["Socket", MemoryFileSystem.special("Socket")],
			["CharacterDevice", MemoryFileSystem.special("CharacterDevice")],
			["BlockDevice", MemoryFileSystem.special("BlockDevice")],
			["Directory", MemoryFileSystem.directory()],
		] as const;
		for (const [entry, seed] of cases) {
			for (const confined of [false, true]) {
				it.effect(`${entry}${confined ? ", confined" : ""}`, () => {
					const opened: Array<string> = [];
					return Effect.gen(function* () {
						const error = yield* Effect.flip(
							AtomicFile.readBytes(TARGET, confined ? { maxBytes: 10, confineTo: "/work" } : { maxBytes: 10 }),
						);
						assert.strictEqual(error._tag, "AtomicFileNotRegularError");
						if (error._tag !== "AtomicFileNotRegularError") return;
						assert.strictEqual(error.entry, entry);
						assert.strictEqual(error.path, TARGET);
						assert.deepStrictEqual(opened, []);
					}).pipe(
						Effect.provide(
							seeded(
								{ [TARGET]: seed },
								{ spies: { open: (path) => void opened.push(path), readFile: (path) => void opened.push(path) } },
							),
						),
					);
				});
			}
		}

		it.effect("control: a regular file at the same path is opened", () => {
			const opened: Array<string> = [];
			return Effect.gen(function* () {
				yield* AtomicFile.readBytes(TARGET, { maxBytes: 10 });
				assert.deepStrictEqual(opened, [TARGET]);
			}).pipe(Effect.provide(seeded({ [TARGET]: "x" }, { spies: { open: (path) => void opened.push(path) } })));
		});

		it.effect("an entry swapped for a FIFO between the check and the open is refused by the handle's own stat", () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(AtomicFile.readBytes(TARGET, { maxBytes: 10 }));
				assert.strictEqual(error._tag, "AtomicFileNotRegularError");
				if (error._tag !== "AtomicFileNotRegularError") return;
				assert.strictEqual(error.entry, "FIFO");
			}).pipe(
				Effect.provide(
					seeded(
						{ [TARGET]: "secret" },
						{
							faults: (base) => ({
								open: (path, options) =>
									Effect.map(base.open(path, options), (file) =>
										MemoryFileSystem.wrapFile(file, {
											stat: () => Effect.map(file.stat, (info) => ({ ...info, type: "FIFO" as const })),
										}),
									),
							}),
						},
					),
				),
			),
		);
	});

	describe("each step names itself and keeps its cause", () => {
		it.effect("open", () => {
			const injected = failure("open");
			return Effect.gen(function* () {
				const error = yield* Effect.flip(AtomicFile.readBytes(TARGET, { maxBytes: 10 }));
				assert.strictEqual(error._tag, "AtomicFileBytesError");
				if (error._tag !== "AtomicFileBytesError") return;
				assert.strictEqual(error.operation, "open");
				assert.strictEqual(error.cause, injected);
			}).pipe(Effect.provide(seeded({ [TARGET]: "x" }, { faults: () => ({ open: () => Effect.fail(injected) }) })));
		});

		it.effect("stat", () => {
			const injected = failure("stat");
			return Effect.gen(function* () {
				const error = yield* Effect.flip(AtomicFile.readBytes(TARGET, { maxBytes: 10 }));
				assert.strictEqual(error._tag, "AtomicFileBytesError");
				if (error._tag !== "AtomicFileBytesError") return;
				assert.strictEqual(error.operation, "stat");
				assert.strictEqual(error.cause, injected);
			}).pipe(Effect.provide(seeded({ [TARGET]: "x" }, { faults: () => ({ stat: () => Effect.fail(injected) }) })));
		});

		it.effect("read", () => {
			const injected = failure("read");
			return Effect.gen(function* () {
				const error = yield* Effect.flip(AtomicFile.readBytes(TARGET, { maxBytes: 10 }));
				assert.strictEqual(error._tag, "AtomicFileBytesError");
				if (error._tag !== "AtomicFileBytesError") return;
				assert.strictEqual(error.operation, "read");
				assert.strictEqual(error.cause, injected);
			}).pipe(
				Effect.provide(
					seeded(
						{ [TARGET]: "x" },
						{
							faults: (base) => ({
								open: (path, options) =>
									Effect.map(base.open(path, options), (file) =>
										MemoryFileSystem.wrapFile(file, { readAlloc: () => Effect.fail(injected) }),
									),
							}),
						},
					),
				),
			);
		});
	});

	it.effect("an invalid maxBytes is a defect", () =>
		Effect.gen(function* () {
			for (const maxBytes of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
				const exit = yield* Effect.exit(AtomicFile.readBytes(TARGET, { maxBytes }));
				assert.isTrue(exit._tag === "Failure" && exit.cause.reasons.every((reason) => reason._tag === "Die"));
			}
		}).pipe(Effect.provide(seeded({ [TARGET]: "x" }))),
	);

	describe("confineTo", () => {
		const ROOT = "/root";
		const INSIDE = "/root/a/one.md";
		const SECRET = "/outside/secret.md";
		const tree: MemoryFileSystemSeed = { [INSIDE]: "inside", [SECRET]: "secret" };

		const refused = (target: string, seed: MemoryFileSystemSeed, links?: "resolve") =>
			Effect.gen(function* () {
				const options = links === undefined ? { confineTo: ROOT } : { confineTo: ROOT, links };
				const error = yield* Effect.flip(AtomicFile.readBytes(target, { maxBytes: 100, ...options }));
				assert.strictEqual(error._tag, "AtomicFileBytesError");
				if (error._tag !== "AtomicFileBytesError") return;
				assert.strictEqual(error.operation, "confine");
				assert.strictEqual(error.path, target);
				assert.strictEqual(error.cause.reason._tag, "PermissionDenied");
				assert.strictEqual(error.cause.reason.module, "AtomicFile");
				assert.strictEqual(error.cause.reason.method, "readBytes");
				const check = yield* AtomicFile.checkReadable(target, options);
				assert.strictEqual(check._tag, "Refused");
				if (check._tag === "Refused") assert.strictEqual(error.cause.reason.description, check.description);
			}).pipe(Effect.provide(seeded(seed)));

		it.effect("reads a file inside the root", () =>
			Effect.gen(function* () {
				const read = yield* AtomicFile.readBytes(INSIDE, { maxBytes: 3, confineTo: ROOT });
				assert.deepStrictEqual(read.bytes, utf8("ins"));
				assert.isTrue(read.truncated);
			}).pipe(Effect.provide(seeded(tree))),
		);

		it.effect("a path that climbs out of the root is refused", () => refused("/root/../outside/secret.md", tree));

		it.effect("an absolute path outside the root is refused", () => refused(SECRET, tree));

		it.effect("a symbolic link at the target is refused, even one that stays inside", () =>
			refused("/root/a/alias.md", { ...tree, "/root/a/alias.md": MemoryFileSystem.symlink("one.md") }),
		);

		it.effect("a symbolic link at the target that leaves the root is refused", () =>
			refused("/root/a/leak.md", { ...tree, "/root/a/leak.md": MemoryFileSystem.symlink(SECRET) }),
		);

		it.effect("a directory that links out of the root is refused", () =>
			refused("/root/out/secret.md", { ...tree, "/root/out": MemoryFileSystem.symlink("/outside") }),
		);

		it.effect("a link swapped in at the target before the open is not followed", () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(AtomicFile.readBytes(INSIDE, { maxBytes: 100, confineTo: ROOT }));
				assert.strictEqual(error._tag, "AtomicFileBytesError");
				if (error._tag !== "AtomicFileBytesError") return;
				assert.strictEqual(error.operation, "open");
			}).pipe(
				Effect.provide(
					seeded(tree, {
						faults: (base) => ({
							open: (path, options) =>
								base
									.remove(INSIDE)
									.pipe(Effect.andThen(base.symlink(SECRET, INSIDE)), Effect.andThen(base.open(path, options))),
						}),
					}),
				),
			),
		);

		it.effect("a parent swapped for a link before the open is refused by the re-check, its content not returned", () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(AtomicFile.readBytes(INSIDE, { maxBytes: 100, confineTo: ROOT }));
				assert.strictEqual(error._tag, "AtomicFileBytesError");
				if (error._tag !== "AtomicFileBytesError") return;
				assert.strictEqual(error.operation, "confine");
				assert.strictEqual(error.cause.reason._tag, "PermissionDenied");
			}).pipe(
				Effect.provide(
					seeded(
						{ ...tree, "/outside/one.md": "secret" },
						{
							faults: (base) => ({
								open: (path, options) =>
									base
										.rename("/root/a", "/root/moved")
										.pipe(
											Effect.andThen(base.symlink("/outside", "/root/a")),
											Effect.andThen(base.open(path, options)),
										),
							}),
						},
					),
				),
			),
		);

		describe('links: "resolve"', () => {
			it.effect("reads through a link that stays inside the root", () =>
				Effect.gen(function* () {
					const read = yield* AtomicFile.readBytes("/root/a/alias.md", {
						maxBytes: 100,
						confineTo: ROOT,
						links: "resolve",
					});
					assert.deepStrictEqual(read.bytes, utf8("inside"));
				}).pipe(Effect.provide(seeded({ ...tree, "/root/a/alias.md": MemoryFileSystem.symlink("one.md") }))),
			);

			it.effect("a link that leaves the root is refused", () =>
				refused("/root/a/leak.md", { ...tree, "/root/a/leak.md": MemoryFileSystem.symlink(SECRET) }, "resolve"),
			);

			it.effect("an absent target inside the root fails at stat with NotFound", () =>
				Effect.gen(function* () {
					const error = yield* Effect.flip(
						AtomicFile.readBytes("/root/a/missing.md", { maxBytes: 100, confineTo: ROOT, links: "resolve" }),
					);
					assert.strictEqual(error._tag, "AtomicFileBytesError");
					if (error._tag !== "AtomicFileBytesError") return;
					assert.strictEqual(error.operation, "stat");
					assert.strictEqual(error.cause.reason._tag, "NotFound");
				}).pipe(Effect.provide(seeded(tree))),
			);

			it.effect("a link swapped to leave the root before the open is refused by the re-resolve", () =>
				Effect.gen(function* () {
					const error = yield* Effect.flip(
						AtomicFile.readBytes("/root/a/alias.md", { maxBytes: 100, confineTo: ROOT, links: "resolve" }),
					);
					assert.strictEqual(error._tag, "AtomicFileBytesError");
					if (error._tag !== "AtomicFileBytesError") return;
					assert.strictEqual(error.operation, "confine");
				}).pipe(
					Effect.provide(
						seeded(
							{ ...tree, "/root/a/alias.md": MemoryFileSystem.symlink("one.md") },
							{
								faults: (base) => ({
									open: (path, options) =>
										base
											.remove("/root/a/alias.md")
											.pipe(
												Effect.andThen(base.symlink(SECRET, "/root/a/alias.md")),
												Effect.andThen(base.open(path, options)),
											),
								}),
							},
						),
					),
				),
			);
		});
	});
});
