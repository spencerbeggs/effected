import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { SourceBoundary } from "../src/testing.js";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../src");

/** Every relative import of a module, resolved to its source path. */
const importsOf = (file: string): ReadonlyArray<string> =>
	SourceBoundary.importSpecifiers(readFileSync(file, "utf8"))
		.filter((specifier) => specifier.startsWith("."))
		.map((specifier) => resolve(dirname(file), specifier.replace(/\.js$/, ".ts")));

/** Every module reachable from an entrypoint, transitively. */
const reachableFrom = (entry: string): ReadonlySet<string> => {
	const seen = new Set<string>();
	const queue = [entry];
	while (queue.length > 0) {
		const file = queue.pop();
		if (file === undefined || seen.has(file)) continue;
		seen.add(file);
		for (const next of importsOf(file)) queue.push(next);
	}
	return seen;
};

const TESTING_ONLY =
	/src\/(testing|SourceBoundary|ImportGraph|LayerPolicy|WorkspaceLayering|PackedInstall|internal\/sourceText|internal\/sourceWalk|internal\/packedInstallPlan)\.ts$/;

describe("entrypoint boundary", () => {
	it("nothing reachable from `.` belongs to ./testing", () => {
		const offenders = [...reachableFrom(resolve(SRC, "index.ts"))].filter((file) => TESTING_ONLY.test(file));
		assert.deepStrictEqual(offenders, [], "repo-shape checks belong behind ./testing");
	});

	it("nothing reachable from `.` is ./node-sync", () => {
		const offenders = [...reachableFrom(resolve(SRC, "index.ts"))].filter((file) => /src\/node-sync\.ts$/.test(file));
		assert.deepStrictEqual(offenders, []);
	});

	it("nothing reachable from `.` is ./schema: the root exports each schema from its own module", () => {
		const offenders = [...reachableFrom(resolve(SRC, "index.ts"))].filter((file) => /src\/schema\.ts$/.test(file));
		assert.deepStrictEqual(offenders, []);
	});

	it("positive control: ./testing DOES reach its modules", () => {
		const reachable = [...reachableFrom(resolve(SRC, "testing.ts"))];
		assert.isAbove(reachable.length, 1, "the walker must actually resolve imports");
		for (const module of [
			"SourceBoundary",
			"ImportGraph",
			"internal/sourceText",
			"internal/sourceWalk",
			"LayerPolicy",
			"WorkspaceLayering",
			"PackedInstall",
			"internal/packedInstallPlan",
		]) {
			assert.isTrue(
				reachable.some((file) => file.endsWith(`src/${module}.ts`)),
				module,
			);
		}
	});

	it("the walker resolves the main entry's modules, or it proves nothing", () => {
		assert.isTrue(
			[...reachableFrom(resolve(SRC, "index.ts"))].some((file) => /src\/WorkspaceDiscovery\.ts$/.test(file)),
		);
	});

	it("the pnpm-only settings moved to @effected/pnpm", async () => {
		const root = await import("../src/index.js");
		assert.notProperty(root, "PnpmSettings");
		assert.notProperty(root, "PnpmSettingsError");
		// The control: manager-neutral catalog assembly stays here.
		assert.property(root, "CatalogSet");
	});
});
