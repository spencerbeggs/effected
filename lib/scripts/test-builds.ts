/**
 * Which packages a test run builds before it runs, and the command that builds them (#1415, #1487).
 *
 * @remarks
 * Workspace links resolve to source, so a test sees a sibling's edit with nothing built. Only a test that reads
 * built output needs a build, and only of the package it reads. The fast tier once built the plugin and everything
 * it depends on, 41 packages and six minutes on a runner, for tests that read twelve.
 *
 * `READS_OWN_BUILD` and `READS_OTHER_BUILDS` were measured, not reasoned: with every `dist/prod` removed and the
 * pre-test build off, the tests that read a build failed in exactly these packages. To measure it again, remove the
 * build output, run a tier with `EFFECTED_TEST_NO_BUILD=1`, and read what fails. The `fast` tier builds nothing: the
 * test files that read a build are the `.e2e.test.ts` files and `BUILD_READING_TESTS` (`test-tiers.ts`), which the
 * `e2e` tier runs behind these lists. The `okf`, `hostile` and `full` tiers build nothing either. A runner starts
 * from a clean checkout, so a test that comes to read a build these lists do not name fails there.
 * `__test__/reads-own-build.test.ts` catches the common shape of that omission: a package test that builds a path
 * into `dist/prod` from its own location, in a package these lists do not name, or in a file the `fast` tier runs,
 * and a hostile or depth-aware file that does so itself or through a helper it imports.
 *
 * A run builds only for the projects it selects: `vitest.setup.ts` passes the selected test files, so a type error
 * mid-edit in one listed package no longer fails the build, and so the run, for a package with no edge to it. Run as
 * a script, for CI, it builds a tier's whole list through turbo: `tsx lib/scripts/test-builds.ts fast`.
 *
 * Outside CI the pre-test build leaves out the `types:check:src` tasks turbo chains in front of each build (#1538).
 * That chain follows `^types:check:src` through every workspace dependency, devDependencies included:
 * `@effected/kit` tests against `@effected/workspaces`, which depends on `@effected/git`, so a run of kit's tests
 * typechecked git's sources, and those of twenty packages in all, to build one. The gate reads no test file, so a
 * sibling's broken test no longer reaches it, but a sibling's source mid-edit still does. A test reads the built
 * output, and the build reads no sibling's typecheck. Every other task in the build's graph still runs, in order: the plugin's build
 * depends on its dependencies' builds and the bundler's on its `schema:build`. CI keeps the chain, so the setup's
 * builds there are cache hits on the ones the script made a moment earlier.
 *
 * The same script is what `vitest.setup.ts` runs the build through: `--pre-test <report file> <mode> <command...>`
 * runs the command with its output captured and, when it fails, writes `preBuildFailure`'s bounded report to the
 * file for the setup to throw.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { Tier } from "./test-tiers.js";
import { parseTier } from "./test-tiers.js";

/** The packages with a test, in some tier, that reads the package's own built output. */
export const READS_OWN_BUILD = [
	"@effected/cli",
	"@effected/cli-kit",
	"@effected/commands",
	"@effected/config-file",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/crypto",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/env",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/facts",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/files",
	// Its testing-declarations test reads the built `./testing` declarations.
	"@effected/git",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/github",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/github-commands",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/glob",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/http",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/images",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/jsonc",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/jsonl",
	// Its built-package test reads the built exports, entries and declarations, and runs a verification.
	"@effected/jwt",
	"@effected/kit",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/lsp",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/manifest",
	// Its subpaths and built-package tests read the built graph: the root must reach no optional frontmatter engine.
	"@effected/markdown",
	"@effected/mcp",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/memfs",
	"@effected/npm",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/oauth",
	"@effected/plugin",
	"@effected/pnpm",
	"@effected/pnpm-plugin-effected",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/runtimes",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/s3",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/schema-org",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/schemastore",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/semver",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/shell",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/source",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/spdx",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/store",
	"@effected/webhooks",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/telemetry",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/templates",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/toml",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/walker",
	// Its schema-entry test walks the built ./schema graph: the workerd entry must reach `effect` alone.
	"@effected/workspaces",
	// Its built-package test reads the built exports, entries and declarations.
	"@effected/yaml",
] as const;

