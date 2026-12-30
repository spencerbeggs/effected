// `effected package build` as `bin.ts` runs it, under `CliRuntime.main`, with the bundler's side effects replaced
// through `PackageCommandDeps.seams` and `issues.json` landing in the memfs volume the engine reads it back from.
import { assert, describe, it } from "@effect/vitest";
import { CliUiTest } from "@effected/cli-kit/ui/testing";
import * as JournalWatcher from "@effected/jsonl/JournalWatcher";
import * as JsonlError from "@effected/jsonl/JsonlError";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Cause, ConfigProvider, Effect, Exit, Fiber, Layer, Runtime, Stream } from "effect";
import { TestClock, TestConsole } from "effect/testing";
import { PackageRunError } from "../src/commands/package/errors.js";
import type { PackageCommandDeps } from "../src/commands/package/execute.js";
import { journalFailures } from "../src/commands/package/execute.js";
import { triggerLine } from "../src/commands/watch.js";
import { run } from "../src/main.js";
import type { Ttys } from "./schema/harness.js";
import { environment } from "./schema/harness.js";

const CWD = "/repo/packages/a";
const CONFIG = `${CWD}/effected.toml`;
const SUMMARY = "/summary.md";
// The verdict, less its mark. The test clock does not move, so every build takes 0ms.
const SUMMARY_LINE = "built in 0ms: 0 errors, 0 warnings, 0 suppressed";
const FAILED_LINE = "failed in 0ms: 1 error, 1 warning, 1 suppressed";
/** The verdict lines of a run's stdout, less their marks. */
const verdicts = (lines: ReadonlyArray<string>) =>
	lines.flatMap((line) => line.match(/(?:built|failed) in [\d.]+m?s: .*$/)?.[0] ?? []);

const idleWatcher = Layer.succeed(JournalWatcher.JournalWatcher, { watch: () => Effect.succeed(Stream.never) });

const workspace: MemoryFileSystem.Seed = {
	"/repo/package.json": JSON.stringify({ name: "root" }),
	"/repo/pnpm-workspace.yaml": 'packages:\n  - "packages/*"\n',
	[`${CWD}/package.json`]: JSON.stringify({ name: "@scope/a", version: "1.0.0" }),
};

type Seams = NonNullable<PackageCommandDeps["seams"]>;
type BuildTargetGroups = NonNullable<Seams["buildTargetGroups"]>;
type RunMetaPass = NonNullable<Seams["runMetaPass"]>;
type Diagnostics = (collector: NonNullable<Parameters<BuildTargetGroups>[0]["collector"]>) => void;

/** What the bundler's `writeIssues` writes, from the same reports, without reaching past the engine for it. */
const issuesOf = (
	reports: Parameters<NonNullable<Seams["writeIssues"]>>[0]["reports"],
	buildOk: boolean,
	failure: { readonly name?: string | undefined; readonly message: string } | undefined,
) => {
	const groups = reports.flatMap((report) => report.targetGroups);
	return JSON.stringify({
		generatedAt: "2026-11-06T12:00:00.000Z",
		package: reports[0]?.package ?? "unknown",
		target: "prod",
		buildOk,
		...(failure !== undefined ? { failure } : {}),
		warnings: groups.flatMap((group) => group.warnings),
		errors: groups.flatMap((group) => group.errors),
		suppressed: groups.flatMap((group) => group.suppressed),
	});
};

/** Every bundler side effect replaced; `diagnose` plays what the JS pass records. */
const seamsFor = (handle: MemoryFileSystem.Handle, diagnose: Diagnostics = () => {}, overrides: Seams = {}): Seams => ({
	readPackageJson: () => ({ name: "@scope/a", version: "1.0.0", exports: { ".": "./src/index.ts" } }),
	readTsconfigJsx: () => ({}),
	writeTsconfig: () => "/fake/tsconfig.json",
	buildTargetGroups: async ({ collector }) => {
		if (collector !== undefined) diagnose(collector);
	},
	writeTargetsBinding: (cwd) => `${cwd}/dist/prod/targets.json`,
	runMetaPass: async () => {},
	writeIssues: ({ cwd, reports, buildOk, failure }) => {
		const path = `${cwd}/dist/prod/issues.json`;
		handle.write(path, issuesOf(reports, buildOk, failure));
		return path;
	},
	...overrides,
});

