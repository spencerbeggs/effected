// AtomicFile.readPrefix over a real in-memory volume: at most maxBytes of a regular file and the size its open handle
// reported, never asking the file for more than the cap, confined exactly as readBytes is.

import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemFaultsFactory, MemoryFileSystemSeed } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, Option } from "effect";
import { AtomicFile } from "../src/index.js";

const TARGET = "/work/blob.bin";
const utf8 = (text: string) => new TextEncoder().encode(text);

const seeded = (seed: MemoryFileSystemSeed, faults?: MemoryFileSystemFaultsFactory) =>
	MemoryFileSystem.layerWithPath(seed, faults === undefined ? {} : { faults });

/** A volume whose opened files record the length of every buffer a read asks them to fill, `read` and `readAlloc` alike. */
const recording = (seed: MemoryFileSystemSeed) => {
	const asks: Array<number> = [];
	const layer = seeded(seed, (base) => ({
		open: (path, options) =>
			Effect.map(base.open(path, options), (file) =>
				MemoryFileSystem.wrapFile(file, {
					read: (buffer, readOptions) => {
						asks.push(buffer.length);
						return file.read(buffer, readOptions);
					},
					readAlloc: (size, readOptions) => {
						asks.push(size);
						return file.readAlloc(size, readOptions);
					},
				}),
			),
	}));
	return { asks, layer };
};

const sum = (values: ReadonlyArray<number>) => values.reduce((total, value) => total + value, 0);

