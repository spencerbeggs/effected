import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, Layer, Option, Path, PlatformError } from "effect";
import { ConfigResolver } from "../src/ConfigResolver.js";

/** The typed failure a node adapter raises for EACCES. */
const denied = (method: string, path: string) =>
	Effect.fail(
		PlatformError.systemError({ _tag: "PermissionDenied", module: "FileSystem", method, pathOrDescriptor: path }),
	);

/**
 * A volume holding a config at every candidate the resolvers below could probe,
 * whose every probe and read is DENIED. Without the faults each resolver would
 * find a file, so a `none()` can only come from the absorbed failure.
 */
const HostileFs = MemoryFileSystem.layerWith(
	{
		"/a/.apprc": "{}",
		"/a/b/.apprc": "{}",
		"/a/b/.git": MemoryFileSystem.directory(),
		"/a/b/pnpm-workspace.yaml": "",
		"/etc/acme/.apprc": "{}",
	},
	{
		faults: {
			access: (path) => denied("access", path),
			readFile: (path) => denied("readFile", path),
		},
	},
);

const TestPath = Path.layer;
const HostilePlatform = Layer.mergeAll(HostileFs, TestPath);

describe("ConfigResolver error absorption", () => {
	it.effect("explicitPath yields none() when the filesystem denies permission", () =>
		Effect.gen(function* () {
			const resolver = ConfigResolver.explicitPath("/a/.apprc");
			const result = yield* resolver.resolve;
			assert.isTrue(Option.isNone(result));
		}).pipe(Effect.provide(HostilePlatform)),
	);

	it.effect("staticDir yields none() when the filesystem denies permission", () =>
		Effect.gen(function* () {
			const resolver = ConfigResolver.staticDir({ dir: "/a", filename: ".apprc" });
			const result = yield* resolver.resolve;
			assert.isTrue(Option.isNone(result));
		}).pipe(Effect.provide(HostilePlatform)),
	);

	it.effect("upwardWalk yields none() when the filesystem denies permission", () =>
		Effect.gen(function* () {
			const resolver = ConfigResolver.upwardWalk({ filename: ".apprc", cwd: "/a/b" });
			const result = yield* resolver.resolve;
			assert.isTrue(Option.isNone(result));
		}).pipe(Effect.provide(HostilePlatform)),
	);

	it.effect("workspaceRoot yields none() when the filesystem denies permission", () =>
		Effect.gen(function* () {
			const resolver = ConfigResolver.workspaceRoot({ filename: ".apprc", cwd: "/a/b" });
			const result = yield* resolver.resolve;
			assert.isTrue(Option.isNone(result));
		}).pipe(Effect.provide(HostilePlatform)),
	);

	it.effect("gitRoot yields none() when the filesystem denies permission", () =>
		Effect.gen(function* () {
			const resolver = ConfigResolver.gitRoot({ filename: ".apprc", cwd: "/a/b" });
			const result = yield* resolver.resolve;
			assert.isTrue(Option.isNone(result));
		}).pipe(Effect.provide(HostilePlatform)),
	);

	it.effect("systemEtc yields none() when the filesystem denies permission", () =>
		Effect.gen(function* () {
			const resolver = ConfigResolver.systemEtc({ app: "acme", filename: ".apprc" });
			const result = yield* resolver.resolve;
			assert.isTrue(Option.isNone(result));
		}).pipe(Effect.provide(HostilePlatform)),
	);

	it("every resolver names itself", () => {
		assert.strictEqual(ConfigResolver.explicitPath("/x").name, "explicit");
		assert.strictEqual(ConfigResolver.staticDir({ dir: "/x", filename: "y" }).name, "static");
		assert.strictEqual(ConfigResolver.upwardWalk({ filename: "y" }).name, "walk");
		assert.strictEqual(ConfigResolver.workspaceRoot({ filename: "y" }).name, "workspace");
		assert.strictEqual(ConfigResolver.gitRoot({ filename: "y" }).name, "git");
		assert.strictEqual(ConfigResolver.systemEtc({ app: "y", filename: "z" }).name, "system");
	});
});

