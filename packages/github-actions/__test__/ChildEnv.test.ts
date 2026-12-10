// The three traps ARE the test matrix. Each of these cost a real consumer a
// cross-OS matrix round or a review catch before the helper existed:
// (a) `env` without `extendEnv: true` silently strips the child's environment;
// (b) Windows inherits `Path`, and emitting `PATH` beside it leaves the winner
//     to Node's case-insensitive lexicographic-first dedupe — an undocumented
//     internal — so the helper must write THROUGH the inherited casing;
// (c) `.cmd` shims need `shell: true` since CVE-2024-27980.

import { assert, describe, it } from "@effect/vitest";
import type { RunnerFileName } from "../src/index.js";
import { ChildEnv } from "../src/index.js";

describe("ChildEnv", () => {
	describe("trap (a): the extendEnv pair", () => {
		it("answers env AND extendEnv: true as one value", () => {
			// The pair is the point: a caller spreading the whole answer cannot
			// forget the flag, and a mutant returning only `env` fails here.
			const answer = ChildEnv.prependPath(["/tools/bin"], { base: { PATH: "/usr/bin" }, platform: "linux" });
			assert.deepStrictEqual(answer, { env: { PATH: "/tools/bin:/usr/bin" }, extendEnv: true });
		});

		it("carries exactly one env entry — the additions, nothing restated", () => {
			// The DetachedProcess composition takes `.env` alone and merges it over
			// the parent itself; restating unrelated variables here would make that
			// merge clobber them with stale copies.
			const answer = ChildEnv.prependPath(["/tools/bin"], {
				base: { PATH: "/usr/bin", HOME: "/home/ci" },
				platform: "linux",
			});
			assert.deepStrictEqual(Object.keys(answer.env), ["PATH"]);
		});
	});

	describe("trap (b): the Windows casing write-through", () => {
		it("writes through an inherited `Path`, never emitting `PATH` beside it", () => {
			const answer = ChildEnv.prependPath(["D:\\tools"], {
				base: { Path: "C:\\Windows\\system32", SystemRoot: "C:\\Windows" },
				platform: "win32",
			});
			// The discriminating assertion: the KEY is the inherited spelling. A
			// mutant that hardcodes "PATH" produces two case-colliding entries in
			// the merged block and leaves the winner to Node's internals.
			assert.deepStrictEqual(answer.env, { Path: "D:\\tools;C:\\Windows\\system32" });
		});

		it("on win32 finds the key case-insensitively, whatever the casing", () => {
			assert.strictEqual(ChildEnv.pathKeyOf({ path: "/usr/bin" }, "win32"), "path");
			assert.strictEqual(ChildEnv.pathKeyOf({ Path: "x" }, "win32"), "Path");
			assert.strictEqual(ChildEnv.pathKeyOf({ PATH: "x" }, "win32"), "PATH");
			assert.strictEqual(ChildEnv.pathKeyOf({ HOME: "/home/ci" }, "win32"), "PATH");
			// The first spelling in the block wins on win32.
			assert.strictEqual(ChildEnv.pathKeyOf({ Path: "a", PATH: "b" }, "win32"), "Path");
		});

		it("off win32 answers exactly PATH, never another casing a POSIX child does not read", () => {
			// #1659: a case-insensitive lookup off win32 wrote the prepend to `Path`.
			for (const platform of ["linux", "darwin"]) {
				assert.strictEqual(ChildEnv.pathKeyOf({ Path: "x" }, platform), "PATH", platform);
				assert.strictEqual(ChildEnv.pathKeyOf({ path: "x" }, platform), "PATH", platform);
				assert.strictEqual(ChildEnv.pathKeyOf({ Path: "a", PATH: "b" }, platform), "PATH", platform);
				assert.strictEqual(ChildEnv.pathKeyOf({}, platform), "PATH", platform);
			}
		});

		it("off win32 a base holding only `Path` gets a fresh PATH, the `Path` untouched", () => {
			const answer = ChildEnv.prependPath(["/tools"], { base: { Path: "/elsewhere" }, platform: "linux" });
			assert.deepStrictEqual(answer.env, { PATH: "/tools" });
		});

		it("off win32 a `Path` listed before `PATH` is not the one prepended to", () => {
			const answer = ChildEnv.prependPath(["/tools"], {
				base: { Path: "/elsewhere", PATH: "/usr/bin" },
				platform: "linux",
			});
			assert.deepStrictEqual(answer.env, { PATH: "/tools:/usr/bin" });
		});

		it("uses the platform's delimiter: `;` on win32, `:` elsewhere", () => {
			const win = ChildEnv.prependPath(["a", "b"], { base: { Path: "c" }, platform: "win32" });
			assert.deepStrictEqual(win.env, { Path: "a;b;c" });
			const posix = ChildEnv.prependPath(["a", "b"], { base: { PATH: "c" }, platform: "darwin" });
			assert.deepStrictEqual(posix.env, { PATH: "a:b:c" });
		});
	});

	describe("trap (c): the win32 shell decision", () => {
		it("asks for a shell on win32 only", () => {
			// `.cmd` shims cannot be spawned directly since CVE-2024-27980; POSIX
			// gets no shell, which would only add a quoting hazard.
			assert.isTrue(ChildEnv.needsShell("win32"));
			assert.isFalse(ChildEnv.needsShell("linux"));
			assert.isFalse(ChildEnv.needsShell("darwin"));
		});
	});

	describe("the prepend itself", () => {
		it("keeps the caller's order — the first directory wins name collisions", () => {
			const answer = ChildEnv.prependPath(["/pm/shims", "/runtime/bin"], {
				base: { PATH: "/usr/bin" },
				platform: "linux",
			});
			assert.deepStrictEqual(answer.env, { PATH: "/pm/shims:/runtime/bin:/usr/bin" });
		});

		it("appends nothing for an absent or empty inherited PATH — no empty trailing entry", () => {
			// A trailing delimiter is an empty PATH entry, which both platforms
			// historically read as "the current directory" — an injection, not a
			// tidiness issue.
			assert.deepStrictEqual(ChildEnv.prependPath(["/tools"], { base: {}, platform: "linux" }).env, {
				PATH: "/tools",
			});
			assert.deepStrictEqual(ChildEnv.prependPath(["/tools"], { base: { PATH: "" }, platform: "linux" }).env, {
				PATH: "/tools",
			});
		});
	});

	describe("withhold: a child environment built by removal", () => {
		const RUNNER = {
			PATH: "/usr/bin",
			HOME: "/home/runner",
			GITHUB_WORKSPACE: "/work",
			INPUT_TOKEN: "ghs_secret",
			"INPUT_NOT-DECLARED": "x",
			STATE_isPost: "true",
			ACTIONS_RUNTIME_TOKEN: "jwt",
			ACTIONS_RUNTIME_URL: "https://pipelines.example/",
			ACTIONS_CACHE_URL: "https://cache.example/",
			ACTIONS_RESULTS_URL: "https://results.example/",
			ACTIONS_ID_TOKEN_REQUEST_TOKEN: "jwt",
			ACTIONS_ID_TOKEN_REQUEST_URL: "https://oidc.example/",
		};

		it("answers the whole environment AND extendEnv: false as one value", () => {
			// The pair is the point: under `extendEnv: true` the spawner merges the
			// parent's block back in and every withheld variable returns with it.
			const answer = ChildEnv.withhold({ KEEP: "1", DROP: "2" }, { names: ["DROP"], platform: "linux" });
			assert.deepStrictEqual(answer, { env: { KEEP: "1" }, extendEnv: false });
		});

		it("actionPrivate leaves a runner block with nothing the runner set for the action alone", () => {
			const answer = ChildEnv.withhold(RUNNER, { ...ChildEnv.actionPrivate, platform: "linux" });
			assert.deepStrictEqual(answer.env, { PATH: "/usr/bin", HOME: "/home/runner", GITHUB_WORKSPACE: "/work" });
		});

		it("removes the name rather than blanking it", () => {
			// The difference from an `extendEnv: true` override to "": a child
			// testing whether the name is set must not find it.
			const answer = ChildEnv.withhold(RUNNER, { ...ChildEnv.actionPrivate, platform: "linux" });
			assert.isFalse("ACTIONS_RUNTIME_TOKEN" in answer.env);
			assert.isFalse("INPUT_TOKEN" in answer.env);
		});

		it("a prefix reaches names the caller never listed", () => {
			const answer = ChildEnv.withhold(
				{ INPUT_A: "1", INPUT_B: "2", INPUTS: "kept" },
				{ prefixes: ["INPUT_"], platform: "linux" },
			);
			assert.deepStrictEqual(answer.env, { INPUTS: "kept" });
		});

		it("a name matches whole, never as a prefix", () => {
			const answer = ChildEnv.withhold(
				{ NPM_TOKEN: "s", NPM_TOKEN_FILE: "/f" },
				{ names: ["NPM_TOKEN"], platform: "linux" },
			);
			assert.deepStrictEqual(answer.env, { NPM_TOKEN_FILE: "/f" });
		});

		it("matches exactly off win32: input_file is not an INPUT_ variable", () => {
			const base = { input_file: "a.txt", npm_token: "kept", INPUT_FILE: "b.txt" };
			const answer = ChildEnv.withhold(base, { names: ["NPM_TOKEN"], prefixes: ["INPUT_"], platform: "linux" });
			assert.deepStrictEqual(answer.env, { input_file: "a.txt", npm_token: "kept" });
		});

		it("matches whatever the casing on win32, where a child's lookup is case-insensitive", () => {
			const base = { Path: "C:\\bin", npm_token: "s", Input_File: "a.txt", input_other: "b" };
			const answer = ChildEnv.withhold(base, { names: ["NPM_TOKEN"], prefixes: ["INPUT_"], platform: "win32" });
			assert.deepStrictEqual(answer.env, { Path: "C:\\bin" });
		});

		it("carries an empty value and drops an undefined one", () => {
			const answer = ChildEnv.withhold({ EMPTY: "", GONE: undefined, SET: "v" }, { platform: "linux" });
			assert.deepStrictEqual(answer.env, { EMPTY: "", SET: "v" });
			assert.isFalse("GONE" in answer.env);
		});

		it("withholds nothing when given nothing to withhold", () => {
			assert.deepStrictEqual(ChildEnv.withhold({ A: "1" }, { platform: "linux" }).env, { A: "1" });
		});

		it("carries a variable named __proto__ as an own entry", () => {
			const base = Object.fromEntries([
				["__proto__", "v"],
				["A", "1"],
			]);
			const answer = ChildEnv.withhold(base, { platform: "linux" });
			assert.deepStrictEqual(Object.keys(answer.env).sort(), ["A", "__proto__"]);
			assert.strictEqual(Object.getPrototypeOf(answer.env), Object.prototype);
		});

		it("does not mutate the base", () => {
			const base = { A: "1", DROP: "2" };
			ChildEnv.withhold(base, { names: ["DROP"], platform: "linux" });
			assert.deepStrictEqual(base, { A: "1", DROP: "2" });
		});

		it("composes with prependPath in one call through set, keeping extendEnv: false", () => {
			const answer = ChildEnv.withhold(RUNNER, {
				...ChildEnv.actionPrivate,
				platform: "linux",
				set: ChildEnv.prependPath(["/tools"], { base: RUNNER, platform: "linux" }).env,
			});
			assert.deepStrictEqual(answer, {
				env: { PATH: "/tools:/usr/bin", HOME: "/home/runner", GITHUB_WORKSPACE: "/work" },
				extendEnv: false,
			});
		});

		it("a win32 prepend over an inherited Path writes through it, with no PATH beside it", () => {
			const base = { Path: "C:\\bin", INPUT_X: "1" };
			const answer = ChildEnv.withhold(base, {
				...ChildEnv.actionPrivate,
				platform: "win32",
				set: ChildEnv.prependPath(["D:\\tools"], { base, platform: "win32" }).env,
			});
			assert.deepStrictEqual(answer, { env: { Path: "D:\\tools;C:\\bin" }, extendEnv: false });
		});
	});

	describe("withhold's set: additions over the withheld environment", () => {
		it("adds a new variable and replaces a kept one, extendEnv staying false", () => {
			for (const platform of ["linux", "win32"]) {
				const answer = ChildEnv.withhold({ A: "1", B: "2" }, { platform, set: { B: "two", C: "3" } });
				assert.deepStrictEqual(answer, { env: { A: "1", B: "two", C: "3" }, extendEnv: false }, platform);
			}
		});

		it("an undefined value removes the variable, and leaves an absent one absent", () => {
			for (const platform of ["linux", "win32"]) {
				const answer = ChildEnv.withhold({ A: "1", B: "2" }, { platform, set: { B: undefined, Z: undefined } });
				assert.deepStrictEqual(answer, { env: { A: "1" }, extendEnv: false }, platform);
				assert.isFalse("B" in answer.env);
				assert.isFalse("Z" in answer.env);
			}
		});

		it("re-grants a withheld name: set is applied after the removal", () => {
			for (const platform of ["linux", "win32"]) {
				const answer = ChildEnv.withhold(
					{ NPM_TOKEN: "inherited", INPUT_TOKEN: "x", KEEP: "1" },
					{ names: ["NPM_TOKEN"], prefixes: ["INPUT_"], platform, set: { NPM_TOKEN: "granted", INPUT_ONE: "y" } },
				);
				assert.deepStrictEqual(answer.env, { KEEP: "1", NPM_TOKEN: "granted", INPUT_ONE: "y" }, platform);
			}
		});

		it("on win32 a case-different addition replaces the kept variable under the kept spelling", () => {
			const answer = ChildEnv.withhold(
				{ Path: "C:\\bin", Home: "C:\\u" },
				{ platform: "win32", set: { PATH: "D:\\x" } },
			);
			assert.deepStrictEqual(answer, { env: { Path: "D:\\x", Home: "C:\\u" }, extendEnv: false });
		});

		it("on win32 setting a name collapses every spelling of it into one entry", () => {
			const answer = ChildEnv.withhold(
				{ Path: "a", A: "1", PATH: "b", path: "c" },
				{ platform: "win32", set: { pAtH: "z" } },
			);
			assert.deepStrictEqual(answer.env, { Path: "z", A: "1" });
		});

		it("on win32 an undefined addition removes every spelling", () => {
			const answer = ChildEnv.withhold(
				{ Path: "a", PATH: "b", A: "1" },
				{ platform: "win32", set: { path: undefined } },
			);
			assert.deepStrictEqual(answer.env, { A: "1" });
		});

		it("on win32 two additions differing in case: the later value wins, under the first spelling", () => {
			const answer = ChildEnv.withhold({}, { platform: "win32", set: { Foo: "1", FOO: "2" } });
			assert.deepStrictEqual(answer.env, { Foo: "2" });
		});

		it("off win32 names match exactly: a case-different addition is a second variable", () => {
			const answer = ChildEnv.withhold({ Path: "a" }, { platform: "linux", set: { PATH: "b", path: undefined } });
			assert.deepStrictEqual(answer.env, { Path: "a", PATH: "b" });
		});

		it("carries an addition named __proto__ as an own entry", () => {
			const answer = ChildEnv.withhold({}, { platform: "linux", set: Object.fromEntries([["__proto__", "v"]]) });
			assert.deepStrictEqual(Object.keys(answer.env), ["__proto__"]);
		});

		it("does not mutate the additions", () => {
			const set = { A: "1", B: undefined };
			ChildEnv.withhold({ B: "2" }, { platform: "win32", set });
			assert.deepStrictEqual(set, { A: "1", B: undefined });
		});
	});

	describe("withhold's prependPath: withhold and prepend in one call", () => {
		const RUNNER = {
			PATH: "/usr/bin",
			HOME: "/home/runner",
			INPUT_TOKEN: "ghs_secret",
			ACTIONS_RUNTIME_TOKEN: "jwt",
		};

		it("POSIX: prepends in order with `:` and keeps the rest of the base", () => {
			const answer = ChildEnv.withhold(RUNNER, {
				...ChildEnv.actionPrivate,
				platform: "linux",
				prependPath: ["/a", "/b"],
			});
			assert.deepStrictEqual(answer, { env: { PATH: "/a:/b:/usr/bin", HOME: "/home/runner" }, extendEnv: false });
		});

		it("win32: prepends with `;` through the inherited `Path`, with no PATH beside it", () => {
			const base = { Path: "C:\\bin", HOME: "C:\\u", INPUT_X: "1" };
			const answer = ChildEnv.withhold(base, {
				...ChildEnv.actionPrivate,
				platform: "win32",
				prependPath: ["D:\\t", "E:\\u"],
			});
			assert.deepStrictEqual(answer, { env: { Path: "D:\\t;E:\\u;C:\\bin", HOME: "C:\\u" }, extendEnv: false });
		});

		it("matches the two-step composition through set exactly", () => {
			for (const platform of ["linux", "win32"]) {
				const base = { Path: "/p", PATH: "/q", HOME: "/h", INPUT_X: "1" };
				const once = ChildEnv.withhold(base, { ...ChildEnv.actionPrivate, platform, prependPath: ["/t"] });
				const twice = ChildEnv.withhold(base, {
					...ChildEnv.actionPrivate,
					platform,
					set: ChildEnv.prependPath(["/t"], { base, platform }).env,
				});
				assert.deepStrictEqual(once, twice, platform);
			}
		});

		it("a PATH in set is the value prepended to", () => {
			const posix = ChildEnv.withhold(RUNNER, { platform: "linux", set: { PATH: "/x" }, prependPath: ["/t"] });
			assert.strictEqual(posix.env.PATH, "/t:/x");
			const win = ChildEnv.withhold(
				{ Path: "C:\\bin", A: "1" },
				{ platform: "win32", set: { PATH: "D:\\x" }, prependPath: ["T:\\t"] },
			);
			assert.deepStrictEqual(win.env, { Path: "T:\\t;D:\\x", A: "1" });
		});

		it("a PATH removed by set gives the directories alone", () => {
			for (const platform of ["linux", "win32"]) {
				const answer = ChildEnv.withhold(RUNNER, { platform, set: { PATH: undefined }, prependPath: ["/t"] });
				assert.strictEqual(answer.env.PATH, "/t", platform);
			}
		});

		it("off win32 a base holding only `Path` keeps it and gains a PATH of the directories alone", () => {
			const answer = ChildEnv.withhold({ Path: "/elsewhere", HOME: "/h" }, { platform: "linux", prependPath: ["/t"] });
			assert.deepStrictEqual(answer, { env: { Path: "/elsewhere", HOME: "/h", PATH: "/t" }, extendEnv: false });
		});

		it("off win32 a `Path` before `PATH` is carried verbatim and the prepend goes to PATH", () => {
			const answer = ChildEnv.withhold(
				{ Path: "/elsewhere", PATH: "/usr/bin" },
				{ platform: "darwin", prependPath: ["/t"] },
			);
			assert.deepStrictEqual(answer, { env: { Path: "/elsewhere", PATH: "/t:/usr/bin" }, extendEnv: false });
		});

		it("a base with no PATH gives the directories alone, with no empty trailing entry", () => {
			const posix = ChildEnv.withhold({ HOME: "/h" }, { platform: "linux", prependPath: ["/a", "/b"] });
			assert.deepStrictEqual(posix, { env: { HOME: "/h", PATH: "/a:/b" }, extendEnv: false });
			const win = ChildEnv.withhold({ HOME: "C:\\u" }, { platform: "win32", prependPath: ["A:\\a", "B:\\b"] });
			assert.deepStrictEqual(win, { env: { HOME: "C:\\u", PATH: "A:\\a;B:\\b" }, extendEnv: false });
		});

		it("a PATH withheld by name gives the directories alone", () => {
			const answer = ChildEnv.withhold(RUNNER, { names: ["PATH"], platform: "linux", prependPath: ["/t"] });
			assert.deepStrictEqual(answer.env, {
				HOME: "/home/runner",
				INPUT_TOKEN: "ghs_secret",
				ACTIONS_RUNTIME_TOKEN: "jwt",
				PATH: "/t",
			});
		});

		it("an empty list changes nothing", () => {
			for (const platform of ["linux", "win32"]) {
				assert.deepStrictEqual(
					ChildEnv.withhold(RUNNER, { platform, prependPath: [] }),
					ChildEnv.withhold(RUNNER, { platform }),
					platform,
				);
			}
		});

		it("does not mutate the directories", () => {
			const dirs = ["/a", "/b"];
			ChildEnv.withhold(RUNNER, { platform: "linux", prependPath: dirs });
			assert.deepStrictEqual(dirs, ["/a", "/b"]);
		});
	});

	describe("withhold's prependBasePath: prepend before set, so a PATH in set wins", () => {
		const RUNNER = { PATH: "/usr/bin", HOME: "/home/runner", INPUT_TOKEN: "ghs_secret" };

		it("with no PATH in set, prepends to the PATH left after the removal", () => {
			const answer = ChildEnv.withhold(RUNNER, {
				...ChildEnv.actionPrivate,
				platform: "linux",
				prependBasePath: ["/a", "/b"],
			});
			assert.deepStrictEqual(answer, { env: { PATH: "/a:/b:/usr/bin", HOME: "/home/runner" }, extendEnv: false });
		});

		it("a PATH in set replaces the prepended PATH whole, where prependPath would prepend to it", () => {
			const base = ChildEnv.withhold(RUNNER, { platform: "linux", set: { PATH: "/own" }, prependBasePath: ["/t"] });
			assert.strictEqual(base.env.PATH, "/own");
			// The control: the same call through `prependPath` keeps its documented order, set first.
			const last = ChildEnv.withhold(RUNNER, { platform: "linux", set: { PATH: "/own" }, prependPath: ["/t"] });
			assert.strictEqual(last.env.PATH, "/t:/own");
		});

		it("win32: writes through the inherited `Path`, and a `PATH` in set replaces it under that spelling", () => {
			const base = { Path: "C:\\bin", HOME: "C:\\u" };
			const prepended = ChildEnv.withhold(base, { platform: "win32", prependBasePath: ["D:\\t"] });
			assert.deepStrictEqual(prepended.env, { Path: "D:\\t;C:\\bin", HOME: "C:\\u" });
			const replaced = ChildEnv.withhold(base, {
				platform: "win32",
				set: { PATH: "E:\\own" },
				prependBasePath: ["D:\\t"],
			});
			assert.deepStrictEqual(replaced.env, { Path: "E:\\own", HOME: "C:\\u" });
		});

		it("a PATH withheld by name gives the directories alone, and set may still replace them", () => {
			assert.strictEqual(
				ChildEnv.withhold(RUNNER, { names: ["PATH"], platform: "linux", prependBasePath: ["/t"] }).env.PATH,
				"/t",
			);
		});

		it("composes with prependPath: the base prepend, then set, then prependPath", () => {
			const answer = ChildEnv.withhold(RUNNER, {
				platform: "linux",
				prependBasePath: ["/base"],
				prependPath: ["/last"],
			});
			assert.strictEqual(answer.env.PATH, "/last:/base:/usr/bin");
		});

		it("an empty list changes nothing", () => {
			assert.deepStrictEqual(
				ChildEnv.withhold(RUNNER, { platform: "linux", prependBasePath: [] }),
				ChildEnv.withhold(RUNNER, { platform: "linux" }),
			);
		});
	});

	describe("runnerFiles", () => {
		it("names the runner's seven per-step command files", () => {
			assert.sameMembers(
				[...ChildEnv.runnerFiles],
				[
					"GITHUB_OUTPUT",
					"GITHUB_ENV",
					"GITHUB_PATH",
					"GITHUB_STATE",
					"GITHUB_STEP_SUMMARY",
					"GITHUB_ARTIFACTS",
					"GITHUB_ARTIFACTS_LIST",
				],
			);
		});

		it("is exactly the names RunnerFileName admits, so the type and the list cannot drift", () => {
			// A record literal: a union member missing here, or a key outside the union, fails the typecheck.
			const every: Record<RunnerFileName, true> = {
				GITHUB_OUTPUT: true,
				GITHUB_ENV: true,
				GITHUB_PATH: true,
				GITHUB_STATE: true,
				GITHUB_STEP_SUMMARY: true,
				GITHUB_ARTIFACTS: true,
				GITHUB_ARTIFACTS_LIST: true,
			};
			assert.sameMembers([...ChildEnv.runnerFiles], Object.keys(every));
		});

		it("is not part of actionPrivate, and composes with it into one withheld set", () => {
			for (const name of ChildEnv.runnerFiles) assert.notInclude(ChildEnv.actionPrivate.names, name);
			const base = { GITHUB_OUTPUT: "/f/out", GITHUB_STEP_SUMMARY: "/f/sum", GITHUB_WORKSPACE: "/w", INPUT_A: "1" };
			const answer = ChildEnv.withhold(base, {
				names: [...ChildEnv.actionPrivate.names, ...ChildEnv.runnerFiles],
				prefixes: ChildEnv.actionPrivate.prefixes,
				platform: "linux",
			});
			assert.deepStrictEqual(answer, { env: { GITHUB_WORKSPACE: "/w" }, extendEnv: false });
		});
	});

	describe("actionAndStepPrivate", () => {
		it("is actionPrivate's names then runnerFiles, with actionPrivate's prefixes", () => {
			assert.deepStrictEqual(ChildEnv.actionAndStepPrivate, {
				names: [...ChildEnv.actionPrivate.names, ...ChildEnv.runnerFiles],
				prefixes: [...ChildEnv.actionPrivate.prefixes],
			});
		});

		it("withholds the step's command files that actionPrivate alone leaves writable", () => {
			const base = {
				PATH: "/usr/bin",
				GITHUB_OUTPUT: "/f/out",
				GITHUB_ENV: "/f/env",
				GITHUB_PATH: "/f/path",
				GITHUB_STATE: "/f/state",
				GITHUB_STEP_SUMMARY: "/f/sum",
				ACTIONS_RUNTIME_TOKEN: "jwt",
				INPUT_TOKEN: "ghs_secret",
				STATE_isPost: "true",
			};
			const privateOnly = ChildEnv.withhold(base, { ...ChildEnv.actionPrivate, platform: "linux" });
			assert.deepStrictEqual(Object.keys(privateOnly.env).sort(), [
				"GITHUB_ENV",
				"GITHUB_OUTPUT",
				"GITHUB_PATH",
				"GITHUB_STATE",
				"GITHUB_STEP_SUMMARY",
				"PATH",
			]);
			const answer = ChildEnv.withhold(base, { ...ChildEnv.actionAndStepPrivate, platform: "linux" });
			assert.deepStrictEqual(answer, { env: { PATH: "/usr/bin" }, extendEnv: false });
		});
	});
});