/** The projects with a test that reads another package's built output, and the packages it reads. */
export const READS_OTHER_BUILDS: Readonly<Record<string, ReadonlyArray<string>>> = {
	// The built-package test's consumer installs the builds of commands' two kit dependencies.
	"@effected/commands": ["@effected/source", "@effected/telemetry"],
	// The built-package test's consumer installs the build of telemetry, crypto's one kit dependency.
	"@effected/crypto": ["@effected/telemetry"],
	// The built-package test's consumer installs the build of telemetry, env's one kit dependency.
	"@effected/env": ["@effected/telemetry"],
	// The built-package test's consumer installs the builds of the kit packages files depends on.
	"@effected/files": ["@effected/source", "@effected/telemetry"],
	// The built-package test's consumer installs the builds of github's five kit dependencies.
	"@effected/github": [
		"@effected/crypto",
		"@effected/http",
		"@effected/jwt",
		"@effected/semver",
		"@effected/telemetry",
	],
	// The built-package test's consumer installs the build of source, github-commands' one dependency.
	"@effected/github-commands": ["@effected/source"],
	// The built-package test's consumer installs the build of telemetry, glob's one kit dependency.
	"@effected/glob": ["@effected/telemetry"],
	// The built-package test's consumer installs the build of telemetry, http's one kit dependency.
	"@effected/http": ["@effected/telemetry"],
	// The built-package test's consumer installs the builds of images' two kit dependencies.
	"@effected/images": ["@effected/crypto", "@effected/telemetry"],
	// The built-package test's consumer installs the builds of source and telemetry, jsonc's two kit dependencies.
	"@effected/jsonc": ["@effected/source", "@effected/telemetry"],
	// The built-package test's consumer installs the builds of source and telemetry, jsonl's two kit dependencies.
	"@effected/jsonl": ["@effected/source", "@effected/telemetry"],
	// The built-package test's consumer installs the builds of jwt's three kit dependencies.
	"@effected/jwt": ["@effected/crypto", "@effected/http", "@effected/telemetry"],
	// The built-package test's consumer installs the build of telemetry, lsp's one kit dependency.
	"@effected/lsp": ["@effected/telemetry"],
	// The built-package test's consumers install the builds of markdown's two kit dependencies and its three peers.
	"@effected/markdown": [
		"@effected/jsonc",
		"@effected/source",
		"@effected/telemetry",
		"@effected/toml",
		"@effected/yaml",
	],
	// The built-package test's consumer installs the builds of oauth's five kit dependencies, and of source for commands and files.
	"@effected/oauth": [
		"@effected/commands",
		"@effected/crypto",
		"@effected/files",
		"@effected/http",
		"@effected/source",
		"@effected/telemetry",
	],
	// The plugin's entry test loads the engine's built build entry; the engine's own tests read no build.
	"@effected/plugin": ["@effected/engine"],
	// The built-package test's consumer installs the builds of runtimes' four kit dependencies.
	"@effected/runtimes": ["@effected/crypto", "@effected/http", "@effected/semver", "@effected/telemetry"],
	// The built-package test's consumer installs the builds of s3's three kit dependencies.
	"@effected/s3": ["@effected/crypto", "@effected/http", "@effected/telemetry"],
	// The built-package test's consumer installs the build of telemetry, schema-org's one dependency.
	"@effected/schema-org": ["@effected/telemetry"],
	// The built-package test's consumer installs the builds of schemastore's three kit dependencies, and of source for files.
	"@effected/schemastore": ["@effected/files", "@effected/semver", "@effected/source", "@effected/telemetry"],
	// The built-package test's consumer installs the build of telemetry, semver's one kit dependency.
	"@effected/semver": ["@effected/telemetry"],
	// The built-package test's consumer installs the build of telemetry, shell's one dependency.
	"@effected/shell": ["@effected/telemetry"],
	// The built-package test's consumer installs the build of telemetry, spdx's one dependency.
	"@effected/spdx": ["@effected/telemetry"],
	// The built-package test's consumer installs the build of telemetry, store's one kit dependency.
	"@effected/store": ["@effected/telemetry"],
	// The built-package test's consumer installs the builds of files and telemetry, and of source for files.
	"@effected/templates": ["@effected/files", "@effected/source", "@effected/telemetry"],
	// The built-package test's consumer installs the builds of the two kit packages walker reaches.
	"@effected/walker": ["@effected/glob", "@effected/telemetry"],
	// The built-package test's consumer installs the builds of webhooks' two kit dependencies.
	"@effected/webhooks": ["@effected/crypto", "@effected/telemetry"],
	// The built-package test's consumer installs the builds of source and telemetry, toml's two kit dependencies.
	"@effected/toml": ["@effected/source", "@effected/telemetry"],
	// The built-package test's consumer installs the builds of source and telemetry, yaml's two kit dependencies.
	"@effected/yaml": ["@effected/source", "@effected/telemetry"],
};

