// The FileSystem call order each AtomicFile entry point documents in its TSDoc, recorded through memfs spies (and a
// wrapped opened file for writeAll and sync), so a test that places a race between two calls can rely on it and the
// docs cannot drift from the code.

import { assert, describe, it } from "@effect/vitest";
import type {
	MemoryFileSystemFaultMethod,
	MemoryFileSystemFaults,
	MemoryFileSystemSeed,
	MemoryFileSystemSpies,
} from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, PlatformError } from "effect";
import { AtomicFile } from "../src/index.js";

/** Every FileSystem member the entry points could call; derived members route through these. */
const MEMBERS: ReadonlyArray<MemoryFileSystemFaultMethod> = [
	"access",
	"chmod",
	"chown",
	"copy",
	"copyFile",
	"link",
	"lstat",
	"makeDirectory",
	"makeTempDirectory",
	"makeTempDirectoryScoped",
	"makeTempFile",
	"makeTempFileScoped",
	"open",
	"readDirectory",
	"readFile",
	"readLink",
	"realPath",
	"remove",
	"rename",
	"stat",
	"symlink",
	"truncate",
	"utimes",
	"writeFile",
];

/** The random temp name and the descriptor number, so a recorded call reads the same on every run. */
const stable = (value: unknown) =>
	String(value)
		.replace(/\.effected-[0-9a-z]+\.tmp$/, "TEMP")
		.replace(/^\/proc\/self\/fd\/\d+$/, "OPENED");

/**
 * A layer over `seed` that records each FileSystem call as `member path` (`rename from to`, `link from to`), and each `writeAll`,
 * `sync` and `truncate` on an opened file, in the order they execute. `faults` adds failures on top.
 */
const recording = (seed: MemoryFileSystemSeed, faults: MemoryFileSystemFaults = {}) => {
	const calls: Array<string> = [];
	const spies = Object.fromEntries(
		MEMBERS.map((member) => [
			member,
			(...args: ReadonlyArray<unknown>) =>
				void calls.push(
					member === "rename" || member === "link"
						? `${member} ${stable(args[0])} ${stable(args[1])}`
						: `${member} ${stable(args[0])}`,
				),
		]),
	) as MemoryFileSystemSpies;
	const layer = MemoryFileSystem.layerWithPath(seed, {
		spies,
		faults: (base) => ({
			open: (path, options) =>
				Effect.map(base.open(path, options), (file) =>
					MemoryFileSystem.wrapFile(file, {
						writeAll: () => {
							calls.push("writeAll");
							return undefined;
						},
						sync: () => {
							calls.push("sync");
							return undefined;
						},
						truncate: () => {
							calls.push("truncate");
							return undefined;
						},
					}),
				),
			...faults,
		}),
	});
	return { calls, layer };
};

const TARGET = "/work/config.json";
const TEMP = "/work/TEMP";
const ROOT = "/root";
const NESTED = "/root/sub/config.json";
/** Where the file a confined call opened is, asked of the platform before it is read or written. */
const LOCATED = "readLink OPENED";

/** The confined write's check for NESTED: every directory below the root, the directory's realPath, the target. */
const check = ["lstat /root/sub", "realPath /root/sub", `lstat ${NESTED}`];
/** The opened temp compared with the entry at its own path, after another check and before anything is written. */
const TEMP_AT_PATH = "lstat /root/sub/TEMP";

