// `effected action build` as `bin.ts` runs it, under `CliRuntime.main`, over real temporary directories because rolldown
// bundles on the real disk.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import type { TestContext } from "@effect/vitest";
import { assert, describe, it } from "@effect/vitest";
import { CliUiTest } from "@effected/cli-kit/ui/testing";
import { Cause, ConfigProvider, Effect, Exit, Fiber, Layer, Runtime } from "effect";
import { TestConsole } from "effect/testing";
import { run } from "../src/main.js";
import type { Ttys } from "./schema/harness.js";
import { environment } from "./schema/harness.js";
import { requireFileEvents } from "./support/file-events.js";

const GOOD: Readonly<Record<string, string>> = {
	"package.json": JSON.stringify({ name: "action", version: "1.0.0" }),
	"effected.toml": '[action.entries]\nmain = "src/main.ts"\n',
	"action.yml":
		"name: test\ndescription: d\nruns:\n  using: node24\n  main: dist/main.js\nbranding:\n  icon: zap\n  color: blue\n",
	"src/main.ts": 'console.log("main");\n',
};

const Live = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer);

const cli = (
	args: ReadonlyArray<string>,
	files: Readonly<Record<string, string | null>> = GOOD,
	env: Readonly<Record<string, string>> = {},
	ci = false,
	sub = "",
) =>
	Effect.acquireUseRelease(
		Effect.sync(() => {
			const cwd = mkdtempSync(join(tmpdir(), "effected-action-cli-"));
			for (const [name, source] of Object.entries(files)) {
				if (source === null) continue;
				mkdirSync(dirname(join(cwd, name)), { recursive: true });
				writeFileSync(join(cwd, name), source);
			}
			return cwd;
		}),
		(cwd) =>
			Effect.gen(function* () {
				const exit = yield* Effect.exit(
					run({}, { cwd: join(cwd, sub), ci }, environment(["action", "build", ...args], Live)).pipe(
						Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env: { ...env } }))),
					),
				);
				const code = Exit.isFailure(exit) ? Runtime.getErrorExitCode(Cause.squash(exit.cause)) : 0;
				const outText = (yield* TestConsole.logLines).map(String).join("\n");
				const errText = (yield* TestConsole.errorLines).map(String).join("\n");
				// The package's own outputs sit under `sub`; a workspace-based persist lands at the workspace root.
				const pkg = join(cwd, sub);
				return {
					code,
					cwd,
					outText,
					errText,
					out: outText === "" ? [] : outText.split("\n"),
					dist: readdirSafe(join(pkg, "dist")),
					local: readdirSafe(join(pkg, ".github/actions/local/dist")),
					staging: readdirSafe(join(pkg, ".action-staging")),
					persisted: readdirSafe(join(cwd, ".github/actions", basename(pkg))),
				};
			}),
		(cwd) => Effect.sync(() => rmSync(cwd, { recursive: true, force: true })),
	);

const readdirSafe = (path: string): ReadonlyArray<string> => {
	try {
		return readdirSync(path);
	} catch {
		return [];
	}
};

const TERMINAL: Ttys = { stdin: true, stdout: true, stderr: true };

/** One build under a fake terminal, or piped: how often a frame mounted, and what the terminal ended up holding. */
const watched = (ttys: Ttys) =>
	Effect.gen(function* () {
		const ui = yield* CliUiTest.session({ columns: 120 });
		const cwd = yield* Effect.acquireRelease(
			Effect.sync(() => {
				const dir = mkdtempSync(join(tmpdir(), "effected-action-cli-"));
				for (const [name, source] of Object.entries(GOOD)) {
					mkdirSync(dirname(join(dir, name)), { recursive: true });
					writeFileSync(join(dir, name), source);
				}
				return dir;
			}),
			(dir) => Effect.sync(() => rmSync(dir, { recursive: true, force: true })),
		);
		yield* run({}, { cwd, ci: false }, environment(["action", "build"], Live, ttys)).pipe(
			Effect.provide(ui.layer),
			Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env: { TERM: "xterm-256color" } }))),
		);
		return { mounts: yield* ui.mounts, transcript: yield* ui.transcript, stdout: yield* ui.stdout };
	}).pipe(Effect.scoped);