/**
 * The plugin with everything it depends on: the slow tier's packed-install e2e packs and installs them all.
 * Named, never the whole workspace, because the agent plugin's build rewrites the committed `plugin/builds` trees
 * and a test run must not rewrite committed files (#1084).
 */
const PACKED_INSTALL_CLOSURE = "@effected/plugin...";

/** The test file the packed-install closure is built for, repo-relative. */
export const PACKED_INSTALL_E2E = "packages/plugin/__test__/e2e/packed-install.e2e.test.ts";

/** The root test that bundles the {@link budgetPackages}, repo-relative. */
export const BUNDLE_BUDGETS_TEST = "__test__/bundle-budgets.test.ts";

const REPO_ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** The directory of the kit package `name` under `root`: `@effected/files` is `packages/files`. */
export const packageDir = (name: string, root: string): string =>
	join(root, "packages", name.replace(/^@effected\//, ""));

/** Reads a kit package's source manifest under `root`, by the package's name. */
export const manifestReader =
	(root: string) =>
	(name: string): unknown =>
		JSON.parse(readFileSync(join(packageDir(name, root), "package.json"), "utf8"));

/** `names` and every `@effected/*` package an install of them brings: dependencies and peers, transitively, sorted. */
export const kitClosure = (
	names: ReadonlyArray<string>,
	manifestOf: (name: string) => unknown = manifestReader(REPO_ROOT),
): ReadonlyArray<string> => {
	const reached = new Set(names);
	for (const name of reached) {
		const manifest = manifestOf(name) as Partial<
			Record<"dependencies" | "peerDependencies", Readonly<Record<string, string>>>
		>;
		for (const each of Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies })) {
			if (each.startsWith("@effected/")) reached.add(each);
		}
	}
	return [...reached].sort();
};

/** The packages the bundle budgets read a build of: each budget's package and its kit dependencies. */
export const budgetPackages = (): ReadonlyArray<string> => {
	const budgets = JSON.parse(
		readFileSync(join(REPO_ROOT, "lib/configs/bundle-budgets.json"), "utf8"),
	) as ReadonlyArray<{
		readonly package: string;
	}>;
	return kitClosure(budgets.map((budget) => budget.package));
};

/** What a run selects: the projects its test files belong to, and which of the files with builds of their own. */
export interface Selection {
	readonly projects: ReadonlyArray<string>;
	/** Whether the packed-install e2e is among the files. */
	readonly packedInstall: boolean;
	/** Whether the bundle budgets' test is among the files. */
	readonly bundleBudgets?: boolean;
}

/** The packages a project's tests read built output from: its own when it is listed, and the others it reads. */
export const buildsReadBy = (project: string): ReadonlyArray<string> => [
	...((READS_OWN_BUILD as ReadonlyArray<string>).includes(project) ? [project] : []),
	...(READS_OTHER_BUILDS[project] ?? []),
];