describe("AtomicFile.write call order", () => {
	it.effect('unconfined, "follow", an existing target', () => {
		const { calls, layer } = recording({ [TARGET]: "old" });
		return Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new");
			assert.deepStrictEqual(calls, [
				`realPath ${TARGET}`,
				`stat ${TARGET}`,
				`access ${TARGET}`,
				`open ${TEMP}`,
				"writeAll",
				"sync",
				`chmod ${TEMP}`,
				`rename ${TEMP} ${TARGET}`,
			]);
		}).pipe(Effect.provide(layer));
	});

	it.effect('unconfined, "follow", an absent target: readLink, then stat, and no access or chmod', () => {
		const { calls, layer } = recording({ "/work": MemoryFileSystem.directory() });
		return Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new");
			assert.deepStrictEqual(calls, [
				`realPath ${TARGET}`,
				`readLink ${TARGET}`,
				`stat ${TARGET}`,
				`open ${TEMP}`,
				"writeAll",
				"sync",
				`rename ${TEMP} ${TARGET}`,
			]);
		}).pipe(Effect.provide(layer));
	});

	it.effect('unconfined, "follow", a dangling link is written through with writeFile alone', () => {
		const { calls, layer } = recording({ [TARGET]: MemoryFileSystem.symlink("missing") });
		return Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new");
			assert.deepStrictEqual(calls, [`realPath ${TARGET}`, `readLink ${TARGET}`, `writeFile ${TARGET}`]);
		}).pipe(Effect.provide(layer));
	});

	it.effect('unconfined, "replace", an existing target', () => {
		const { calls, layer } = recording({ [TARGET]: "old" });
		return Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new", { links: "replace" });
			assert.deepStrictEqual(calls, [
				`lstat ${TARGET}`,
				`access ${TARGET}`,
				`open ${TEMP}`,
				"writeAll",
				"sync",
				`chmod ${TEMP}`,
				`rename ${TEMP} ${TARGET}`,
			]);
		}).pipe(Effect.provide(layer));
	});

	it.effect("confined, an existing target: the check before the open, the chmod and the rename", () => {
		const { calls, layer } = recording({ [NESTED]: "old" });
		return Effect.gen(function* () {
			yield* AtomicFile.write(NESTED, "new", { confineTo: ROOT });
			assert.deepStrictEqual(calls, [
				`realPath ${ROOT}`,
				...check,
				`lstat ${NESTED}`,
				`access ${NESTED}`,
				...check,
				"open /root/sub/TEMP",
				LOCATED,
				...check,
				TEMP_AT_PATH,
				"writeAll",
				"sync",
				...check,
				"chmod /root/sub/TEMP",
				...check,
				`rename /root/sub/TEMP ${NESTED}`,
			]);
		}).pipe(Effect.provide(layer));
	});

	it.effect('confined, "replace": the check skips the lstat of the target', () => {
		const { calls, layer } = recording({ [NESTED]: "old" });
		const short = check.slice(0, 2);
		return Effect.gen(function* () {
			yield* AtomicFile.write(NESTED, "new", { confineTo: ROOT, links: "replace" });
			assert.deepStrictEqual(calls, [
				`realPath ${ROOT}`,
				...short,
				`lstat ${NESTED}`,
				`access ${NESTED}`,
				...short,
				"open /root/sub/TEMP",
				LOCATED,
				...short,
				TEMP_AT_PATH,
				"writeAll",
				"sync",
				...short,
				"chmod /root/sub/TEMP",
				...short,
				`rename /root/sub/TEMP ${NESTED}`,
			]);
		}).pipe(Effect.provide(layer));
	});

	it.effect("mode set: chmod before the first byte, and again after the sync", () => {
		const { calls, layer } = recording({ "/work": MemoryFileSystem.directory() });
		return Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new", { links: "replace", mode: 0o600 });
			assert.deepStrictEqual(calls, [
				`lstat ${TARGET}`,
				`open ${TEMP}`,
				`chmod ${TEMP}`,
				"writeAll",
				"sync",
				`chmod ${TEMP}`,
				`rename ${TEMP} ${TARGET}`,
			]);
		}).pipe(Effect.provide(layer));
	});

	it.effect("mode set, confined: the first chmod follows the checks of the opened temp", () => {
		const { calls, layer } = recording({ [NESTED]: "old" });
		return Effect.gen(function* () {
			yield* AtomicFile.write(NESTED, "new", { confineTo: ROOT, mode: 0o600 });
			assert.deepStrictEqual(calls.slice(calls.indexOf("open /root/sub/TEMP")), [
				"open /root/sub/TEMP",
				LOCATED,
				...check,
				TEMP_AT_PATH,
				"chmod /root/sub/TEMP",
				"writeAll",
				"sync",
				...check,
				"chmod /root/sub/TEMP",
				...check,
				`rename /root/sub/TEMP ${NESTED}`,
			]);
		}).pipe(Effect.provide(layer));
	});

	it.effect("mode set, a dangling link is written through an opened file, its bits set around the write", () => {
		const { calls, layer } = recording({ [TARGET]: MemoryFileSystem.symlink("missing") });
		return Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new", { mode: 0o600 });
			assert.deepStrictEqual(calls, [
				`realPath ${TARGET}`,
				`readLink ${TARGET}`,
				`open ${TARGET}`,
				`open ${TARGET}`,
				`chmod ${TARGET}`,
				"truncate",
				"writeAll",
				`chmod ${TARGET}`,
			]);
		}).pipe(Effect.provide(layer));
	});

	it.effect("a failure after the open ends with remove of the temp", () => {
		const { calls, layer } = recording(
			{ [TARGET]: "old" },
			{
				rename: (from) =>
					Effect.fail(
						PlatformError.systemError({
							_tag: "Unknown",
							module: "FileSystem",
							method: "rename",
							pathOrDescriptor: from,
						}),
					),
			},
		);
		return Effect.gen(function* () {
			yield* Effect.flip(AtomicFile.write(TARGET, "new"));
			assert.deepStrictEqual(calls.slice(-2), [`rename ${TEMP} ${TARGET}`, `remove ${TEMP}`]);
		}).pipe(Effect.provide(layer));
	});
});

