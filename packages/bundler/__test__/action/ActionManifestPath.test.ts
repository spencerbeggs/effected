import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import type { Path } from "effect";
import { Effect, FileSystem, Option, Schema } from "effect";
import { persistedManifest } from "../../src/action/ActionManifestPath.js";
import {
	ActionCheck,
	ActionConfig,
	ActionManifestPath,
	ActionValidation,
	ActionYmlPathError,
	DriftEntry,
	ManifestPathError,
	PersistLocal,
	PersistTarget,
} from "../../src/index.js";

// The silk layout: the action package is `action/`, and its manifest sits at the repository root so the repository
// itself is the published action.
const WS = "/ws";
const PKG = `${WS}/action`;
const ROOT_YML = `${WS}/action.yml`;
const OUT = `${PKG}/.github/actions/local`;

const ROOT_MANIFEST = `# Published as savvy-web/silk@ref.
name: "Silk"
description: "A test action"
runs:
  using: "node24"
  main: "action/dist/main.js" # the bundle
  post: 'action/dist/post.js'
branding:
  icon: zap
  color: blue
`;

const seed: Readonly<Record<string, string>> = {
	[ROOT_YML]: ROOT_MANIFEST,
	[`${PKG}/src/main.ts`]: 'console.log("main");',
	[`${PKG}/src/post.ts`]: 'console.log("post");',
	[`${PKG}/dist/main.js`]: 'console.log("built main");',
	[`${PKG}/dist/post.js`]: 'console.log("built post");',
	[`${PKG}/dist/package.json`]: '{ "type": "module" }',
};

const inVolume = <A, E>(
	overrides: Readonly<Record<string, string | null>>,
	program: Effect.Effect<A, E, FileSystem.FileSystem | Path.Path>,
) => {
	const files = Object.fromEntries(
		Object.entries({ ...seed, ...overrides }).filter((pair): pair is [string, string] => pair[1] !== null),
	);
	return program.pipe(Effect.provide(MemoryFileSystem.layerWithPath(files)));
};

const configOf = (document: Record<string, unknown> = {}) =>
	Schema.decodeUnknownSync(ActionConfig)({ manifest: "../action.yml", ...document });

const read = (file: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		return yield* fs.readFileString(file);
	});

/** Persists the package's `dist/` with the manifest the config names, as `ActionBuilder.build` does. */
const persist = (config: ActionConfig = configOf()) =>
	Effect.gen(function* () {
		const target = yield* PersistTarget.resolve(config, { cwd: PKG, root: WS });
		const manifest = yield* ActionManifestPath.resolve(config, { cwd: PKG, root: WS });
		return yield* PersistLocal.persist(target, { cwd: PKG, distDir: `${PKG}/dist`, manifest });
	});

/** Compares the package's `dist/` and the configured manifest against the persisted copy, as a `--check` does. */
const check = (config: ActionConfig = configOf()) =>
	Effect.gen(function* () {
		const manifest = yield* ActionManifestPath.resolve(config, { cwd: PKG, root: WS });
		return yield* ActionCheck.compare({
			stagedActionYml: Option.some(manifest),
			stagedActionYmlBytes: yield* persistedManifest(manifest, PKG),
			stagedDist: `${PKG}/dist`,
			targetDir: OUT,
			target: "persisted",
			includeActionYml: true,
		});
	});

describe("ActionConfig manifest", () => {
	it("is absent by default, and decodes a path", () => {
		assert.isUndefined(Schema.decodeUnknownSync(ActionConfig)({}).manifest);
		assert.strictEqual(configOf().manifest, "../action.yml");
	});
});

