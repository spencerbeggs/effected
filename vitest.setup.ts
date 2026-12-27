import { readFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { AgentPlugin } from "@vitest-agent/plugin";
import type { TestProject } from "vitest/node";
import type { PreTestMode, Selection } from "./lib/scripts/test-builds.js";
import {
	buildCommand,
	buildFilters,
	preBuildFailure,
	preTestCommand,
	reportFileOf,
	selectionOf,
} from "./lib/scripts/test-builds.js";
import { parseTier } from "./lib/scripts/test-tiers.js";

const ROOT = fileURLToPath(new URL(".", import.meta.url));

/**
 * What this run selects, from the test files vitest collected before it started the global setup, or `undefined`
 * (build for everything) when that is not known: a watch run, which reruns other files later under the same setup,
 * or an empty path list. `state` is vitest's experimental state API, so its absence falls back the same way.
 */
const selectionFor = (project: TestProject): Selection | undefined => {
	if (project.vitest.config.watch) return undefined;
	const files = project.vitest.state?.getPaths?.() ?? [];
	return files.length === 0 ? undefined : selectionOf(files, ROOT);
};

/**
 * The error a failed pre-test build is reported as: the report the build script left, or, when it left none because
 * the script itself failed, one made from what `runScript` captured.
 *
 * @remarks
 * The message is the whole report, for a caller that shows a setup error's message and nothing else, and the stack
 * is dropped: its frames are this file's and vitest's.
 */
const preBuildError = (mode: PreTestMode, command: ReadonlyArray<string>, failure: unknown): Error => {
	const reportFile = reportFileOf(ROOT, mode, command);
	let report: string;
	try {
		report = readFileSync(reportFile, "utf8");
		rmSync(reportFile, { force: true });
	} catch {
		const captured = (failure ?? {}) as { exitCode?: number; stdout?: string; stderr?: string };
		report = preBuildFailure({
			command,
			status: captured.exitCode ?? null,
			stdout: captured.stdout ?? "",
			stderr: captured.stderr ?? String(failure),
			root: ROOT,
		});
	}
	const error = new Error(report);
	error.name = "PreTestBuildFailed";
	error.stack = `${error.name}: ${report}`;
	return error;
};

export function setup(project: TestProject) {
	// The way to measure which packages a tier reads built output from (see lib/scripts/test-builds.ts): with this
	// set and the build output removed, whatever fails is what needs building. Never set it to make a run faster;
	// okf/conventions/testing-standards.md says when else it is sanctioned.
	if (process.env.EFFECTED_TEST_NO_BUILD === "1") return;
	// `AgentPlugin.runScript` skips its command outright when the done-marker it wrote on the last
	// success is younger than VITEST_AGENT_RUNSCRIPT_BUILT_RECENTLY_MS (30 s by default). That
	// short-circuit is meant for a concurrent waiter trusting the winner's build, but it applies to
	// the NEXT sequential run too: a src edit between two runs inside the window never reached
	// `dist/prod`, and the downstream tests read the stale build (effected#1084). A 1 ms window keeps
	// the lock's serialization and drops the trust; turbo's cache makes the re-run a fast no-op.
	process.env.VITEST_AGENT_RUNSCRIPT_BUILT_RECENTLY_MS ??= "1";
	// Workspace links resolve to source, so only the packages whose tests read built output build here, and only for
	// the projects this run selects: a type error mid-edit in a listed package fails only the runs that read its
	// build (#1487). The packed-install closure builds only when the packed-install e2e is selected. The lists and
	// why they are what they are live in lib/scripts/test-builds.ts.
	const tier = parseTier(process.env.EFFECTED_TEST_TIER);
	const selection = selectionFor(project);
	if (buildFilters(tier, selection).length === 0) return;
	// Outside CI the source typecheck tasks (types:check:src) turbo chains in front of each build are left out. The
	// chain follows every workspace dependency, devDependencies included, so a run of kit's tests typechecked git,
	// which kit only meets through a test dependency, and failed on git's edit in progress (#1538). CI keeps the chain: its builds are
	// then cache hits on the ones `lib/scripts/test-builds.ts` made a moment earlier, as the first step of
	// `ci:test:e2e`, `ci:test:slow`, `ci:test:hostile` and `ci:test:full`.
	const mode: PreTestMode = process.env.CI ? "gated" : "ungated";
	const command = buildCommand(tier, selection);
	try {
		// Through the build script, which captures the output and leaves a bounded report of a failure. `runScript`
		// would otherwise echo up to a megabyte of each stream and throw an error that names neither the package nor
		// the task. An argv, so no shell reads the report path.
		AgentPlugin.runScript(["pnpm", "exec", ...preTestCommand(ROOT, mode, command)]);
	} catch (failure) {
		const error = preBuildError(mode, command, failure);
		// Written as well as thrown. The agent console prints nothing of an error a global setup throws, only
		// `Tests: 0/0 passed`, so the thrown report alone would never be read; a human's console prints it twice.
		process.stderr.write(`\n${error.message}\n\n`);
		throw error;
	}
}
