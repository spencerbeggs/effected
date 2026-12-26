// @module-tag e2e
/**
 * The next version in a local build's manifest (#1645). A package linked from `dist/prod` claimed the version already
 * on the registry while holding unreleased work. A local build of a package a pending changeset bumps now adds the next
 * version as build metadata, in the published manifest alone; a CI build is untouched.
 */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { Bundler } from "../../src/Bundler.js";
import { PackageBuildConfig } from "../../src/config/BuildConfig.js";

const TIMEOUT = 120_000;

const manifest = (name: string, extra: Record<string, unknown> = {}) => ({
	name,
	version: "0.44.0",
	private: true,
	type: "module",
	exports: { ".": "./src/index.ts" },
	publishConfig: { access: "public" },
	...extra,
});
const TSCONFIG = {
	compilerOptions: {
		module: "nodenext",
		moduleResolution: "nodenext",
		target: "es2023",
		strict: true,
		skipLibCheck: true,
		types: [],
	},
};
const SOURCE = `declare const process: { readonly env: { readonly __PACKAGE_VERSION__?: string } };
/** @public */
export const version: string = process.env.__PACKAGE_VERSION__ ?? "";
`;

/** A workspace of `bumped`, which a pending changeset takes to 0.45.0, `still`, and `dependent` on `bumped`. */
const FILES: Readonly<Record<string, string>> = {
	"package.json": JSON.stringify({ name: "root", version: "0.0.0", private: true }),
	"pnpm-workspace.yaml": "packages:\n  - 'packages/*'\n",
	".changeset/config.json": JSON.stringify({
		changelog: false,
		commit: false,
		access: "public",
		baseBranch: "main",
		updateInternalDependencies: "patch",
		// The source manifests are private, as the kit's are, and a plan leaves private packages out unless told.
		privatePackages: { version: true, tag: false },
	}),
	".changeset/a.md": '---\n"@fixture/bumped": minor\n---\n\nA change\n',
	"packages/bumped/package.json": JSON.stringify(manifest("@fixture/bumped")),
	"packages/still/package.json": JSON.stringify(manifest("@fixture/still")),
	"packages/dependent/package.json": JSON.stringify(
		manifest("@fixture/dependent", {
			dependencies: { "@fixture/bumped": "workspace:^" },
			peerDependencies: { "@fixture/bumped": "workspace:^" },
		}),
	),
	...Object.fromEntries(
		["bumped", "still", "dependent"].flatMap((name) => [
			[`packages/${name}/tsconfig.json`, JSON.stringify(TSCONFIG)],
			[`packages/${name}/src/index.ts`, SOURCE],
		]),
	),
};

/** The workspace root, removed afterwards. tsgo keys its project by realpath. */
const withWorkspace = <A, E>(
	use: (root: string) => Effect.Effect<A, E, NodeServices.NodeServices>,
): Effect.Effect<A, E> =>
	Effect.acquireUseRelease(
		Effect.sync(() => {
			const root = realpathSync(mkdtempSync(join(tmpdir(), "bundler-next-version-")));
			for (const [name, text] of Object.entries(FILES)) {
				mkdirSync(dirname(join(root, name)), { recursive: true });
				writeFileSync(join(root, name), text);
			}
			return root;
		}),
		use,
		(root) => Effect.sync(() => rmSync(root, { recursive: true, force: true })),
	).pipe(Effect.provide(NodeServices.layer));

/** The codes in the build's own `issues.json`. */
const warningCodes = (cwd: string): ReadonlyArray<string | undefined> => {
	const issues = JSON.parse(readFileSync(join(cwd, "dist", "prod", "issues.json"), "utf8")) as {
		readonly warnings: ReadonlyArray<{ readonly code?: string }>;
	};
	return issues.warnings.map(({ code }) => code);
};

/** Every file of the build but `issues.json`, which holds a time, by its path under `dist/prod`. */
const build = (cwd: string, ci: boolean, config: Record<string, unknown> = {}) =>
	Effect.map(
		Bundler.build({
			cwd,
			config: Schema.decodeUnknownSync(PackageBuildConfig)(config),
			bundle: undefined,
			noExe: true,
			plugins: [],
			ci,
		}),
		(): Readonly<Record<string, string>> => {
			const dist = join(cwd, "dist", "prod");
			return Object.fromEntries(
				readdirSync(dist, { recursive: true, withFileTypes: true })
					.filter((entry) => entry.isFile() && entry.name !== "issues.json")
					.map((entry) => join(entry.parentPath, entry.name))
					.sort()
					.map((file) => [file.slice(dist.length + 1), readFileSync(file, "utf8")]),
			);
		},
	);

