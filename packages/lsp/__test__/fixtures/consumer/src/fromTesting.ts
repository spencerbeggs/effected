import type { LspMessage } from "@effected/lsp";
import { LspProbe, LspProcess, type LspTestError } from "@effected/lsp/testing";
import type { Effect } from "effect";
import type { PlatformError } from "effect/PlatformError";
import { ChildProcess, type ChildProcessSpawner } from "effect/process";

const command = ChildProcess.make("server", ["--stdio"]);

// The entry lists namespaces and its modules have no subpath, so no declaration emitted from an inferred type can name
// an error of the test tooling. An export whose type holds one is annotated, and the annotation uses the import.
export const probed: Effect.Effect<
	LspProbe.Result,
	LspTestError.LspTestError | PlatformError,
	ChildProcessSpawner.ChildProcessSpawner
> = LspProbe.initialize(command, { timeout: "5 seconds" });
export const greet = (
	server: LspProcess.LspProcess,
): Effect.Effect<LspMessage.LspMessage, LspTestError.LspTestError> => server.handshake();

// No error of the test tooling is in this type, so it stays inferred.
export const spawned = LspProcess.spawn(command);
