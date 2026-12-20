// Where the link behind a confinement refusal leads: `linkLeads` on the step errors, `AtomicFile.linkLeads` of a
// cause, and the `Refused` answer of the checks. Decided from the target's whole real path, against the root's.

import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemFaults, MemoryFileSystemSeed } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, Option } from "effect";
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
