import { LspProbe, LspProcess, type LspTestError } from "@effected/lsp/testing";
import { ChildProcess } from "effect/process";

const command = ChildProcess.make("server", ["--stdio"]);

// The entry lists namespaces and its modules have no subpath, so the emitted declaration names an error of the test
// tooling only through an import of its namespace.
export type Failure = LspTestError.LspTestError;
export const probed = LspProbe.initialize(command, { timeout: "5 seconds" });
export const spawned = LspProcess.spawn(command);
