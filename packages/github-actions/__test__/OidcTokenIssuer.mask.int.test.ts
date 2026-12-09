// @module-tag int
// The leak `OidcTokenIssuer.layerUnmasked` exists for, in a real `node` process running
// `fixtures/oidc-mask-entry.ts` under `Action.run`: a child sharing the action's stdout prints
// `::stop-commands::x` and never resumes, so the runner reads no later workflow command, and a token issued
// afterwards through the masking layer is printed in clear by its own `::add-mask::` line. Through
// `layerUnmasked` the token is printed nowhere.

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, assert, describe, it } from "@effect/vitest";

// tsx rather than `fixtures/ts-resolve.mjs`: the issuer reaches kit sources Node cannot type-strip.
const ENTRY = join(import.meta.dirname, "fixtures", "oidc-mask-entry.ts");

const dirs: Array<string> = [];

afterEach(async () => {
	for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

/** Run the entry to its exit: what it printed on stdout, and the token it was issued. */
const run = async (mode: "masked" | "unmasked"): Promise<{ readonly stdout: string; readonly token: string }> => {
	const dir = await mkdtemp(join(tmpdir(), "oidc-mask-"));
	dirs.push(dir);
	const child = spawn(process.execPath, ["--import", "tsx", ENTRY, dir, mode], {
		env: { PATH: process.env.PATH ?? "" },
		stdio: ["ignore", "pipe", "pipe"],
	});
	let stdout = "";
	let stderr = "";
	child.stdout.on("data", (chunk: Buffer) => {
		stdout += chunk.toString();
	});
	child.stderr.on("data", (chunk: Buffer) => {
		stderr += chunk.toString();
	});
	const code = await new Promise<number | null>((resolve) => child.once("close", resolve));
	assert.strictEqual(code, 0, `the entry failed:\n${stdout}\n${stderr}`);
	return { stdout, token: readFileSync(join(dir, "token"), "utf8") };
};

describe("OidcTokenIssuer after a child stops workflow commands", () => {
	it("the masking layer prints the token in clear, in its mask line after the stop", async () => {
		const { stdout, token } = await run("masked");
		assert.lengthOf(token.split("."), 3, "a JWT was issued");
		const stop = stdout.indexOf("::stop-commands::x");
		const mask = stdout.indexOf(`::add-mask::${token}`);
		assert.isAtLeast(stop, 0, "the child's line reached the action's stdout");
		assert.isAbove(mask, stop, "the mask line follows the stop, where the runner no longer reads it");
	});

	it("layerUnmasked prints the token nowhere", async () => {
		const { stdout, token } = await run("unmasked");
		assert.lengthOf(token.split("."), 3, "a JWT was issued");
		assert.include(stdout, "::stop-commands::x", "the child's line reached the action's stdout");
		assert.notInclude(stdout, token);
		assert.notInclude(stdout, "::add-mask::");
	});
});
