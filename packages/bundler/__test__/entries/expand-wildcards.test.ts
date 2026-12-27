import { assert, describe, it } from "@effect/vitest";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, Layer, Path } from "effect";
import { expandWildcardExports, readWildcardExports } from "../../src/entries/expand-wildcards.js";
import { BuildConfigError } from "../../src/errors.js";

/** The expanded map as entries, so a test sees its order. */
const expand = (exports: Record<string, unknown>, files: ReadonlyArray<string>) => {
	const expansion = expandWildcardExports(exports, files);
	assert.isTrue(expansion.expanded);
	return Object.entries(expansion.exports as Record<string, unknown>);
};

const refusal = (exports: unknown, files: ReadonlyArray<string>): BuildConfigError => {
	try {
		expandWildcardExports(exports, files);
	} catch (error) {
		assert.instanceOf(error, BuildConfigError);
		return error;
	}
	return assert.fail("the map was not refused");
};

const ROOT = { ".": "./src/index.ts" };
const WILDCARD = { "./*": "./src/*.ts" };

describe("expandWildcardExports", () => {
	it("writes one key per direct file, sorted, at the pattern's position", () => {
		assert.deepStrictEqual(
			expand({ ...ROOT, ...WILDCARD, "./node": "./src/node/index.ts", "./package.json": "./package.json" }, [
				"src/Vault.ts",
				"./src/Lock.ts",
				"src/a/Nested.ts",
				"src/View.tsx",
				"src/Legacy.mts",
				"Outside.ts",
			]),
			[
				[".", "./src/index.ts"],
				["./Lock", "./src/Lock.ts"],
				["./Vault", "./src/Vault.ts"],
				["./node", "./src/node/index.ts"],
				["./package.json", "./package.json"],
			],
		);
	});

	it("expands each pattern of its own directory and extension, a prefixed one included", () => {
		assert.deepStrictEqual(
			expand({ ...WILDCARD, "./rules/*": "./src/rules/*.ts", "./ui/*": "./src/*.tsx" }, [
				"src/Vault.ts",
				"src/View.tsx",
				"src/rules/NoAny.ts",
				"src/rules/deep/Never.ts",
			]),
			[
				["./Vault", "./src/Vault.ts"],
				["./rules/NoAny", "./src/rules/NoAny.ts"],
				["./ui/View", "./src/View.tsx"],
			],
		);
	});

	it("skips the index, declarations, tests and dotfiles", () => {
		assert.deepStrictEqual(
			expand(WILDCARD, ["src/index.ts", "src/Env.d.ts", "src/Vault.test.ts", "src/.#Vault.ts", "src/Vault.ts"]),
			[["./Vault", "./src/Vault.ts"]],
		);
	});

	it("an explicit key wins over the wildcard for the same source", () => {
		const files = ["src/Vault.ts", "src/testing.ts", "src/node.ts", "src/Lock.ts"];
		assert.deepStrictEqual(
			expand(
				{
					...WILDCARD,
					"./testing": "./src/testing.ts",
					"./node": { import: "./src/node.ts" },
					"./safe": "./dist/Vault.js",
				},
				files,
			).map(([key]) => key),
			["./Lock", "./testing", "./node", "./safe"],
		);
		// So does one that names another source under the module's own subpath.
		assert.deepStrictEqual(expand({ ...WILDCARD, "./Vault": "./src/v2/Vault.ts" }, ["src/Vault.ts", "src/Lock.ts"]), [
			["./Lock", "./src/Lock.ts"],
			["./Vault", "./src/v2/Vault.ts"],
		]);
	});

	it("leaves out what a null key covers, the longest matching key winning, and keeps the key", () => {
		assert.deepStrictEqual(
			expand({ ...WILDCARD, "./Draft*": null, "./scratch": null, "./internal/*": null }, [
				"src/DraftVault.ts",
				"src/scratch.ts",
				"src/Vault.ts",
				"src/internal/secret.ts",
			]),
			[
				["./Vault", "./src/Vault.ts"],
				["./Draft*", null],
				["./scratch", null],
				["./internal/*", null],
			],
		);
		assert.deepStrictEqual(expand({ "./*": null, "./rules/*": "./src/rules/*.ts" }, ["src/rules/NoAny.ts"]), [
			["./*", null],
			["./rules/NoAny", "./src/rules/NoAny.ts"],
		]);
	});

	it("refuses a module whose name does not start with an uppercase letter, naming both fixes", () => {
		for (const [name, dir, exports, key] of [
			["helpers", "src", WILDCARD, "./helpers"],
			["_Vault", "src", WILDCARD, "./_Vault"],
			["index", "src/rules", { "./rules/*": "./src/rules/*.ts" }, "./rules"],
		] as const) {
			const { path, reason } = refusal(exports, [`${dir}/${name}.ts`, `${dir}/Vault.ts`]);
			assert.strictEqual(path, `exports."${Object.keys(exports)[0]}"`);
			assert.include(reason, `"./${dir}/${name}.ts" does not start with an uppercase letter`);
			assert.include(reason, `Move it to "./${dir}/internal/"`);
			assert.include(reason, `give it an explicit key: "${key}": "./${dir}/${name}.ts"`);
		}
	});

	it("takes a name that is no identifier, and refuses one no specifier can carry", () => {
		assert.deepStrictEqual(expand(WILDCARD, ["src/My-Thing.ts", "src/Élan.ts"]), [
			["./My-Thing", "./src/My-Thing.ts"],
			["./Élan", "./src/Élan.ts"],
		]);
		assert.include(refusal(WILDCARD, ["src/Half%.ts"]).reason, '"./src/Half%.ts" cannot be published');
		assert.include(refusal(WILDCARD, ["src/Data.json.ts"]).reason, '"./src/Data.json.ts" cannot be published');
	});

	it("refuses keys equal but for case once a wildcard expanded, and only answers them otherwise", () => {
		assert.include(refusal({ ...WILDCARD, "./vault": "./src/other/vault.ts" }, ["src/Vault.ts"]).reason, '"./Vault"');
		assert.include(
			refusal({ ...WILDCARD, "./a": "./src/a.ts", "./A": "./src/b/a.ts" }, ["src/Vault.ts"]).message,
			"./A",
		);
		const authored = { "./Vault": "./src/Vault.ts", "./Lock": "./src/Lock.ts", "./vault": "./src/v.ts" };
		assert.deepStrictEqual(expandWildcardExports(authored, []).collisions, [["./Vault", "./vault"]]);
	});

	it("refuses a pattern that matches no module", () => {
		for (const files of [[], ["src/index.ts", "src/Vault.test.ts"], ["src/a/Vault.ts"]]) {
			const { path, reason } = refusal(WILDCARD, files);
			assert.strictEqual(path, 'exports."./*"');
			assert.include(reason, '"./src/*.ts" matches no module');
		}
	});

	it("refuses two patterns that publish one source", () => {
		const { path, reason } = refusal({ ...WILDCARD, "./api/*": "./src/*.ts" }, ["src/Vault.ts"]);
		assert.strictEqual(path, 'exports."./api/*"');
		assert.include(reason, '"./src/Vault.ts" is already published by the wildcard "./*"');
	});

	it("a map without a source wildcard is returned by reference", () => {
		for (const exports of [
			undefined,
			null,
			"./src/index.ts",
			["./src/*.ts"],
			{ import: "./src/*.ts" },
			{ ...ROOT, "./schemas/*.json": "./schemas/*.json", "./internal/*": null },
			// Each holds a `*` over sources that the manifest transform refuses.
			{ "./*": "./dist/*.js" },
			{ "./*": { types: "./src/*.ts", import: "./src/*.ts" } },
			{ "./*": "./src/*/index.ts" },
			{ "./*": "./src/*/*.ts" },
			{ "./*": "./src/use*.ts" },
			{ "./use*": "./src/*.ts" },
			{ "./*.js": "./src/*.ts" },
			{ "./*": "./src/*.d.ts" },
			{ "./Vault": "./src/*.ts" },
		]) {
			const expansion = expandWildcardExports(exports, ["src/Vault.ts"]);
			assert.strictEqual(expansion.exports, exports);
			assert.deepStrictEqual([expansion.expanded, expansion.collisions], [false, []]);
		}
	});
});

