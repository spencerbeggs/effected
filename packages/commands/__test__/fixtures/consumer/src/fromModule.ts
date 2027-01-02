import { parse } from "@effected/commands/LocalExec";
import { collect, text } from "@effected/commands/Run";
import { ChildProcess } from "effect/process";

const command = ChildProcess.make("tool", ["--version"]);

// No namespace is in scope here, so the emitted declaration has to reach the types by a specifier of its own.
export const version = text(command);
export const output = collect(command);
export const invocation = parse(["pnpm", "exec", "tool"]);
