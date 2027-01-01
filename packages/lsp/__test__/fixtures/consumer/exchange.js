// A program that frames a message with the root entry, decodes it with the module's own, and drives a server that
// exits before it answers with the testing entry. It prints what each one saw.
import { LspFrame, LspUri } from "@effected/lsp";
import * as FrameModule from "@effected/lsp/LspFrame";
import { LspProcess, LspTestError } from "@effected/lsp/testing";
import * as Effect from "effect/Effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as Result from "effect/Result";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";

const message = { jsonrpc: "2.0", method: "textDocument/didOpen", params: { uri: LspUri.fromPath("/a é.ts") } };
const messages = Result.getOrThrow(FrameModule.decodeAllResult(LspFrame.encode(message)));
const malformed = Result.getOrThrow(Result.flip(FrameModule.decodeAllResult("X: 1\r\n\r\n")));

const spawner = ChildProcessSpawner.make(() =>
	Effect.succeed(
		ChildProcessSpawner.makeHandle({
			pid: ChildProcessSpawner.ProcessId(1),
			exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(1)),
			isRunning: Effect.succeed(false),
			kill: () => Effect.void,
			stdin: Sink.drain,
			stdout: Stream.empty,
			stderr: Stream.empty,
			all: Stream.empty,
			getInputFd: () => Sink.drain,
			getOutputFd: () => Stream.empty,
			unref: Effect.succeed(Effect.void),
		}),
	),
);
const program = Effect.gen(function* () {
	const server = yield* LspProcess.spawn(ChildProcess.make("server"));
	return yield* Effect.flip(server.nextMessage);
}).pipe(Effect.scoped, Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));
const failure = await Effect.runPromise(program);

process.stdout.write(
	JSON.stringify({
		uri: messages[0].params.uri,
		malformed: malformed instanceof LspFrame.LspFrameError && malformed.code,
		ended: failure instanceof LspTestError.LspTestError && failure.reason,
	}),
);
