import { CommandError, PrebuiltBinary, Run, Tool, ToolDiscovery } from "@effected/commands";
import { Effect } from "effect";
import { ChildProcess } from "effect/process";

const command = ChildProcess.make("tool", ["--version"]);

// No return annotation: the emitted declaration has to name the types itself.
export const text = Run.text(command);
export const output = Run.collect(command);
export const failed = CommandError.nonZero(command, Run.CommandOutput.make({ stdout: "", stderr: "", exitCode: 1 }));
export const tool = Tool.make("tool");
export const resolved = Effect.gen(function* () {
	const discovery = yield* ToolDiscovery.ToolDiscovery;
	return yield* discovery.resolve(tool);
});
export const candidates = (spec: PrebuiltBinary.Spec, host: PrebuiltBinary.PrebuiltHost) =>
	PrebuiltBinary.resolveSync(spec, host);
