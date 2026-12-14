import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "vitest";

/**
 * The scratchpad's manifest lists every published `@effected/*` package.
 *
 * @remarks
 * The manifest is the probe roster: a package missing from it cannot be imported from a probe, and seventeen had
 * drifted out before this test (`@effected/images` was found missing mid-probe). Published means
 * `publishConfig.access` `"public"`. `@effected/plugin` is the one published package left out, because it must never
 * be a package's dependency; `@effected/testing` is private and so is never listed.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Packages that publish but must not appear in the scratchpad's dependencies. */
const NOT_PROBED: ReadonlySet<string> = new Set(["@effected/plugin"]);

interface Manifest {
	readonly name: string;
	readonly publishConfig?: { readonly access?: string };
	readonly dependencies?: Readonly<Record<string, string>>;
}

const read = (path: string): Manifest => JSON.parse(readFileSync(path, "utf8")) as Manifest;

const published: ReadonlyArray<string> = readdirSync(join(ROOT, "packages"), { withFileTypes: true })
	.filter((entry) => entry.isDirectory())
	.flatMap((entry) => {
		try {
			return [read(join(ROOT, "packages", entry.name, "package.json"))];
		} catch {
			return [];
		}
	})
	.filter((manifest) => manifest.publishConfig?.access === "public")
	.map((manifest) => manifest.name)
	.sort();

const roster = read(join(ROOT, "scratchpad", "package.json")).dependencies ?? {};

describe("scratchpad roster", () => {
	it("reads a plausible set of published packages", () => {
		// The control: a broken scan would make the comparison below vacuous.
		assert.isAbove(published.length, 40);
		assert.include(published, "@effected/images");
		assert.notInclude(published, "@effected/testing");
	});

	it("lists every published package at workspace:*, and nothing it must not", () => {
		const missing = published.filter((name) => !NOT_PROBED.has(name) && roster[name] !== "workspace:*");
		const forbidden = [...NOT_PROBED].filter((name) => name in roster);
		assert.deepStrictEqual({ missing, forbidden }, { missing: [], forbidden: [] });
	});
});