describe("AtomicFile.checkConfined call order", () => {
	it.effect("a confined target: realPath of the root, then the check", () => {
		const { calls, layer } = recording({ [NESTED]: "old" });
		return Effect.gen(function* () {
			yield* AtomicFile.checkConfined(NESTED, { confineTo: ROOT });
			assert.deepStrictEqual(calls, [`realPath ${ROOT}`, ...check]);
		}).pipe(Effect.provide(layer));
	});

	it.effect(
		"a linked directory: the check stops at it, then realPath of it for target and of the target for resolved",
		() => {
			const { calls, layer } = recording({
				"/root/inner/real.json": "inner",
				"/root/alias": MemoryFileSystem.symlink("/root/inner"),
			});
			return Effect.gen(function* () {
				yield* AtomicFile.checkConfined("/root/alias/real.json", { confineTo: ROOT });
				assert.deepStrictEqual(calls, [
					`realPath ${ROOT}`,
					"lstat /root/alias",
					"realPath /root/alias",
					"realPath /root/alias/real.json",
				]);
			}).pipe(Effect.provide(layer));
		},
	);

	it.effect("a linked target: the check, then one realPath of the target for both target and resolved", () => {
		const { calls, layer } = recording({ "/outside/x": "x", [NESTED]: MemoryFileSystem.symlink("/outside/x") });
		return Effect.gen(function* () {
			yield* AtomicFile.checkConfined(NESTED, { confineTo: ROOT });
			assert.deepStrictEqual(calls, [`realPath ${ROOT}`, ...check, `realPath ${NESTED}`]);
		}).pipe(Effect.provide(layer));
	});

	it.effect("an outside target: the root's realPath, then one realPath of the target for resolved", () => {
		const { calls, layer } = recording({ "/outside/x": "x", [ROOT]: MemoryFileSystem.directory() });
		return Effect.gen(function* () {
			yield* AtomicFile.checkConfined("/outside/x", { confineTo: ROOT });
			assert.deepStrictEqual(calls, [`realPath ${ROOT}`, "realPath /outside/x"]);
		}).pipe(Effect.provide(layer));
	});
});

