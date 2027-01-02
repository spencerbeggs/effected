// A program that detaches one child with `Run.detach`, prints its pid and has nothing left to do: whether it then ends
// before the child does is what the test reads. argv: how long the child lives in ms, and its stdout (absent: unset).
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Console, Effect } from "effect";
import { ChildProcess } from "effect/process";
import * as Run from "../../../src/Run.js";

const [, , life, stdout] = process.argv;
const child = ChildProcess.make(
	process.execPath,
	["-e", `setTimeout(() => {}, ${Number(life)})`],
	stdout === "pipe" ? { stdout } : {},
);

await Effect.runPromise(
	Run.detach(child).pipe(
		Effect.flatMap((pid) => Console.log(pid)),
		Effect.provide(NodeServices.layer),
	),
);
