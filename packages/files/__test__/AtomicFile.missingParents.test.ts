// `checkConfined` with `missingParents`: a target whose directory does not exist yet, judged by the directories that do.

import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemSeed } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect } from "effect";
import { AtomicFile } from "../src/index.js";

const seed: MemoryFileSystemSeed = {
	"/root/sub/a.md": "a",
	"/root/alias": MemoryFileSystem.symlink("sub"),
	"/root/out": MemoryFileSystem.symlink("/outside"),
	"/root/gone": MemoryFileSystem.symlink("/outside/later"),
	"/root/sub/link.md": MemoryFileSystem.symlink("a.md"),
	"/outside": MemoryFileSystem.directory(),
};
const layer = MemoryFileSystem.layerWithPath(seed);
const options = { confineTo: "/root", missingParents: true } as const;

describe("checkConfined, missingParents", () => {
	for (const target of ["/root/x/new.md", "/root/sub/x/y/new.md"]) {
		it.effect(`${target}: Confined where it would be created, and makeParents then write agree`, () =>
			Effect.gen(function* () {
				const unset = yield* Effect.flip(AtomicFile.checkConfined(target, { confineTo: "/root" }));
				assert.strictEqual(unset.reason._tag, "NotFound");
				for (const links of [{}, { links: "replace" }] as const) {
					assert.deepStrictEqual(yield* AtomicFile.checkConfined(target, { ...options, ...links }), {
						_tag: "Confined",
						path: target,
						root: "/root",
						wouldResolve: target,
					});
				}
				yield* AtomicFile.makeParents(target, options);
				yield* AtomicFile.write(target, "new", options);
				assert.strictEqual((yield* MemoryFileSystem.Volume).text(target), "new");
			}).pipe(Effect.provide(layer)),
		);
	}

	for (const [what, target, reason, entry, leads] of [
		["a link that stays inside", "/root/alias/x/new.md", "linked-directory", "/root/alias", "inside"],
		["a link out of the root", "/root/out/x/new.md", "linked-directory", "/root/out", "outside"],
		["a dangling link", "/root/gone/x/new.md", "linked-directory", "/root/gone", "outside"],
		["no way in", "/outside/x/new.md", "outside", "/outside/x/new.md", undefined],
		["a link at an existing target", "/root/sub/link.md", "linked-target", "/root/sub/link.md", "inside"],
	] as const) {
		it.effect(`the nearest existing entry is ${what}: refused as ${reason}, as without the option`, () =>
			Effect.gen(function* () {
				const answer = yield* AtomicFile.checkConfined(target, options);
				if (answer._tag !== "Refused") return assert.fail(answer._tag);
				assert.strictEqual(answer.reason, reason);
				assert.strictEqual(answer.path, entry);
				assert.strictEqual(answer.linkLeads, leads);
				assert.deepStrictEqual(yield* AtomicFile.checkConfined(target, { confineTo: "/root" }), answer);
			}).pipe(Effect.provide(layer)),
		);
	}

	it.effect("the nearest existing directory resolving elsewhere is refused", () =>
		Effect.gen(function* () {
			const answer = yield* AtomicFile.checkConfined("/root/sub/x/new.md", options);
			if (answer._tag !== "Refused") return assert.fail(answer._tag);
			assert.strictEqual(answer.reason, "resolved-elsewhere");
			assert.strictEqual(answer.path, "/root/sub");
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(seed, {
					faults: () => ({ realPath: (path) => (path === "/root/sub" ? Effect.succeed("/outside") : undefined) }),
				}),
			),
		),
	);

	it.effect("a target whose directories all exist is answered as without it", () =>
		Effect.gen(function* () {
			for (const target of ["/root/sub/a.md", "/root/sub/new.md"]) {
				assert.deepStrictEqual(
					yield* AtomicFile.checkConfined(target, options),
					yield* AtomicFile.checkConfined(target, { confineTo: "/root" }),
				);
			}
		}).pipe(Effect.provide(layer)),
	);

	it.effect("a missing root still fails NotFound, and a file in a directory's place still fails", () =>
		Effect.gen(function* () {
			const missing = yield* Effect.flip(
				AtomicFile.checkConfined("/none/x/new.md", { confineTo: "/none", missingParents: true }),
			);
			assert.strictEqual(missing.reason._tag, "NotFound");
			const file = yield* Effect.flip(AtomicFile.checkConfined("/root/sub/a.md/x/new.md", options));
			assert.notStrictEqual(file.reason._tag, "NotFound");
		}).pipe(Effect.provide(layer)),
	);

	it.effect("the walk stops at the first missing directory", () => {
		const recorder = MemoryFileSystem.recorder();
		return Effect.gen(function* () {
			yield* AtomicFile.checkConfined("/root/sub/x/y/new.md", options);
			assert.deepStrictEqual(
				recorder.calls.map((call) => `${call.method} ${call.paths[0]}`),
				["realPath /root", "lstat /root/sub", "lstat /root/sub/x", "realPath /root/sub"],
			);
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath(seed, { spies: recorder.spies })));
	});
});
