// Every package's types:check is `effect-tsgo tsc --noEmit`. When the installed typescript is not a version the
// installed @effect/tsgo ships a build of, effect-tsgo runs an older compiler, prints nothing and exits as usual:
// the gate would change compiler without a word. The catalog serves the two as an exact pair, so the place to
// refuse a bad pair is here, before a catalog that carries one can publish.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { assert, describe, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");

describe("the typecheck gate's compiler", () => {
	it("is the installed typescript, not a fallback", () => {
		const installed = (
			JSON.parse(readFileSync(join(ROOT, "node_modules/typescript/package.json"), "utf8")) as { version: string }
		).version;
		const { status, stdout } = spawnSync(join(ROOT, "node_modules/.bin/effect-tsgo"), ["tsc", "-v"], {
			cwd: ROOT,
			encoding: "utf8",
		});
		assert.strictEqual(status, 0, stdout);
		assert.include(
			stdout,
			`Version ${installed}+effect-tsgo.`,
			`@effect/tsgo ships no build of typescript ${installed}: advance the two together`,
		);
	});
});
