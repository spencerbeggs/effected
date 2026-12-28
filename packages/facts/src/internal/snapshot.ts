import * as Graph from "effect/Graph";
import type { AtomRegistry } from "effect/reactivity";
import type { SnapshotNode } from "../FactGraph.js";

/**
 * Builds the dependency graph of the nodes a registry holds: an edge runs from what is read to the fact that reads it.
 * A registry node the lookup does not know, and any edge to one, is left out.
 */
export const buildSnapshot = (
	nodes: Iterable<AtomRegistry.Node<unknown>>,
	lookup: (atom: object) => SnapshotNode | undefined,
): Graph.DirectedGraph<SnapshotNode, "feeds"> =>
	Graph.directed<SnapshotNode, "feeds">((mutable) => {
		const indices = new Map<object, Graph.NodeIndex>();
		const known: Array<{ readonly from: Graph.NodeIndex; readonly node: AtomRegistry.Node<unknown> }> = [];
		for (const node of nodes) {
			const data = lookup(node.atom);
			if (data === undefined) continue;
			const from = Graph.addNode(mutable, data);
			indices.set(node.atom, from);
			known.push({ from, node });
		}
		for (const { from, node } of known) {
			for (const child of node.children) {
				const to = indices.get(child.atom);
				if (to !== undefined) Graph.addEdge(mutable, from, to, "feeds");
			}
		}
	});
