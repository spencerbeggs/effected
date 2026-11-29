// pnpm 12's section form of the default catalog (`catalog: { entries, mode,
// defaultSaveTarget, unused }`) and of `overrides` (`{ rules, unused }`), read
// beside the plain map. Read flat, the section's keys became packages named
// `entries` and `mode`, and every catalog entry vanished.

import { assert, describe, it, layer } from "@effect/vitest";
import { CatalogAssemblyError } from "@effected/npm";
import { Effect, Layer, Option } from "effect";
import { CatalogSet, WorkspaceCatalogs, Workspaces } from "../src/index.js";
import { readPackageMap } from "../src/internal/catalogs.js";
import { fileOverridesOf } from "../src/internal/packedInstallPlan.js";
import type { Tree } from "./fixtures.js";
import { manifest, platform } from "./fixtures.js";

/** The full workspaces stack over a virtual tree, rooted at `/repo`. */
const workspacesOver = (tree: Tree) => Workspaces.layer({ cwd: "/repo" }).pipe(Layer.provideMerge(platform(tree)));

const yaml = (...lines: ReadonlyArray<string>): string => [...lines, ""].join("\n");

/** A pnpm workspace whose `pnpm-workspace.yaml` is `lines` under a `packages:` glob. */
const pnpmTree = (...lines: ReadonlyArray<string>): Tree => ({
	"/repo/pnpm-workspace.yaml": yaml("packages:", "  - 'packages/*'", ...lines),
	"/repo/package.json": JSON.stringify({ name: "root", version: "0.0.0" }),
	"/repo/packages/a/package.json": manifest("@x/a", { dependencies: { effect: "catalog:" } }),
});

// ── the rule itself ────────────────────────────────────────────────────────

describe("readPackageMap", () => {
	it("a key holding a mapping is the section", () => {
		const read = readPackageMap({ entries: { effect: "^4.0.0" }, mode: "strict" }, "entries");
		assert.isTrue(read.section);
		assert.deepStrictEqual(read.map, { effect: "^4.0.0" });
		assert.deepStrictEqual(read.options, { mode: "strict" });
	});

	it("a key holding a specifier is a package of the plain map, as pnpm reads it", () => {
		const value = { entries: "^1.0.0", mode: "^2.0.0" };
		const read = readPackageMap(value, "entries");
		assert.isFalse(read.section);
		assert.strictEqual(read.map, value);
	});

	it("only the named key opens a section: `rules` is a package of a catalog", () => {
		assert.isFalse(readPackageMap({ rules: { a: "1" } }, "entries").section);
		assert.isTrue(readPackageMap({ rules: { a: "1" } }, "rules").section);
	});
});

// ── CatalogSet.fromWorkspaceYaml (the tolerant reader) ─────────────────────

describe("CatalogSet.fromWorkspaceYaml — both default-catalog forms", () => {
	it.effect("the plain map and the section form resolve the same entries", () =>
		Effect.gen(function* () {
			const plain = yield* CatalogSet.fromWorkspaceYaml(yaml("catalog:", "  effect: ^4.0.0", "  vitest: ^5.0.0"));
			const section = yield* CatalogSet.fromWorkspaceYaml(
				yaml(
					"catalog:",
					"  mode: strict",
					"  defaultSaveTarget: build",
					"  unused: prune",
					"  entries:",
					"    effect: ^4.0.0",
					"    vitest: ^5.0.0",
				),
			);
			assert.deepStrictEqual(section.entries, plain.entries);
			// The SECOND entry: a reader that keeps only the first passes on `effect`.
			assert.deepStrictEqual(section.rangeOf("vitest", Option.none()), Option.some("^5.0.0"));
		}),
	);

	it.effect("a section with only `entries` is the default catalog", () =>
		Effect.gen(function* () {
			const set = yield* CatalogSet.fromWorkspaceYaml(yaml("catalog:", "  entries:", "    effect: ^4.0.0"));
			assert.deepStrictEqual(set.entries, { default: { effect: "^4.0.0" } });
		}),
	);

	it.effect("no package is named `entries`, `mode`, `defaultSaveTarget` or `unused`", () =>
		Effect.gen(function* () {
			const set = yield* CatalogSet.fromWorkspaceYaml(
				yaml("catalog:", "  mode: prefer", "  defaultSaveTarget: default", "  entries:", "    effect: ^4.0.0"),
			);
			for (const name of ["entries", "mode", "defaultSaveTarget", "unused"]) {
				assert.isTrue(Option.isNone(set.rangeOf(name, Option.none())), name);
			}
			assert.deepStrictEqual(set.resolveSpecifier("effect", "catalog:"), Option.some("^4.0.0"));
		}),
	);

	it.effect("a string `entries` stays a package of the plain map", () =>
		Effect.gen(function* () {
			const set = yield* CatalogSet.fromWorkspaceYaml(yaml("catalog:", "  entries: ^1.0.0", "  effect: ^4.0.0"));
			assert.deepStrictEqual(set.entries, { default: { entries: "^1.0.0", effect: "^4.0.0" } });
		}),
	);

	it.effect("named catalogs beside a section-form default are unchanged", () =>
		Effect.gen(function* () {
			const set = yield* CatalogSet.fromWorkspaceYaml(
				yaml(
					"catalog:",
					"  entries:",
					"    effect: ^4.0.0",
					"catalogs:",
					"  build:",
					"    typescript: ^7.0.0",
					"  entries:",
					"    mode: ^1.0.0",
				),
			);
			assert.deepStrictEqual(set.entries, {
				default: { effect: "^4.0.0" },
				build: { typescript: "^7.0.0" },
				// A named catalog called `entries` is a catalog, and its `mode` a package.
				entries: { mode: "^1.0.0" },
			});
		}),
	);
});