/** Every package some test reads built output from, each once. */
const everyBuildRead = (): ReadonlyArray<string> => [
	...new Set([...READS_OWN_BUILD, ...Object.values(READS_OTHER_BUILDS).flat(), ...budgetPackages()]),
];

/**
 * The `turbo run build` filters for `tier`, scoped to `selection` when one is given.
 *
 * @remarks
 * With no selection, which is the CI script's case, the tier's whole list: the slow tier, and a run with no tier,
 * which includes the slow files, add the packed-install closure. With a selection, only the packages its projects
 * read, those of the bundle budgets when their test is selected, and the closure only when the packed-install e2e is.
 * An empty result means nothing to build, which is always so for the `fast`, `okf`, `hostile` and `full` tiers: none
 * of their files reads a build.
 */
export const buildFilters = (tier: Tier | undefined, selection?: Selection): ReadonlyArray<string> => {
	if (tier === "fast" || tier === "okf" || tier === "hostile" || tier === "full") return [];
	const packages =
		selection === undefined
			? everyBuildRead()
			: [
					...new Set([
						...selection.projects.flatMap((p) => buildsReadBy(p)),
						...(selection.bundleBudgets ? budgetPackages() : []),
					]),
				];
	const own = packages.map((name) => `--filter=${name}`);
	const closure = selection === undefined ? tier === "slow" || tier === undefined : selection.packedInstall;
	return closure ? [`--filter=${PACKED_INSTALL_CLOSURE}`, ...own] : own;
};

/** How turbo reports a build: the output of a failed task alone, with no prefix on its lines. */
const LOG_FLAGS = ["--output-logs=errors-only", "--log-prefix=none"] as const;

/** The whole build command for `tier` and `selection`, as arguments to `pnpm exec`. */
export const buildCommand = (tier: Tier | undefined, selection?: Selection): ReadonlyArray<string> => [
	"turbo",
	"run",
	"build",
	...buildFilters(tier, selection),
	...LOG_FLAGS,
];

/**
 * The command the script runs for `tier`, or `undefined` when the tier has nothing to build: with no filter, turbo
 * would build the whole workspace.
 */
export const scriptCommand = (tier: Tier | undefined): ReadonlyArray<string> | undefined =>
	buildFilters(tier).length === 0 ? undefined : buildCommand(tier);

/**
 * The task a build runs behind as a gate: the typecheck of what the package ships, which the build reads nothing
 * from. It is the task `turbo.json`'s `build` names in `dependsOn`; the full `types:check`, which adds the tests,
 * is in no build's graph.
 */
export const GATE_TASK = "types:check:src";

/**
 * The tasks of a build command's graph that are not the typecheck gate, as `package#task` ids, from the command's
 * `--dry=json` plan.
 *
 * @remarks
 * Read from turbo's own plan, never from a list kept here, so a task a build comes to depend on is in the run the
 * day `turbo.json` names it. Throws when `plan` is not a turbo plan.
 */
export const buildTasksOf = (plan: unknown): ReadonlyArray<string> => {
	const tasks = (plan as { readonly tasks?: unknown } | null)?.tasks;
	if (!Array.isArray(tasks)) throw new Error("not a turbo dry-run plan: it has no tasks");
	return tasks
		.filter((each: { readonly task?: unknown }) => each.task !== GATE_TASK)
		.map((each: { readonly taskId?: unknown }) => {
			if (typeof each.taskId !== "string") throw new Error("not a turbo dry-run plan: a task has no taskId");
			return each.taskId;
		})
		.sort();
};

/**
 * The command that runs `taskIds` and nothing they do not name, as arguments to `pnpm exec`. Under `--only` turbo
 * keeps the order between two tasks that are both named and drops every task that is not.
 */
export const buildOnlyCommand = (taskIds: ReadonlyArray<string>): ReadonlyArray<string> => [
	"turbo",
	"run",
	...taskIds,
	"--only",
	...LOG_FLAGS,
];

