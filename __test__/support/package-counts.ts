/**
 * The package counts read from `packages/` on disk, for the tests that hold stated counts to them.
 *
 * @remarks
 * A workspace package is a `packages/<dir>/package.json`; a publishable one has `publishConfig.access` `"public"`, the
 * rule the bundler reads (source manifests are all `"private": true`).
 */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** The repository root. */
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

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

/** How many workspace packages there are. */
export const workspace = manifests.length;

/** How many of them publish. */
export const publishable = manifests.filter((manifest) => manifest.publishConfig?.access === "public").length;

/** Every number the pattern's first capture group reads in `text`. */
export const numbers = (text: string, pattern: RegExp): ReadonlyArray<number> =>
	[...text.matchAll(pattern)].map((match) => Number(match[1]));
