import { make } from "@effected/facts/FactGraph";

export const graph = make();
export const answer = graph.fact("answer", () => 42);
export const read = () => graph.get(answer);