const cli = (
	args: ReadonlyArray<string>,
	options: {
		readonly seed?: MemoryFileSystem.Seed;
		readonly env?: Record<string, string>;
		readonly diagnose?: Diagnostics;
		readonly seams?: Seams | ((handle: MemoryFileSystem.Handle) => Seams);
		readonly deps?: Partial<PackageCommandDeps>;
	} = {},
) =>
	Effect.gen(function* () {
		const handle = yield* MemoryFileSystem.makeHandle(options.seed ?? workspace);
		const exit = yield* Effect.exit(
			run(
				{},
				{
					cwd: CWD,
					ci: false,
					journalWatcher: idleWatcher,
					seams: seamsFor(
						handle,
						options.diagnose,
						typeof options.seams === "function" ? options.seams(handle) : options.seams,
					),
					...options.deps,
				},
				environment(["package", "build", ...args], handle.layer),
			).pipe(Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env: options.env ?? {} })))),
		);
		const code = Exit.isFailure(exit) ? Runtime.getErrorExitCode(Cause.squash(exit.cause)) : 0;
		// One line per entry: a `Doc.print` is one call with its breaks embedded.
		const outText = (yield* TestConsole.logLines).map(String).join("\n");
		const errText = (yield* TestConsole.errorLines).map(String).join("\n");
		return { code, out: outText === "" ? [] : outText.split("\n"), outText, errText, volume: handle.volume };
	});

const failing: Diagnostics = (collector) => {
	collector.recordError("npm", {
		source: "api-extractor",
		level: "error",
		code: "ae-missing-release-tag",
		text: "no tag",
		file: "src/a.ts",
		line: 3,
		column: 7,
	});
	collector.recordWarning("npm", { source: "tsdown", level: "warn", text: "a warning" });
	collector.recordSuppressed("npm", { source: "api-extractor", level: "warn", text: "hidden" });
};

const TERMINAL: Ttys = { stdin: true, stdout: true, stderr: true };

/** One build under a fake terminal, or piped: how often a frame mounted, and what the terminal ended up holding. */
const watched = (ttys: Ttys) =>
	Effect.gen(function* () {
		const ui = yield* CliUiTest.session({ columns: 120 });
		const handle = yield* MemoryFileSystem.makeHandle(workspace);
		yield* run(
			{},
			{ cwd: CWD, ci: false, journalWatcher: idleWatcher, seams: seamsFor(handle) },
			environment(["package", "build"], handle.layer, ttys),
		).pipe(
			Effect.provide(ui.layer),
			Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env: { TERM: "xterm-256color" } }))),
		);
		return { mounts: yield* ui.mounts, transcript: yield* ui.transcript, stdout: yield* ui.stdout };
	}).pipe(Effect.scoped);

