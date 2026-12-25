import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, assert, describe, it } from "vitest";
import { REMEDY, bundledSet, checkCarrier, renderVerdict } from "../lib/scripts/carrier-freshness.js";

/**
 * The pre-handoff gate on `@effected/plugin`'s build: a downstream linking the carrier gets only what its last build
 * inlined, so a stale build silently hides a change to any bundled package.
 */
const roots: string[] = [];

afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const BUILT = "2026-01-02T00:00:00.000Z";
const BEFORE = new Date("2026-01-01T00:00:00.000Z");
const AFTER = new Date("2026-01-03T00:00:00.000Z");

function write(file: string, content: string, mtime = BEFORE): void {
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, content);
	utimesSync(file, mtime, mtime);
}

interface Pkg {
	readonly version?: string;
	readonly dependencies?: Record<string, string>;
	readonly devDependencies?: Record<string, string>;
	readonly peerDependencies?: Record<string, string>;
}

/** A workspace of `packages/<short name>` dirs, each with one source file, and a carrier build at `BUILT`. */
function workspace(packages: Record<string, Pkg>, built: { version?: string; generatedAt?: string } | null): string {
	const root = mkdtempSync(join(tmpdir(), "carrier-freshness-"));
	roots.push(root);
	for (const [name, pkg] of Object.entries(packages)) {
		const dir = join(root, "packages", name.replace(/^@[^/]+\//, ""));
		write(join(dir, "package.json"), JSON.stringify({ name, version: "0.1.0", ...pkg }));
		write(join(dir, "src/index.ts"), "export {};\n");
	}
	if (built !== null) {
		const dist = join(root, "packages/plugin/dist/prod");
		if (built.version !== undefined)
			write(join(dist, "npm/pkg/package.json"), JSON.stringify({ name: "@effected/plugin", version: built.version }));
		if (built.generatedAt !== undefined)
			write(join(dist, "issues.json"), JSON.stringify({ generatedAt: built.generatedAt }));
	}
	return root;
}

const CHAIN: Record<string, Pkg> = {
	"@effected/plugin": {
		dependencies: { "@effected/cli": "workspace:*", tsdown: "^0.1.0" },
		devDependencies: { "@effected/testing": "workspace:*" },
	},
	"@effected/cli": { dependencies: { "@effected/engine": "workspace:*" } },
	"@effected/engine": { dependencies: { "@effected/bundler": "workspace:*" } },
	"@effected/bundler": { peerDependencies: { "@effected/git": "workspace:^" } },
	"@effected/git": {},
	"@effected/testing": {},
	"@effected/unrelated": { dependencies: { "@effected/plugin": "workspace:*" } },
};

describe("carrier freshness", () => {
	it("derives the bundled set from the carrier's workspace edges, transitively", () => {
		const root = workspace(CHAIN, null);
		assert.deepStrictEqual(bundledSet(root), [
			"@effected/bundler",
			"@effected/cli",
			"@effected/engine",
			"@effected/git",
			"@effected/testing",
		]);
	});

	it("passes a build newer than every input, at the source version", () => {
		const verdict = checkCarrier(workspace(CHAIN, { version: "0.1.0", generatedAt: BUILT }));
		assert.strictEqual(verdict._tag, "Fresh");
		assert.include(renderVerdict(verdict), "is fresh");
	});

	it("fails a missing build and names the remedy", () => {
		const verdict = checkCarrier(workspace(CHAIN, null));
		assert.strictEqual(verdict._tag, "Stale");
		const report = renderVerdict(verdict);
		assert.include(report, "no built manifest");
		assert.include(report, REMEDY);
	});

	it("passes a local build marked with the next version a changeset gives the carrier", () => {
		const verdict = checkCarrier(workspace(CHAIN, { version: "0.1.0+next.0.2.0", generatedAt: BUILT }));
		assert.strictEqual(verdict._tag, "Fresh");
	});

	it("fails a build whose version is not the source version", () => {
		const verdict = checkCarrier(workspace(CHAIN, { version: "0.0.9", generatedAt: BUILT }));
		assert.strictEqual(verdict._tag, "Stale");
		assert.include(renderVerdict(verdict), "built version 0.0.9 is not the source version 0.1.0");
	});

	it("fails when a transitively bundled package changed after the build", () => {
		const root = workspace(CHAIN, { version: "0.1.0", generatedAt: BUILT });
		write(join(root, "packages/git/src/index.ts"), "export const x = 1;\n", AFTER);
		const verdict = checkCarrier(root);
		assert.strictEqual(verdict._tag, "Stale");
		assert.include(renderVerdict(verdict), "packages/git/src/index.ts changed later");
	});

	it("ignores a package the carrier does not bundle", () => {
		const root = workspace(CHAIN, { version: "0.1.0", generatedAt: BUILT });
		write(join(root, "packages/unrelated/src/index.ts"), "export const x = 1;\n", AFTER);
		assert.strictEqual(checkCarrier(root)._tag, "Fresh");
	});
});