describe("AtomicFile.readPrefix", () => {
	it.effect("over the cap it answers the first maxBytes and the whole size", () =>
		Effect.gen(function* () {
			const read = yield* AtomicFile.readPrefix(TARGET, { maxBytes: 4 });
			assert.deepStrictEqual(read.bytes, utf8("0123"));
			assert.strictEqual(read.size, 10);
		}).pipe(Effect.provide(seeded({ [TARGET]: "0123456789" }))),
	);

	it.effect("a file shorter than the cap is read whole, its size its length", () =>
		Effect.gen(function* () {
			const read = yield* AtomicFile.readPrefix(TARGET, { maxBytes: 100 });
			assert.deepStrictEqual(read.bytes, utf8("hello"));
			assert.strictEqual(read.size, 5);
			assert.strictEqual(read.size, read.bytes.length);
		}).pipe(Effect.provide(seeded({ [TARGET]: "hello" }))),
	);

	it.effect("an empty file answers no bytes and size zero", () =>
		Effect.gen(function* () {
			const read = yield* AtomicFile.readPrefix(TARGET, { maxBytes: 100 });
			assert.strictEqual(read.bytes.length, 0);
			assert.strictEqual(read.size, 0);
		}).pipe(Effect.provide(seeded({ [TARGET]: "" }))),
	);

	it.effect("a cap of zero reads nothing and still answers the size", () => {
		const { asks, layer } = recording({ [TARGET]: "xyz" });
		return Effect.gen(function* () {
			const read = yield* AtomicFile.readPrefix(TARGET, { maxBytes: 0 });
			assert.strictEqual(read.bytes.length, 0);
			assert.strictEqual(read.size, 3);
			assert.deepStrictEqual(asks, []);
		}).pipe(Effect.provide(layer));
	});

	it.effect("never asks the file for more than maxBytes, in pieces of at most 64 KiB", () => {
		const big = new Uint8Array(300 * 1024).map((_, index) => index % 251);
		const maxBytes = 150 * 1024 + 7;
		const { asks, layer } = recording({ [TARGET]: big });
		return Effect.gen(function* () {
			const read = yield* AtomicFile.readPrefix(TARGET, { maxBytes });
			assert.deepStrictEqual(read.bytes, big.subarray(0, maxBytes));
			assert.strictEqual(read.size, big.length);
			assert.strictEqual(sum(asks), maxBytes);
			assert.isTrue(asks.length > 1);
			assert.isTrue(asks.every((ask) => ask <= 64 * 1024));
		}).pipe(Effect.provide(layer));
	});

	it.effect("control: readBytes asks for one byte past the cap", () => {
		const { asks, layer } = recording({ [TARGET]: "0123456789" });
		return Effect.gen(function* () {
			yield* AtomicFile.readBytes(TARGET, { maxBytes: 4 });
			assert.strictEqual(sum(asks), 5);
		}).pipe(Effect.provide(layer));
	});

	it.effect("a short file is never asked for more than its reported size", () => {
		const { asks, layer } = recording({ [TARGET]: "hello" });
		return Effect.gen(function* () {
			yield* AtomicFile.readPrefix(TARGET, { maxBytes: 1024 * 1024 });
			assert.strictEqual(sum(asks), 5);
		}).pipe(Effect.provide(layer));
	});

	/** A volume whose file is rewritten with `content` just before the open handle's first read, after its `stat`. */
	const rewrittenOnRead = (content: string) => {
		const state = { ran: 0 };
		const layer = seeded({ [TARGET]: "0123456789" }, (base) => ({
			open: (path, options) =>
				Effect.map(base.open(path, options), (file) =>
					MemoryFileSystem.wrapFile(file, {
						read: (buffer, readOptions) =>
							state.ran++ === 0
								? base.writeFileString(TARGET, content).pipe(Effect.andThen(file.read(buffer, readOptions)))
								: file.read(buffer, readOptions),
					}),
				),
		}));
		return { state, layer };
	};

	it.effect("a file that grows during the read is read no further than the size its handle reported", () => {
		const { state, layer } = rewrittenOnRead("0123456789-and-more");
		return Effect.gen(function* () {
			const read = yield* AtomicFile.readPrefix(TARGET, { maxBytes: 100 });
			assert.isAtLeast(state.ran, 1);
			assert.strictEqual(read.size, 10);
			assert.deepStrictEqual(read.bytes, utf8("0123456789"));
		}).pipe(Effect.provide(layer));
	});

	it.effect("a file that shrinks during the read answers the bytes that were there, shorter than size", () => {
		const { state, layer } = rewrittenOnRead("0123");
		return Effect.gen(function* () {
			const read = yield* AtomicFile.readPrefix(TARGET, { maxBytes: 100 });
			assert.isAtLeast(state.ran, 1);
			assert.strictEqual(read.size, 10);
			assert.deepStrictEqual(read.bytes, utf8("0123"));
		}).pipe(Effect.provide(layer));
	});

	it.effect("an absent target fails at stat with NotFound", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.readPrefix(TARGET, { maxBytes: 10 }));
			assert.strictEqual(error._tag, "AtomicFileBytesError");
			if (error._tag !== "AtomicFileBytesError") return;
			assert.strictEqual(error.operation, "stat");
			assert.strictEqual(error.cause.reason._tag, "NotFound");
		}).pipe(Effect.provide(seeded({ "/work": MemoryFileSystem.directory() }))),
	);

	it.effect("a FIFO is refused without being opened", () => {
		const opened: Array<string> = [];
		return Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.readPrefix(TARGET, { maxBytes: 10 }));
			assert.strictEqual(error._tag, "AtomicFileNotRegularError");
			if (error._tag === "AtomicFileNotRegularError") assert.strictEqual(error.entry, "FIFO");
			assert.deepStrictEqual(opened, []);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [TARGET]: MemoryFileSystem.special("FIFO") },
					{ spies: { open: (path) => void opened.push(path) } },
				),
			),
		);
	});

	it.effect("an invalid maxBytes is a defect", () =>
		Effect.gen(function* () {
			for (const maxBytes of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
				const exit = yield* Effect.exit(AtomicFile.readPrefix(TARGET, { maxBytes }));
				assert.isTrue(exit._tag === "Failure" && exit.cause.reasons.every((reason) => reason._tag === "Die"));
			}
		}).pipe(Effect.provide(seeded({ [TARGET]: "x" }))),
	);

	describe("confineTo: the same refusal readBytes gives", () => {
		const ROOT = "/root";
		const INSIDE = "/root/a/one.md";
		const SECRET = "/outside/secret.md";
		const tree: MemoryFileSystemSeed = { [INSIDE]: "inside", [SECRET]: "secret" };

		const same = (target: string, seed: MemoryFileSystemSeed, links?: "resolve") =>
			Effect.gen(function* () {
				const options = { maxBytes: 100, confineTo: ROOT, ...(links === undefined ? {} : { links }) };
				const prefix = yield* Effect.flip(AtomicFile.readPrefix(target, options));
				const bytes = yield* Effect.flip(AtomicFile.readBytes(target, options));
				assert.strictEqual(prefix._tag, "AtomicFileBytesError");
				assert.strictEqual(bytes._tag, "AtomicFileBytesError");
				if (prefix._tag !== "AtomicFileBytesError" || bytes._tag !== "AtomicFileBytesError") return;
				assert.strictEqual(prefix.operation, "confine");
				assert.strictEqual(prefix.path, target);
				assert.isTrue(Option.isSome(prefix.refusalReason));
				assert.deepStrictEqual(prefix.refusalReason, bytes.refusalReason);
				assert.deepStrictEqual(prefix.linkLeads, bytes.linkLeads);
				assert.strictEqual(prefix.cause.reason.description, bytes.cause.reason.description);
				assert.strictEqual(prefix.cause.reason.module, "AtomicFile");
				if (prefix.cause.reason._tag === "PermissionDenied")
					assert.strictEqual(prefix.cause.reason.method, "readPrefix");
				else assert.fail(`expected PermissionDenied, got ${prefix.cause.reason._tag}`);
			}).pipe(Effect.provide(seeded(seed)));

		it.effect("reads a file inside the root", () =>
			Effect.gen(function* () {
				const read = yield* AtomicFile.readPrefix(INSIDE, { maxBytes: 3, confineTo: ROOT });
				assert.deepStrictEqual(read.bytes, utf8("ins"));
				assert.strictEqual(read.size, 6);
			}).pipe(Effect.provide(seeded(tree))),
		);

		it.effect("outside", () => same(SECRET, tree));
		it.effect("linked-target", () =>
			same("/root/a/leak.md", { ...tree, "/root/a/leak.md": MemoryFileSystem.symlink(SECRET) }),
		);
		it.effect("linked-directory", () =>
			same("/root/out/secret.md", { ...tree, "/root/out": MemoryFileSystem.symlink("/outside") }),
		);
		it.effect("resolves-outside", () =>
			same("/root/a/leak.md", { ...tree, "/root/a/leak.md": MemoryFileSystem.symlink(SECRET) }, "resolve"),
		);

		it.effect("a parent swapped for a link before the open is refused by the re-check", () => {
			const swap = MemoryFileSystem.interleave(
				(fs) => fs.rename("/root/a", "/root/moved").pipe(Effect.andThen(fs.symlink("/outside", "/root/a"))),
				{ path: INSIDE },
			);
			return Effect.gen(function* () {
				const error = yield* Effect.flip(AtomicFile.readPrefix(INSIDE, { maxBytes: 100, confineTo: ROOT }));
				assert.strictEqual(swap.ran, 1);
				assert.strictEqual(error._tag, "AtomicFileBytesError");
				if (error._tag !== "AtomicFileBytesError") return;
				assert.strictEqual(error.operation, "confine");
				assert.deepStrictEqual(error.refusalReason, Option.some("linked-directory"));
			}).pipe(Effect.provide(seeded({ ...tree, "/outside/one.md": "secret" }, () => ({ open: swap }))));
		});

		it.effect('links: "resolve" reads through a link that stays inside the root', () =>
			Effect.gen(function* () {
				const read = yield* AtomicFile.readPrefix("/root/a/alias.md", {
					maxBytes: 100,
					confineTo: ROOT,
					links: "resolve",
				});
				assert.deepStrictEqual(read.bytes, utf8("inside"));
				assert.strictEqual(read.size, 6);
			}).pipe(Effect.provide(seeded({ ...tree, "/root/a/alias.md": MemoryFileSystem.symlink("one.md") }))),
		);
	});
});