describe("effected action build", () => {
	it.effect("on a terminal the build is one settled frame, with the verdict alone below it", () =>
		Effect.gen(function* () {
			const { mounts, transcript, stdout } = yield* watched(TERMINAL);
			assert.strictEqual(mounts, 1);
			const both = `${transcript}\n${stdout}`.split("\n");
			for (const row of [/^effected action build /, /^✓ validate /, /^✓ import check /, /^✓ persist /]) {
				assert.lengthOf(
					both.filter((line) => row.test(line)),
					1,
					`${row} in ${both.join("\n")}`,
				);
			}
			assert.match(transcript, /^effected action build action\n/);
			assert.lengthOf(stdout.trimEnd().split("\n"), 1, stdout);
			assert.include(stdout, "built 1 entry in ");
		}),
	);

	it.effect("control: piped, the same build mounts no frame and prints its rows", () =>
		Effect.gen(function* () {
			const { mounts, transcript, stdout } = yield* watched({});
			assert.strictEqual(mounts, 0);
			assert.strictEqual(transcript, "");
			assert.match(stdout, /^✓ validate /m);
		}),
	);

	const nested = (files: Readonly<Record<string, string>>): Readonly<Record<string, string>> => ({
		"package.json": JSON.stringify({ name: "root", private: true }),
		"pnpm-workspace.yaml": 'packages:\n  - "actions/*"\n',
		...Object.fromEntries(Object.entries(files).map(([name, source]) => [`actions/one/${name}`, source])),
	});
	const WORKSPACE_LOCAL = nested({
		...GOOD,
		"effected.toml":
			'[action.entries]\nmain = "src/main.ts"\n[action.persistLocal]\nbase = "workspace"\ndist = false\n',
	});

	it.effect("--check with --watch exits 64 before any build", () =>
		Effect.gen(function* () {
			const { code, errText, dist, local } = yield* cli(["--check", "--watch"]);
			assert.strictEqual(code, 64);
			assert.include(errText, "--watch");
			assert.deepStrictEqual(dist, []);
			assert.deepStrictEqual(local, []);
		}),
	);

	it.effect("--check with --no-persist exits 64 before any build", () =>
		Effect.gen(function* () {
			const { code, errText, dist } = yield* cli(["--check", "--no-persist"]);
			assert.strictEqual(code, 64);
			assert.include(errText, "--no-persist");
			assert.deepStrictEqual(dist, []);
		}),
	);

	it.effect("--check with persistLocal disabled exits 64", () =>
		Effect.gen(function* () {
			const { code } = yield* cli(["--check"], {
				...GOOD,
				"effected.toml": '[action.entries]\nmain = "src/main.ts"\n[action.persistLocal]\nenabled = false\n',
			});
			assert.strictEqual(code, 64);
		}),
	);

	it.effect("--no-persist with dist = false exits 64 and builds nothing", () =>
		Effect.gen(function* () {
			const { code, errText, dist, staging, persisted } = yield* cli(
				["--no-persist"],
				WORKSPACE_LOCAL,
				{},
				false,
				"actions/one",
			);
			assert.strictEqual(code, 64);
			assert.include(errText, "dist");
			assert.deepStrictEqual(dist, []);
			assert.deepStrictEqual(staging, []);
			assert.deepStrictEqual(persisted, []);
		}),
	);

	it.effect("a persist path outside the workspace exits 2", () =>
		Effect.gen(function* () {
			const { code, errText } = yield* cli(
				[],
				nested({
					...GOOD,
					"effected.toml":
						'[action.entries]\nmain = "src/main.ts"\n[action.persistLocal]\nbase = "workspace"\npath = "../../../outside"\n',
				}),
				{},
				false,
				"actions/one",
			);
			assert.strictEqual(code, 2);
			assert.include(errText, "outside the workspace");
		}),
	);

	it.effect("--check on a never-persisted action exits 1 and lists each drift in the human report", () =>
		Effect.gen(function* () {
			const { code, outText, errText, dist, local } = yield* cli(["--human", "--check"]);
			assert.strictEqual(code, 1);
			assert.include(errText, "differing from the committed build");
			assert.match(outText, /^effected action build --check action {2}\d{4}-/);
			assert.match(outText, /^check\n(?: {2}.*\n)* {2}persisted {2}missing {2}dist\/main\.js$/m);
			assert.include(outText, "\nrebuild and commit: effected action build\n");
			assert.match(outText, /check failed in [\d.]+m?s: \d+ files differ from the committed build$/);
			assert.deepStrictEqual(local, []);
			assert.notInclude(dist, "main.js");
		}),
	);

	it.effect("--check carries the drift in --format json", () =>
		Effect.gen(function* () {
			const { code, outText } = yield* cli(["--format", "json", "--check"]);
			assert.strictEqual(code, 1);
			const document = JSON.parse(outText) as {
				readonly verdict: string;
				readonly result: { readonly drift: ReadonlyArray<{ readonly target: string; readonly kind: string }> };
			};
			assert.strictEqual(document.verdict, "failed");
			assert.isTrue(document.result.drift.some((entry) => entry.target === "persisted" && entry.kind === "missing"));
		}),
	);

	it.effect("exits 0, prints one line per entry and the total, and persists", () =>
		Effect.gen(function* () {
			const { code, out, errText, dist, local } = yield* cli(["--human"]);
			assert.strictEqual(code, 0, errText);
			assert.match(out[0] ?? "", /^effected action build action {2}\d{4}-\d\d-\d\dT/);
			assert.match(out[1] ?? "", /^\S+ validate {2}action\.yml$/);
			assert.match(out[2] ?? "", /^\S+ action {2}main [\d.]+m?s {2}\d+ B {2}gzip \d+ B$/);
			assert.match(out[3] ?? "", /^\S+ import check {2}1 entry loads$/);
			assert.match(out[4] ?? "", /^\S+ persist {2}\.github\/actions\/local$/);
			assert.match(out[5] ?? "", /^\S+ built 1 entry in [\d.]+m?s: 0 errors, 0 warnings$/);
			assert.lengthOf(out, 6);
			assert.include(dist, "main.js");
			assert.include(local, "main.js");
		}),
	);

	it.effect("--no-persist leaves the local action directory alone", () =>
		Effect.gen(function* () {
			const { code, errText, dist, local } = yield* cli(["--human", "--no-persist"]);
			assert.strictEqual(code, 0, errText);
			assert.include(dist, "main.js");
			assert.deepStrictEqual(local, []);
		}),
	);

	it.effect("prints validation warnings first, as code: message", () =>
		Effect.gen(function* () {
			const { code, out, errText } = yield* cli(["--human", "--no-persist"], { ...GOOD, "action.yml": null });
			assert.strictEqual(code, 0, errText);
			assert.match(out[1] ?? "", /^\S+ validate {2}action\.yml {2}1 warning$/);
			assert.isTrue(
				out.some((line) => /^warn {2}(?:\S+ {2})?ACTION_YML_MISSING {2}action\.yml not found$/.test(line)),
				out.join("\n"),
			);
			assert.match(out.at(-1) ?? "", /built 1 entry in [\d.]+m?s: 0 errors, 1 warning$/);
		}),
	);

	it.effect("--no-validate skips validation", () =>
		Effect.gen(function* () {
			const { code, errText, outText } = yield* cli(["--human", "--no-validate", "--no-persist"], {
				...GOOD,
				"action.yml": "name: [unclosed\n",
			});
			assert.strictEqual(code, 0, errText);
			assert.notInclude(outText, "ACTION_YML");
		}),
	);

	it.effect("a validation error exits 1, printing it and saying how many", () =>
		Effect.gen(function* () {
			const { code, outText, errText, dist } = yield* cli(["--human"], { ...GOOD, "action.yml": "name: [unclosed\n" });
			assert.strictEqual(code, 1);
			assert.match(outText, /^error {2}(?:\S+ {2})?ACTION_YML_SYNTAX_ERROR {2}/m);
			assert.match(outText, /failed in [\d.]+m?s: 1 error, 0 warnings$/);
			assert.include(errText, "1 validation error");
			assert.deepStrictEqual(dist, []);
		}),
	);

	it.effect("an entry that does not load exits 1, with a cross and its first line of error", () =>
		Effect.gen(function* () {
			const { code, out, errText } = yield* cli(["--human"], {
				...GOOD,
				"src/main.ts": 'throw new TypeError("broken at load");\n',
			});
			assert.strictEqual(code, 1);
			assert.include(out, "error  main does not load: TypeError: broken at load");
			assert.match(out.at(-1) ?? "", /failed in [\d.]+m?s: 1 error, 0 warnings$/);
			assert.include(errText, "1 failed entry");
		}),
	);

	it.effect("shows a warning an entry carries under its line", () =>
		Effect.gen(function* () {
			const { code, out, errText } = yield* cli(["--human", "--no-persist"], {
				...GOOD,
				"src/main.ts": 'console.log(eval("1"));\n',
			});
			assert.strictEqual(code, 0, errText);
			assert.isTrue(
				out.some((line) => line.startsWith("warn  ") && line.includes("eval")),
				out.join("\n"),
			);
		}),
	);

	it.effect("--format json writes one ActionRunResult document on stdout", () =>
		Effect.gen(function* () {
			const { code, outText, errText } = yield* cli(["--format", "json", "--no-persist"]);
			assert.strictEqual(code, 0, errText);
			const document = JSON.parse(outText) as {
				readonly verdict: string;
				readonly result: { readonly build: { readonly entries: ReadonlyArray<unknown> }; readonly persisted: boolean };
			};
			assert.strictEqual(document.verdict, "ok");
			assert.lengthOf(document.result.build.entries, 1);
			assert.isFalse(document.result.persisted);
		}),
	);

	it.effect("a journal that cannot be opened leaves --format json one document, with the warning on stderr", () =>
		Effect.gen(function* () {
			const { code, outText, errText } = yield* cli(["--format", "json", "--no-persist"], {
				...GOOD,
				".cache": "a file, so the journal's directory cannot be made",
			});
			assert.strictEqual(code, 0, errText);
			assert.strictEqual((JSON.parse(outText) as { readonly verdict: string }).verdict, "ok");
			assert.include(errText, ".cache/effected/build.jsonl");
			// The reason too: a file in the way and a directory that may not be written are fixed differently.
			assert.match(errText, /ENOTDIR|EEXIST|AlreadyExists|not a directory/i);
		}),
	);

	it.effect("--format json still writes the document on a failed verdict, and exits 1", () =>
		Effect.gen(function* () {
			const { code, outText } = yield* cli(["--format", "json"], {
				...GOOD,
				"src/main.ts": 'throw new TypeError("broken at load");\n',
			});
			assert.strictEqual(code, 1);
			assert.strictEqual((JSON.parse(outText) as { readonly verdict: string }).verdict, "failed");
		}),
	);

	it.effect("no [action] table exits 2, saying so", () =>
		Effect.gen(function* () {
			const { code, errText } = yield* cli([], { ...GOOD, "effected.toml": "" });
			assert.strictEqual(code, 2);
			assert.include(errText, "[action]");
		}),
	);

	it.effect("no package.json exits 2", () =>
		Effect.gen(function* () {
			const { code, errText } = yield* cli([], { ...GOOD, "package.json": null });
			assert.strictEqual(code, 2);
			assert.include(errText, "not a package");
		}),
	);

	it.effect("a config with an unknown key exits 2 naming the key", () =>
		Effect.gen(function* () {
			const { code, errText } = yield* cli([], { ...GOOD, "effected.toml": "[action.build]\nwhat = 1\n" });
			assert.strictEqual(code, 2);
			assert.include(errText, "action.build.what");
		}),
	);

	it.effect("what the builder cannot get past exits 3", () =>
		Effect.gen(function* () {
			const { code, errText } = yield* cli(["--no-validate"], { ...GOOD, "src/main.ts": null });
			assert.strictEqual(code, 3);
			assert.include(errText, "Main entry point not found");
		}),
	);

	it.effect("a warning under CI is strict: exit 1, saying warnings are errors", () =>
		Effect.gen(function* () {
			const { code, outText, errText, dist } = yield* cli(["--human"], { ...GOOD, "action.yml": null }, {}, true);
			assert.strictEqual(code, 1);
			assert.include(outText, "ACTION_YML_MISSING");
			assert.include(errText, "warnings are errors in strict mode");
			assert.deepStrictEqual(dist, []);
		}),
	);

	it.effect("the same warning outside CI builds, so the test above is about ci", () =>
		Effect.gen(function* () {
			const { code, errText } = yield* cli(["--human", "--no-persist"], { ...GOOD, "action.yml": null }, {}, false);
			assert.strictEqual(code, 0, errText);
		}),
	);

	it.effect("an unreadable package.json is the infrastructure tier: exit 3, through the command's own error", () =>
		Effect.gen(function* () {
			const { code, errText } = yield* cli(["--human"], {
				...GOOD,
				"package.json": null,
				"package.json/not-a-file": "",
			});
			assert.strictEqual(code, 3);
			assert.include(errText, "ActionRunError");
			assert.include(errText, "package.json");
		}),
	);

	it.effect("an unknown flag is a usage error, exit 64", () =>
		Effect.gen(function* () {
			const { code } = yield* cli(["--no-such-flag"]);
			assert.strictEqual(code, 64);
		}),
	);

	it.effect("appends a step summary when the runner names a file", () =>
		Effect.gen(function* () {
			const summaryDir = mkdtempSync(join(tmpdir(), "effected-action-summary-"));
			const summary = join(summaryDir, "summary.md");
			writeFileSync(summary, "");
			const { code, errText } = yield* cli(["--human", "--no-persist"], GOOD, { GITHUB_STEP_SUMMARY: summary });
			assert.strictEqual(code, 0, errText);
			const text = readFileSync(summary, "utf8");
			rmSync(summaryDir, { recursive: true, force: true });
			assert.include(text, "### effected action build: action");
			assert.match(text, /\| \S+ main \| [\d.]+m?s \| dist\/main\.js \| \d+ B \| gzip \d+ B \|/);
		}),
	);

	it.effect("--quiet prints the verdict alone when nothing went wrong", () =>
		Effect.gen(function* () {
			const { code, out, errText } = yield* cli(["--human", "--quiet", "--no-persist"]);
			assert.strictEqual(code, 0, errText);
			assert.lengthOf(out, 1);
			assert.match(out[0] ?? "", /built 1 entry in [\d.]+m?s: 0 errors, 0 warnings$/);
		}),
	);

	it.effect("--quiet counts a warning beside the verdict", () =>
		Effect.gen(function* () {
			const { out } = yield* cli(["--human", "--quiet", "--no-persist"], { ...GOOD, "action.yml": null });
			assert.lengthOf(out, 2);
			assert.strictEqual(out[0], "1 other warning");
		}),
	);

	it.effect("--quiet prints an error", () =>
		Effect.gen(function* () {
			const { out } = yield* cli(["--human", "--quiet"], { ...GOOD, "action.yml": "name: [unclosed\n" });
			assert.match(out[0] ?? "", /^error {2}(?:\S+ {2})?ACTION_YML_SYNTAX_ERROR {2}/);
		}),
	);

	it.effect("--verbose prints the report", () =>
		Effect.gen(function* () {
			const { code, out, errText } = yield* cli(["--human", "--verbose", "--no-persist"]);
			assert.strictEqual(code, 0, errText);
			assert.match(out[0] ?? "", /^effected action build action/);
			assert.match(out.at(-1) ?? "", /built 1 entry in [\d.]+m?s: 0 errors, 0 warnings$/);
		}),
	);

	it.effect("--quiet --verbose exits 64 before any build", () =>
		Effect.gen(function* () {
			const { code, out, errText, dist } = yield* cli(["--quiet", "--verbose"]);
			assert.strictEqual(code, 64);
			assert.include(errText, "--quiet and --verbose cannot be used together");
			assert.deepStrictEqual(out, []);
			assert.deepStrictEqual(dist, []);
		}),
	);

	it.effect("--check on a persisted build that matches says so and exits 0", () =>
		Effect.gen(function* () {
			const cwd = mkdtempSync(join(tmpdir(), "effected-action-check-"));
			for (const [name, source] of Object.entries(GOOD)) {
				mkdirSync(dirname(join(cwd, name)), { recursive: true });
				writeFileSync(join(cwd, name), source);
			}
			const at = (args: ReadonlyArray<string>) =>
				Effect.gen(function* () {
					const exit = yield* Effect.exit(
						run({}, { cwd, ci: false }, environment(["action", "build", "--human", ...args], Live)).pipe(
							Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} }))),
						),
					);
					return Exit.isFailure(exit) ? Runtime.getErrorExitCode(Cause.squash(exit.cause)) : 0;
				});
			const built = yield* at([]);
			const checked = yield* at(["--check"]);
			const out = (yield* TestConsole.logLines).map(String).join("\n").split("\n");
			rmSync(cwd, { recursive: true, force: true });
			assert.deepStrictEqual([built, checked], [0, 0], out.join("\n"));
			assert.match(out.at(-2) ?? "", /^\S+ check {2}matches the committed build$/);
			assert.match(out.at(-1) ?? "", /^\S+ check passed in [\d.]+m?s$/);
		}),
	);
});

