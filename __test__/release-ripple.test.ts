import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import { ChangesetConfig, PendingChangesets, ReleasePlan } from "@effected/changesets";
import { WorkspaceDiscovery, WorkspaceRoot } from "@effected/workspaces";
import { Effect, Layer } from "effect";
import { afterEach, assert, describe, it } from "vitest";

/**
 * Every kit dependent re-releases when its dependency releases (effected#1653).
 *
 * @remarks
 * `workspace:^` publishes `^<the dependency's version at build>`, so a package that releases floors on its
 * dependency's newest version and one that does not keeps its old floor. Release 0.29.8 shipped `@effected/npm`
 * 0.38.1 with `@effected/pnpm` peering `^0.38.1`, while `@effected/bun` and `@effected/package-json` kept
 * `^0.38.0` as regular dependencies; a consumer whose graph already held 0.38.0 then loaded two copies.
 * `updateInternalDependents: "always"` makes Changesets release every dependent, in range or not, so every
 * published kit range floors on its dependency's latest version.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const UNSAFE = "___experimentalUnsafeOptions_WILL_CHANGE_IN_PATCH";

const roots: string[] = [];

afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

interface Pkg {
	readonly version: string;
	readonly dependencies?: Record<string, string>;
	readonly peerDependencies?: Record<string, string>;
}

/** The repository's own `.changeset/config.json`, as JSON. */
const realConfig = (): Record<string, unknown> =>
	JSON.parse(readFileSync(join(ROOT, ".changeset/config.json"), "utf8")) as Record<string, unknown>;

/** A pnpm workspace holding `packages`, `config` as its changeset config and `changesets` (file -> releases). */
function workspace(
	packages: Record<string, Pkg>,
	config: Record<string, unknown>,
	changesets: Record<string, Record<string, string>>,
): string {
	const root = mkdtempSync(join(tmpdir(), "release-ripple-"));
	roots.push(root);
	writeFileSync(join(root, "pnpm-workspace.yaml"), 'packages:\n  - "packages/*"\n');
	writeFileSync(join(root, "package.json"), JSON.stringify({ name: "root", version: "0.0.0", private: true }));
	mkdirSync(join(root, ".changeset"));
	writeFileSync(join(root, ".changeset/config.json"), JSON.stringify(config));
	for (const [name, pkg] of Object.entries(packages)) {
		const dir = join(root, "packages", name.replace(/^@[^/]+\//, ""));
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "package.json"), JSON.stringify({ name, ...pkg }));
	}
	for (const [file, releases] of Object.entries(changesets)) {
		const front = Object.entries(releases)
			.map(([name, type]) => `"${name}": ${type}`)
			.join("\n");
		writeFileSync(join(root, ".changeset", file), `---\n${front}\n---\n\n## Features\n\n- Change.\n`);
	}
	return root;
}

/** The names the plan for `root` releases, sorted; a `none` entry is not a release. */
const released = (root: string): Promise<readonly string[]> =>
	Effect.gen(function* () {
		const discovered = yield* (yield* WorkspaceDiscovery).listPackagesIn(root);
		const config = yield* ChangesetConfig.read(root);
		const changesets = yield* PendingChangesets.read(root);
		const packages = discovered.filter((pkg) => !pkg.isRootWorkspace);
		const plan = yield* Effect.fromResult(ReleasePlan.assemble({ packages, changesets, config }));
		return plan.releases
			.filter((release) => release.type !== "none")
			.map((release) => release.name)
			.sort();
	}).pipe(
		Effect.provide(
			WorkspaceDiscovery.layer({ cwd: root }).pipe(
				Layer.provide(WorkspaceRoot.layer),
				Layer.provideMerge(Layer.merge(NodeFileSystem.layer, NodePath.layer)),
			),
		),
		Effect.runPromise,
	);

/** The 0.29.8 shape: a patch of `npm` beside a minor of `glob`, which `pnpm` depends on. */
const KIT_1653: Record<string, Pkg> = {
	"@effected/glob": { version: "0.25.0" },
	"@effected/npm": { version: "0.38.0", dependencies: { "@effected/glob": "workspace:^" } },
	"@effected/pnpm": {
		version: "0.5.0",
		dependencies: { "@effected/glob": "workspace:^" },
		peerDependencies: { "@effected/npm": "workspace:^" },
	},
	"@effected/bun": { version: "0.3.1", dependencies: { "@effected/npm": "workspace:^" } },
	"@effected/package-json": { version: "0.35.3", dependencies: { "@effected/npm": "workspace:^" } },
	"@effected/sbom": { version: "0.23.0", dependencies: { "@effected/package-json": "workspace:^" } },
};
const CHANGESETS_1653 = { "npm.md": { "@effected/npm": "patch" }, "glob.md": { "@effected/glob": "minor" } };

describe("every kit dependent re-releases with its dependency (#1653)", () => {
	it("the repository's config sets updateInternalDependents to always", () => {
		const unsafe = realConfig()[UNSAFE] as Record<string, unknown> | undefined;
		assert.strictEqual(unsafe?.updateInternalDependents, "always");
	});

	it("releases the regular dependents a patch leaves in range, and theirs", async () => {
		const root = workspace(KIT_1653, realConfig(), CHANGESETS_1653);

		const names = await released(root);

		for (const name of ["@effected/bun", "@effected/package-json", "@effected/sbom"]) {
			assert.include(names, name, `${name} keeps an old floor beside a sibling's new one`);
		}
		assert.deepStrictEqual(names, [
			"@effected/bun",
			"@effected/glob",
			"@effected/npm",
			"@effected/package-json",
			"@effected/pnpm",
			"@effected/sbom",
		]);
	});

	it("without the option, the in-range dependents stay behind: the shape 0.29.8 shipped", async () => {
		const { [UNSAFE]: _dropped, ...config } = realConfig();
		const root = workspace(KIT_1653, config, CHANGESETS_1653);

		assert.deepStrictEqual(await released(root), ["@effected/glob", "@effected/npm", "@effected/pnpm"]);
	});
});
