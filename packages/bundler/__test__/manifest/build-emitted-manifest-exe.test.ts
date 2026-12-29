// Ported from savvy-web/systems packages/tsdown-plugins/__test__/manifest/build-emitted-manifest-exe.test.ts on 2026-11-06
// packages/bundler/__test__/manifest/build-emitted-manifest-exe.test.ts
import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect } from "effect";
import type { BuildEmittedManifestOptions } from "../../src/manifest/emit-manifest.js";
import { buildEmittedManifest } from "../../src/manifest/emit-manifest.js";

/** No group here resolves a catalog, so the emit touches no disk: an empty volume stands in for it. */
const runEmit = (options: BuildEmittedManifestOptions) =>
	Effect.runPromise(buildEmittedManifest(options).pipe(Effect.provide(MemoryFileSystem.makeSync({}).layer)));

describe("buildEmittedManifest exeRewrite", () => {
	it("forwards exeRewrite into transformManifest", async () => {
		const out = await runEmit({
			cwd: "/abs/pkg",
			pkg: { name: "p", version: "1.0.0", exports: { ".": "./src/bin.ts", "./package.json": "./package.json" } },
			targetGroup: { id: "dev", name: "p", isProd: false },
			devManifest: "preserve",
			exeRewrite: { source: "./src/bin.ts", fileName: "p-darwin-arm64", dir: "bin" },
		});
		assert.strictEqual((out.exports as Record<string, unknown>)["."], "./bin/p-darwin-arm64");
		assert.deepStrictEqual(out.files, ["bin/p-darwin-arm64"]);
	});
});
