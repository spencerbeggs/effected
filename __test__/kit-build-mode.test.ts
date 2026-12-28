import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import { WorkspaceDiscovery, WorkspaceRoot } from "@effected/workspaces";
import type { FileSystem, Path } from "effect";
import { Effect, Layer } from "effect";
import { assert, describe, it } from "vitest";
import { ROOT, publishable } from "./support/package-counts.js";

/**
 * How the kit's own packages are published.
 *
 * @remarks
 * The bundler's defaults stay `declarations = "rollup"` and `pureCalls = false`, so a package outside this repository
 * sees no change. The kit opts in through the root `effected.toml`, which every package's own file merges over. Two
 * packages inline other packages' declarations or code, which `"modules"` refuses, so each writes the old values itself.
 */
const EXCEPTIONS = ["@effected/plugin", "@effected/pnpm-plugin-effected"];

/** What this test reads of the bundler's config module, which the root program does not include. */
interface ConfigModule {
	readonly EffectedConfigFile: {
		readonly load: (options: {
			readonly cwd: string;
			readonly root: string;
		}) => Effect.Effect<
			{ readonly config: { readonly package: { readonly build: BuildMode } } },
			unknown,
			FileSystem.FileSystem | Path.Path | WorkspaceDiscovery
		>;
	};
}

interface BuildMode {
	readonly declarations: string;
	readonly pureCalls: unknown;
}

const CONFIG_MODULE = join(ROOT, "packages/bundler/src/config/EffectedConfigFile.ts");

const services = WorkspaceDiscovery.layer().pipe(
	Layer.provideMerge(WorkspaceRoot.layer),
	Layer.provideMerge(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer)),
);

/** Every publishable package's resolved build mode, by name. */
const buildModes = Effect.gen(function* () {
	const { EffectedConfigFile } = yield* Effect.promise(
		async () => (await import(pathToFileURL(CONFIG_MODULE).href)) as ConfigModule,
	);
	const packages = yield* (yield* WorkspaceDiscovery).listPackagesIn(ROOT);
	const modes = new Map<string, BuildMode>();
	for (const pkg of packages) {
		const manifest = JSON.parse(readFileSync(join(pkg.path, "package.json"), "utf8")) as {
			readonly publishConfig?: { readonly access?: string };
		};
		if (manifest.publishConfig?.access !== "public") continue;
		const { config } = yield* EffectedConfigFile.load({ cwd: pkg.path, root: ROOT });
		modes.set(pkg.name, config.package.build);
	}
	return modes;
}).pipe(Effect.provide(services));

describe("the kit's build mode", () => {
	it("every publishable package builds per-module declarations with pure calls, but the two that inline", async () => {
		const modes = await Effect.runPromise(buildModes);
		// The control: a scan that found nothing would agree with anything.
		assert.isAbove(modes.size, 50);
		assert.strictEqual(modes.size, publishable, "every publishable package was read");
		const wrong = [...modes].flatMap(([name, { declarations, pureCalls }]) => {
			const inlines = EXCEPTIONS.includes(name);
			return declarations === (inlines ? "rollup" : "modules") && pureCalls === !inlines
				? []
				: [`${name}: declarations = ${declarations}, pureCalls = ${JSON.stringify(pureCalls)}`];
		});
		assert.deepStrictEqual(wrong, []);
		assert.includeMembers([...modes.keys()], EXCEPTIONS, "each exception still names a package");
	});
});
