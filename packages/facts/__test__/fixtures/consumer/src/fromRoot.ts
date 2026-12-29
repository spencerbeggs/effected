import { FactGraph } from "@effected/facts";

export const graph = FactGraph.make();
export const answer = graph.fact("answer", () => 42);
export const read = () => graph.get(answer);
export const usage = (error: unknown) => error instanceof FactGraph.FactGraphUsageError && error;
