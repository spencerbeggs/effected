import { fileURLToPath } from "node:url";
import { AgentPlugin } from "@vitest-agent/plugin";
import type { TestProject } from "vitest/node";
import type { Selection } from "./lib/scripts/test-builds.js";
import { buildCommand, buildFilters, selectionOf } from "./lib/scripts/test-builds.js";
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
	AgentPlugin.runScript(`pnpm exec ${buildCommand(tier, selection).join(" ")}`);
}