/** Writes `files` into a fresh temporary directory, removed when the scope closes. */
const tempAction = (files: Readonly<Record<string, string>>) =>
	Effect.acquireRelease(
		Effect.sync(() => {
			const cwd = mkdtempSync(join(tmpdir(), "effected-action-watch-"));
			for (const [name, source] of Object.entries(files)) {
				mkdirSync(dirname(join(cwd, name)), { recursive: true });
				writeFileSync(join(cwd, name), source);
			}
			return cwd;
		}),
		(cwd) => Effect.sync(() => rmSync(cwd, { recursive: true, force: true })),
	);

const lines = (read: Effect.Effect<ReadonlyArray<unknown>>) =>
	Effect.map(read, (all) =>
		all
			.map(String)
			.join("\n")
			.split("\n")
			.filter((line) => line !== ""),
	);

/** Polls `check` every 50 ms of real time until it holds, for at most `seconds`. */
const eventually = (
	check: Effect.Effect<boolean>,
	what: string,
	seconds = 30,
	context: Effect.Effect<string> = Effect.succeed(""),
) =>
	Effect.gen(function* () {
		for (let waited = 0; waited < seconds * 20; waited++) {
			if (yield* check) return;
			yield* Effect.sleep("50 millis");
		}
		assert.fail(`timed out waiting for ${what}\n${yield* context}`);
	});

