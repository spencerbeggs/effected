// Where the link behind a confinement refusal leads: `linkLeads` on the step errors, `AtomicFile.linkLeads` of a
// cause, and the `Refused` answer of the checks. Decided from the target's whole real path, against the root's.

import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemFaults, MemoryFileSystemSeed } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, Option, PlatformError } from "effect";
import type { AtomicFileBytesError, AtomicFileLinkLeads, AtomicFileNotRegularError } from "../src/index.js";
import { AtomicFile } from "../src/index.js";
import { onLinux } from "./openedFiles.js";

const ROOT = "/root";
const INSIDE = "/root/a/one.md";
const SECRET = "/outside/secret.md";
const tree: MemoryFileSystemSeed = {
	[INSIDE]: "inside",
	"/root/a/two.md": "two",
	[SECRET]: "secret",
	"/outside/one.md": "outside one",
};

const seeded = (seed: MemoryFileSystemSeed, faults?: MemoryFileSystemFaults) =>
	MemoryFileSystem.layerWithPath(seed, faults === undefined ? {} : { faults });

type Leads = Option.Option<AtomicFileLinkLeads>;

/** The step error of a bounded read, which must not be the not-a-regular-file answer here. */
const stepError = (error: AtomicFileBytesError | AtomicFileNotRegularError): AtomicFileBytesError => {
	if (error._tag !== "AtomicFileBytesError") throw new Error(`expected AtomicFileBytesError, got ${error._tag}`);
	return error;
};

/** Every confined entry point's refusal of `target`, as the link it reports. */
const refusals = (target: string) =>
	Effect.gen(function* () {
		const read = yield* Effect.flip(AtomicFile.readText(target, { confineTo: ROOT }));
		const bytes = stepError(yield* Effect.flip(AtomicFile.readBytes(target, { confineTo: ROOT, maxBytes: 100 })));
		const prefix = stepError(yield* Effect.flip(AtomicFile.readPrefix(target, { confineTo: ROOT, maxBytes: 100 })));
		const write = yield* Effect.flip(AtomicFile.write(target, "x", { confineTo: ROOT }));
		for (const error of [read, bytes, prefix, write]) assert.isTrue(error.isConfinementRefusal, error.message);
		return { read, bytes, prefix, write };
	});

/** Asserts every entry point and both checks report `expected` for `target`, and the static reads the same cause. */
const reports = (target: string, seed: MemoryFileSystemSeed, expected: Leads) =>
	Effect.gen(function* () {
		const { read, bytes, prefix, write } = yield* refusals(target);
		for (const error of [read, bytes, prefix, write]) {
			assert.deepStrictEqual(error.linkLeads, expected, error._tag);
			assert.deepStrictEqual(AtomicFile.linkLeads(error.cause), expected);
		}
		const confined = yield* AtomicFile.checkConfined(target, { confineTo: ROOT });
		const readable = yield* AtomicFile.checkReadable(target, { confineTo: ROOT });
		for (const check of [confined, readable]) {
			assert.strictEqual(check._tag, "Refused");
			if (check._tag !== "Refused") continue;
			assert.deepStrictEqual(Option.fromUndefinedOr(check.linkLeads), expected);
		}
	}).pipe(Effect.provide(seeded(seed)));

