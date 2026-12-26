// Ported from savvy-web/systems packages/tsdown-plugins/__test__/changesets/next-versions.int.test.ts on 2026-11-06
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { afterEach, assert, beforeEach, describe, it } from "@effect/vitest";
import { Effect, Logger, References } from "effect";
import { resolveNextVersions } from "../../src/changesets/next-versions.js";

// Workspace discovery and the changeset planner read the real temp workspace.
const next = (cwd: string) => Effect.runPromise(resolveNextVersions(cwd).pipe(Effect.provide(NodeServices.layer)));

let root: string;

function pkg(dir: string, name: string, version: string, extra: Record<string, unknown> = {}): void {
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, "package.json"), JSON.stringify({ name, version, ...extra }));
}

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "nextver-"));
	writeFileSync(join(root, "pnpm-workspace.yaml"), "packages:\n  - 'packages/*'\n");
	pkg(root, "root", "0.0.0", { private: true });
	pkg(join(root, "packages", "a"), "@scope/a", "1.0.0");
	pkg(join(root, "packages", "b"), "@scope/b", "2.0.0");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

function writeChangesetConfig(extra: Record<string, unknown> = {}): void {
	const dir = join(root, ".changeset");
	mkdirSync(dir, { recursive: true });
	writeFileSync(
		join(dir, "config.json"),
		JSON.stringify({ changelog: false, commit: false, access: "public", baseBranch: "main", ...extra }),
	);
}

function addChangeset(id: string, body: string, config?: Record<string, unknown>): void {
	writeChangesetConfig(config);
	writeFileSync(join(root, ".changeset", `${id}.md`), body);
}