describe("effected package build", () => {
	it.effect("on a terminal the build is one settled frame, with the verdict alone below it", () =>
		Effect.gen(function* () {
			const { mounts, transcript, stdout } = yield* watched(TERMINAL);
			assert.strictEqual(mounts, 1);
			const both = `${transcript}\n${stdout}`.split("\n");
			for (const row of [/^effected package build /, /^✓ meta /]) {
				assert.lengthOf(
					both.filter((line) => row.test(line)),
					1,
					`${row} in ${both.join("\n")}`,
				);
			}
			assert.match(transcript, /^effected package build @scope\/a\n/);
			assert.lengthOf(stdout.trimEnd().split("\n"), 1, stdout);
			assert.include(stdout, "built in ");
		}),
	);

	it.effect("control: piped, the same build mounts no frame and prints its rows", () =>
		Effect.gen(function* () {
			const { mounts, transcript, stdout } = yield* watched({});
			assert.strictEqual(mounts, 0);
			assert.strictEqual(transcript, "");
			assert.match(stdout, /^✓ meta /m);
		}),
	);

	it.effect("a clean build exits 0 and ends on the summary line", () =>
		Effect.gen(function* () {
			const { code, out, errText, volume } = yield* cli([]);
			assert.strictEqual(code, 0, errText);
			assert.strictEqual(out[0], "effected package build @scope/a  2026-11-06T12:00:00.000Z");
			assert.isTrue(out.at(-1)?.endsWith(SUMMARY_LINE), out.at(-1));
			assert.isDefined(volume.text("/repo/.cache/effected/build.jsonl"));
		}),
	);

	it.effect("errors print before warnings, each with its location and code, and exit 1 says why", () =>
		Effect.gen(function* () {
			const { code, outText, errText } = yield* cli([], { diagnose: failing });
			assert.strictEqual(code, 1);
			const error = outText.indexOf("error  src/a.ts:3:7  ae-missing-release-tag  no tag");
			const warning = outText.indexOf("a warning");
			assert.isAtLeast(error, 0, outText);
			assert.isAbove(warning, error);
			assert.isTrue(outText.endsWith(FAILED_LINE), outText);
			assert.notInclude(outText, "hidden");
			assert.include(errText, "1 error");
		}),
	);

	it.effect("a crash is exit 1 carrying the failure's message", () =>
		Effect.gen(function* () {
			const { code, errText } = yield* cli([], {
				seams: {
					buildTargetGroups: async () => {
						throw new Error("tsdown exploded");
					},
				},
			});
			assert.strictEqual(code, 1);
			assert.include(errText, "tsdown exploded");
		}),
	);

	it.effect("an ENOENT on a meta file is exit 1, not a pass, though no error was recorded (#1291)", () =>
		Effect.gen(function* () {
			const { code, outText, errText, volume } = yield* cli([], {
				seams: {
					runMetaPass: async () => {
						throw Object.assign(
							new Error("ENOENT: no such file or directory, open '/repo/packages/a/dist/prod/npm/meta/a.api.json'"),
							{
								code: "ENOENT",
							},
						);
					},
				},
			});
			assert.strictEqual(code, 1, outText);
			assert.include(errText, "ENOENT");
			assert.include(volume.text(`${CWD}/dist/prod/issues.json`) ?? "", '"buildOk":false');
		}),
	);

	it.effect("an issues.json saying buildOk false is exit 1 even when the build returned (#1291)", () =>
		Effect.gen(function* () {
			const { code, errText } = yield* cli([], {
				seams: (handle) => ({
					writeIssues: ({ cwd, reports }) => {
						const path = `${cwd}/dist/prod/issues.json`;
						handle.write(path, issuesOf(reports, false, { name: "Error", message: "ENOENT: a meta file" }));
						return path;
					},
				}),
			});
			assert.strictEqual(code, 1);
			assert.include(errText, "ENOENT: a meta file");
		}),
	);

	it.effect("another build holding the lock for the whole wait is exit 3, with the wait announced on stderr", () =>
		Effect.gen(function* () {
			const lock = JSON.stringify({ pid: 300, startedAt: "2026-11-10T12:00:00.000Z", cwd: CWD });
			const { code, out, errText } = yield* cli(["--format", "json"], {
				seed: { ...workspace, "/repo/.cache/effected/locks/@scope+a.lock": lock },
				deps: { lock: { pid: 100, isAlive: () => true, timeout: 0 } },
			});
			assert.strictEqual(code, 3);
			assert.include(errText, "waiting for another build of this package: process 300");
			assert.include(errText, "/repo/.cache/effected/locks/@scope+a.lock");
			assert.deepStrictEqual(out, [], "stdout stays empty: the build never ran");
		}),
	);

	it.effect("a config with an unknown key exits 2 naming the file and the key", () =>
		Effect.gen(function* () {
			const { code, errText } = yield* cli([], {
				seed: { ...workspace, [CONFIG]: '[package.build]\nformats = ["esm"]\n' },
			});
			assert.strictEqual(code, 2);
			assert.include(errText, CONFIG);
			assert.include(errText, "package.build.formats");
		}),
	);

	it.effect("TOML that does not parse exits 2 naming the file", () =>
		Effect.gen(function* () {
			const { code, errText } = yield* cli([], { seed: { ...workspace, [CONFIG]: "not = [valid" } });
			assert.strictEqual(code, 2);
			assert.include(errText, CONFIG);
		}),
	);

	it.effect("a plugin that will not load exits 2 naming its path", () =>
		Effect.gen(function* () {
			const { code, errText } = yield* cli([], {
				seed: { ...workspace, [CONFIG]: '[package.build]\nplugins = ["./nope.ts"]\n' },
				deps: { importModule: () => Promise.reject(new Error("no such module")) },
			});
			assert.strictEqual(code, 2);
			assert.include(errText, `${CWD}/nope.ts`);
		}),
	);

	it.effect("a directory with no package.json exits 2 naming it", () =>
		Effect.gen(function* () {
			const { code, errText } = yield* cli([], { seed: { "/repo/pnpm-workspace.yaml": "" } });
			assert.strictEqual(code, 2);
			assert.include(errText, CWD);
		}),
	);

	it.effect("a config the bundler rejects exits 2", () =>
		Effect.gen(function* () {
			const { code, errText } = yield* cli([], {
				seed: { ...workspace, [CONFIG]: '[[package.build.overrides]]\nentries = ["nope"]\n' },
			});
			assert.strictEqual(code, 2);
			assert.include(
				errText,
				'Config validation failed at "overrides": entry "nope" must be a canonical export path — use "." for the root or a "./"-prefixed subpath (e.g. "./changesets/markdownlint")',
			);
		}),
	);

	it.effect("an IO failure is the infrastructure tier: exit 3", () =>
		Effect.gen(function* () {
			const { code, errText } = yield* cli([], {
				// Parents as files: the journal's directory cannot be made.
				seed: { ...workspace, "/repo/.cache": "a file" },
			});
			assert.strictEqual(code, 3);
			assert.include(errText, "PackageRunError");
		}),
	);

	it.effect("a journal that refuses a line is exit 3 through the command's own error", () =>
		Effect.gen(function* () {
			for (const error of [
				new JsonlError.JournalNotFoundError({ path: "/repo/.cache/effected/build.jsonl" }),
				new JsonlError.JournalClosedError({ event: "build" }),
				new JsonlError.TerminalViolationError({ event: "build", terminal: "end" }),
			]) {
				const failure = yield* Effect.flip(
					(journalFailures as unknown as Record<string, (error: Error) => Effect.Effect<never, Error>>)[error._tag]?.(
						error,
					) ?? Effect.die(`${error._tag} is not mapped`),
				);
				assert.instanceOf(failure, PackageRunError);
				assert.strictEqual(Runtime.getErrorExitCode(failure), 3);
				assert.include(failure.message, error.message);
			}
		}),
	);

	it.effect("an unreadable package.json is the infrastructure tier: exit 3, through the command's own error", () =>
		Effect.gen(function* () {
			const { code, errText } = yield* cli([], {
				seed: { "/repo/package.json": workspace["/repo/package.json"] ?? "", [`${CWD}/package.json/not-a-file`]: "" },
			});
			assert.strictEqual(code, 3);
			assert.include(errText, "PackageRunError");
			assert.include(errText, "package.json");
		}),
	);

	it.effect("an unknown flag is usage: exit 64", () =>
		Effect.gen(function* () {
			const { code } = yield* cli(["--no-such-flag"]);
			assert.strictEqual(code, 64);
		}),
	);

	it.effect("--format json writes exactly one parseable document, with the human lines on stderr", () =>
		Effect.gen(function* () {
			const { code, out, errText } = yield* cli(["--format", "json"], { diagnose: failing });
			assert.strictEqual(code, 1);
			assert.lengthOf(out, 1);
			const document = JSON.parse(out[0] as string) as {
				readonly package: string;
				readonly verdict: string;
				readonly issues: { readonly errors: ReadonlyArray<unknown> };
				readonly report: { readonly package: string };
			};
			assert.strictEqual(document.package, "@scope/a");
			assert.strictEqual(document.verdict, "failed");
			assert.lengthOf(document.issues.errors, 1);
			assert.strictEqual(document.report.package, "@scope/a");
			assert.include(errText, FAILED_LINE);
		}),
	);

	it.effect("an agent gets JSON without asking, and an explicit human wins", () =>
		Effect.gen(function* () {
			const agent = yield* cli(["--agent"]);
			assert.doesNotThrow(() => JSON.parse(agent.out.at(-1) as string));
			const human = yield* cli(["--agent", "--format", "human"]);
			assert.isTrue(human.outText.endsWith(`[ok] ${SUMMARY_LINE}  dist/prod/issues.json`), human.outText);
		}),
	);

	it.effect("--no-exe skips the compile, and it runs without the flag", () =>
		Effect.gen(function* () {
			const exe = {
				readPackageJson: () => ({
					name: "@scope/a",
					version: "1.0.0",
					os: ["darwin"],
					cpu: ["arm64"],
					exports: { ".": "./src/index.ts", "./bin": "./src/bin.ts" },
				}),
			};
			const seed = { ...workspace, [CONFIG]: '[package.build.exe]\nfileName = "a"\n' };
			let compiles = 0;
			const runExeBuild = async () => {
				compiles++;
			};
			const skipped = yield* cli(["--no-exe"], { seed, seams: { ...exe, runExeBuild } });
			assert.strictEqual(skipped.code, 0, skipped.errText);
			assert.strictEqual(compiles, 0);
			const built = yield* cli([], { seed, seams: { ...exe, runExeBuild } });
			assert.strictEqual(built.code, 0, built.errText);
			assert.strictEqual(compiles, 1);
		}),
	);

	it.effect("deps.ci reaches the build: it resolves an optimistic auto", () =>
		Effect.gen(function* () {
			const seen: Array<boolean> = [];
			const runMetaPass: RunMetaPass = async ({ ci }) => {
				seen.push(ci);
			};
			yield* cli([], { seams: { runMetaPass }, deps: { ci: true } });
			assert.deepStrictEqual(seen, [true]);
		}),
	);

	it.effect("under CI each diagnostic is an annotation on stdout, above the verdict", () =>
		Effect.gen(function* () {
			const { out } = yield* cli(["--ci"], { diagnose: failing });
			assert.include(out, `::error title=ae-missing-release-tag,file=${CWD}/src/a.ts,line=3,col=7::no tag`);
			assert.include(out, "::warning::a warning");
			assert.isTrue(out.at(-1)?.endsWith(FAILED_LINE), out.at(-1));
		}),
	);

	it.effect("nobody but CI gets annotations", () =>
		Effect.gen(function* () {
			const { outText, errText } = yield* cli([], { diagnose: failing });
			assert.notInclude(outText, "::error");
			assert.notInclude(errText, "::error");
		}),
	);

	it.effect("under CI with --format json, stdout stays one document and the annotations go to stderr", () =>
		Effect.gen(function* () {
			const { out, errText } = yield* cli(["--ci", "--format", "json"], { diagnose: failing });
			assert.lengthOf(out, 1);
			assert.doesNotThrow(() => JSON.parse(out[0] as string));
			assert.include(errText, "::error ");
		}),
	);

	it.effect("under CI a diagnostic cannot repaint the terminal through an annotation", () =>
		Effect.gen(function* () {
			const { outText, errText } = yield* cli(["--ci"], {
				diagnose: (collector) =>
					collector.recordWarning("npm", { source: "tsdown", level: "warn", text: "bad\u001b[2Jtext" }),
			});
			assert.include(outText, "::warning::badtext");
			assert.notInclude(outText, "\u001b");
			assert.notInclude(errText, "\u001b");
		}),
	);

	it.effect("the step summary is appended when the environment names one", () =>
		Effect.gen(function* () {
			const { volume } = yield* cli([], { diagnose: failing, env: { GITHUB_STEP_SUMMARY: SUMMARY } });
			const summary = volume.text(SUMMARY) ?? "";
			assert.include(summary, "### effected package build: @scope/a");
			assert.include(summary, FAILED_LINE);
			assert.include(summary, "error  src/a.ts:3:7  ae-missing-release-tag  no tag");
		}),
	);

	it.effect("a diagnostic cannot repaint the terminal", () =>
		Effect.gen(function* () {
			const { outText } = yield* cli([], {
				diagnose: (collector) =>
					collector.recordWarning("npm", { source: "tsdown", level: "warn", text: "bad\u001b[2Jtext" }),
			});
			assert.notInclude(outText, "\u001b");
			assert.include(outText, "warn  badtext");
		}),
	);

	it.effect("--quiet prints issues and the verdict only", () =>
		Effect.gen(function* () {
			const { out } = yield* cli(["--quiet"], { diagnose: failing });
			assert.lengthOf(out, 4);
			assert.deepStrictEqual(out.slice(0, 3), [
				"error  src/a.ts:3:7  ae-missing-release-tag  no tag",
				"1 other warning",
				"first error: src/a.ts:3:7  ae-missing-release-tag  no tag",
			]);
			assert.isTrue(out[3]?.endsWith(FAILED_LINE));
		}),
	);

	it.effect("--verbose prints the config and files blocks and lists suppressed", () =>
		Effect.gen(function* () {
			const { out } = yield* cli(["--verbose"], {
				seed: { ...workspace, [CONFIG]: "[package.build]\n" },
				diagnose: (collector) => {
					// The CLI has no dependency on the bundler, so its `EmittedFile` class is out of reach here.
					// @effect-diagnostics-next-line schemaClassObjectLiteral:off
					collector.recordEmitted("npm", "js", { path: "index.js", bytes: 2048, gzip: 512 });
					failing(collector);
				},
			});
			const at = (line: string) => out.indexOf(line);
			assert.isAtLeast(at("config"), 0, out.join("\n"));
			assert.strictEqual(out[at("config") + 1], "  package  effected.toml");
			assert.strictEqual(out[at("npm files") + 1], "  js  index.js  2.0 kB  gzip 512 B");
			assert.strictEqual(out[at("suppressed (1)") + 1], "  api-extractor  hidden");
		}),
	);

	it.effect("--quiet --verbose exits 64 before the build runs", () =>
		Effect.gen(function* () {
			let builds = 0;
			const { code, out, errText } = yield* cli(["--quiet", "--verbose"], {
				seams: {
					buildTargetGroups: async () => {
						builds++;
					},
				},
			});
			assert.strictEqual(code, 64);
			assert.strictEqual(builds, 0);
			assert.deepStrictEqual(out, []);
			assert.include(errText, "--quiet and --verbose cannot be used together");
		}),
	);

	it.effect("--format json --verbose leaves stdout one parseable document", () =>
		Effect.gen(function* () {
			const { out, errText } = yield* cli(["--format", "json", "--verbose"], { diagnose: failing });
			assert.lengthOf(out, 1);
			assert.doesNotThrow(() => JSON.parse(out[0] as string));
			assert.include(errText, "suppressed (1)");
		}),
	);

	it.effect("--format json --quiet leaves stdout one parseable document, with the quiet report on stderr", () =>
		Effect.gen(function* () {
			const { out, errText } = yield* cli(["--format", "json", "--quiet"], { diagnose: failing });
			assert.lengthOf(out, 1);
			assert.doesNotThrow(() => JSON.parse(out[0] as string));
			assert.include(errText, "no tag");
			assert.notInclude(errText, "suppressed (1)");
		}),
	);

	it.effect("a crash on a child's failure prints the child's output beneath the Failed line, and nowhere else", () =>
		Effect.gen(function* () {
			const printed = "HOOK-REPLAY-PRINTED-THIS";
			const { code, out, errText } = yield* cli([], {
				seams: {
					buildTargetGroups: () =>
						Promise.reject(
							new Error("manifest resolution failed", {
								cause: Object.assign(new Error('Command "node replay-pnpmfile.cjs" failed (exit 1)'), {
									_tag: "CommandFailedError",
									stderr: printed,
									messageWithOutput: () => `Command "node replay-pnpmfile.cjs" failed (exit 1):\n${printed}`,
								}),
							}),
						),
				},
			});
			assert.strictEqual(code, 1);
			const failed = out.findIndex((line) => line.startsWith("Failed: "));
			assert.strictEqual(out[failed], "Failed: manifest resolution failed");
			assert.include(out[failed + 1] ?? "", printed, out.join("\n"));
			// The exit's own report is the message alone.
			assert.include(errText, "manifest resolution failed");
			assert.notInclude(errText, printed);
		}),
	);

	it.effect("a crash before any pass prints the header, the failure and the verdict, and exits 1", () =>
		Effect.gen(function* () {
			const { code, out } = yield* cli([], {
				seams: {
					buildTargetGroups: async () => {
						throw new Error("tsdown exploded");
					},
				},
			});
			assert.strictEqual(code, 1);
			assert.strictEqual(out[0], "effected package build @scope/a  2026-11-06T12:00:00.000Z");
			assert.deepStrictEqual(
				out.slice(-2).map((line) => line.replace(/^\S+ /, "")),
				["tsdown exploded", "failed in 0ms: 0 errors, 0 warnings, 0 suppressed"],
			);
			assert.isTrue(out.at(-2)?.startsWith("Failed: "));
		}),
	);
});