describe("ActionManifestPath.resolve", () => {
	it.effect("is action.yml in the package when the key is absent, existing or not", () =>
		inVolume(
			{},
			Effect.gen(function* () {
				const config = Schema.decodeUnknownSync(ActionConfig)({});
				assert.strictEqual(yield* ActionManifestPath.resolve(config, { cwd: PKG, root: WS }), `${PKG}/action.yml`);
			}),
		),
	);

	it.effect("resolves a manifest above the package, inside the workspace", () =>
		inVolume(
			{},
			Effect.gen(function* () {
				assert.strictEqual(yield* ActionManifestPath.resolve(configOf(), { cwd: PKG, root: WS }), ROOT_YML);
			}),
		),
	);

	it.effect("refuses a manifest outside the workspace root", () =>
		inVolume(
			{ "/elsewhere/action.yml": ROOT_MANIFEST },
			Effect.gen(function* () {
				const error = yield* ActionManifestPath.resolve(configOf({ manifest: "../../elsewhere/action.yml" }), {
					cwd: PKG,
					root: WS,
				}).pipe(Effect.flip);
				assert.instanceOf(error, ManifestPathError);
				assert.strictEqual(error.path, "../../elsewhere/action.yml");
				assert.strictEqual(error.reason, "outside");
				assert.include(error.message, "must stay inside the workspace root /ws");
			}),
		),
	);

	it.effect("refuses a manifest inside the workspace that links out of it", () =>
		Effect.gen(function* () {
			const error = yield* ActionManifestPath.resolve(configOf(), { cwd: PKG, root: WS }).pipe(Effect.flip);
			assert.instanceOf(error, ManifestPathError);
			assert.strictEqual(error.reason, "outside");
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath({
					...seed,
					"/elsewhere/action.yml": ROOT_MANIFEST,
					[ROOT_YML]: MemoryFileSystem.symlink("/elsewhere/action.yml"),
				}),
			),
		),
	);
});

describe("ActionValidation.validate with a manifest", () => {
	it.effect("reads the manifest above the package, and it validates", () =>
		inVolume(
			{},
			Effect.gen(function* () {
				const result = yield* ActionValidation.validate(configOf(), PKG, { ci: true, base: "package", root: WS });
				assert.deepStrictEqual(result.errors, []);
				assert.deepStrictEqual(result.warnings, []);
				assert.isTrue(result.valid);
			}),
		),
	);

	it.effect("reports a broken manifest above the package, not the package's own action.yml", () =>
		inVolume(
			{ [ROOT_YML]: "name: [unclosed\n", [`${PKG}/action.yml`]: ROOT_MANIFEST },
			Effect.gen(function* () {
				const result = yield* ActionValidation.validate(configOf(), PKG, { ci: false, base: "package", root: WS });
				assert.deepStrictEqual(
					result.errors.map((issue) => [issue.code, issue.file]),
					[["ACTION_YML_SYNTAX_ERROR", ROOT_YML]],
				);
			}),
		),
	);

	it.effect("warns on a missing manifest by its configured name", () =>
		inVolume(
			{ [ROOT_YML]: null },
			Effect.gen(function* () {
				const result = yield* ActionValidation.validate(configOf(), PKG, { ci: false, base: "package", root: WS });
				assert.deepStrictEqual(
					result.warnings.map((issue) => [issue.code, issue.message, issue.file]),
					[["ACTION_YML_MISSING", "../action.yml not found", ROOT_YML]],
				);
			}),
		),
	);

	it.effect("reports a manifest outside the root as an error, and with no root names the package as the root", () =>
		inVolume(
			{},
			Effect.gen(function* () {
				const outside = yield* ActionValidation.validate(configOf({ manifest: "../../x.yml" }), PKG, {
					ci: false,
					base: "package",
					root: WS,
				});
				assert.deepStrictEqual(
					outside.errors.map((issue) => [issue.code, issue.file]),
					[["ACTION_YML_PATH_REFUSED", "../../x.yml"]],
				);
				assert.isFalse(outside.valid);
				const unrooted = yield* ActionValidation.validate(configOf(), PKG, { ci: false, base: "package" });
				assert.deepStrictEqual(
					unrooted.errors.map((issue) => issue.code),
					["ACTION_YML_PATH_REFUSED"],
				);
			}),
		),
	);
});