/** How long nothing may happen before a watched action counts as quiet. */
const QUIET_MS = 1_000;

/** Waits until `progress` has not changed for `quiet` ms of real time, failing with `context` past `bound`. */
const quiet = (progress: Effect.Effect<string>, context: Effect.Effect<string>, ms = QUIET_MS, bound = 10_000) =>
	Effect.gen(function* () {
		let last = yield* progress;
		let still = 0;
		for (let waited = 0; waited < bound; waited += 50) {
			yield* Effect.sleep("50 millis");
			const now = yield* progress;
			still = now === last ? still + 50 : 0;
			last = now;
			if (still >= ms) return;
		}
		assert.fail(`never went quiet\n${yield* context}`);
	});

/**
 * `action build --watch` over a real temporary action with `--format json`: the first run, quiet, one rewrite of
 * `src/main.ts`, and its run. Skips or fails first when file events are late. Answers what stdout and stderr held, with
 * the fiber still running.
 */
const watchedTwice = (ctx: TestContext, env: Readonly<Record<string, string>>) =>
	Effect.gen(function* () {
		const cwd = yield* tempAction(GOOD);
		yield* Effect.promise(() => requireFileEvents(ctx, cwd, QUIET_MS));
		const fiber = yield* run(
			{},
			{ cwd, ci: false },
			environment(["action", "build", "--watch", "--format", "json"], Live),
		).pipe(
			Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env: { ...env } }))),
			Effect.forkChild({ startImmediately: true }),
		);
		const out = lines(TestConsole.logLines);
		const err = lines(TestConsole.errorLines);
		const transcript = Effect.map(
			Effect.all([out, err]),
			([o, e]) => `stdout:\n${o.join("\n")}\nstderr:\n${e.join("\n")}`,
		);
		const runs = Effect.map(out, (all) => all.length);
		yield* eventually(
			Effect.map(runs, (n) => n >= 1),
			"the first run",
			20,
			transcript,
		);
		yield* quiet(
			Effect.map(Effect.all([out, err]), ([o, e]) => `${o.length}/${e.length}`),
			transcript,
		);
		const before = yield* runs;
		writeFileSync(join(cwd, "src/main.ts"), 'console.log("changed");\n');
		yield* eventually(
			Effect.map(runs, (n) => n === before + 1),
			"the run after the rewrite",
			30,
			transcript,
		);
		assert.isUndefined(fiber.pollUnsafe(), yield* transcript);
		return { fiber, out: yield* out, transcript: yield* transcript };
	});

