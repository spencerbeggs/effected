import { generateKeyPairSync } from "node:crypto";
import { assert, layer } from "@effect/vitest";
import { Effect, Layer, Redacted, Stream } from "effect";
import { TestClock } from "effect/testing";
import * as AuthenticatedApp from "../src/AuthenticatedApp.js";
import * as GitHubApp from "../src/GitHubApp.js";
import * as PageOptions from "../src/PageOptions.js";
import * as RetryPolicy from "../src/RetryPolicy.js";
import { CryptoLive } from "./crypto.js";
import type { Reply } from "./fixtures.js";
import { fetchClient, linkNext, scriptedFetch } from "./fixtures.js";
import { defectMessage, harness } from "./harness.js";

const drive = <A, E>(
	replies: ReadonlyArray<Reply>,
	use: (app: AuthenticatedApp.AuthenticatedApp["Service"]) => Effect.Effect<A, E>,
) =>
	Effect.gen(function* () {
		const { script, base } = harness(replies);
		const value = yield* Effect.provide(
			Effect.flatMap(AuthenticatedApp.AuthenticatedApp, use),
			AuthenticatedApp.layer.pipe(Layer.provide(base)),
		);
		return { value, script };
	});

/** A delivery as GitHub's `hook-delivery-item` schema describes it. */
const wireDelivery = (overrides: Record<string, unknown> = {}) => ({
	id: 12345678,
	guid: "0b989ba4-242f-11e5-81e1-c7b6966d2516",
	delivered_at: "2019-06-03T00:57:16Z",
	redelivery: false,
	duration: 0.27,
	status: "OK",
	status_code: 200,
	event: "issues",
	action: "opened",
	installation_id: 123,
	repository_id: 456,
	throttled_at: null,
	...overrides,
});

layer(CryptoLive, { buildPerTest: true })("AuthenticatedApp.get", (it) => {
	it.effect("reads GET /app into AppInfo", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(
				[
					{
						status: 200,
						body: {
							id: 1,
							slug: "octoapp",
							client_id: "Iv1.ab1112223334445c",
							node_id: "MDExOkludGVncmF0aW9uMQ==",
							owner: { login: "github", id: 1 },
							name: "Octocat App",
							description: "",
							external_url: "https://example.com",
							html_url: "https://github.com/apps/octoapp",
							created_at: "2017-07-08T16:18:44-04:00",
							updated_at: "2017-07-08T16:18:44-04:00",
							permissions: {},
							events: [],
						},
					},
				],
				(app) => app.get,
			);
			assert.deepStrictEqual(
				value,
				AuthenticatedApp.AppInfo.make({
					id: 1,
					slug: "octoapp",
					name: "Octocat App",
					nodeId: "MDExOkludGVncmF0aW9uMQ==",
					clientId: "Iv1.ab1112223334445c",
					htmlUrl: "https://github.com/apps/octoapp",
				}),
			);
			assert.deepStrictEqual([script.calls[0]?.method, script.calls[0]?.path], ["GET", "/app"]);
		}),
	);

	it.effect("fails with a typed decode error on a malformed app", () =>
		Effect.gen(function* () {
			const { value } = yield* drive([{ status: 200, body: { id: 1, slug: "x" } }], (app) => Effect.flip(app.get));
			assert.deepStrictEqual([value.kind, value.operation], ["decode", "AuthenticatedApp.get"]);
		}),
	);
});

layer(CryptoLive, { buildPerTest: true })("AuthenticatedApp.deliveries", (it) => {
	it.effect("decodes each delivery, ids narrowed and nulls kept", () =>
		Effect.gen(function* () {
			const { value } = yield* drive(
				[{ status: 200, body: [wireDelivery(), wireDelivery({ id: 2, action: null, installation_id: null })] }],
				(app) => Stream.runCollect(app.deliveries()),
			);
			assert.deepStrictEqual(
				value[0],
				AuthenticatedApp.DeliveryAttempt.make({
					id: 12345678,
					guid: "0b989ba4-242f-11e5-81e1-c7b6966d2516",
					deliveredAt: "2019-06-03T00:57:16Z",
					redelivery: false,
					duration: 0.27,
					status: "OK",
					statusCode: 200,
					event: "issues",
					action: "opened",
					installationId: 123,
					repositoryId: 456,
					throttledAt: null,
				}),
			);
			assert.isNull(value[1]?.action);
			assert.isNull(value[1]?.installationId);
		}),
	);

	it.effect("is lazy: stopping early fetches no further page", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(
				[
					{
						status: 200,
						body: [wireDelivery({ id: 3 }), wireDelivery({ id: 2 })],
						headers: linkNext("https://api.github.com/app/hook/deliveries?cursor=v1_2"),
					},
					{ status: 200, body: [wireDelivery({ id: 1 })] },
				],
				(app) => Stream.runCollect(app.deliveries().pipe(Stream.takeWhile((delivery) => delivery.id > 2))),
			);
			assert.deepStrictEqual(
				value.map((delivery) => delivery.id),
				[3],
			);
			assert.lengthOf(script.calls, 1);
		}),
	);

	it.effect("follows the cursor Link header to the next page", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(
				[
					{
						status: 200,
						body: [wireDelivery({ id: 2 })],
						headers: linkNext("https://api.github.com/app/hook/deliveries?per_page=1&cursor=v1_2"),
					},
					{ status: 200, body: [wireDelivery({ id: 1 })] },
				],
				(app) =>
					Stream.runCollect(app.deliveries({ status: "failure", page: PageOptions.PageOptions.make({ perPage: 1 }) })),
			);
			assert.deepStrictEqual(
				value.map((delivery) => delivery.id),
				[2, 1],
			);
			assert.strictEqual(script.queryOf(0).get("status"), "failure");
			assert.strictEqual(script.queryOf(1).get("cursor"), "v1_2");
		}),
	);

	it.effect("a null delivery fails typed instead of dying", () =>
		Effect.gen(function* () {
			const { value } = yield* drive([{ status: 200, body: [null] }], (app) =>
				Effect.flip(Stream.runCollect(app.deliveries())),
			);
			assert.deepStrictEqual([value.kind, value.operation], ["decode", "AuthenticatedApp.deliveries"]);
		}),
	);

	it.effect("refuses an id beyond 2^53 rather than rounding it", () =>
		Effect.gen(function* () {
			const { value } = yield* drive([{ status: 200, body: [wireDelivery({ id: 2 ** 53 + 2 })] }], (app) =>
				Effect.flip(Stream.runCollect(app.deliveries())),
			);
			assert.deepStrictEqual([value.kind, value.operation], ["decode", "AuthenticatedApp.deliveries"]);
		}),
	);
});