describe("ConfigResolver — an unreadable ancestor must not abort root discovery", () => {
	/** `/a/b` is unreadable; the real root lives above it at `/a`. */
	const flakyFs = MemoryFileSystem.layerWith(
		{
			"/a/.git": MemoryFileSystem.directory(),
			"/a/.apprc": "{}",
			// Present but unreadable: were the fault gone, discovery would stop here.
			"/a/b/.git": MemoryFileSystem.directory(),
			"/a/b/.apprc": "{}",
			"/a/b/c": MemoryFileSystem.directory(),
		},
		{
			faults: {
				access: (path) => (path.startsWith("/a/b/") ? denied("access", path) : undefined),
				readFile: (path) => denied("readFile", path),
			},
		},
	);

	it.effect("gitRoot finds the root above an unreadable ancestor", () =>
		Effect.gen(function* () {
			const found = yield* ConfigResolver.gitRoot({ filename: ".apprc", cwd: "/a/b/c" }).resolve;
			assert.strictEqual(Option.getOrNull(found), "/a/.apprc");
		}).pipe(Effect.provide(Layer.mergeAll(flakyFs, Path.layer))),
	);

	it.effect("gitRoot answers the nearest root once it can be read", () =>
		Effect.gen(function* () {
			const found = yield* ConfigResolver.gitRoot({ filename: ".apprc", cwd: "/a/b/c" }).resolve;
			assert.strictEqual(Option.getOrNull(found), "/a/b/.apprc");
		}).pipe(
			Effect.provide(
				Layer.mergeAll(
					MemoryFileSystem.layerWith({
						"/a/.git": MemoryFileSystem.directory(),
						"/a/.apprc": "{}",
						"/a/b/.git": MemoryFileSystem.directory(),
						"/a/b/.apprc": "{}",
						"/a/b/c": MemoryFileSystem.directory(),
					}),
					Path.layer,
				),
			),
		),
	);

	it.effect("upwardWalk skips an unreadable directory and keeps ascending", () =>
		Effect.gen(function* () {
			const found = yield* ConfigResolver.upwardWalk({ filename: ".apprc", cwd: "/a/b/c" }).resolve;
			assert.strictEqual(Option.getOrNull(found), "/a/.apprc");
		}).pipe(Effect.provide(Layer.mergeAll(flakyFs, Path.layer))),
	);
});

describe("ConfigResolver.workspaceRoot — which package.json marks a root", () => {
	/**
	 * A real root at `/repo` and a candidate at `/repo/pkg`, each holding the
	 * config file. A candidate wrongly judged a root resolves `/repo/pkg/.apprc`;
	 * one correctly passed over keeps ascending to `/repo/.apprc`.
	 */
	const resolveFrom = (candidateManifest: string) =>
		ConfigResolver.workspaceRoot({ filename: ".apprc", cwd: "/repo/pkg" }).resolve.pipe(
			Effect.provide(
				Layer.mergeAll(
					MemoryFileSystem.layerWith({
						"/repo/package.json": `{"workspaces":["pkg"]}`,
						"/repo/.apprc": "{}",
						"/repo/pkg/package.json": candidateManifest,
						"/repo/pkg/.apprc": "{}",
					}),
					TestPath,
				),
			),
		);

	for (const [label, manifest] of [
		["null", "null"],
		["a string", `"str"`],
		["a number", "42"],
		["an array", "[]"],
		["an object without workspaces", `{"name":"pkg"}`],
		["invalid JSON", "{ not json"],
	] as const) {
		it.effect(`a package.json holding ${label} is not a root, and the walk keeps ascending`, () =>
			Effect.gen(function* () {
				assert.deepStrictEqual(yield* resolveFrom(manifest), Option.some("/repo/.apprc"));
			}),
		);
	}

	it.effect("a package.json whose workspaces key is null still marks a root", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* resolveFrom(`{"workspaces":null}`), Option.some("/repo/pkg/.apprc"));
		}),
	);
});
