import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, Layer, Option, Path } from "effect";
import { foreignOriginOf } from "../../src/passes/module-tree.js";

const FILES = {
	"/repo/package.json": '{"name":"root"}',
	"/repo/packages/app/package.json": '{"name":"app"}',
	"/repo/packages/app/src/nested/package.json": '{"type":"module"}',
	"/repo/packages/app/vendor/inner/package.json": '{"name":"inner"}',
	"/repo/packages/sib/package.json": '{"name":"@scope/sib"}',
};

describe("foreignOriginOf", () => {
	const origin = (id: string) => Effect.map(foreignOriginOf("/repo/packages/app", id), Option.getOrUndefined);

	it.effect("answers nothing for the package's own module, a virtual one included", () =>
		Effect.gen(function* () {
			for (const id of ["/repo/packages/app/src/a.d.ts", "/repo/packages/app/src/nested/b.d.ts?dts", "\0virtual"]) {
				assert.isUndefined(yield* origin(id), id);
			}
		}).pipe(Effect.provide(Layer.merge(MemoryFileSystem.layerWith(FILES), Path.layer))),
	);

	it.effect("names the package an installed, linked or nested module belongs to, or its path when none does", () =>
		Effect.gen(function* () {
			const cases = {
				"/repo/packages/app/node_modules/dev/index.d.ts": "dev",
				"/repo/node_modules/.pnpm/@s+dev@1/node_modules/@s/dev/lib/x.d.ts": "@s/dev",
				"/repo/packages/sib/index.d.ts": "@scope/sib",
				"/repo/packages/app/vendor/inner/index.d.ts": "inner",
				// The workspace root owns it, and a root is no package to declare.
				"/repo/shared/types.ts": "../../shared/types.ts",
				"/elsewhere/types.ts": "../../../elsewhere/types.ts",
			};
			for (const [id, expected] of Object.entries(cases)) assert.strictEqual(yield* origin(id), expected, id);
		}).pipe(Effect.provide(Layer.merge(MemoryFileSystem.layerWith(FILES), Path.layer))),
	);
});