describe("readWildcardExports", () => {
	it.effect("lists the pattern's directory, following a linked file and passing a directory", () =>
		Effect.gen(function* () {
			const { exports } = yield* readWildcardExports("/pkg", { ...ROOT, ...WILDCARD });
			assert.deepStrictEqual(Object.keys(exports as object), [".", "./Lock", "./Vault"]);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.makeSync({
					"/pkg/src/Vault.ts": "",
					"/pkg/src/internal/secret.ts": "",
					"/pkg/src/Folder.ts/x.ts": "",
					"/shared/Lock.ts": "",
					"/pkg/src/Lock.ts": MemoryFileSystem.symlink("/shared/Lock.ts"),
					// The lock file an editor leaves beside an open file: a link to nowhere.
					"/pkg/src/.#Vault.ts": MemoryFileSystem.symlink("nobody@host.1"),
				}).layer,
			),
		),
	);

	it.effect("fails typed on a dangling link, and on a directory that is not there", () =>
		Effect.gen(function* () {
			const dangling = yield* Effect.flip(readWildcardExports("/pkg", WILDCARD));
			assert.strictEqual(dangling._tag, "PlatformError");
			assert.include(dangling.message, "/pkg/src/Lock.ts");
			const missing = yield* Effect.flip(readWildcardExports("/pkg", { "./*": "./lib/*.ts" }));
			assert.instanceOf(missing, BuildConfigError);
			assert.include(missing.message, "matches no module");
		}).pipe(
			Effect.provide(
				MemoryFileSystem.makeSync({
					"/pkg/src/Vault.ts": "",
					"/pkg/src/Lock.ts": MemoryFileSystem.symlink("/gone.ts"),
				}).layer,
			),
		),
	);

	it.effect("reads nothing for a map with no source wildcard", () =>
		Effect.gen(function* () {
			const exports = { ...ROOT, "./*": "./dist/*.js" };
			const expansion = yield* readWildcardExports("/pkg", exports);
			assert.strictEqual(expansion.exports, exports);
		}).pipe(Effect.provide(Layer.merge(MemoryFileSystem.layerDying, Path.layer))),
	);
});
