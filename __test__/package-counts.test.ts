import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "vitest";

/**
 * The package counts the root `CLAUDE.md` and the Project concept state agree with `packages/` on disk.
 *
 * @remarks
 * Both files state the counts as prose, and a new package used to leave them stale until someone noticed. A
 * workspace package is a `packages/<dir>/package.json`; a publishable one has `publishConfig.access` `"public"`, the
 * rule the bundler reads (source manifests are all `"private": true`). The `effected-packages` skill's own counts are
 * pinned by `plugin/__test__/effected-packages-index.bats`.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

interface Manifest {
	readonly name: string;
	readonly publishConfig?: { readonly access?: string };
}

const manifests: ReadonlyArray<Manifest> = readdirSync(join(ROOT, "packages"), { withFileTypes: true })
	.filter((entry) => entry.isDirectory())
	.flatMap((entry) => {
		try {
			return [JSON.parse(readFileSync(join(ROOT, "packages", entry.name, "package.json"), "utf8")) as Manifest];
		} catch {
			return [];
		}
	});
const workspace = manifests.length;
const publishable = manifests.filter((manifest) => manifest.publishConfig?.access === "public").length;

/** Every number the pattern's first capture group reads in `text`. */
const numbers = (text: string, pattern: RegExp): ReadonlyArray<number> =>
	[...text.matchAll(pattern)].map((match) => Number(match[1]));

describe("stated package counts", () => {
	it("reads a plausible workspace", () => {
		// The control: a broken scan would make every comparison below vacuous.
		assert.isAbove(workspace, 50);
		assert.isAbove(publishable, 50);
		assert.isBelow(publishable, workspace, "@effected/testing never publishes");
	});

	it("the root CLAUDE.md states the workspace and publishable counts", () => {
		const text = readFileSync(join(ROOT, "CLAUDE.md"), "utf8");
		assert.deepStrictEqual(numbers(text, /the (\d+) workspace packages/g), [workspace]);
		assert.deepStrictEqual(numbers(text, /the (\d+) publishable ones/g), [publishable]);
		assert.deepStrictEqual(numbers(text, /roster of all (\d+)/g), [publishable]);
	});

	it("the Project concept states the publishable count", () => {
		const text = readFileSync(join(ROOT, "okf/project.md"), "utf8");
		assert.deepStrictEqual(numbers(text, /roster is \*\*(\d+) packages\*\*/g), [publishable]);
	});
});