/** Reads the `name` of the package in `dir`, or `undefined` when it has no readable manifest. */
const packageNameFromDisk = (dir: string): string | undefined => {
	try {
		return (JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { name?: string }).name;
	} catch {
		return undefined;
	}
};

/**
 * The selection the absolute test `files` make: each file under `packages/<dir>/` selects that package's project.
 * A root test selects nothing to build, but for the bundle budgets' own.
 */
export const selectionOf = (
	files: ReadonlyArray<string>,
	root: string,
	nameOf: (dir: string) => string | undefined = packageNameFromDisk,
): Selection => {
	const projects = new Set<string>();
	const packedInstall = resolve(root, PACKED_INSTALL_E2E);
	const bundleBudgets = resolve(root, BUNDLE_BUDGETS_TEST);
	let selectsPackedInstall = false;
	let selectsBundleBudgets = false;
	for (const file of files) {
		if (resolve(file) === packedInstall) selectsPackedInstall = true;
		if (resolve(file) === bundleBudgets) selectsBundleBudgets = true;
		const [top, dir] = relative(root, resolve(file)).split(sep);
		if (top !== "packages" || dir === undefined) continue;
		const name = nameOf(join(root, "packages", dir));
		if (name !== undefined) projects.add(name);
	}
	return {
		projects: [...projects].sort(),
		packedInstall: selectsPackedInstall,
		...(selectsBundleBudgets ? { bundleBudgets: true } : {}),
	};
};

/** A turbo task that failed: `package#task`, with the directory it ran in and its exit code when turbo said. */
export interface FailedTask {
	readonly package: string;
	readonly task: string;
	readonly dir?: string;
	readonly exit?: number;
}

/** One finished run of a pre-test build command. */
export interface BuildRun {
	/** The command, as arguments to `pnpm exec`. */
	readonly command: ReadonlyArray<string>;
	/** The exit code, or `null` when the command never exited: it could not start, or a signal ended it. */
	readonly status: number | null;
	readonly stdout: string;
	readonly stderr: string;
	/** The repo root, to print a task's directory relative to it. */
	readonly root?: string;
}

/** The bounds of a failure report: the tasks it names, the diagnostic lines it keeps, and the width of each. */
export const REPORT_BOUNDS = { tasks: 4, lines: 40, columns: 240 } as const;

/** The variable that turns the pre-test build off, and its only sanctioned use outside a measurement. */
const ESCAPE: ReadonlyArray<string> = [
	"When the task that failed is in a package your tests do not read, build the packages they do read",
	"(`pnpm build --filter <pkg>`), rerun with EFFECTED_TEST_NO_BUILD=1, and say in your report that you did",
	"(okf/conventions/testing-standards.md). Otherwise fix the task: the tests would read a build that is not there.",
];

