// The in-memory runner token service, driven through the LIVE OidcTokenIssuer.layer: the real request, bearer,
// envelope, masking and decode, then the token verified the way a relying party verifies it.

import { assert, describe, it } from "@effect/vitest";
import { ActionsOidc } from "@effected/github";
import { Effect, Layer, Redacted } from "effect";
import { SecureRandom, Signature } from "effect/crypto";
import type { TestOidcRunnerShape } from "../src/index.js";
import { ActionEnvironment, ActionOutputs, OidcTokenIssuer, TestOidcRunner } from "../src/index.js";

const CryptoLive = Signature.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto));

/** The live issuer over the runner's double, an environment built from `env` and a recording `ActionOutputs`. */
const liveIssuer = (runner: TestOidcRunnerShape, env: Readonly<Record<string, string>> = runner.env) => {
	const outputs = ActionOutputs.recording();
	const layer = OidcTokenIssuer.layer.pipe(
		Layer.provide(Layer.mergeAll(ActionEnvironment.layerTest(env), runner.httpClient, outputs.layer)),
	);
	return { layer, outputs };
};

const verify = (runner: TestOidcRunnerShape, token: Redacted.Redacted<string>, audience: string) =>
	ActionsOidc.verify(Redacted.value(token), { audience }).pipe(Effect.provide(runner.issuer.resolverLayer));

describe("TestOidcRunner", () => {
	it.effect("serves the live issuer a token ActionsOidc.verify accepts for the audience asked for", () =>
		Effect.gen(function* () {
			const runner = yield* TestOidcRunner.make();
			const { layer, outputs } = liveIssuer(runner);
			const token = yield* OidcTokenIssuer.use((oidc) => oidc.token("https://bot.example")).pipe(Effect.provide(layer));
			const claims = yield* verify(runner, token, "https://bot.example");
			assert.strictEqual(claims.aud, "https://bot.example");
			assert.strictEqual(claims.iss, ActionsOidc.issuer);
			assert.strictEqual(claims.repository, "octo-org/octo-repo");
			assert.deepStrictEqual(runner.audiences(), ["https://bot.example"]);
			// The live issuer masked what it was issued.
			assert.deepStrictEqual(
				outputs.entries().map((entry) => [entry.member, entry.value]),
				[["setSecret", Redacted.value(token)]],
			);
		}).pipe(Effect.provide(CryptoLive)),
	);

	it.effect("serves layerUnmasked a token that verifies, and nothing is masked", () =>
		Effect.gen(function* () {
			const runner = yield* TestOidcRunner.make();
			const outputs = ActionOutputs.recording();
			const layer = OidcTokenIssuer.layerUnmasked.pipe(
				Layer.provide(Layer.mergeAll(ActionEnvironment.layerTest(runner.env), runner.httpClient)),
			);
			const token = yield* OidcTokenIssuer.use((oidc) => oidc.token("https://bot.example")).pipe(
				Effect.provide(layer),
				Effect.provide(outputs.layer),
			);
			const claims = yield* verify(runner, token, "https://bot.example");
			assert.strictEqual(claims.aud, "https://bot.example");
			assert.deepStrictEqual(runner.audiences(), ["https://bot.example"]);
			assert.lengthOf(outputs.entries(), 0);
		}).pipe(Effect.provide(CryptoLive)),
	);

	it.effect("decodes the same token through the issuer's claims, with the claims given to make", () =>
		Effect.gen(function* () {
			const runner = yield* TestOidcRunner.make({ claims: { repository: "acme/widget", repository_owner: "acme" } });
			const claims = yield* OidcTokenIssuer.use((oidc) => oidc.claims("sigstore")).pipe(
				Effect.provide(liveIssuer(runner).layer),
			);
			assert.strictEqual(claims.aud, "sigstore");
			assert.strictEqual(claims.repository, "acme/widget");
		}).pipe(Effect.provide(CryptoLive)),
	);

	it.effect("mints for the repository owner's URL when the request names no audience, as the runner does", () =>
		Effect.gen(function* () {
			const runner = yield* TestOidcRunner.make({ claims: { repository_owner: "acme" } });
			const token = yield* OidcTokenIssuer.use((oidc) => oidc.token()).pipe(Effect.provide(liveIssuer(runner).layer));
			const claims = yield* verify(runner, token, "https://github.com/acme");
			assert.strictEqual(claims.aud, "https://github.com/acme");
			assert.deepStrictEqual(runner.audiences(), [undefined]);
		}).pipe(Effect.provide(CryptoLive)),
	);

	it.effect("mints a distinct token each time, within the same second", () =>
		Effect.gen(function* () {
			const runner = yield* TestOidcRunner.make();
			const { layer } = liveIssuer(runner);
			// The test clock stands still, so both tokens carry the same iat and exp.
			const [first, second] = yield* OidcTokenIssuer.use((oidc) =>
				Effect.all([oidc.token("aud"), oidc.token("aud")]),
			).pipe(Effect.provide(layer));
			assert.strictEqual((yield* verify(runner, first, "aud")).iat, (yield* verify(runner, second, "aud")).iat);
			// Compare the payloads, not the whole tokens: an ES256 signature differs on every signing anyway.
			const payload = (token: Redacted.Redacted<string>) => Redacted.value(token).split(".")[1];
			assert.notStrictEqual(payload(first), payload(second));
		}).pipe(Effect.provide(CryptoLive)),
	);

	it.effect("refuses a request with the wrong bearer: the issuer fails refused with the status", () =>
		Effect.gen(function* () {
			const runner = yield* TestOidcRunner.make();
			const env = { ...runner.env, ACTIONS_ID_TOKEN_REQUEST_TOKEN: "not-the-runner's" };
			const error = yield* OidcTokenIssuer.use((oidc) => oidc.token("aud")).pipe(
				Effect.provide(liveIssuer(runner, env).layer),
				Effect.flip,
			);
			assert.strictEqual(error.reason, "refused");
			assert.strictEqual(error.status, 401);
			assert.deepStrictEqual(runner.audiences(), [], "a refused request mints nothing");
		}).pipe(Effect.provide(CryptoLive)),
	);

	it.effect("answers 404 for any other URL", () =>
		Effect.gen(function* () {
			const runner = yield* TestOidcRunner.make();
			const env = {
				...runner.env,
				ACTIONS_ID_TOKEN_REQUEST_URL: "https://runner.actions.test/elsewhere?api-version=2.0",
			};
			const error = yield* OidcTokenIssuer.use((oidc) => oidc.token("aud")).pipe(
				Effect.provide(liveIssuer(runner, env).layer),
				Effect.flip,
			);
			assert.strictEqual(error.reason, "refused");
			assert.strictEqual(error.status, 404);
		}).pipe(Effect.provide(CryptoLive)),
	);

	it.effect("with the request URL left out, the issuer fails unavailable, naming it", () =>
		Effect.gen(function* () {
			const runner = yield* TestOidcRunner.make();
			const env = { ...runner.env, ACTIONS_ID_TOKEN_REQUEST_URL: "" };
			const error = yield* OidcTokenIssuer.use((oidc) => oidc.token("aud")).pipe(
				Effect.provide(liveIssuer(runner, env).layer),
				Effect.flip,
			);
			assert.strictEqual(error.reason, "unavailable");
			assert.strictEqual(error.detail, "ACTIONS_ID_TOKEN_REQUEST_URL");
		}).pipe(Effect.provide(CryptoLive)),
	);

	it.effect("a token minted for one audience does not verify for another", () =>
		Effect.gen(function* () {
			const runner = yield* TestOidcRunner.make();
			const token = yield* OidcTokenIssuer.use((oidc) => oidc.token("https://bot.example")).pipe(
				Effect.provide(liveIssuer(runner).layer),
			);
			const error = yield* Effect.flip(verify(runner, token, "https://other.example"));
			assert.strictEqual(error.reason, "wrongAudience");
		}).pipe(Effect.provide(CryptoLive)),
	);
});