describe("effected action build --watch", () => {
	it.effect("--watch exits 2 without an [action] table", () =>
		Effect.gen(function* () {
			const { code, errText } = yield* cli(["--watch"], { ...GOOD, "effected.toml": "" });
			assert.strictEqual(code, 2);
			assert.include(errText, "[action]");
		}),
	);

	it.effect("--watch is refused under CI", () =>
		Effect.gen(function* () {
			const { code, errText } = yield* cli(["--watch"], GOOD, { CI: "true" }, true);
			assert.strictEqual(code, 64);
			assert.include(errText, "refused under CI");
		}),
	);

	it.live(
		"--watch rebuilds after src/main.ts changes",
		(ctx) =>
			Effect.scoped(
				Effect.gen(function* () {
					const cwd = yield* tempAction(GOOD);
					yield* Effect.promise(() => requireFileEvents(ctx, cwd, QUIET_MS));
					const fiber = yield* run(
						{},
						{ cwd, ci: false },
						environment(["action", "build", "--watch", "--human"], Live),
					).pipe(
						Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} }))),
						Effect.forkChild({ startImmediately: true }),
					);
					const out = lines(TestConsole.logLines);
					const err = lines(TestConsole.errorLines);
					const reports = Effect.map(
						out,
						(all) => all.filter((line) => /built 1 entry in [\d.]+m?s: /.test(line)).length,
					);
					const rebuilds = Effect.map(err, (all) => all.filter((line) => line.startsWith("rebuilding:")));
					const transcript = Effect.map(
						Effect.all([out, err]),
						([o, e]) => `stdout:\n${o.join("\n")}\nstderr:\n${e.join("\n")}`,
					);
					/** Polls until neither a report nor a rebuilding line has appeared for `quiet` ms of real time. */
					const quiescence = (quiet: number, bound: number) =>
						Effect.gen(function* () {
							let last = `${yield* reports}/${(yield* rebuilds).length}`;
							let still = 0;
							for (let waited = 0; waited < bound; waited += 50) {
								yield* Effect.sleep("50 millis");
								const now = `${yield* reports}/${(yield* rebuilds).length}`;
								still = now === last ? still + 50 : 0;
								last = now;
								if (still >= quiet) return;
							}
							assert.fail(`never went quiet\n${yield* transcript}`);
						});

					yield* eventually(
						Effect.map(reports, (n) => n >= 1),
						"the first report",
						20,
						transcript,
					);
					// Any late batch from the fixture's own creation lands here, before the rewrite, so it cannot hide in the
					// batch under test. It may name the fixture files; it must never be the build's own `.github` writes.
					yield* quiescence(QUIET_MS, 10_000);
					const before = yield* reports;
					const early = yield* rebuilds;
					for (const line of early) {
						const paths = line
							.slice("rebuilding: ".length)
							.replace(/ \+\d+ more$/, "")
							.split(", ");
						assert.isFalse(
							paths.every((path) => path === ".github" || path.startsWith(".github/")),
							`the build triggered itself: ${line}\n${yield* transcript}`,
						);
					}

					writeFileSync(join(cwd, "src/main.ts"), 'console.log("changed");\n');
					yield* eventually(
						Effect.map(reports, (n) => n === before + 1),
						"the report after the rewrite",
						30,
						transcript,
					);
					assert.strictEqual((yield* rebuilds).at(-1), "rebuilding: src/main.ts", yield* transcript);
					// A settle window well above the debounce: the rebuild's own writes must queue nothing.
					yield* Effect.sleep("1500 millis");
					assert.strictEqual(yield* reports, before + 1, `a surplus rebuild\n${yield* transcript}`);
					assert.strictEqual((yield* rebuilds).length, early.length + 1, yield* transcript);
					assert.isUndefined(fiber.pollUnsafe(), yield* transcript);
					assert.include(readFileSync(join(cwd, "dist/main.js"), "utf8"), "changed");
					yield* Fiber.interrupt(fiber);
				}).pipe(Effect.provide(TestConsole.layer)),
			),
		90_000,
	);
	it.live(
		"--watch --format json writes one parseable ActionRunResult per run on stdout",
		(ctx) =>
			Effect.scoped(
				Effect.gen(function* () {
					const { fiber, out, transcript } = yield* watchedTwice(ctx, {});
					assert.isAtLeast(out.length, 2, transcript);
					for (const line of out) {
						const document = JSON.parse(line) as { readonly verdict?: string; readonly result?: unknown };
						assert.strictEqual(document.verdict, "ok", transcript);
						assert.isDefined(document.result, transcript);
					}
					yield* Fiber.interrupt(fiber);
				}).pipe(Effect.provide(TestConsole.layer)),
			),
		90_000,
	);

	it.live(
		"--watch writes no step summary",
		(ctx) =>
			Effect.scoped(
				Effect.gen(function* () {
					const summaryDir = yield* Effect.acquireRelease(
						Effect.sync(() => mkdtempSync(join(tmpdir(), "effected-action-watch-summary-"))),
						(dir) => Effect.sync(() => rmSync(dir, { recursive: true, force: true })),
					);
					const summary = join(summaryDir, "summary.md");
					writeFileSync(summary, "");
					const { fiber, transcript } = yield* watchedTwice(ctx, { GITHUB_STEP_SUMMARY: summary });
					assert.strictEqual(readFileSync(summary, "utf8"), "", transcript);
					yield* Fiber.interrupt(fiber);
				}).pipe(Effect.provide(TestConsole.layer)),
			),
		90_000,
	);
});