// biome-ignore lint/suspicious/noControlCharactersInRegex: the escape character is what an ANSI sequence starts with.
const ANSI = /\u001B\[[0-9;]*[A-Za-z]/g;

/** `text` as lines, with colour codes and trailing whitespace removed. */
const linesOf = (text: string): ReadonlyArray<string> =>
	text
		.replace(ANSI, "")
		.split(/\r?\n/)
		.map((line) => line.trimEnd());

/** `line`, cut to `columns` with an ellipsis when it is longer. */
const clip = (line: string, columns: number): string =>
	line.length > columns ? `${line.slice(0, columns - 1)}\u2026` : line;

/** turbo's line for a task whose command failed: `pkg#task:  ERROR  command (dir) <command> exited (code)`. */
const TASK_ERROR = /^(\S+)#(\S+):\s+ERROR\s+command \((.*?)\) .*exited \((\d+)\)$/;

/** A `pkg#task` entry of the `Failed:` block of turbo's run summary. */
const SUMMARY_FAILED = /^\s*(?:Failed:)?\s+(\S+)#(\S+)$/;

/**
 * The tasks a failed turbo run names as failed: from the error line turbo writes for each on stderr, or, when it
 * wrote none, from the `Failed:` block of its summary. Empty when turbo failed before it ran a task.
 */
export const failedTasks = (stdout: string, stderr: string): ReadonlyArray<FailedTask> => {
	const tasks = new Map<string, FailedTask>();
	for (const line of linesOf(stderr)) {
		const match = TASK_ERROR.exec(line.trimStart());
		if (match === null) continue;
		const [, name, task, dir, exit] = match as unknown as [string, string, string, string, string];
		tasks.set(`${name}#${task}`, { package: name, task, dir, exit: Number(exit) });
	}
	if (tasks.size > 0) return [...tasks.values()];
	const lines = linesOf(stdout);
	const start = lines.findIndex((line) => /^\s*Failed:\s/.test(line));
	if (start === -1) return [];
	for (const line of lines.slice(start)) {
		const match = SUMMARY_FAILED.exec(line);
		if (match === null) break;
		const [, name, task] = match as unknown as [string, string, string];
		tasks.set(`${name}#${task}`, { package: name, task });
	}
	return [...tasks.values()];
};

/**
 * What the failed tasks printed: turbo's stdout between its header and its run summary, which under
 * `--output-logs=errors-only` is the output of the failed tasks alone. Falls back to stderr when that is empty,
 * which is the case when turbo itself failed.
 */
const diagnosticsOf = (stdout: string, stderr: string): ReadonlyArray<string> => {
	const lines = linesOf(stdout);
	const summary = lines.findLastIndex((line) => /^\s*Tasks:\s+\d+ successful/.test(line));
	const header = lines.findLastIndex((line) => /^\s*\u2022 /.test(line));
	const body = lines
		.slice(header + 1, summary === -1 ? lines.length : summary)
		.filter((line) => line !== "" && !/^cache (?:miss|hit)/.test(line));
	return body.length > 0 ? body : linesOf(stderr).filter((line) => line !== "");
};

/**
 * The report of a failed pre-test build: that it is the build and not a test, which task of which package failed,
 * the command, the tail of the failed tasks' output, and the supported way to run without the build.
 *
 * @remarks
 * Bounded by `REPORT_BOUNDS` whatever the build printed, so a typecheck with a thousand errors costs a reader the
 * same forty lines.
 */
export const preBuildFailure = (run: BuildRun): string => {
	const failed = failedTasks(run.stdout, run.stderr);
	const describe = (task: FailedTask): string => {
		const inside = task.dir === undefined || run.root === undefined ? undefined : relative(run.root, task.dir);
		const dir = inside === undefined || inside.startsWith("..") ? task.dir : inside.split(sep).join("/");
		const detail = [...(dir ? [dir] : []), ...(task.exit === undefined ? [] : [`exit ${task.exit}`])];
		return `${task.package}#${task.task}${detail.length > 0 ? ` (${detail.join(", ")})` : ""}`;
	};
	const named = failed.slice(0, REPORT_BOUNDS.tasks).map((task) => `  Failed task: ${describe(task)}`);
	const unnamed = failed.length - named.length;
	const diagnostics = diagnosticsOf(run.stdout, run.stderr);
	const tail = diagnostics.slice(-REPORT_BOUNDS.lines).map((line) => clip(line, REPORT_BOUNDS.columns));
	return [
		"The pre-test build failed, so no test ran: a `Tests: 0/0 passed` line beside this report is this failure, not",
		"an empty selection. It is the build vitest.setup.ts runs before the tests, for the packages whose tests read",
		"built output, and it is not a test failure.",
		"",
		...(failed.length === 0
			? [`  Failed task: none named; the command ${run.status === null ? "never exited" : `exited ${run.status}`}`]
			: named),
		...(unnamed > 0 ? [`  and ${unnamed} more`] : []),
		`  Command: ${clip(`pnpm exec ${run.command.join(" ")}`, 2 * REPORT_BOUNDS.columns)}`,
		"",
		...(tail.length === 0
			? ["The command printed nothing."]
			: [
					tail.length === diagnostics.length
						? "Its output:"
						: `The last ${tail.length} of the ${diagnostics.length} lines of its output:`,
					...tail.map((line) => `  ${line}`),
				]),
		"",
		...ESCAPE,
	].join("\n");
};

/** How the pre-test build runs: behind the typecheck gate, as `pnpm build` does, or the gate's tasks left out. */
export type PreTestMode = "gated" | "ungated";

/**
 * Where the report of a failed pre-test run of `command` in `root` is written: one file per command and mode, in the
 * temporary directory.
 *
 * @remarks
 * Named for the command and nothing else, because `AgentPlugin.runScript` keys its lock on the command line: a path
 * that differed between two concurrent runs would give each its own lock and let their builds race.
 */
export const reportFileOf = (root: string, mode: PreTestMode, command: ReadonlyArray<string>): string => {
	const key = createHash("sha256")
		.update([root, mode, ...command].join("\n"))
		.digest("hex")
		.slice(0, 16);
	return join(tmpdir(), `effected-pre-test-build-${key}.txt`);
};

/** The arguments, to `pnpm exec`, that run `command` through this script's `--pre-test` mode. */
export const preTestCommand = (
	root: string,
	mode: PreTestMode,
	command: ReadonlyArray<string>,
): ReadonlyArray<string> => [
	"tsx",
	join(root, "lib", "scripts", "test-builds.ts"),
	"--pre-test",
	reportFileOf(root, mode, command),
	mode,
	...command,
];

/** Runs `command` under `pnpm exec` with its output captured. */
const capture = (command: ReadonlyArray<string>): BuildRun => {
	const ran = spawnSync("pnpm", ["exec", ...command], {
		encoding: "utf8",
		stdio: ["ignore", "pipe", "pipe"],
		maxBuffer: 256 * 1024 * 1024,
	});
	const stderr = ran.error === undefined ? ran.stderr : `${ran.stderr ?? ""}\n${ran.error.message}`;
	const root = resolve(fileURLToPath(import.meta.url), "..", "..", "..");
	return { command, status: ran.status, stdout: ran.stdout ?? "", stderr, root };
};

/**
 * Runs `command`, or in the `ungated` mode the tasks of its plan that are not the typecheck gate, and writes the
 * failure report to `reportFile` when the run fails. Prints nothing: `AgentPlugin.runScript` echoes whatever a
 * failed command printed, and the report is the setup's to print.
 */
const runPreTest = (reportFile: string, mode: PreTestMode, command: ReadonlyArray<string>): number => {
	rmSync(reportFile, { force: true });
	const fail = (run: BuildRun): number => {
		writeFileSync(reportFile, preBuildFailure(run));
		return 1;
	};
	if (mode === "gated") {
		const built = capture(command);
		return built.status === 0 ? 0 : fail(built);
	}
	const planned = capture([...command, "--dry=json"]);
	if (planned.status !== 0) return fail(planned);
	let tasks: ReadonlyArray<string>;
	try {
		tasks = buildTasksOf(JSON.parse(planned.stdout));
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		return fail({ ...planned, stdout: "", stderr: `The plan of the build could not be read: ${reason}` });
	}
	if (tasks.length === 0) return 0;
	const built = capture(buildOnlyCommand(tasks));
	return built.status === 0 ? 0 : fail(built);
};

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
	try {
		const [first, reportFile, mode, ...command] = process.argv.slice(2);
		if (first === "--pre-test") {
			if (reportFile === undefined || (mode !== "gated" && mode !== "ungated") || command.length === 0) {
				throw new Error("usage: test-builds.ts --pre-test <report file> <gated|ungated> <command...>");
			}
			process.exitCode = runPreTest(reportFile, mode, command);
		} else {
			const command = scriptCommand(parseTier(first));
			if (command !== undefined) {
				const built = spawnSync("pnpm", ["exec", ...command], { stdio: "inherit" });
				process.exitCode = built.status ?? 1;
			}
		}
	} catch (error) {
		process.stderr.write(`test-builds: ${error instanceof Error ? error.message : String(error)}\n`);
		process.exitCode = 1;
	}
}