describe("TestOidcRunner.handle", () => {
	/** The runner's token route as a server of the test's own would see it: another host, the same path and query. */
	const mounted = (runner: TestOidcRunnerShape, query = "", bearer = runner.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN) => {
		const url = new URL(runner.env.ACTIONS_ID_TOKEN_REQUEST_URL ?? "");
		return new Request(`http://127.0.0.1:8123${url.pathname}${url.search}${query}`, {
			headers: { authorization: `Bearer ${bearer}` },
		});
	};

	it.effect("answers a real Request on any host with a token that verifies for its audience", () =>
		Effect.gen(function* () {
			const runner = yield* TestOidcRunner.make();
			const response = yield* runner.handle(mounted(runner, "&audience=https%3A%2F%2Fbot.example"));
			assert.strictEqual(response.status, 200);
			const { value } = (yield* Effect.promise(() => response.json())) as { readonly value: string };
			const claims = yield* verify(runner, Redacted.make(value), "https://bot.example");
			assert.strictEqual(claims.aud, "https://bot.example");
			assert.deepStrictEqual(runner.audiences(), ["https://bot.example"]);
		}).pipe(Effect.provide(CryptoLive)),
	);

	it.effect("mints for the repository owner's URL when the request names no audience, rather than refusing", () =>
		Effect.gen(function* () {
			const runner = yield* TestOidcRunner.make({ claims: { repository_owner: "acme" } });
			const response = yield* runner.handle(mounted(runner));
			const { value } = (yield* Effect.promise(() => response.json())) as { readonly value: string };
			assert.strictEqual(
				(yield* verify(runner, Redacted.make(value), "https://github.com/acme")).aud,
				"https://github.com/acme",
			);
		}).pipe(Effect.provide(CryptoLive)),
	);

	it.effect("refuses a wrong bearer with 401 and another path with 404, minting nothing", () =>
		Effect.gen(function* () {
			const runner = yield* TestOidcRunner.make();
			assert.strictEqual((yield* runner.handle(mounted(runner, "", "wrong"))).status, 401);
			const elsewhere = new Request("http://127.0.0.1:8123/elsewhere?api-version=2.0", {
				headers: { authorization: `Bearer ${runner.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}` },
			});
			assert.strictEqual((yield* runner.handle(elsewhere)).status, 404);
			assert.deepStrictEqual(runner.audiences(), []);
		}).pipe(Effect.provide(CryptoLive)),
	);
});