describe("ActionManifestPath.checkRuns", () => {
	it.effect("resolves runs paths from the manifest's directory, and passes when each names a built file", () =>
		inVolume(
			{},
			Effect.gen(function* () {
				yield* ActionManifestPath.checkRuns(ROOT_YML, { cwd: PKG, distDir: `${PKG}/dist` });
			}),
		),
	);

	it.effect("looks a path in the package dist up in the staging directory the bundles went to", () =>
		inVolume(
			{
				[`${PKG}/dist/main.js`]: null,
				[`${PKG}/dist/post.js`]: null,
				[`${PKG}/.action-staging/main.js`]: "main",
				[`${PKG}/.action-staging/post.js`]: "post",
			},
			Effect.gen(function* () {
				yield* ActionManifestPath.checkRuns(ROOT_YML, { cwd: PKG, distDir: `${PKG}/.action-staging` });
			}),
		),
	);

	it.effect("fails ActionYmlPathError for a runs path naming no built file, as the manifest writes it", () =>
		inVolume(
			{ [`${PKG}/dist/post.js`]: null },
			Effect.gen(function* () {
				const error = yield* ActionManifestPath.checkRuns(ROOT_YML, { cwd: PKG, distDir: `${PKG}/dist` }).pipe(
					Effect.flip,
				);
				assert.instanceOf(error, ActionYmlPathError);
				if (error instanceof ActionYmlPathError) {
					assert.strictEqual(error.entryType, "post");
					assert.strictEqual(error.specifiedPath, "action/dist/post.js");
					assert.strictEqual(error.expectedPath, `${PKG}/dist/post.js`);
				}
			}),
		),
	);
});

describe("PersistLocal.persist with a manifest outside the package", () => {
	it.effect("rewrites the runs paths to the dist/ beside the persisted copy, keeping comments and quoting", () =>
		inVolume(
			{},
			Effect.gen(function* () {
				const result = yield* persist();
				assert.strictEqual(result.outputPath, OUT);
				assert.strictEqual(
					yield* read(`${OUT}/action.yml`),
					ROOT_MANIFEST.replace('"action/dist/main.js"', '"dist/main.js"').replace(
						"'action/dist/post.js'",
						"'dist/post.js'",
					),
				);
				assert.strictEqual(yield* read(`${OUT}/dist/main.js`), 'console.log("built main");');
				// The source manifest is untouched.
				assert.strictEqual(yield* read(ROOT_YML), ROOT_MANIFEST);
			}),
		),
	);

	it.effect("still fails ActionYmlPathError when a rewritten runs path names no persisted file", () =>
		inVolume(
			{ [`${PKG}/dist/post.js`]: null },
			Effect.gen(function* () {
				const error = yield* persist().pipe(Effect.flip);
				assert.instanceOf(error, ActionYmlPathError);
				if (error instanceof ActionYmlPathError) assert.strictEqual(error.specifiedPath, "dist/post.js");
			}),
		),
	);

	it.effect("copies a manifest in the package byte for byte, a ./ spelling included", () =>
		inVolume(
			{ [`${PKG}/action.yml`]: 'name: "x"\ndescription: "y"\nruns:\n  using: node24\n  main: ./dist/main.js\n' },
			Effect.gen(function* () {
				yield* persist(Schema.decodeUnknownSync(ActionConfig)({}));
				assert.strictEqual(yield* read(`${OUT}/action.yml`), yield* read(`${PKG}/action.yml`));
			}),
		),
	);

	it.effect("a persist and then a check find no drift", () =>
		inVolume(
			{},
			Effect.gen(function* () {
				yield* persist();
				assert.deepStrictEqual(yield* check(), []);
			}),
		),
	);

	it.effect("a change to the source manifest after the persist is drift", () =>
		inVolume(
			{},
			Effect.gen(function* () {
				yield* persist();
				const fs = yield* FileSystem.FileSystem;
				yield* fs.writeFileString(ROOT_YML, ROOT_MANIFEST.replace('name: "Silk"', 'name: "Silk 2"'));
				assert.deepStrictEqual(yield* check(), [
					DriftEntry.make({ target: "persisted", path: "action.yml", kind: "changed" }),
				]);
			}),
		),
	);

	it.effect("without the rewritten bytes, the committed rewrite reads as drift", () =>
		inVolume(
			{},
			Effect.gen(function* () {
				yield* persist();
				const drift = yield* ActionCheck.compare({
					stagedActionYml: Option.some(ROOT_YML),
					stagedDist: `${PKG}/dist`,
					targetDir: OUT,
					target: "persisted",
					includeActionYml: true,
				});
				assert.deepStrictEqual(drift, [DriftEntry.make({ target: "persisted", path: "action.yml", kind: "changed" })]);
			}),
		),
	);
});
