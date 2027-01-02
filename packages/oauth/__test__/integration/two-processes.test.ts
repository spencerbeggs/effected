// Two real `node` processes with one sign-in in one file, whose access token has ended, and an issuer that ends the
// sign-in when a refresh token is used twice. Over real HTTP, real files and the real lock.
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { SourceProcess } from "@effected/testing";
import { Deferred, Effect, Layer, Option, Redacted, Stream } from "effect";
import { HttpClient, HttpClientRequest, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import { NetAddress } from "effect/net";
import { ChildProcessSpawner } from "effect/process";
import { TokenStore } from "../../src/node.js";
import * as TokenSet from "../../src/TokenSet.js";
import { CLIENT_ID } from "../support/client.js";
import { access, makeWorld, refreshToken } from "../support/session.js";
import { Crypto } from "../support/store.js";

const PROGRAM = join(import.meta.dirname, "..", "fixtures", "session-process.ts");

const Live = Layer.mergeAll(NodeHttpServer.layerTest, NodeServices.layer, Crypto);

const directory = Effect.acquireRelease(
	Effect.sync(() => mkdtempSync(join(tmpdir(), "oauth-session-"))),
	(path) => Effect.sync(() => rmSync(path, { recursive: true, force: true })),
);

describe("two processes with one sign-in", () => {
	it.live(
		"that both need a new token send one refresh, and both get what it answered",
		() =>
			Effect.gen(function* () {
				const world = yield* makeWorld();
				const waiting = yield* Deferred.make<void>();
				const noLock = yield* Deferred.make<never, string>();
				let held = 0;

				// Passes each form on once, unchanged. The first waits until the other process has seen the lock.
				const forward = Effect.gen(function* () {
					const request = yield* HttpServerRequest.HttpServerRequest;
					const body = yield* request.text;
					held += 1;
					yield* Deferred.await(waiting).pipe(
						Effect.timeoutOrElse({
							duration: "10 seconds",
							orElse: () =>
								Deferred.fail(noLock, "the other process never waited for the lock that this refresh holds"),
						}),
					);
					const answered = yield* HttpClient.execute(
						HttpClientRequest.post(`${world.server.issuer}${request.url}`).pipe(
							HttpClientRequest.bodyText(body, request.headers["content-type"]),
						),
					).pipe(Effect.provide(world.server.layer));
					return HttpServerResponse.text(yield* answered.text, {
						status: answered.status,
						contentType: "application/json",
					});
				});
				yield* HttpServer.serveEffect(Effect.orDie(forward));
				const { address } = yield* HttpServer.HttpServer;
				if (NetAddress.isUnixPathAddress(address)) return assert.fail("the server has no port");
				const issuer = (yield* Effect.fromResult(NetAddress.toUrl(address))).origin;
				assert.match(issuer, /^http:\/\/127\.0\.0\.1:\d+$/);

				const place = yield* directory;
				const { accessToken, refreshToken: first } = yield* world.grant;
				const tokens = TokenSet.TokenSet.make({
					accessToken,
					expiresAt: 0,
					...(first === undefined ? {} : { refreshToken: first }),
				});
				const store = yield* TokenStore.TokenStore.pipe(
					Effect.provide(TokenStore.layerFile({ directory: place, issuer, clientId: CLIENT_ID })),
				);
				yield* store.withLock(store.write({ tokens }));

				const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
				/** One process to its end, whose scope ends it where the test fails. */
				const run = Effect.gen(function* () {
					const child = yield* spawner.spawn(SourceProcess.command(PROGRAM, { args: [issuer, place] }));
					const lines: Array<string> = [];
					const [, stderr, code] = yield* Effect.all(
						[
							child.stdout.pipe(
								Stream.decodeText,
								Stream.splitLines,
								Stream.runForEach((line) => {
									lines.push(line);
									return line === "waiting" ? Deferred.succeed(waiting, undefined) : Effect.void;
								}),
							),
							Stream.mkString(Stream.decodeText(child.stderr)),
							child.exitCode,
						],
						{ concurrency: "unbounded" },
					);
					assert.strictEqual(Number(code), 0, stderr);
					return lines;
				}).pipe(Effect.scoped);

				const outputs = yield* Effect.raceFirst(
					Effect.all([run, run], { concurrency: "unbounded" }),
					Deferred.await(noLock),
				);
				const printed = `token ${createHash("sha256").update(access(2)).digest("hex")}`;
				assert.deepStrictEqual(
					outputs.map((lines) => lines.filter((line) => line !== "waiting")),
					[[printed], [printed]],
				);
				assert.strictEqual(held, 1);
				assert.deepStrictEqual(yield* world.sent, [`refresh ${refreshToken(1)}`]);
				assert.isFalse(yield* world.server.signInEnded);
				const record = yield* store.read;
				assert.isTrue(Option.isSome(record) && record.value.pending === undefined);
				if (Option.isSome(record)) assert.strictEqual(Redacted.value(record.value.tokens.accessToken), access(2));
			}).pipe(Effect.scoped, Effect.provide(Live)),
		30_000,
	);
});
