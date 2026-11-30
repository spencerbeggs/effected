// The isolated environment GitFixture hands to every fixture spawn and to Git's live layer, as a plain value:
// no git, no platform. The behaviour against a real git is in integration/GitFixture.int.test.ts.

import { assert, describe, it } from "@effect/vitest";
import { GitFixture } from "../src/testing.js";

const configEntries = (env: Readonly<Record<string, string>>): Record<string, string> => {
	const count = Number(env.GIT_CONFIG_COUNT);
	const out: Record<string, string> = {};
	for (let index = 0; index < count; index++) {
		out[env[`GIT_CONFIG_KEY_${index}`] ?? ""] = env[`GIT_CONFIG_VALUE_${index}`] ?? "";
	}
	return out;
};

describe("GitFixture.env", () => {
	it("ignores global and system config and fixes identity, dates, locale and prompts", () => {
		const env = GitFixture.env;
		assert.strictEqual(env.GIT_CONFIG_GLOBAL, "/dev/null");
		assert.strictEqual(env.GIT_CONFIG_NOSYSTEM, "1");
		assert.strictEqual(env.GIT_TERMINAL_PROMPT, "0");
		assert.strictEqual(env.LC_ALL, "C");
		assert.strictEqual(env.GIT_AUTHOR_NAME, env.GIT_COMMITTER_NAME);
		assert.strictEqual(env.GIT_AUTHOR_DATE, "@978307200 +0000");
		assert.strictEqual(env.GIT_COMMITTER_DATE, "@978307200 +0000");
	});

	it("clears proxies and points ssh at no config, in batch mode", () => {
		const env = GitFixture.env;
		for (const name of ["http_proxy", "https_proxy", "all_proxy", "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY"]) {
			assert.strictEqual(env[name], "", name);
		}
		assert.strictEqual(env.NO_PROXY, "*");
		assert.include(env.GIT_SSH_COMMAND ?? "", "-F /dev/null");
		assert.include(env.GIT_SSH_COMMAND ?? "", "BatchMode=yes");
	});

	it("carries protocol.file.allow and the other fixture config as GIT_CONFIG_COUNT entries", () => {
		assert.deepStrictEqual(configEntries(GitFixture.env), {
			"protocol.file.allow": "always",
			"commit.gpgsign": "false",
			"tag.gpgsign": "false",
			"init.defaultBranch": "main",
			"advice.detachedHead": "false",
			"core.excludesFile": "/dev/null",
			"core.attributesFile": "/dev/null",
		});
	});

	it("runOptions is the same environment, with no config or timeout of its own", () => {
		assert.deepStrictEqual(GitFixture.runOptions.env, GitFixture.env);
		assert.deepStrictEqual(Object.keys(GitFixture.runOptions).sort(), ["env", "unset"]);
	});

	it("allows the file transport alone, so a test can never reach a real host", () => {
		assert.strictEqual(GitFixture.env.GIT_ALLOW_PROTOCOL, "file");
		assert.strictEqual(GitFixture.runOptions.env.GIT_ALLOW_PROTOCOL, "file");
	});

	it("runOptions unsets git's repository variables, except the ones its env sets", () => {
		assert.include(GitFixture.runOptions.unset, "GIT_DIR");
		assert.include(GitFixture.runOptions.unset, "GIT_INDEX_FILE");
		assert.notInclude(GitFixture.runOptions.unset, "GIT_CONFIG_COUNT");
		for (const name of GitFixture.runOptions.unset) assert.notProperty(GitFixture.env, name);
	});
});

describe("GitFixture.runOptionsWith", () => {
	it("with no options is runOptions", () => {
		assert.deepStrictEqual(GitFixture.runOptionsWith(), GitFixture.runOptions);
		assert.deepStrictEqual(GitFixture.runOptionsWith({}), GitFixture.runOptions);
	});

	it("allowProtocol widens the transport list, colon-joined in order", () => {
		const options = GitFixture.runOptionsWith({ allowProtocol: ["file", "https", "ssh"] });
		assert.strictEqual(options.env.GIT_ALLOW_PROTOCOL, "file:https:ssh");
		assert.deepStrictEqual(options.unset, GitFixture.runOptions.unset);
		// Every other variable is the fixture's own.
		assert.deepStrictEqual({ ...options.env, GIT_ALLOW_PROTOCOL: "file" }, GitFixture.env);
	});

	it('"any" lifts the restriction: no GIT_ALLOW_PROTOCOL set, and an inherited one removed', () => {
		const options = GitFixture.runOptionsWith({ allowProtocol: "any" });
		assert.notProperty(options.env, "GIT_ALLOW_PROTOCOL");
		assert.include(options.unset, "GIT_ALLOW_PROTOCOL");
		assert.include(options.unset, "GIT_DIR");
	});

	it("a protocol name that is empty or holds a colon is a wiring mistake and throws", () => {
		for (const allowProtocol of [[""], ["file:https"], ["file", " "]]) {
			assert.throws(() => GitFixture.runOptionsWith({ allowProtocol }), RangeError);
		}
	});
});