describe("linkLeads", () => {
	describe("without links", () => {
		it.effect("a link at the target that stays inside the root leads inside", () =>
			reports(
				"/root/a/alias.md",
				{ ...tree, "/root/a/alias.md": MemoryFileSystem.symlink("one.md") },
				Option.some("inside"),
			),
		);

		it.effect("a link at the target that leaves the root leads outside", () =>
			reports(
				"/root/a/leak.md",
				{ ...tree, "/root/a/leak.md": MemoryFileSystem.symlink(SECRET) },
				Option.some("outside"),
			),
		);

		it.effect("a link at the target to the root itself leads outside: the root is not inside", () =>
			reports("/root/a/up.md", { ...tree, "/root/a/up.md": MemoryFileSystem.symlink(ROOT) }, Option.some("outside")),
		);

		it.effect("a linked directory that stays inside the root leads inside", () =>
			reports("/root/b/one.md", { ...tree, "/root/b": MemoryFileSystem.symlink("/root/a") }, Option.some("inside")),
		);

		it.effect("a linked directory that leaves the root leads outside", () =>
			reports(
				"/root/out/secret.md",
				{ ...tree, "/root/out": MemoryFileSystem.symlink("/outside") },
				Option.some("outside"),
			),
		);

		it.effect("a linked directory inside the root that holds a link out leads outside: the whole path decides", () =>
			reports(
				"/root/b/leak.md",
				{
					...tree,
					"/root/b": MemoryFileSystem.symlink("/root/a"),
					"/root/a/leak.md": MemoryFileSystem.symlink(SECRET),
				},
				Option.some("outside"),
			),
		);

		it.effect("a missing file under a linked directory inside the root leads inside", () =>
			reports("/root/b/missing.md", { ...tree, "/root/b": MemoryFileSystem.symlink("/root/a") }, Option.some("inside")),
		);

		it.effect("a dangling link at the target leads outside, even one whose text stays inside", () =>
			reports(
				"/root/a/gone.md",
				{ ...tree, "/root/a/gone.md": MemoryFileSystem.symlink("nothing.md") },
				Option.some("outside"),
			),
		);

		it.effect("a target outside the root is no link: None", () => reports(SECRET, tree, Option.none()));
	});

	describe("a directory resolving elsewhere", () => {
		// The directory above the target is swapped for a link between the lstat walk and its realPath.
		const swapAt = (to: string) =>
			MemoryFileSystem.interleave(
				(fs) => fs.rename("/root/a", "/root/moved").pipe(Effect.andThen(fs.symlink(to, "/root/a"))),
				{ path: "/root/a", times: 1 },
			);

		for (const [to, expected] of [
			["/root/moved", Option.some("inside")],
			["/outside", Option.some("outside")],
		] as const) {
			it.effect(`to ${to} reports ${Option.getOrUndefined(expected)}`, () => {
				const swap = swapAt(to);
				return Effect.gen(function* () {
					const error = yield* Effect.flip(AtomicFile.readBytes(INSIDE, { confineTo: ROOT, maxBytes: 10 }));
					assert.strictEqual(swap.ran, 1);
					assert.strictEqual(error._tag, "AtomicFileBytesError");
					if (error._tag !== "AtomicFileBytesError") return;
					assert.deepStrictEqual(error.refusalReason, Option.some("resolved-elsewhere"));
					assert.deepStrictEqual(error.linkLeads, expected);
				}).pipe(Effect.provide(seeded(tree, { realPath: swap })));
			});
		}
	});

	describe('links: "resolve"', () => {
		const resolveBoth = (target: string, seed: MemoryFileSystemSeed, expected: Leads) =>
			Effect.gen(function* () {
				const options = { confineTo: ROOT, links: "resolve" } as const;
				const read = yield* Effect.flip(AtomicFile.readText(target, options));
				const bytes = stepError(yield* Effect.flip(AtomicFile.readBytes(target, { ...options, maxBytes: 100 })));
				for (const error of [read, bytes]) {
					assert.deepStrictEqual(error.refusalReason, Option.some("resolves-outside"));
					assert.deepStrictEqual(error.linkLeads, expected);
				}
				const check = yield* AtomicFile.checkReadable(target, options);
				assert.strictEqual(check._tag, "Refused");
				if (check._tag === "Refused") assert.deepStrictEqual(Option.fromUndefinedOr(check.linkLeads), expected);
			}).pipe(Effect.provide(seeded(seed)));

		it.effect("a link inside the root that resolves out of it leads outside", () =>
			resolveBoth(
				"/root/a/leak.md",
				{ ...tree, "/root/a/leak.md": MemoryFileSystem.symlink(SECRET) },
				Option.some("outside"),
			),
		);

		it.effect("a dangling link inside the root that would land outside leads outside", () =>
			resolveBoth(
				"/root/a/gone.md",
				{ ...tree, "/root/a/gone.md": MemoryFileSystem.symlink("/outside/missing.md") },
				Option.some("outside"),
			),
		);

		it.effect("a path outside the root is no link: None", () => resolveBoth(SECRET, tree, Option.none()));
	});

	describe('"changed": what stands at the path now', () => {
		const ALIAS = "/root/a/alias.md";
		const linked: MemoryFileSystemSeed = { ...tree, [ALIAS]: MemoryFileSystem.symlink("one.md") };
		// Once the read has opened the real file, the alias is replaced: the re-resolve then sees what stands there now.
		const replaceWith = (
			put: (fs: Parameters<Parameters<typeof MemoryFileSystem.interleave>[0]>[0]) => Effect.Effect<void, unknown>,
		) =>
			MemoryFileSystem.interleave((fs) => fs.remove(ALIAS).pipe(Effect.andThen(put(fs))), {
				path: INSIDE,
				at: "after",
			});

		const cases = [
			["a link out of the root", (fs) => fs.symlink(SECRET, ALIAS), Option.some("outside")],
			["a link to another file inside", (fs) => fs.symlink("two.md", ALIAS), Option.some("inside")],
			["a regular file, no link", (fs) => fs.writeFileString(ALIAS, "plain"), Option.none()],
		] as const satisfies ReadonlyArray<readonly [string, Parameters<typeof replaceWith>[0], Leads]>;

		for (const [name, put, expected] of cases) {
			it.effect(`readBytes: ${name}`, () => {
				const swap = replaceWith(put);
				return Effect.gen(function* () {
					const error = yield* Effect.flip(
						AtomicFile.readBytes(ALIAS, { confineTo: ROOT, links: "resolve", maxBytes: 100 }),
					);
					assert.strictEqual(swap.ran, 1);
					assert.strictEqual(error._tag, "AtomicFileBytesError");
					if (error._tag !== "AtomicFileBytesError") return;
					assert.deepStrictEqual(error.refusalReason, Option.some("changed"));
					assert.deepStrictEqual(error.linkLeads, expected);
				}).pipe(Effect.provide(seeded(linked, { open: swap })));
			});

			it.effect(`readText: ${name}`, () => {
				const swap = replaceWith(put);
				return Effect.gen(function* () {
					const error = yield* Effect.flip(AtomicFile.readText(ALIAS, { confineTo: ROOT, links: "resolve" }));
					assert.strictEqual(swap.ran, 1);
					assert.deepStrictEqual(error.refusalReason, Option.some("changed"));
					assert.deepStrictEqual(error.linkLeads, expected);
				}).pipe(Effect.provide(seeded(linked, { open: swap })));
			});
		}
	});

	it.effect('"opened-outside" leads outside', () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.readText(INSIDE, { confineTo: ROOT }));
			assert.deepStrictEqual(error.refusalReason, Option.some("opened-outside"));
			assert.deepStrictEqual(error.linkLeads, Option.some("outside"));
		}).pipe(
			Effect.provide(
				onLinux(
					tree,
					() => ({}),
					() => SECRET,
				),
			),
		),
	);

	it.effect("a failure that is no refusal answers None", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.readText("/root/a/missing.md", { confineTo: ROOT }));
			assert.isFalse(error.isConfinementRefusal);
			assert.deepStrictEqual(error.linkLeads, Option.none());
			assert.deepStrictEqual(AtomicFile.linkLeads(error.cause), Option.none());
		}).pipe(Effect.provide(seeded(tree))),
	);

	it.effect("makeParents reports where a linked directory leads", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.makeParents("/root/out/new/file.md", { confineTo: ROOT }));
			assert.deepStrictEqual(AtomicFile.refusalReason(error), Option.some("linked-directory"));
			assert.deepStrictEqual(AtomicFile.linkLeads(error), Option.some("outside"));
		}).pipe(Effect.provide(seeded({ ...tree, "/root/out": MemoryFileSystem.symlink("/outside") }))),
	);

	describe("a dangling link whose text leads back to itself", () => {
		// `alias -> missing/../alias` with `missing` absent: Node's realpath answers ENOENT, not ELOOP, and the link's
		// text taken against its directory is the link again. memfs folds the `..` lexically and answers ELOOP, so the
		// fault plays Node: every realPath at or below a looping link answers NotFound. Past CAP calls it dies, so a walk
		// that revisits the same place fails the test instead of hanging it.
		const CAP = 200;
		const looping = (links: ReadonlyArray<string>) => {
			const state = { calls: 0 };
			const faults: MemoryFileSystemFaults = {
				realPath: (path) => {
					if (++state.calls > CAP) return Effect.die(new Error(`realPath called more than ${CAP} times`));
					return links.some((link) => path === link || path.startsWith(`${link}/`))
						? Effect.fail(
								PlatformError.systemError({
									_tag: "NotFound",
									module: "FileSystem",
									method: "realPath",
									pathOrDescriptor: path,
								}),
							)
						: undefined;
				},
			};
			return { state, faults };
		};

		it.effect("a linked target: the read and the write refuse, leading outside", () => {
			const { state, faults } = looping(["/root/alias"]);
			return Effect.gen(function* () {
				const { read, bytes, prefix, write } = yield* refusals("/root/alias");
				for (const error of [read, bytes, prefix, write]) {
					assert.deepStrictEqual(error.refusalReason, Option.some("linked-target"), error._tag);
					assert.deepStrictEqual(error.linkLeads, Option.some("outside"), error._tag);
				}
				const confined = yield* AtomicFile.checkConfined("/root/alias", { confineTo: ROOT });
				assert.strictEqual(confined._tag, "Refused");
				if (confined._tag === "Refused") assert.strictEqual(confined.linkLeads, "outside");
				assert.isAbove(state.calls, 0);
			}).pipe(Effect.provide(seeded({ ...tree, "/root/alias": MemoryFileSystem.symlink("missing/../alias") }, faults)));
		});

		it.effect("a linked parent: every confined entry point refuses, leading outside", () => {
			const { state, faults } = looping(["/root/dir"]);
			const target = "/root/dir/file.md";
			return Effect.gen(function* () {
				const { read, bytes, prefix, write } = yield* refusals(target);
				const create = yield* Effect.flip(AtomicFile.create(target, "x", { confineTo: ROOT }));
				assert.strictEqual(create._tag, "AtomicFileCreateError");
				if (create._tag !== "AtomicFileCreateError") return;
				const lock = yield* Effect.flip(AtomicFile.withLock(target, Effect.void, { confineTo: ROOT }));
				assert.strictEqual(lock._tag, "AtomicFileLockError");
				if (lock._tag !== "AtomicFileLockError") return;
				const parents = yield* Effect.flip(AtomicFile.makeParents(`${target}/deeper.md`, { confineTo: ROOT }));
				for (const error of [read, bytes, prefix, write, create, lock]) {
					assert.deepStrictEqual(error.refusalReason, Option.some("linked-directory"), error._tag);
					assert.deepStrictEqual(error.linkLeads, Option.some("outside"), error._tag);
				}
				assert.deepStrictEqual(AtomicFile.refusalReason(parents), Option.some("linked-directory"));
				assert.deepStrictEqual(AtomicFile.linkLeads(parents), Option.some("outside"));
				const readable = yield* AtomicFile.checkReadable(target, { confineTo: ROOT });
				assert.strictEqual(readable._tag, "Refused");
				if (readable._tag === "Refused") assert.strictEqual(readable.linkLeads, "outside");
				assert.isAbove(state.calls, 0);
			}).pipe(Effect.provide(seeded({ ...tree, "/root/dir": MemoryFileSystem.symlink("missing/../dir") }, faults)));
		});

		it.effect("a link back to itself with a growing tail refuses too: the walk never meets the same path twice", () => {
			const { state, faults } = looping(["/root/grow"]);
			return Effect.gen(function* () {
				const { write } = yield* refusals("/root/grow");
				assert.deepStrictEqual(write.linkLeads, Option.some("outside"));
				assert.isAbove(state.calls, 0);
			}).pipe(Effect.provide(seeded({ ...tree, "/root/grow": MemoryFileSystem.symlink("missing/../grow/x") }, faults)));
		});

		it.effect('links: "resolve" fails with the NotFound that sent the walk back, never a refusal', () => {
			const { state, faults } = looping(["/root/alias"]);
			const options = { confineTo: ROOT, links: "resolve" } as const;
			return Effect.gen(function* () {
				const read = yield* Effect.flip(AtomicFile.readText("/root/alias", options));
				const bytes = stepError(yield* Effect.flip(AtomicFile.readBytes("/root/alias", { ...options, maxBytes: 10 })));
				const check = yield* Effect.flip(AtomicFile.checkReadable("/root/alias", options));
				for (const error of [read, bytes]) {
					assert.isFalse(error.isConfinementRefusal, error._tag);
					assert.strictEqual(error.operation, "confine");
					assert.strictEqual(error.cause.reason._tag, "NotFound");
				}
				assert.strictEqual(check.reason._tag, "NotFound");
				assert.isAbove(state.calls, 0);
			}).pipe(Effect.provide(seeded({ ...tree, "/root/alias": MemoryFileSystem.symlink("missing/../alias") }, faults)));
		});
	});

	it.effect("update's refusal of a linked lock directory keeps linkLeads on its cause", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				AtomicFile.update("/root/out/secret.md", (text) => Effect.succeed(text), { confineTo: ROOT }),
			);
			assert.strictEqual(error._tag, "AtomicFileStepError");
			if (error._tag !== "AtomicFileStepError") return;
			assert.deepStrictEqual(error.linkLeads, Option.some("outside"));
		}).pipe(Effect.provide(seeded({ ...tree, "/root/out": MemoryFileSystem.symlink("/outside") }))),
	);
});