describe("AtomicFile.checkReadable call order", () => {
	it.effect("unset links: exactly checkConfined's calls", () => {
		const { calls, layer } = recording({ [NESTED]: "old" });
		return Effect.gen(function* () {
			yield* AtomicFile.checkReadable(NESTED, { confineTo: ROOT });
			assert.deepStrictEqual(calls, [`realPath ${ROOT}`, ...check]);
		}).pipe(Effect.provide(layer));
	});

	for (const [label, target] of [
		["confined", "/root/alias.md"],
		["refused", "/root/out.md"],
	] as const) {
		it.effect(`links: "resolve", ${label}: realPath of the root and the target, nothing after`, () => {
			const { calls, layer } = recording({
				"/root/a/one.md": "one",
				"/outside/x.md": "x",
				"/root/alias.md": MemoryFileSystem.symlink("a/one.md"),
				"/root/out.md": MemoryFileSystem.symlink("/outside/x.md"),
			});
			return Effect.gen(function* () {
				yield* AtomicFile.checkReadable(target, { confineTo: ROOT, links: "resolve" });
				assert.deepStrictEqual(calls, [`realPath ${ROOT}`, `realPath ${target}`]);
			}).pipe(Effect.provide(layer));
		});
	}
});

describe("placing an absent target: call order", () => {
	it.effect("checkConfined, a refusal whose target does not resolve: the walk after the resolved realPath", () => {
		const { calls, layer } = recording({
			"/root/inner": MemoryFileSystem.directory(),
			"/root/alias": MemoryFileSystem.symlink("/root/inner"),
		});
		return Effect.gen(function* () {
			yield* AtomicFile.checkConfined("/root/alias/a/new.json", { confineTo: ROOT });
			assert.deepStrictEqual(calls, [
				`realPath ${ROOT}`,
				"lstat /root/alias",
				"realPath /root/alias",
				"realPath /root/alias/a/new.json",
				"realPath /root/alias/a",
				"realPath /root/alias",
				"lstat /root/inner/a",
			]);
		}).pipe(Effect.provide(layer));
	});

	it.effect('checkConfined, links: "replace", Confined: one lstat of the target after the check', () => {
		const { calls, layer } = recording({ "/root/sub": MemoryFileSystem.directory() });
		return Effect.gen(function* () {
			yield* AtomicFile.checkConfined(NESTED, { confineTo: ROOT, links: "replace" });
			assert.deepStrictEqual(calls, [`realPath ${ROOT}`, "lstat /root/sub", "realPath /root/sub", `lstat ${NESTED}`]);
		}).pipe(Effect.provide(layer));
	});

	it.effect('checkReadable, links: "resolve", a dangling link: the walk, readLink, realPath of where it leads', () => {
		const { calls, layer } = recording({
			"/root/inner": MemoryFileSystem.directory(),
			"/root/link.md": MemoryFileSystem.symlink("/root/inner/later.md"),
		});
		return Effect.gen(function* () {
			yield* AtomicFile.checkReadable("/root/link.md", { confineTo: ROOT, links: "resolve" });
			assert.deepStrictEqual(calls, [
				`realPath ${ROOT}`,
				"realPath /root/link.md",
				`realPath ${ROOT}`,
				"lstat /root/link.md",
				"readLink /root/link.md",
				"realPath /root/inner/later.md",
				"realPath /root/inner",
				"lstat /root/inner/later.md",
			]);
		}).pipe(Effect.provide(layer));
	});

	it.effect('readText, links: "resolve", an absent target: the same walk, and nothing is read', () => {
		const { calls, layer } = recording({ [ROOT]: MemoryFileSystem.directory() });
		return Effect.gen(function* () {
			yield* Effect.flip(AtomicFile.readText("/root/a/new.md", { confineTo: ROOT, links: "resolve" }));
			assert.deepStrictEqual(calls, [
				`realPath ${ROOT}`,
				"realPath /root/a/new.md",
				"realPath /root/a",
				`realPath ${ROOT}`,
				"lstat /root/a",
			]);
		}).pipe(Effect.provide(layer));
	});
});

