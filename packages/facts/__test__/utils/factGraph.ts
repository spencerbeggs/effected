import { assert } from "@effect/vitest";
import { Graph, Result } from "effect";
import type { FactError } from "../../src/FactError.js";
import { FactCycleError } from "../../src/FactError.js";
import type { Compute, SnapshotNode } from "../../src/FactGraph.js";
import { FactGraphUsageError } from "../../src/FactGraph.js";

/** The most runs a compute under test may make before it stops reading: a regression then fails, it does not hang. */
export const RUN_CAP = 200;

/**
 * A compute that counts its runs under `name` in `runs` and, past {@link RUN_CAP}, returns 0 without reading anything.
 * Every test of a case that might not terminate builds its facts with this, so a loop that never settles ends in a
 * failed count assertion.
 */
export const bounded =
	(runs: Record<string, number>, name: string, compute: Compute<number>): Compute<number> =>
	(read) => {
		const count = (runs[name] ?? 0) + 1;
		runs[name] = count;
		return count > RUN_CAP ? 0 : compute(read);
	};

/** The path of the `FactCycleError` a failed read carries; any other outcome fails the test. */
export const cyclePath = (result: Result.Result<unknown, FactError>): ReadonlyArray<string> => {
	const failure = failed(result);
	if (failure.cause instanceof FactCycleError) return failure.cause.path;
	return assert.fail(`expected a FactCycleError, got ${String(failure.cause)}`);
};

/** Unwraps a fact read that must have succeeded; a failure fails the test with the failure's fact name and cause. */
export const ok = <A>(result: Result.Result<A, FactError>): A => {
	if (Result.isFailure(result)) {
		assert.fail(`expected a success, got a failure of ${result.failure.fact}: ${String(result.failure.cause)}`);
	}
	return result.success;
};

/** Unwraps a fact read that must have failed; a success fails the test. */
export const failed = <A>(result: Result.Result<A, FactError>): FactError => {
	if (Result.isSuccess(result)) {
		assert.fail(`expected a failure, got the success ${String(result.success)}`);
	}
	return result.failure;
};

/**
 * Waits until the registry's own scheduler has dropped what nothing holds. The registry queues a removal with
 * `setImmediate`, and a zero timer has no fixed order against an immediate queued in the same turn: on a loaded host
 * the timer fires first, before the removal has run. So the wait takes the timer's turn and then queues its own
 * `setImmediate` from inside it. Immediates run in the order they were queued, so the registry's, queued earlier, has
 * run by the time this one resolves. One turn is enough: removing a node removes the parents nothing else holds in the
 * same call.
 */
export const macrotask = (): Promise<void> => new Promise((resolve) => setTimeout(() => setImmediate(resolve), 0));

/** The reason of the `FactGraphUsageError` that `run` throws; any other outcome fails the test. */
export const usageReason = (run: () => unknown): string => {
	try {
		run();
	} catch (error) {
		if (error instanceof FactGraphUsageError) return error.reason;
		throw error;
	}
	return assert.fail("expected a FactGraphUsageError");
};

/** The reason of the `FactGraphUsageError` a fact failed with; any other cause fails the test. */
export const failureUsageReason = (failure: FactError): string => {
	if (failure.cause instanceof FactGraphUsageError) return failure.cause.reason;
	return assert.fail(`expected a FactGraphUsageError cause, got ${String(failure.cause)}`);
};

/** The node data of a snapshot, sorted by name then key, so a test never depends on registry iteration order. */
export const snapshotNodes = (graph: Graph.Graph<SnapshotNode, "feeds">): ReadonlyArray<SnapshotNode> =>
	Array.from(Graph.values(Graph.nodes(graph))).sort(
		(a, b) => a.name.localeCompare(b.name) || (a.key ?? "").localeCompare(b.key ?? ""),
	);

/** The label of a snapshot node in a test: its name, and its key in brackets when it has one. */
export const snapshotLabel = (node: SnapshotNode): string =>
	node.key === undefined ? node.name : `${node.name}[${node.key}]`;

/** Each edge of a snapshot as `from -> to` by label, sorted. */
export const snapshotEdges = (graph: Graph.Graph<SnapshotNode, "feeds">): ReadonlyArray<string> => {
	const byIndex = new Map(Graph.entries(Graph.nodes(graph)));
	const label = (index: Graph.NodeIndex): string => {
		const node = byIndex.get(index);
		return node === undefined ? `#${index}` : snapshotLabel(node);
	};
	return Array.from(
		Graph.values(Graph.edges(graph)),
		(edge) => `${label(edge.source)} -> ${label(edge.target)}`,
	).sort();
};
