// The check a confined call makes on the file it opened. A directory above the target becomes a link just before the
// `open` and a real directory again just after it, so every check by path answers "inside" and only the open file's own
// true path, which Linux gives, says otherwise. `onLinux` stands in for that answer over a memory volume; the same race
// on a real Linux disk is in `integration/opened-file.int.test.ts`.

import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemFaultsFactory } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import type { FileSystem, Path } from "effect";
import { Effect, Option } from "effect";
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

/** Around the first `open` at or under `/root/sub`: the directory is a link to `/outside` for that call alone. */
const swapped = () => {
	const state = { raced: 0 };
	const faults: MemoryFileSystemFaultsFactory = (base) => ({
		open: (path, options) => {
			if (state.raced > 0 || !path.startsWith("/root/sub/")) return undefined;
			state.raced += 1;
			return Effect.gen(function* () {
				yield* base.rename("/root/sub", "/root/aside");
				yield* base.symlink("/outside", "/root/sub");
				const file = yield* base.open(path, options);
				yield* base.remove("/root/sub");
				yield* base.rename("/root/aside", "/root/sub");
				return file;
			});
		},
	});
	return { state, faults };
};

const REFUSED = /^the open file is \/outside\/.+, outside confineTo \(\/root\)$/;

type Services = FileSystem.FileSystem | Path.Path;
type Refusable = AtomicFileReadError | AtomicFileBytesError | AtomicFileWriteError | AtomicFileCreateError;

/** The text a read answered, so the bounded read and the text read are one shape. */
const textOf = (read: ReturnType<typeof AtomicFile.readBytes>): Effect.Effect<string, Refusable, Services> =>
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

		it.effect(`${name}: the documented gap, the same race where the platform does not say`, () => {
			const { state, faults } = swapped();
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

	it.effect("a file replaced under its name since it was opened is still inside", () =>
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
		const { calls, spies } = MemoryFileSystem.recorder();
		return Effect.gen(function* () {
			yield* AtomicFile.readText(TARGET);
			yield* AtomicFile.readBytes(TARGET, { maxBytes: 10 });
			yield* AtomicFile.write(TARGET, "new");
			assert.deepStrictEqual(
				calls.filter((call) => call.method === "readLink"),
				[],
			);
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath(seed, { spies })));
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

		it.effect(`${name}: control, with no race the same platform writes the file`, () =>
			Effect.gen(function* () {
				yield* write;
				assert.strictEqual((yield* MemoryFileSystem.Volume).text(target), "new");
			}).pipe(Effect.provide(onLinux(seed))),
		);
	}
});
