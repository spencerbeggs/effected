import { assert, describe, it } from "@effect/vitest";
import { isUntrusted, mergeRunOptions, untrustedMode } from "../src/GitRunOptions.js";
import { pinRefusedRepositoryKeys } from "../src/internal/allowList.js";

describe("untrustedMode", () => {
	it("reads off, the allow-list and pins alone from every untrusted value", () => {
		assert.strictEqual(untrustedMode(undefined), "off");
		assert.strictEqual(untrustedMode(false), "off");
		assert.strictEqual(untrustedMode(true), "refuse");
		assert.strictEqual(untrustedMode({}), "refuse");
		assert.strictEqual(untrustedMode({ reuse: "scope" }), "refuse");
		assert.strictEqual(untrustedMode({ repositoryConfig: "refuse" }), "refuse");
		assert.strictEqual(untrustedMode({ repositoryConfig: "pin" }), "pin");
		assert.strictEqual(untrustedMode({ reuse: "scope", repositoryConfig: "pin" }), "pin");
		assert.isTrue(isUntrusted({ repositoryConfig: "pin" }));
	});
});

describe("mergeRunOptions: a nested scope never relaxes the first layer", () => {
	const pin = { untrusted: { repositoryConfig: "pin" } } as const;
	it("keeps pins alone only while every scope that turns the mode on asks for them", () => {
		assert.deepStrictEqual(mergeRunOptions(pin, {}).untrusted, { repositoryConfig: "pin" });
		assert.deepStrictEqual(mergeRunOptions({}, pin).untrusted, { repositoryConfig: "pin" });
		assert.deepStrictEqual(mergeRunOptions(pin, { untrusted: false }).untrusted, { repositoryConfig: "pin" });
		assert.deepStrictEqual(mergeRunOptions(pin, pin).untrusted, { repositoryConfig: "pin" });
	});
	it("restores the allow-list when either scope asks for it", () => {
		assert.strictEqual(mergeRunOptions(pin, { untrusted: true }).untrusted, true);
		assert.strictEqual(mergeRunOptions({ untrusted: true }, pin).untrusted, true);
		assert.strictEqual(mergeRunOptions(pin, { untrusted: { reuse: "scope" } }).untrusted, true);
	});
	it("stays off when no scope turns it on", () => {
		assert.isUndefined(mergeRunOptions({}, { untrusted: false }).untrusted);
	});
});

describe("pinRefusedRepositoryKeys", () => {
	it("refuses include directives and core.sshCommand in the repository's own scopes alone", () => {
		const refused = pinRefusedRepositoryKeys([
			{ scope: "local", key: "include.path", value: "x" },
			{ scope: "worktree", key: "includeif.onbranch:main.path", value: "y" },
			{ scope: "local", key: "core.sshcommand", value: "ssh" },
			{ scope: "local", key: "commit.template", value: "t" },
			{ scope: "local", key: "core.fsmonitor", value: "hook" },
			{ scope: "global", key: "include.path", value: "z" },
			{ scope: "global", key: "core.sshcommand", value: "ssh" },
			{ scope: "local", key: "include.path", value: "again" },
		]);
		assert.deepStrictEqual(refused, ["core.sshcommand", "include.path", "includeif.onbranch:main.path"]);
	});
});