describe("resolveNextVersions", () => {
	describe("in a pnpm-native workspace", () => {
		const pnpmWorkspace = (twins: boolean): void => {
			writeFileSync(join(root, "pnpm-workspace.yaml"), "packages:\n  - 'packages/*'\nversioning:\n  lanes: {}\n");
			mkdirSync(join(root, ".changeset"), { recursive: true });
			const keys = twins
				? '"@scope/a": minor\n"./packages/u1": patch\n"./packages/u2": minor\n'
				: '"@scope/a": minor\n';
			writeFileSync(join(root, ".changeset", "bump.md"), `---\n${keys}---\n\nbump`);
			if (twins) {
				pkg(join(root, "packages", "u1"), "@scope/u", "1.0.0");
				pkg(join(root, "packages", "u2"), "@scope/u", "2.0.0");
			}
		};

		it("plans the next versions (the control for the twin refusal below)", async () => {
			pnpmWorkspace(false);
			const result = await next(join(root, "packages", "a"));
			assert.strictEqual(result.versions.get("@scope/a"), "1.1.0");
		});

		it("keeps current versions when the plan releases two same-named projects, which a name-keyed map cannot hold", async () => {
			pnpmWorkspace(true);
			const result = await next(join(root, "packages", "a"));
			assert.strictEqual(result.versions.get("@scope/a"), "1.0.0");
			assert.notStrictEqual(result.versions.get("@scope/u"), "2.1.0");
		});

		it("logs the twin refusal at debug level, naming the package and its directories", async () => {
			pnpmWorkspace(true);
			const lines: Array<{ readonly level: string; readonly message: unknown }> = [];
			const capture = Logger.make((options) => {
				lines.push({ level: options.logLevel, message: options.message });
			});
			await Effect.runPromise(
				resolveNextVersions(join(root, "packages", "a")).pipe(
					Effect.provide(NodeServices.layer),
					Effect.provide(Logger.layer([capture])),
					Effect.provideService(References.MinimumLogLevel, "Debug"),
				),
			);
			const twin = lines.find((line) => JSON.stringify(line.message).includes("same-named"));
			assert.isDefined(twin);
			assert.strictEqual(twin?.level, "Debug");
			assert.include(JSON.stringify(twin?.message), "@scope/u");
			assert.include(JSON.stringify(twin?.message), "packages/u1");
		});
	});

	describe("a private package a pending changeset names", () => {
		const bump = '---\n"@scope/a": minor\n---\n\nminor';
		const isPrivate = (name: "a" | "b", version: string, extra: Record<string, unknown> = {}) =>
			pkg(join(root, "packages", name), `@scope/${name}`, version, { private: true, ...extra });
		beforeEach(() => {
			isPrivate("a", "1.0.0");
			isPrivate("b", "2.0.0", { dependencies: { "@scope/a": "workspace:*" } });
		});

		it("keeps its current version without privatePackages.version, as changesets does, and is reported held back", async () => {
			addChangeset("bump", bump);
			const result = await next(join(root, "packages", "a"));
			assert.strictEqual(result.versions.get("@scope/a"), "1.0.0");
			// `b` has no changeset of its own: its bump would ripple from `a`.
			assert.deepStrictEqual([...result.heldPrivate].sort(), [
				["@scope/a", "1.1.0"],
				["@scope/b", "2.0.1"],
			]);
		});

		it("is bumped, and nothing is held back, with privatePackages.version on", async () => {
			addChangeset("bump", bump, { privatePackages: { version: true, tag: false } });
			const result = await next(join(root, "packages", "a"));
			assert.strictEqual(result.versions.get("@scope/a"), "1.1.0");
			assert.strictEqual(result.heldPrivate.size, 0);
		});

		it("is not held back by the setting when the config ignores it, or when no changeset reaches it", async () => {
			addChangeset("bump", bump, { ignore: ["@scope/a"] });
			assert.strictEqual((await next(root)).heldPrivate.size, 0);
			addChangeset("bump", '---\n"@scope/a": none\n---\n\nno release');
			assert.strictEqual((await next(root)).heldPrivate.size, 0);
		});

		it("is reported held back when it is the root of a workspace with no other member", async () => {
			writeFileSync(join(root, "pnpm-workspace.yaml"), "packages:\n  - '.'\n");
			pkg(root, "root", "1.0.0", { private: true });
			addChangeset("bump", '---\n"root": minor\n---\n\nminor');
			const result = await next(root);
			assert.deepStrictEqual([...result.heldPrivate], [["root", "1.1.0"]]);
			addChangeset("bump", '---\n"root": minor\n---\n\nminor', { privatePackages: { version: true, tag: false } });
			assert.strictEqual((await next(root)).heldPrivate.size, 0);
		});

		it("is not held back in a pnpm-native workspace, whose plan does not read the setting", async () => {
			writeFileSync(join(root, "pnpm-workspace.yaml"), "packages:\n  - 'packages/*'\nversioning:\n  lanes: {}\n");
			addChangeset("bump", bump);
			const result = await next(root);
			assert.strictEqual(result.versions.get("@scope/a"), "1.1.0");
			assert.strictEqual(result.heldPrivate.size, 0);
		});
	});

	it("keeps a real bump beside a changeset naming another package none", async () => {
		addChangeset("bump", '---\n"@scope/a": minor\n---\n\nminor');
		addChangeset("quiet", '---\n"@scope/b": none\n---\n\nno release');
		const result = await next(join(root, "packages", "a"));
		assert.strictEqual(result.versions.get("@scope/a"), "1.1.0");
		assert.strictEqual(result.versions.get("@scope/b"), "2.0.0");
	});

	it("leaves out a version-less member even when a changeset names it", async () => {
		writeFileSync(join(root, "packages", "b", "package.json"), JSON.stringify({ name: "@scope/b" }));
		addChangeset("bump", '---\n"@scope/a": minor\n"@scope/b": major\n---\n\nboth');
		const result = await next(join(root, "packages", "a"));
		assert.strictEqual(result.versions.get("@scope/a"), "1.1.0");
		assert.isFalse(result.versions.has("@scope/b"));
	});

	it("leaves a dev-dependent at its current version while its dependency bumps", async () => {
		pkg(join(root, "packages", "b"), "@scope/b", "2.0.0", { devDependencies: { "@scope/a": "workspace:*" } });
		addChangeset("bump", '---\n"@scope/a": minor\n---\n\nminor');
		const result = await next(join(root, "packages", "a"));
		assert.strictEqual(result.versions.get("@scope/a"), "1.1.0");
		assert.strictEqual(result.versions.get("@scope/b"), "2.0.0");
	});

	it("excludes the root and a version-less member from the seed", async () => {
		pkg(join(root, "packages", "c"), "@scope/c", "0.0.0");
		writeFileSync(join(root, "packages", "c", "package.json"), JSON.stringify({ name: "@scope/c" }));
		writeChangesetConfig();
		const result = await next(join(root, "packages", "a"));
		assert.isFalse(result.versions.has("root"));
		assert.isFalse(result.versions.has("@scope/c"));
		assert.strictEqual(realpathSync(result.root), realpathSync(root));
	});

	it("plans pre-release versions in pre mode", async () => {
		addChangeset("bump", '---\n"@scope/a": major\n---\n\nbreaking');
		writeFileSync(
			join(root, ".changeset", "pre.json"),
			JSON.stringify({ mode: "pre", tag: "next", initialVersions: {}, changesets: [] }),
		);
		const pre = await next(join(root, "packages", "a"));
		assert.strictEqual(pre.versions.get("@scope/a"), "2.0.0-next.0");
		assert.strictEqual(pre.versions.get("@scope/b"), "2.0.0");
	});

	it("releases a fixed group together, from the group's highest version", async () => {
		writeChangesetConfig();
		writeFileSync(
			join(root, ".changeset", "config.json"),
			JSON.stringify({
				changelog: false,
				commit: false,
				access: "public",
				baseBranch: "main",
				fixed: [["@scope/a", "@scope/b"]],
			}),
		);
		writeFileSync(join(root, ".changeset", "bump.md"), '---\n"@scope/a": major\n---\n\nbreaking');
		const fixed = await next(join(root, "packages", "a"));
		assert.strictEqual(fixed.versions.get("@scope/a"), "3.0.0");
		assert.strictEqual(fixed.versions.get("@scope/b"), "3.0.0");
	});

	it("degrades to current versions for a changeset naming an unknown package", async () => {
		addChangeset("stray", '---\n"@scope/nope": major\n---\n\nstray');
		const result = await next(join(root, "packages", "a"));
		assert.strictEqual(result.versions.get("@scope/a"), "1.0.0");
	});

	it("returns current versions for every package when config exists but no changesets are pending", async () => {
		writeChangesetConfig(); // config only, zero changeset .md files
		const result = await next(join(root, "packages", "a"));
		assert.strictEqual(result.versions.get("@scope/a"), "1.0.0");
		assert.strictEqual(result.versions.get("@scope/b"), "2.0.0");
	});

	it("bumps a package that has a pending changeset", async () => {
		addChangeset("bump", '---\n"@scope/a": major\n---\n\nbreaking');
		const result = await next(join(root, "packages", "a"));
		assert.strictEqual(result.versions.get("@scope/a"), "2.0.0");
		assert.strictEqual(result.versions.get("@scope/b"), "2.0.0");
	});

	it("degrades to current versions when there is no .changeset directory", async () => {
		const result = await next(join(root, "packages", "a"));
		assert.strictEqual(result.versions.get("@scope/a"), "1.0.0");
	});

	it("returns an empty map when cwd is not a workspace", async () => {
		const lonely = mkdtempSync(join(tmpdir(), "lonely-"));
		writeFileSync(join(lonely, "package.json"), JSON.stringify({ name: "x", version: "1.0.0" }));
		const result = await next(lonely);
		assert.strictEqual(result.versions.size, 0);
		assert.strictEqual(result.root, lonely);
		rmSync(lonely, { recursive: true, force: true });
	});
});
