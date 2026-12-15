// The root entry stays runtime-neutral: a Workers consumer imports
// `@effected/npm` with no `@effect/platform-node` installed (it is an
// optional peer), so nothing the root reaches may import it. Only `./node`
// does. Checked over the source graph, which is what the build bundles.

import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const PLATFORM = "@effect/platform-node";

/** The package specifiers every source module reachable from `entry` loads, sorted. `.js` specifiers map to `.ts`. */
const packagesReachedFrom = (entry: string, read?: (file: string) => string): ReadonlyArray<string> =>
	ModuleGraph.walk(entry, { extension: ".ts", ...(read === undefined ? {} : { read }) }).packages;

const reachesPlatform = (packages: ReadonlyArray<string>): boolean =>
	packages.some((name) => name === PLATFORM || name.startsWith(`${PLATFORM}/`));

describe("entrypoints", () => {
	it("the root entry never imports @effect/platform-node", () => {
		const reached = packagesReachedFrom(join(SRC, "index.ts"));
		assert.include(reached, "effect", "the control: the root graph was walked");
		assert.isFalse(reachesPlatform(reached), `the root reaches ${reached.join(", ")}`);
	});

	it("the ./node entry reaches @effect/platform-node", () => {
		// The positive control: the same walk does find the peer where it is used.
		assert.isTrue(reachesPlatform(packagesReachedFrom(join(SRC, "node.ts"))));
	});

	it("mutation control: a transitive import is found, one in a comment is not", () => {
		const files: Record<string, string> = {
			"/pkg/index.ts": '// import "@effect/platform-node/Undici"\nexport { A } from "./a.js";',
			"/pkg/a.ts": 'export { B } from "./b.js";',
			"/pkg/b.ts": 'import { Agent } from "@effect/platform-node/Undici";\nexport const B = Agent;',
		};
		const read = ModuleGraph.files(files);
		assert.deepStrictEqual(packagesReachedFrom("/pkg/index.ts", read), ["@effect/platform-node/Undici"]);
		files["/pkg/b.ts"] = "export const B = 1;";
		assert.deepStrictEqual(packagesReachedFrom("/pkg/index.ts", read), []);
	});

	it("the pnpm-only release-age gate moved to @effected/pnpm", async () => {
		const root = await import("../src/index.js");
		assert.notProperty(root, "ReleaseAgeGate");
		assert.notProperty(root, "PartialReleaseAgeGate");
		// The control: the shared resolver contracts stay here.
		assert.property(root, "CatalogResolver");
		assert.property(root, "WorkspaceResolver");
	});
});