const LOCKS = "/repo/.cache/effected/locks";

/** Polls `done` across scheduler turns, which also lets a seam's promise settle; fails if it never holds. */
const until = (done: () => boolean, what: string) =>
	Effect.gen(function* () {
		for (let turn = 0; turn < 5_000 && !done(); turn++) yield* Effect.yieldNow;
		assert.isTrue(done(), `timed out waiting for ${what}`);
	});

/** The workspace with a source file, so the package has a `src` directory to watch. */
const watchedPackage: MemoryFileSystem.Seed = { ...workspace, [`${CWD}/src/index.ts`]: "export {};\n" };

/** `package build --watch` forked over a manual-events volume, with its output read on demand. */
const watching = (
	args: ReadonlyArray<string>,
	options: {
		readonly seed?: MemoryFileSystem.Seed;
		readonly env?: Record<string, string>;
		readonly diagnose?: Diagnostics;
		readonly seams?: (handle: MemoryFileSystem.Handle) => Seams;
		/** How many watches to wait for: the package, `/repo`, and one per top-level directory of the package. */
		readonly watchers?: number;
	} = {},
) =>
	Effect.gen(function* () {
		const handle = yield* MemoryFileSystem.makeHandle(options.seed ?? watchedPackage, { watchEvents: "manual" });
		const fiber = yield* run(
			{},
			{
				cwd: CWD,
				ci: false,
				journalWatcher: idleWatcher,
				seams: seamsFor(handle, options.diagnose, options.seams?.(handle)),
			},
			environment(["package", "build", "--watch", ...args], handle.layer),
		).pipe(
			Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env: options.env ?? {} }))),
			Effect.forkChild({ startImmediately: true }),
		);
		const lines = (read: Effect.Effect<ReadonlyArray<unknown>>) =>
			Effect.map(read, (all) =>
				all
					.map(String)
					.join("\n")
					.split("\n")
					.filter((line) => line !== ""),
			);
		const out = lines(TestConsole.logLines);
		const err = lines(TestConsole.errorLines);
		let outCount = 0;
		const countOut = Effect.map(out, (all) => {
			outCount = verdicts(all).length;
			return outCount;
		});
		/** Waits until stdout carries `n` build summaries. */
		const builds = (n: number) =>
			Effect.gen(function* () {
				for (let turn = 0; turn < 5_000 && (yield* countOut) < n; turn++) yield* Effect.yieldNow;
				assert.strictEqual(outCount, n, (yield* err).join("\n"));
			});
		/** Emits a change to `path` inside the package and lets the debounce elapse. */
		const change = (path: string) =>
			Effect.gen(function* () {
				handle.emit(`${CWD}/${path}`, "Update");
				for (let turn = 0; turn < 50; turn++) yield* Effect.yieldNow;
				yield* TestClock.adjust("100 millis");
			});
		yield* until(() => handle.watcherCount() === (options.watchers ?? 3), "the watchers");
		return { handle, fiber, out, err, builds, change };
	});