layer(CryptoLive, { buildPerTest: true })("AuthenticatedApp writes and single reads", (it) => {
	it.effect("delivery reads one attempt, dropping the payloads", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(
				[
					{
						status: 200,
						body: {
							...wireDelivery({ id: 9 }),
							url: "https://www.example.com",
							request: { headers: {}, payload: {} },
							response: { headers: {}, payload: "ok" },
						},
					},
				],
				(app) => app.delivery(9),
			);
			assert.strictEqual(value.id, 9);
			assert.notProperty(value, "request");
			assert.strictEqual(script.calls[0]?.path, "/app/hook/deliveries/9");
		}),
	);

	it.effect("redeliver posts an attempt", () =>
		Effect.gen(function* () {
			const { script } = yield* drive([{ status: 202, body: {} }], (app) => app.redeliver(9));
			assert.deepStrictEqual(
				[script.calls[0]?.method, script.calls[0]?.path],
				["POST", "/app/hook/deliveries/9/attempts"],
			);
		}),
	);

	it.effect("uninstall deletes the installation", () =>
		Effect.gen(function* () {
			const { script } = yield* drive([{ status: 204 }], (app) => app.uninstall(42));
			assert.deepStrictEqual([script.calls[0]?.method, script.calls[0]?.path], ["DELETE", "/app/installations/42"]);
		}),
	);

	it.effect("uninstall of a missing installation is notFound", () =>
		Effect.gen(function* () {
			const { value } = yield* drive([{ status: 404, body: { message: "Not Found" } }], (app) =>
				Effect.flip(app.uninstall(42)),
			);
			assert.strictEqual(value.kind, "notFound");
		}),
	);
});

layer(CryptoLive, { buildPerTest: true })("AuthenticatedApp over GitHubApp.layerAppClient", (it) => {
	it.effect("authenticates with an App JWT", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(1_800_000_000_000);
			const { privateKey } = generateKeyPairSync("rsa", {
				modulusLength: 2048,
				privateKeyEncoding: { type: "pkcs1", format: "pem" },
				publicKeyEncoding: { type: "spki", format: "pem" },
			});
			const script = scriptedFetch([{ status: 202, body: {} }]);
			yield* Effect.provide(
				Effect.flatMap(AuthenticatedApp.AuthenticatedApp, (app) => app.redeliver(1)),
				AuthenticatedApp.layer.pipe(
					Layer.provide(
						GitHubApp.layerAppClient(
							{ appId: "Iv1.app", privateKey: Redacted.make(privateKey) },
							{ retry: RetryPolicy.none },
						).pipe(Layer.provide(fetchClient(script.fetch))),
					),
				),
			);
			assert.match(script.calls[0]?.headers.authorization ?? "", /^bearer [\w-]+\.[\w-]+\.[\w-]+$/);
		}),
	);
});

layer(CryptoLive, { buildPerTest: true })("AuthenticatedApp.makeTest", (it) => {
	it.effect("dies when run, naming an unstubbed member", () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(AuthenticatedApp.makeTest().uninstall(1));
			assert.match(defectMessage(exit) ?? "", /AuthenticatedApp\.makeTest: uninstall\(\) was called but not stubbed/);
		}),
	);

	it.effect("an unstubbed stream member dies when pulled, not when called", () =>
		Effect.gen(function* () {
			const stream = AuthenticatedApp.makeTest().deliveries();
			const exit = yield* Effect.exit(Stream.runCollect(stream));
			assert.match(defectMessage(exit) ?? "", /deliveries\(\) was called but not stubbed/);
		}),
	);
});
