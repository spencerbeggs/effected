import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "vitest";
import {
	BUNDLE_BUDGETS_TEST,
	GATE_TASK,
	PACKED_INSTALL_E2E,
	READS_OTHER_BUILDS,
	READS_OWN_BUILD,
	REPORT_BOUNDS,
	budgetPackages,
	buildCommand,
	buildFilters,
	buildOnlyCommand,
	buildTasksOf,
	buildsReadBy,
	failedTasks,
	preBuildFailure,
	preTestCommand,
	reportFileOf,
	scriptCommand,
	selectionOf,
} from "../lib/scripts/test-builds.js";

/**
 * Which packages a test tier builds before it runs (#1415).
 *
 * @remarks
 * Workspace links resolve to source, so most tests need nothing built. The lists here were measured, not reasoned:
 * with every `dist/prod` removed and the pre-test build off, the tests that read a build fail, and those are the ones
 * the `e2e` tier runs, so the `fast` tier builds nothing. The slow tier's packed-install e2e packs the plugin with
 * everything it depends on, so it alone needs that whole closure.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const workspaceNames = new Set(
	readdirSync(join(ROOT, "packages")).flatMap((dir) => {
		try {
			return [(JSON.parse(readFileSync(join(ROOT, "packages", dir, "package.json"), "utf8")) as { name: string }).name];
		} catch {
			return [];
		}
	}),
);

describe("the packages a test tier builds", () => {
	const everyRead = [
		...new Set([...READS_OWN_BUILD, ...Object.values(READS_OTHER_BUILDS).flat(), ...budgetPackages()]),
	];

	it("names only workspace packages, each once", () => {
		assert.isAbove(READS_OWN_BUILD.length, 0);
		assert.strictEqual(new Set(READS_OWN_BUILD).size, READS_OWN_BUILD.length);
		for (const name of READS_OWN_BUILD) assert.isTrue(workspaceNames.has(name), `${name} is not a workspace package`);
		for (const [project, reads] of Object.entries(READS_OTHER_BUILDS)) {
			assert.isTrue(workspaceNames.has(project), `${project} is not a workspace package`);
			assert.strictEqual(new Set(reads).size, reads.length, project);
			for (const name of reads) assert.isTrue(workspaceNames.has(name), `${name} is not a workspace package`);
		}
	});

	it("builds the listed packages alone for the e2e tier", () => {
		assert.deepStrictEqual(
			buildFilters("e2e"),
			everyRead.map((name) => `--filter=${name}`),
		);
		// No dependency closure: a `...` filter is what made a test tier build 41 packages.
		assert.isFalse(buildFilters("e2e").some((filter) => filter.includes("...")));
	});

	it("builds nothing for the fast, okf, hostile and full tiers, whatever a run selects", () => {
		const selection = { projects: [...workspaceNames], packedInstall: false };
		for (const tier of ["fast", "okf", "hostile", "full"] as const) {
			assert.deepStrictEqual(buildFilters(tier), [], tier);
			assert.deepStrictEqual(buildFilters(tier, selection), [], tier);
		}
	});

	// With no filter at all, turbo builds the whole workspace, so the script must run no command instead.
	it("runs no build command as a script for a tier with nothing to build", () => {
		assert.isUndefined(scriptCommand("fast"));
		assert.isUndefined(scriptCommand("okf"));
		assert.isUndefined(scriptCommand("hostile"));
		assert.isUndefined(scriptCommand("full"));
		assert.deepStrictEqual(scriptCommand("e2e"), buildCommand("e2e"));
	});

	it("adds the plugin's whole closure for the slow tier, and for a run with no tier, which includes it", () => {
		for (const tier of ["slow", undefined] as const) {
			const filters = buildFilters(tier);
			assert.include(filters, "--filter=@effected/plugin...");
			for (const name of everyRead) assert.include(filters, `--filter=${name}`);
		}
	});

	// The published agent plugin's build rewrites the committed plugin/builds trees; a test run must never do that.
	it("never builds the agent plugin", () => {
		for (const tier of ["fast", "e2e", "okf", "slow", "hostile", "full", undefined] as const) {
			assert.isFalse(buildFilters(tier).some((filter) => filter.includes("ai-plugins")));
		}
	});

	it("never builds the agent plugin for a selection either", () => {
		// The tracking package is no packages/ directory, so it is named here: selecting it must still build nothing of it.
		const selection = { projects: [...workspaceNames, "@effected/ai-plugins"], packedInstall: true };
		for (const tier of ["fast", "e2e", "okf", "slow", "hostile", "full", undefined] as const) {
			assert.isFalse(buildFilters(tier, selection).some((filter) => filter.includes("ai-plugins")));
		}
	});
});

describe("the packages a selected run builds (#1487)", () => {
	const root = "/repo";
	const names: Readonly<Record<string, string>> = {
		"/repo/packages/git": "@effected/git",
		"/repo/packages/testing": "@effected/testing",
		"/repo/packages/plugin": "@effected/plugin",
		"/repo/packages/engine": "@effected/engine",
	};
	const nameOf = (dir: string): string | undefined => names[dir];

	it("selects the project of each file under packages/, once, and nothing for a root test", () => {
		const selection = selectionOf(
			[
				"/repo/packages/git/__test__/Git.test.ts",
				"/repo/packages/git/__test__/deep/a.test.ts",
				"/repo/packages/testing/__test__/Growth.test.ts",
				"/repo/__test__/test-tiers.test.ts",
			],
			root,
			nameOf,
		);
		assert.deepStrictEqual(selection, { projects: ["@effected/git", "@effected/testing"], packedInstall: false });
	});

	it("marks the packed-install e2e when it is selected", () => {
		assert.isTrue(selectionOf([join(root, PACKED_INSTALL_E2E)], root, nameOf).packedInstall);
	});

	it("builds the budgeted packages when their root test is selected, and only then", () => {
		const selected = selectionOf([join(root, BUNDLE_BUDGETS_TEST)], root, nameOf);
		assert.deepStrictEqual(selected, { projects: [], packedInstall: false, bundleBudgets: true });
		assert.deepStrictEqual(
			buildFilters("e2e", selected),
			budgetPackages().map((name) => `--filter=${name}`),
		);
		const other = selectionOf([join(root, "__test__/test-tiers.test.ts")], root, nameOf);
		assert.deepStrictEqual(buildFilters("e2e", other), []);
	});

	it("builds only what the selected projects read, so a listed sibling outside the run is never built", () => {
		const filters = buildFilters(undefined, { projects: ["@effected/git", "@effected/testing"], packedInstall: false });
		assert.deepStrictEqual(filters, ["--filter=@effected/git"]);
	});

	it("builds nothing for a selection that reads no build, in every tier", () => {
		for (const tier of ["fast", "e2e", "okf", "slow", "hostile", "full", undefined] as const) {
			assert.deepStrictEqual(buildFilters(tier, { projects: ["@effected/testing"], packedInstall: false }), [], tier);
			assert.deepStrictEqual(buildFilters(tier, { projects: [], packedInstall: false }), [], tier);
		}
	});

	it("builds another package's output for the project that reads it, and not for that package's own run", () => {
		assert.deepStrictEqual(buildsReadBy("@effected/plugin"), ["@effected/plugin", "@effected/engine"]);
		assert.deepStrictEqual(buildsReadBy("@effected/engine"), []);
		assert.deepStrictEqual(buildFilters("e2e", { projects: ["@effected/engine"], packedInstall: false }), []);
	});

	it("adds the packed-install closure only when the packed-install e2e is selected", () => {
		const plugin = { projects: ["@effected/plugin"], packedInstall: false };
		assert.notInclude(buildFilters(undefined, plugin), "--filter=@effected/plugin...");
		assert.include(buildFilters("slow", { ...plugin, packedInstall: true }), "--filter=@effected/plugin...");
	});
});

describe("the tasks of a pre-test build (#1538)", () => {
	const kit = { projects: ["@effected/kit"], packedInstall: false };
	const plugin = { projects: ["@effected/plugin"], packedInstall: false };
	// The shape of `turbo run build --dry=json`, cut to the fields read.
	const task = (taskId: string) => ({ taskId, task: taskId.split("#")[1], package: taskId.split("#")[0] });

	it("leaves the typecheck gate's tasks out of a plan and keeps every other task", () => {
		const plan = {
			tasks: [
				task("@effected/kit#types:check:src"),
				task("@effected/git#types:check:src"),
				task("@effected/kit#build"),
				task("@effected/bundler#schema:build"),
				task("@effected/bundler#build"),
			],
		};
		assert.deepStrictEqual(buildTasksOf(plan), [
			"@effected/bundler#build",
			"@effected/bundler#schema:build",
			"@effected/kit#build",
		]);
		assert.deepStrictEqual(buildTasksOf({ tasks: [task("@effected/git#types:check:src")] }), []);
	});

	it("names as the gate the task turbo.json's build depends on, and no other typecheck", () => {
		const turbo = JSON.parse(readFileSync(join(ROOT, "turbo.json"), "utf8")) as {
			readonly tasks: Readonly<Record<string, { readonly dependsOn?: ReadonlyArray<string> }>>;
		};
		assert.deepStrictEqual(turbo.tasks.build?.dependsOn, [GATE_TASK]);
		// The chain that moves a dependent's hash with a sibling's source belongs to the gate itself.
		assert.deepStrictEqual(turbo.tasks[GATE_TASK]?.dependsOn, [`^${GATE_TASK}`]);
		// The full typecheck adds the tests, and no build waits on it.
		assert.notInclude(turbo.tasks.build?.dependsOn ?? [], "types:check");
	});

	it("refuses what is not a plan, so a changed turbo output cannot pass as nothing to build", () => {
		assert.throws(() => buildTasksOf({}), /not a turbo dry-run plan/);
		assert.throws(() => buildTasksOf(null), /not a turbo dry-run plan/);
		assert.throws(() => buildTasksOf({ tasks: [{ task: "build" }] }), /no taskId/);
	});

	it("runs the named tasks and nothing they do not name", () => {
		assert.deepStrictEqual(buildOnlyCommand(["@effected/kit#build"]), [
			"turbo",
			"run",
			"@effected/kit#build",
			"--only",
			"--output-logs=errors-only",
			"--log-prefix=none",
		]);
	});

	it("names one report file per command and mode, so two runs of one command share a lock", () => {
		const command = buildCommand(undefined, kit);
		assert.strictEqual(reportFileOf("/repo", "ungated", command), reportFileOf("/repo", "ungated", [...command]));
		assert.notStrictEqual(reportFileOf("/repo", "ungated", command), reportFileOf("/repo", "gated", command));
		assert.notStrictEqual(
			reportFileOf("/repo", "ungated", command),
			reportFileOf("/repo", "ungated", buildCommand(undefined, plugin)),
		);
		assert.notStrictEqual(reportFileOf("/repo", "ungated", command), reportFileOf("/other", "ungated", command));
		assert.deepStrictEqual(preTestCommand("/repo", "ungated", command), [
			"tsx",
			join("/repo", "lib", "scripts", "test-builds.ts"),
			"--pre-test",
			reportFileOf("/repo", "ungated", command),
			"ungated",
			...command,
		]);
	});

	// The workspace's own graph, read through turbo and run by nothing: a dry run executes no task.
	const planOf = (command: ReadonlyArray<string>): unknown => {
		// The plan is larger than the megabyte spawnSync buffers by default, and turbo dies of the closed pipe.
		const dry = spawnSync("pnpm", ["exec", ...command, "--dry=json"], {
			cwd: ROOT,
			encoding: "utf8",
			maxBuffer: 256 * 1024 * 1024,
		});
		assert.strictEqual(dry.status, 0, dry.stderr);
		return JSON.parse(dry.stdout);
	};

	it("builds kit alone for a run of kit's tests, where the gated build typechecks others", { timeout: 60_000 }, () => {
		const plan = planOf(buildCommand(undefined, kit)) as { tasks: ReadonlyArray<{ task: string; package: string }> };
		const gate = plan.tasks.filter((each) => each.task === GATE_TASK).map((each) => each.package);
		// The coupling #1538 reports: the gate reaches packages kit only meets through a devDependency.
		assert.include(gate, "@effected/kit");
		assert.isAbove(gate.length, 1);
		// The full typecheck, which reads the tests, is in no build's plan: a sibling's broken test blocks no build.
		assert.isFalse(plan.tasks.some((each) => each.task === "types:check"));
		assert.deepStrictEqual(buildTasksOf(plan), ["@effected/kit#build"]);
	});

	it("keeps the builds the plugin's build depends on, in a run of the plugin's tests", { timeout: 60_000 }, () => {
		const tasks = buildTasksOf(planOf(buildCommand(undefined, plugin)));
		assert.include(tasks, "@effected/plugin#build");
		assert.include(tasks, "@effected/engine#build");
		// packages/plugin/turbo.json: its build depends on `^build`, which the ungated run must still honour.
		assert.include(tasks, "@effected/cli#build");
		assert.isFalse(tasks.some((id) => id.endsWith(`#${GATE_TASK}`)));
	});
});

describe("the report of a failed pre-test build (#1538)", () => {
	const command = ["turbo", "run", "build", "--filter=@effected/kit", "--output-logs=errors-only", "--log-prefix=none"];
	const errors = (count: number): ReadonlyArray<string> =>
		Array.from(
			{ length: count },
			(_, i) => `src/Git.ts(${i + 1},7): error TS2322: Type 'string' is not assignable to type 'number'.`,
		);
	// What turbo 2.11 prints for a failed task under --output-logs=errors-only --log-prefix=none.
	const stdoutOf = (lines: ReadonlyArray<string>, failed: ReadonlyArray<string>): string =>
		[
			"",
			"   • Packages in scope: @effected/kit",
			"   • Running build in 1 package",
			"   • Remote caching enabled",
			"",
			"cache miss, executing b8be5d6b69a7c2f5",
			"$ effect-tsgo tsc --noEmit -p tsconfig.src.json",
			...lines,
			"[ELIFECYCLE] Command failed with exit code 2.",
			"",
			"  Tasks:    19 successful, 21 total",
			" Cached:    19 cached, 21 total",
			"   Time:    1.003s ",
			...failed.map((task, i) => (i === 0 ? ` Failed:    ${task}` : `            ${task}`)),
			"",
		].join("\n");
	const stderr = [
		"@effected/git#types:check:src:  ERROR  command (/repo/packages/git) /usr/bin/pnpm run types:check:src exited (2)",
		" ERROR  run failed: command  exited (2)",
		"",
	].join("\n");

	it("names the package and the task that failed, with where it ran and how it exited", () => {
		assert.deepStrictEqual(failedTasks(stdoutOf(errors(2), ["@effected/git#types:check:src"]), stderr), [
			{ package: "@effected/git", task: "types:check:src", dir: "/repo/packages/git", exit: 2 },
		]);
	});

	it("reads the summary's Failed block when turbo wrote no error line, every entry of it", () => {
		const failed = ["@effected/git#types:check:src", "@effected/files#build"];
		assert.deepStrictEqual(failedTasks(stdoutOf([], failed), ""), [
			{ package: "@effected/git", task: "types:check:src" },
			{ package: "@effected/files", task: "build" },
		]);
	});

	it("names no task when turbo failed before it ran one", () => {
		assert.deepStrictEqual(failedTasks("", "  x Could not resolve workspace.\n"), []);
	});

	it("says it is the pre-test build, which task failed, the command and the supported escape", () => {
		const report = preBuildFailure({
			command,
			status: 2,
			stdout: stdoutOf(errors(3), ["@effected/git#types:check:src"]),
			stderr,
			root: "/repo",
		});
		assert.include(report, "The pre-test build failed, so no test ran");
		assert.include(report, "`Tests: 0/0 passed`");
		assert.include(report, "  Failed task: @effected/git#types:check:src (packages/git, exit 2)");
		assert.include(report, `  Command: pnpm exec ${command.join(" ")}`);
		assert.include(report, "EFFECTED_TEST_NO_BUILD=1");
		assert.include(report, "okf/conventions/testing-standards.md");
		// The diagnostics, without turbo's header or its run summary.
		assert.include(report, "Its output:");
		for (const line of errors(3)) assert.include(report, `  ${line}`);
		assert.notInclude(report, "Packages in scope");
		assert.notInclude(report, "cache miss");
		assert.notInclude(report, "Cached:");
	});

	it("keeps the tail of the diagnostics and says how much it left out", () => {
		const all = errors(500);
		const report = preBuildFailure({
			command,
			status: 2,
			stdout: stdoutOf(all, ["@effected/git#types:check:src"]),
			stderr,
		});
		// The 500 errors, the command echo and pnpm's failure line.
		assert.include(report, `The last ${REPORT_BOUNDS.lines} of the 502 lines of its output:`);
		assert.include(report, all[499] as string);
		assert.notInclude(report, all[400] as string);
	});

	it("is bounded whatever the build printed: many errors, long lines, many failed tasks", () => {
		const wide = `src/Wide.ts(1,1): error TS2322: ${"x".repeat(5_000)}`;
		const failed = Array.from({ length: 30 }, (_, i) => `@effected/p${i}#types:check:src`);
		const report = preBuildFailure({
			command,
			status: 2,
			stdout: stdoutOf(
				Array.from({ length: 10_000 }, () => wide),
				failed,
			),
			stderr: "",
		});
		const lines = report.split("\n");
		assert.isAtMost(lines.length, REPORT_BOUNDS.lines + REPORT_BOUNDS.tasks + 16);
		// Two columns of indent before each diagnostic line.
		for (const line of lines) assert.isAtMost(line.length, REPORT_BOUNDS.columns + 2);
		assert.include(report, `  and ${30 - REPORT_BOUNDS.tasks} more`);
	});

	it("reports a build that failed before any task from what it wrote on stderr", () => {
		const report = preBuildFailure({
			command,
			status: 1,
			stdout: "",
			stderr: "  x Could not resolve workspace.\n",
		});
		assert.include(report, "  Failed task: none named; the command exited 1");
		assert.include(report, "    x Could not resolve workspace.");
		assert.include(report, "EFFECTED_TEST_NO_BUILD=1");
	});

	it("reports a command that never exited and printed nothing", () => {
		const report = preBuildFailure({ command, status: null, stdout: "", stderr: "" });
		assert.include(report, "  Failed task: none named; the command never exited");
		assert.include(report, "The command printed nothing.");
	});
});

describe("the pre-test mode of the build script (#1538)", () => {
	const script = join(ROOT, "lib", "scripts", "test-builds.ts");
	const run = (reportFile: string, command: ReadonlyArray<string>) =>
		spawnSync("pnpm", ["exec", "tsx", script, "--pre-test", reportFile, "gated", ...command], {
			cwd: ROOT,
			encoding: "utf8",
		});

	it("prints nothing, and leaves a report only when the command fails", { timeout: 60_000 }, () => {
		const dir = mkdtempSync(join(tmpdir(), "effected-pre-test-"));
		try {
			const reportFile = join(dir, "report.txt");
			const failing = ["node", "-e", "console.log('src/A.ts(1,1): error TS2322: no.');process.exit(3)"];
			const failed = run(reportFile, failing);
			assert.strictEqual(failed.status, 1);
			// Silent: AgentPlugin.runScript echoes whatever a failed command printed, and the report is the setup's to print.
			assert.strictEqual(failed.stdout, "");
			assert.strictEqual(failed.stderr, "");
			const report = readFileSync(reportFile, "utf8");
			assert.include(report, "The pre-test build failed, so no test ran");
			assert.include(report, "  Failed task: none named; the command exited 3");
			assert.include(report, `  Command: pnpm exec ${failing.join(" ")}`);
			assert.include(report, "  src/A.ts(1,1): error TS2322: no.");

			// A report from an earlier failure never outlives a build that passed.
			const passed = run(reportFile, ["node", "-e", "console.log('built')"]);
			assert.strictEqual(passed.status, 0);
			assert.strictEqual(passed.stdout, "");
			assert.isFalse(existsSync(reportFile));
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it("reports a plan that cannot be read, in the ungated mode, and builds nothing", { timeout: 60_000 }, () => {
		const dir = mkdtempSync(join(tmpdir(), "effected-pre-test-"));
		try {
			const reportFile = join(dir, "report.txt");
			// The mode asks the command for its plan, with `--dry=json`, before it runs anything, and this prints none.
			const ran = spawnSync(
				"pnpm",
				["exec", "tsx", script, "--pre-test", reportFile, "ungated", "node", "-e", "console.log('built')", "--"],
				{ cwd: ROOT, encoding: "utf8" },
			);
			assert.strictEqual(ran.status, 1);
			assert.strictEqual(ran.stdout, "");
			const report = readFileSync(reportFile, "utf8");
			assert.include(report, "  Failed task: none named; the command exited 0");
			assert.include(report, "The plan of the build could not be read");
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it("is what the setup runs, with the typecheck chain left to CI", () => {
		const setup = readFileSync(join(ROOT, "vitest.setup.ts"), "utf8");
		assert.include(setup, 'const mode: PreTestMode = process.env.CI ? "gated" : "ungated";');
		assert.include(setup, 'AgentPlugin.runScript(["pnpm", "exec", ...preTestCommand(ROOT, mode, command)])');
		// The agent console drops a global setup's thrown error, so the report is written as well as thrown.
		assert.include(setup, "process.stderr.write(");
		assert.include(setup, 'process.env.EFFECTED_TEST_NO_BUILD === "1"');
	});
});
