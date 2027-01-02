// One program that shares a sign-in, run by `integration/two-processes.test.ts` as a real `node` process under tsx:
// `session-process.ts <issuer> <directory>`.
//
// It asks its session for an access token once, and prints the token's SHA-256, never the token. Before that it prints
// `waiting` when it finds a lock file: another process holds it. The holder reads its own once more, when it releases
// it, and says so too, but only after its refresh was answered.
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Console, Effect, Exit, FileSystem, Layer, Redacted } from "effect";
import { Digest } from "effect/crypto";
import { Hex } from "effect/encoding";
import { FetchHttpClient } from "effect/http";
import * as OAuthClient from "../../src/OAuthClient.js";
import { Session, TokenStore } from "../../src/node.js";

const [issuer = "", directory = ""] = process.argv.slice(2);
const clientId = "example-client";

/** The real file system, which says when a lock file is there to be opened. */
const Watched = Layer.effect(
	FileSystem.FileSystem,
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		let said = false;
		return FileSystem.FileSystem.of({
			...fs,
			open: (path, options) =>
				fs.open(path, options).pipe(
					Effect.tap(() => {
						if (said || !path.endsWith(".lock") || options?.flag?.toString().includes("w")) return Effect.void;
						said = true;
						return Console.log("waiting");
					}),
				),
		});
	}),
).pipe(Layer.provideMerge(NodeServices.layer));

const Live = TokenStore.layerFile({ directory, issuer, clientId }).pipe(
	Layer.provideMerge(Layer.mergeAll(Watched, FetchHttpClient.layer, Digest.layerWebCrypto)),
);

const program = Effect.gen(function* () {
	const client = yield* OAuthClient.make({
		issuer,
		clientId,
		scopes: ["read", "offline_access"],
		endpoints: { authorization: `${issuer}/oauth/authorize`, token: `${issuer}/oauth/token` },
		// A request cannot be interrupted, so the limit below holds only with this one.
		timeout: "15 seconds",
	});
	const session = yield* Session.make({ client });
	const token = yield* session.accessToken;
	const digest = yield* Digest.Digest;
	const hash = yield* digest.digest(Digest.sha256, new TextEncoder().encode(Redacted.value(token)));
	yield* Console.log(`token ${Hex.encode(hash)}`);
	// It ends by itself, whatever becomes of the test.
}).pipe(Effect.timeout("20 seconds"), Effect.provide(Live));

const exit = await Effect.runPromiseExit(program);
if (Exit.isFailure(exit)) {
	console.error(String(exit.cause));
	process.exitCode = 1;
}