describe("AtomicFile.makeParents call order", () => {
	it.effect(
		"an existing level is lstat'ed; a missing one is made, lstat'ed and realPath'ed; last the directory",
		() => {
			const { calls, layer } = recording({ "/root/a": MemoryFileSystem.directory() });
			return Effect.gen(function* () {
				yield* AtomicFile.makeParents("/root/a/b/file.json", { confineTo: ROOT });
				assert.deepStrictEqual(calls, [
					`realPath ${ROOT}`,
					"lstat /root/a",
					"lstat /root/a/b",
					"makeDirectory /root/a/b",
					"lstat /root/a/b",
					"realPath /root/a/b",
					"realPath /root/a/b",
				]);
			}).pipe(Effect.provide(layer));
		},
	);
});

describe("AtomicFile.readText call order", () => {
	it.effect("unconfined: readFile alone, never open", () => {
		const { calls, layer } = recording({ [TARGET]: "text" });
		return Effect.gen(function* () {
			yield* AtomicFile.readText(TARGET);
			assert.deepStrictEqual(calls, [`readFile ${TARGET}`]);
		}).pipe(Effect.provide(layer));
	});

	it.effect("confined: the check, open of the real target, where it is, the check again", () => {
		const { calls, layer } = recording({ [NESTED]: "text" });
		return Effect.gen(function* () {
			yield* AtomicFile.readText(NESTED, { confineTo: ROOT });
			assert.deepStrictEqual(calls, [`realPath ${ROOT}`, ...check, `open ${NESTED}`, LOCATED, ...check]);
		}).pipe(Effect.provide(layer));
	});

	it.effect(
		'links: "resolve": realPath of the root and the target, open of the real path, where it is, realPath again',
		() => {
			const { calls, layer } = recording({
				"/root/a/one.md": "one",
				"/root/alias.md": MemoryFileSystem.symlink("a/one.md"),
			});
			return Effect.gen(function* () {
				yield* AtomicFile.readText("/root/alias.md", { confineTo: ROOT, links: "resolve" });
				assert.deepStrictEqual(calls, [
					`realPath ${ROOT}`,
					"realPath /root/alias.md",
					"open /root/a/one.md",
					LOCATED,
					"realPath /root/alias.md",
					"lstat /root/a/one.md",
				]);
			}).pipe(Effect.provide(layer));
		},
	);
});

describe("AtomicFile.update call order", () => {
	it.effect("unconfined: the lock, readText, the write with readFile before the rename, removal of the lock", () => {
		const { calls, layer } = recording({ [TARGET]: "old" });
		return Effect.gen(function* () {
			yield* AtomicFile.update(TARGET, () => Effect.succeed("new"));
			assert.deepStrictEqual(calls, [
				`writeFile ${TARGET}.lock`,
				`readFile ${TARGET}`,
				`realPath ${TARGET}`,
				`stat ${TARGET}`,
				`access ${TARGET}`,
				`open ${TEMP}`,
				"writeAll",
				"sync",
				`chmod ${TEMP}`,
				`readFile ${TARGET}`,
				`rename ${TEMP} ${TARGET}`,
				`remove ${TARGET}.lock`,
			]);
		}).pipe(Effect.provide(layer));
	});

	it.effect(
		"confined: the lock checked before its create and its removal, the write's last check after the readFile",
		() => {
			const { calls, layer } = recording({ [NESTED]: "old" });
			return Effect.gen(function* () {
				yield* AtomicFile.update(NESTED, () => Effect.succeed("new"), { confineTo: ROOT });
				const lockCheck = ["lstat /root/sub", "realPath /root/sub", `lstat ${NESTED}.lock`];
				assert.deepStrictEqual(calls, [
					`realPath ${ROOT}`,
					...lockCheck,
					`writeFile ${NESTED}.lock`,
					`realPath ${ROOT}`,
					...check,
					`open ${NESTED}`,
					LOCATED,
					...check,
					`realPath ${ROOT}`,
					...check,
					`lstat ${NESTED}`,
					`access ${NESTED}`,
					...check,
					"open /root/sub/TEMP",
					LOCATED,
					...check,
					TEMP_AT_PATH,
					"writeAll",
					"sync",
					...check,
					"chmod /root/sub/TEMP",
					`readFile ${NESTED}`,
					...check,
					`rename /root/sub/TEMP ${NESTED}`,
					...lockCheck,
					`remove ${NESTED}.lock`,
				]);
			}).pipe(Effect.provide(layer));
		},
	);

	it.effect("a taken lock path: the lstat after the failed create, and nothing more for a non-lock entry", () => {
		const { calls, layer } = recording({ [TARGET]: "old", [`${TARGET}.lock`]: MemoryFileSystem.directory() });
		return Effect.gen(function* () {
			const error = yield* AtomicFile.update(TARGET, () => Effect.succeed("new")).pipe(Effect.flip);
			assert.strictEqual(error._tag, "AtomicFileLockConflictError");
			assert.deepStrictEqual(calls, [`writeFile ${TARGET}.lock`, `lstat ${TARGET}.lock`]);
		}).pipe(Effect.provide(layer));
	});
});