// ── WorkspaceCatalogs.set (the hard-fail live reader) ──────────────────────

describe("WorkspaceCatalogs.set — the section-form default catalog", () => {
	layer(
		workspacesOver(
			pnpmTree(
				"catalog:",
				"  mode: strict",
				"  unused: ignore",
				"  entries:",
				"    effect: ^4.0.0",
				"catalogs:",
				"  build:",
				"    typescript: ^7.0.0",
			),
		),
	)((it) => {
		it.effect("resolves the nested entries and the named catalogs, and no option as a package", () =>
			Effect.gen(function* () {
				const set = yield* (yield* WorkspaceCatalogs).set();
				assert.deepStrictEqual(set.entries, {
					default: { effect: "^4.0.0" },
					build: { typescript: "^7.0.0" },
				});
			}),
		);
	});

	layer(workspacesOver(pnpmTree("catalog:", "  entries:", "    effect: ^4.0.0")))((it) => {
		it.effect("a section with only `entries` resolves", () =>
			Effect.gen(function* () {
				const set = yield* (yield* WorkspaceCatalogs).set();
				assert.deepStrictEqual(set.resolveSpecifier("effect", "catalog:"), Option.some("^4.0.0"));
			}),
		);
	});

	const refused = (
		title: string,
		lines: ReadonlyArray<string>,
		expected: { readonly path: string; readonly message: string },
	) =>
		layer(workspacesOver(pnpmTree(...lines)))((it) => {
			it.effect(title, () =>
				Effect.gen(function* () {
					const error = yield* Effect.flip((yield* WorkspaceCatalogs).set());
					assert.instanceOf(error, CatalogAssemblyError);
					assert.strictEqual(error.path, expected.path);
					assert.include(String((error.cause as Error).message), expected.message);
				}),
			);
		});

	refused(
		"a package beside the section fails typed, as pnpm refuses it",
		["catalog:", "  react: ^19.0.0", "  entries:", "    effect: ^4.0.0"],
		{ path: "catalog", message: `"react"` },
	);
	refused("a mode pnpm does not know fails typed", ["catalog:", "  mode: loose", "  entries:", "    effect: ^4.0.0"], {
		path: "catalog",
		message: "manual, strict, prefer",
	});
	refused(
		"an unused policy that belongs to overrides fails typed",
		["catalog:", "  unused: warn", "  entries:", "    effect: ^4.0.0"],
		{ path: "catalog", message: "ignore, prune" },
	);
	refused(
		"a non-string entry inside the section fails typed under its own label",
		["catalog:", "  entries:", "    effect:", "      - nope"],
		{ path: "catalog.entries", message: "catalog.entries" },
	);
	refused(
		"a section-form default beside catalogs.default is the default declared twice",
		["catalog:", "  entries:", "    effect: ^4.0.0", "catalogs:", "  default:", "    effect: ^3.0.0"],
		{ path: "default", message: "declared twice" },
	);
});

// ── overrides (PackedInstall's workspaceOverrides read) ────────────────────

describe("fileOverridesOf — the section form of overrides", () => {
	it("reads the file: entries under `rules`, and no package named `rules` or `unused`", () => {
		assert.deepStrictEqual(
			fileOverridesOf({
				overrides: {
					unused: "ignore",
					rules: { "@effected/cli-kit": "file:../cli-kit/pkg", plain: "^1.0.0", second: "file:/abs/second.tgz" },
				},
			}),
			{ "@effected/cli-kit": "../cli-kit/pkg", second: "/abs/second.tgz" },
		);
	});

	it("a string `rules` is a package of the plain map", () => {
		assert.deepStrictEqual(fileOverridesOf({ overrides: { rules: "file:../rules" } }), { rules: "../rules" });
	});
});