const PKG = "npm/pkg/package.json";
const META = "npm/meta/package.json";
const read = (files: Readonly<Record<string, string>>, file: string): Record<string, unknown> =>
	JSON.parse(files[file] ?? "{}") as Record<string, unknown>;

describe("a local build of a package a pending changeset bumps", () => {
	it.effect(
		"marks the published manifest's version, and differs from a CI build in nothing else it publishes",
		() =>
			withWorkspace((root) =>
				Effect.gen(function* () {
					const cwd = join(root, "packages", "bumped");
					// The model's version is optimistic by default, which already sets a local model apart from a CI one.
					const config = { meta: { optimistic: false } };
					const ci = yield* build(cwd, true, config);
					const local = yield* build(cwd, false, config);
					assert.strictEqual(read(ci, PKG).version, "0.44.0");
					assert.strictEqual(read(local, PKG).version, "0.44.0+next.0.45.0");
					assert.include(local["npm/pkg/index.js"], '"0.44.0"');
					assert.includeMembers(Object.keys(local), ["targets.json", "npm/meta/bundle.json", META]);
					assert.deepStrictEqual(
						{ ...local, [PKG]: (local[PKG] ?? "").replace("0.44.0+next.0.45.0", "0.44.0") },
						{ ...ci },
					);
				}),
			),
		TIMEOUT,
	);

	it.effect(
		"keeps the model on the plain next version",
		() =>
			withWorkspace((root) =>
				Effect.gen(function* () {
					const local = yield* build(join(root, "packages", "bumped"), false);
					assert.strictEqual(read(local, META).version, "0.45.0");
				}),
			),
		TIMEOUT,
	);

	it.effect(
		"finds the bump of a package its config renames",
		() =>
			withWorkspace((root) =>
				Effect.gen(function* () {
					const local = yield* build(join(root, "packages", "bumped"), false, {
						meta: false,
						manifest: { set: { name: "@fixture/renamed" } },
					});
					assert.deepInclude(read(local, PKG), { name: "@fixture/renamed", version: "0.44.0+next.0.45.0" });
				}),
			),
		TIMEOUT,
	);
});

describe("a workspace whose changeset config leaves private packages out", () => {
	it.effect(
		"warns instead of marking, for each published package a changeset would reach",
		() =>
			withWorkspace((root) =>
				Effect.gen(function* () {
					const { privatePackages: _, ...config } = JSON.parse(FILES[".changeset/config.json"] ?? "") as Record<
						string,
						unknown
					>;
					writeFileSync(join(root, ".changeset/config.json"), JSON.stringify(config));
					const codes: Record<string, ReadonlyArray<string | undefined>> = {};
					for (const name of ["bumped", "dependent", "still"]) {
						const cwd = join(root, "packages", name);
						assert.strictEqual(read(yield* build(cwd, false, { meta: false }), PKG).version, "0.44.0");
						codes[name] = warningCodes(cwd);
					}
					assert.deepStrictEqual(codes, {
						bumped: ["changeset-private-package"],
						dependent: ["changeset-private-package"],
						still: [],
					});
				}),
			),
		TIMEOUT,
	);
});

describe("a local build of its neighbours", () => {
	it.effect(
		"marks no unbumped package, and floors a dependent on the plain version",
		() =>
			withWorkspace((root) =>
				Effect.gen(function* () {
					const still = yield* build(join(root, "packages", "still"), false, { meta: false });
					assert.strictEqual(read(still, PKG).version, "0.44.0");
					const dependent = yield* build(join(root, "packages", "dependent"), false, { meta: false });
					assert.deepInclude(read(dependent, PKG), {
						dependencies: { "@fixture/bumped": "^0.44.0" },
						peerDependencies: { "@fixture/bumped": "^0.44.0" },
					});
				}),
			),
		TIMEOUT,
	);
});
