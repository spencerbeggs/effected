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

describe("GitFixture.envOver", () => {
	const hookEnv = {
		PATH: "/usr/bin",
		HOME: "/home/dev",
		GIT_DIR: "/hook/.git",
		GIT_INDEX_FILE: "/hook/.git/index",
		GIT_PREFIX: "sub/",
		GIT_WORK_TREE: "/hook",
		GIT_CONFIG_PARAMETERS: "'core.bare'='true'",
		GIT_SSH: "/bin/evil-ssh",
		GIT_EDITOR: "vim",
		GIT_AUTHOR_NAME: "Dev",
		UNSET: undefined,
	};

	it("keeps the base's own variables and drops undefined entries", () => {
		const env = GitFixture.envOver(hookEnv);
		assert.strictEqual(env.PATH, "/usr/bin");
		assert.strictEqual(env.HOME, "/home/dev");
		assert.notProperty(env, "UNSET");
	});

	it("removes an inherited repository variable, as runOptions unsets it", () => {
		const env = GitFixture.envOver(hookEnv);
		for (const name of ["GIT_DIR", "GIT_INDEX_FILE", "GIT_PREFIX", "GIT_WORK_TREE", "GIT_CONFIG_PARAMETERS"]) {
			assert.notProperty(env, name);
		}
		for (const name of GitFixture.runOptions.unset) assert.notProperty(env, name);
	});

	it("removes the host's ssh and editor overrides", () => {
		const env = GitFixture.envOver(hookEnv);
		assert.notProperty(env, "GIT_SSH");
		assert.notProperty(env, "GIT_EDITOR");
	});

	it("lays GitFixture.env over the rest, its fixed identity included", () => {
		const env = GitFixture.envOver(hookEnv);
		for (const [name, value] of Object.entries(GitFixture.env)) assert.strictEqual(env[name], value, name);
		assert.strictEqual(env.GIT_AUTHOR_NAME, GitFixture.env.GIT_AUTHOR_NAME);
	});

	it("an empty base is GitFixture.env itself", () => {
		assert.deepStrictEqual(GitFixture.envOver({}), { ...GitFixture.env });
	});

	describe("strict", () => {
		const host = {
			...hookEnv,
			GIT_TRACE: "1",
			GIT_CURL_VERBOSE: "1",
			Http_Proxy: "http://proxy:3128",
			https_proxy: "http://proxy:3128",
			no_proxy: "localhost",
		};

		it("without it, an unlisted GIT_ variable and a mixed-case proxy are inherited (the control)", () => {
			const env = GitFixture.envOver(host);
			assert.strictEqual(env.GIT_TRACE, "1");
			assert.strictEqual(env.Http_Proxy, "http://proxy:3128");
		});

		it("drops every inherited GIT_ and proxy variable and keeps the rest", () => {
			const env = GitFixture.envOver(host, { strict: true });
			for (const name of ["GIT_TRACE", "GIT_CURL_VERBOSE", "Http_Proxy"]) assert.notProperty(env, name);
			// The fixture sets these itself, so the host's values give way to its own.
			assert.strictEqual(env.no_proxy, GitFixture.env.no_proxy);
			for (const name of Object.keys(env)) {
				if (name.startsWith("GIT_")) assert.strictEqual(env[name], GitFixture.env[name], name);
			}
			assert.strictEqual(env.https_proxy, GitFixture.env.https_proxy);
			assert.strictEqual(env.PATH, "/usr/bin");
			assert.strictEqual(env.HOME, "/home/dev");
		});

		it("still lays GitFixture.env over the rest", () => {
			const env = GitFixture.envOver(host, { strict: true });
			for (const [name, value] of Object.entries(GitFixture.env)) assert.strictEqual(env[name], value, name);
		});
	});
});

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