describe("AtomicFile.create call order", () => {
	it.effect("unconfined: the temp, then the link that publishes it, then removal of the temp", () => {
		const { calls, layer } = recording({ "/work": MemoryFileSystem.directory() });
		return Effect.gen(function* () {
			yield* AtomicFile.create(TARGET, "new");
			assert.deepStrictEqual(calls, [`open ${TEMP}`, "writeAll", "sync", `link ${TEMP} ${TARGET}`, `remove ${TEMP}`]);
		}).pipe(Effect.provide(layer));
	});

	it.effect("unconfined, with a mode: chmod before the link", () => {
		const { calls, layer } = recording({ "/work": MemoryFileSystem.directory() });
		return Effect.gen(function* () {
			yield* AtomicFile.create(TARGET, "new", { mode: 0o600 });
			assert.deepStrictEqual(calls, [
				`open ${TEMP}`,
				"writeAll",
				"sync",
				`chmod ${TEMP}`,
				`link ${TEMP} ${TARGET}`,
				`remove ${TEMP}`,
			]);
		}).pipe(Effect.provide(layer));
	});

	it.effect("confined: the check before the open, before the chmod and before the link", () => {
		const { calls, layer } = recording({ "/root/sub": MemoryFileSystem.directory() });
		return Effect.gen(function* () {
			yield* AtomicFile.create(NESTED, "new", { confineTo: ROOT, mode: 0o600 });
			assert.deepStrictEqual(calls, [
				`realPath ${ROOT}`,
				...check,
				"open /root/sub/TEMP",
				LOCATED,
				...check,
				TEMP_AT_PATH,
				"writeAll",
				"sync",
				...check,
				"chmod /root/sub/TEMP",
				...check,
				`link /root/sub/TEMP ${NESTED}`,
				"remove /root/sub/TEMP",
			]);
		}).pipe(Effect.provide(layer));
	});

	it.effect("an existing target: the same calls, the link refused, the temp removed", () => {
		const { calls, layer } = recording({ [TARGET]: "old" });
		return Effect.gen(function* () {
			const error = yield* AtomicFile.create(TARGET, "new").pipe(Effect.flip);
			assert.strictEqual(error._tag, "AtomicFileExistsError");
			assert.deepStrictEqual(calls, [`open ${TEMP}`, "writeAll", "sync", `link ${TEMP} ${TARGET}`, `remove ${TEMP}`]);
		}).pipe(Effect.provide(layer));
	});
});