describe("effected package build --watch", () => {
	it.effect("--watch builds once, then again on a source change", () =>
		Effect.gen(function* () {
			const { fiber, out, err, builds, change } = yield* watching([]);
			yield* builds(1);
			yield* change("src/index.ts");
			yield* builds(2);
			assert.deepStrictEqual(verdicts(yield* out), [SUMMARY_LINE, SUMMARY_LINE]);
			assert.include(yield* err, "rebuilding: src/index.ts");
			yield* Fiber.interrupt(fiber);
		}),
	);

	it.effect("--watch keeps going after a failed build", () =>
		Effect.gen(function* () {
			let runs = 0;
			const { fiber, out, err, builds, change } = yield* watching([], {
				diagnose: (collector) => {
					runs++;
					if (runs === 1) failing(collector);
				},
			});
			yield* builds(1);
			assert.include((yield* err).join("\n"), "1 error");
			yield* change("src/index.ts");
			yield* builds(2);
			assert.deepStrictEqual(verdicts(yield* out), [FAILED_LINE, SUMMARY_LINE]);
			assert.isUndefined(fiber.pollUnsafe(), "the watch is still running");
			yield* Fiber.interrupt(fiber);
		}),
	);

	it.effect("--watch keeps going after a broken effected.toml", () =>
		Effect.gen(function* () {
			const { handle, fiber, out, err, builds, change } = yield* watching([], {
				seed: { ...workspace, [CONFIG]: "[package.build\n" },
				watchers: 2,
			});
			for (let turn = 0; turn < 5_000; turn++) {
				if ((yield* err).some((line) => line.includes(CONFIG))) break;
				yield* Effect.yieldNow;
			}
			assert.isTrue(
				(yield* err).some((line) => line.includes(CONFIG)),
				"the refusal names the config",
			);
			assert.deepStrictEqual(yield* out, [], "a refused run prints nothing on stdout");
			handle.write(CONFIG, "[package.build]\n");
			yield* change("effected.toml");
			yield* builds(1);
			assert.isUndefined(fiber.pollUnsafe(), "the watch is still running");
			yield* Fiber.interrupt(fiber);
		}),
	);

	it.effect("--watch --format json emits one parseable document per run", () =>
		Effect.gen(function* () {
			const { fiber, out, change } = yield* watching(["--format", "json"]);
			const documents = Effect.map(out, (lines) => lines.filter((line) => line.startsWith("{")));
			for (let turn = 0; turn < 5_000 && (yield* documents).length < 1; turn++) yield* Effect.yieldNow;
			yield* change("src/index.ts");
			for (let turn = 0; turn < 5_000 && (yield* documents).length < 2; turn++) yield* Effect.yieldNow;
			const lines = yield* out;
			assert.strictEqual(lines.length, 2, lines.join("\n"));
			for (const line of lines) assert.property(JSON.parse(line), "verdict");
			yield* Fiber.interrupt(fiber);
		}),
	);

	it.effect("--watch exits 2 outside a package", () =>
		Effect.gen(function* () {
			const { [`${CWD}/package.json`]: _manifest, ...seed } = workspace;
			const { code, errText } = yield* cli(["--watch"], { seed });
			assert.strictEqual(code, 2);
			assert.include(errText, CWD);
		}),
	);

	it.effect("--watch is refused under CI", () =>
		Effect.gen(function* () {
			const { code, errText } = yield* cli(["--watch"], { env: { CI: "true" } });
			assert.strictEqual(code, 64);
			assert.include(errText, "refused under CI");
		}),
	);

	it.effect("--watch writes no step summary", () =>
		Effect.gen(function* () {
			const { handle, fiber, builds, change } = yield* watching([], { env: { GITHUB_STEP_SUMMARY: SUMMARY } });
			yield* builds(1);
			yield* change("src/index.ts");
			yield* builds(2);
			assert.isUndefined(handle.volume.text(SUMMARY));
			yield* Fiber.interrupt(fiber);
		}),
	);

	it.effect("interrupting mid-build releases the build lock", () =>
		Effect.gen(function* () {
			let entered = false;
			const { handle, fiber } = yield* watching([], {
				seams: () => ({
					buildTargetGroups: () => {
						entered = true;
						return new Promise<void>(() => {});
					},
				}),
			});
			yield* until(() => entered, "the build to start");
			const locks = () => (handle.volume.readDirectory(LOCKS) ?? []).filter((name) => name.endsWith(".lock"));
			assert.lengthOf(locks(), 1, "the build holds its lock");
			yield* Fiber.interrupt(fiber);
			assert.deepStrictEqual(locks(), []);
		}),
	);

	it.effect("triggerLine lists three paths then +N more", () =>
		Effect.sync(() => {
			assert.strictEqual(
				triggerLine({ _tag: "Changed", paths: ["a", "b", "c", "d", "e"] }),
				"rebuilding: a, b, c +2 more",
			);
			assert.strictEqual(triggerLine({ _tag: "Changed", paths: ["a", "b"] }), "rebuilding: a, b");
			assert.isUndefined(triggerLine({ _tag: "Initial" }));
		}),
	);

	it.effect("triggerLine strips escape sequences and line breaks from a path", () =>
		Effect.sync(() => {
			assert.strictEqual(
				triggerLine({ _tag: "Changed", paths: ["src/\u001b[2Jx.ts", "a\nb.ts", "c\r\nd.ts"] }),
				"rebuilding: src/x.ts, a b.ts, c d.ts",
			);
		}),
	);
});
