// Ported from savvy-web/systems packages/tsdown-plugins/__test__/build/strip-maps.test.ts on 2026-11-06
import { join } from "node:path";
import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemSeed } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect } from "effect";
import { removeDeclarationMaps } from "../../src/passes/strip-maps.js";

const dir = "/ws/pkg";

const strip = (
	seed: MemoryFileSystemSeed,
	target: string = dir,
	options?: Parameters<typeof removeDeclarationMaps>[1],
) => {
	const handle = MemoryFileSystem.makeSync(seed);
	return Effect.map(removeDeclarationMaps(target, options).pipe(Effect.provide(handle.layer)), (removed) => ({
		removed,
		has: handle.volume.has,
		text: handle.volume.text,
	}));
};

describe("removeDeclarationMaps", () => {
	it.effect("removes .d.ts.map and .d.cts.map (recursively) but keeps .d.ts/.d.cts/.js", () =>
		Effect.gen(function* () {
			const { removed, has } = yield* strip({
				[join(dir, "index.d.ts")]: "export {};",
				[join(dir, "index.d.ts.map")]: "{}",
				[join(dir, "index.d.cts")]: "export {};",
				[join(dir, "index.d.cts.map")]: "{}",
				[join(dir, "index.js")]: "",
				[join(dir, "sub", "a.d.ts.map")]: "{}",
			});
			assert.deepStrictEqual(
				[...removed].sort(),
				[join(dir, "index.d.cts.map"), join(dir, "index.d.ts.map"), join(dir, "sub", "a.d.ts.map")].sort(),
			);
			// maps gone
			assert.isFalse(has(join(dir, "index.d.ts.map")));
			assert.isFalse(has(join(dir, "index.d.cts.map")));
			assert.isFalse(has(join(dir, "sub", "a.d.ts.map")));
			// declarations + js preserved
			assert.isTrue(has(join(dir, "index.d.ts")));
			assert.isTrue(has(join(dir, "index.d.cts")));
			assert.isTrue(has(join(dir, "index.js")));
		}),
	);

	it.effect("skips node_modules and returns [] for a missing directory", () =>
		Effect.gen(function* () {
			const seed = { [join(dir, "node_modules", "dep.d.ts.map")]: "{}" };
			const { removed, has } = yield* strip(seed);
			assert.deepStrictEqual(removed, []);
			assert.isTrue(has(join(dir, "node_modules", "dep.d.ts.map"))); // untouched
			assert.deepStrictEqual((yield* strip(seed, join(dir, "does-not-exist"))).removed, []);
		}),
	);

	it.effect("accepts a directory relative to the process cwd", () =>
		Effect.gen(function* () {
			const map = join(process.cwd(), "pkg", "index.d.ts.map");
			const { removed, has } = yield* strip({ [map]: "{}" }, "pkg");
			assert.deepStrictEqual(removed, [join("pkg", "index.d.ts.map")]);
			assert.isFalse(has(map));
		}),
	);

	it.effect("strips under dot-directories but never enters a symlinked directory", () =>
		Effect.gen(function* () {
			const { removed, has } = yield* strip({
				[join(dir, ".hidden", "a.d.ts.map")]: "{}",
				"/outside/b.d.ts.map": "{}",
				[join(dir, "linked")]: MemoryFileSystem.symlink("/outside"),
			});
			assert.deepStrictEqual(removed, [join(dir, ".hidden", "a.d.ts.map")]);
			assert.isTrue(has("/outside/b.d.ts.map"));
		}),
	);

	it.effect("drops the sourceMappingURL line only when asked", () =>
		Effect.gen(function* () {
			const mapped = "export declare const a: 1;\n//# sourceMappingURL=index.d.ts.map";
			const cjs = "export declare const a: 1;\n//# sourceMappingURL=index.d.cts.map\n";
			// A comment in the body, and a file whose map this call did not remove, both stay as they are.
			const quoting = "//# sourceMappingURL=quoted.d.ts.map\nexport declare const b: 2;\n";
			const unmapped = "export {};\n//# sourceMappingURL=elsewhere.d.ts.map\n";
			const seed = {
				[join(dir, "index.d.ts")]: mapped,
				[join(dir, "index.d.ts.map")]: "{}",
				[join(dir, "sub", "index.d.cts")]: cjs,
				[join(dir, "sub", "index.d.cts.map")]: "{}",
				[join(dir, "quoting.d.ts")]: quoting,
				[join(dir, "quoting.d.ts.map")]: "{}",
				[join(dir, "unmapped.d.ts")]: unmapped,
				[join(dir, "orphan.d.ts.map")]: "{}",
			};
			const kept = yield* strip(seed);
			assert.strictEqual(kept.text(join(dir, "index.d.ts")), mapped);
			assert.strictEqual(kept.text(join(dir, "sub", "index.d.cts")), cjs);

			const dropped = yield* strip(seed, dir, { dropComments: true });
			assert.deepStrictEqual([...dropped.removed].sort(), [...kept.removed].sort());
			assert.strictEqual(dropped.text(join(dir, "index.d.ts")), "export declare const a: 1;\n");
			assert.strictEqual(dropped.text(join(dir, "sub", "index.d.cts")), "export declare const a: 1;\n");
			assert.strictEqual(dropped.text(join(dir, "quoting.d.ts")), quoting);
			assert.strictEqual(dropped.text(join(dir, "unmapped.d.ts")), unmapped);
			assert.isFalse(dropped.has(join(dir, "orphan.d.ts")));
		}),
	);
});