describe("AtomicFile.readBytes call order", () => {
	it.effect("unconfined: stat, then open, never readFile", () => {
		const { calls, layer } = recording({ [TARGET]: "old" });
		return Effect.gen(function* () {
			yield* AtomicFile.readBytes(TARGET, { maxBytes: 10 });
			assert.deepStrictEqual(calls, [`stat ${TARGET}`, `open ${TARGET}`]);
		}).pipe(Effect.provide(layer));
	});

	it.effect("confined: the check, lstat and open of the real target, the check again", () => {
		const { calls, layer } = recording({ [NESTED]: "old" });
		return Effect.gen(function* () {
			yield* AtomicFile.readBytes(NESTED, { maxBytes: 10, confineTo: ROOT });
			assert.deepStrictEqual(calls, [
				`realPath ${ROOT}`,
				...check,
				`lstat ${NESTED}`,
				`open ${NESTED}`,
				LOCATED,
				...check,
			]);
		}).pipe(Effect.provide(layer));
	});

	it.effect(
		'links: "resolve": realPath of the root and the target, stat and open of the real path, realPath again',
		() => {
			const { calls, layer } = recording({
				[NESTED]: "old",
				"/root/alias": MemoryFileSystem.symlink("sub/config.json"),
			});
			return Effect.gen(function* () {
				yield* AtomicFile.readBytes("/root/alias", { maxBytes: 10, confineTo: ROOT, links: "resolve" });
				assert.deepStrictEqual(calls, [
					`realPath ${ROOT}`,
					"realPath /root/alias",
					`stat ${NESTED}`,
					`open ${NESTED}`,
					LOCATED,
					"realPath /root/alias",
					`lstat ${NESTED}`,
				]);
			}).pipe(Effect.provide(layer));
		},
	);

	it.effect("a FIFO: the stat alone, and nothing is opened", () => {
		const { calls, layer } = recording({ [TARGET]: MemoryFileSystem.special("FIFO") });
		return Effect.gen(function* () {
			const error = yield* AtomicFile.readBytes(TARGET, { maxBytes: 10 }).pipe(Effect.flip);
			assert.strictEqual(error._tag, "AtomicFileNotRegularError");
			assert.deepStrictEqual(calls, [`stat ${TARGET}`]);
		}).pipe(Effect.provide(layer));
	});
});

describe("AtomicFile.withLock call order", () => {
	const LOCK = "/work/settle.lock";

	it.effect("a free lock: the look, create's calls, the effect, then lstat, open and remove of the lock", () => {
		const { calls, layer } = recording({ "/work": MemoryFileSystem.directory() });
		return Effect.gen(function* () {
			yield* AtomicFile.withLock(
				LOCK,
				Effect.sync(() => void calls.push("effect")),
			);
			assert.deepStrictEqual(calls, [
				`lstat ${LOCK}`,
				`open ${TEMP}`,
				"writeAll",
				"sync",
				`link ${TEMP} ${LOCK}`,
				`remove ${TEMP}`,
				"effect",
				`lstat ${LOCK}`,
				`open ${LOCK}`,
				`remove ${LOCK}`,
			]);
		}).pipe(Effect.provide(layer));
	});

	it.effect("under confineTo: the check before the look, and again before the remove", () => {
		const { calls, layer } = recording({ "/work": MemoryFileSystem.directory() });
		const check = ["realPath /work", `lstat ${LOCK}`];
		return Effect.gen(function* () {
			yield* AtomicFile.withLock(
				LOCK,
				Effect.sync(() => void calls.push("effect")),
				{ confineTo: "/work" },
			);
			assert.deepStrictEqual(calls.slice(0, 4), ["realPath /work", ...check, `lstat ${LOCK}`]);
			assert.deepStrictEqual(calls.slice(calls.indexOf("effect")), [
				"effect",
				`lstat ${LOCK}`,
				`open ${LOCK}`,
				...check,
				`remove ${LOCK}`,
			]);
		}).pipe(Effect.provide(layer));
	});

	it.effect("a held lock: lstat and open of the lock to judge it, and no temp", () => {
		const { calls, layer } = recording({ [LOCK]: JSON.stringify({ pid: 0, at: 0, token: "theirs" }) });
		return Effect.gen(function* () {
			const error = yield* AtomicFile.withLock(LOCK, Effect.void).pipe(Effect.flip);
			assert.strictEqual(error._tag, "AtomicFileLockBusyError");
			assert.deepStrictEqual(calls, [`lstat ${LOCK}`, `open ${LOCK}`]);
		}).pipe(Effect.provide(layer));
	});
});
