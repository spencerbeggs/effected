import { assert, layer } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import * as JwksResolver from "../src/JwksResolver.js";
import * as JwksStore from "../src/JwksStore.js";
import * as Jws from "../src/Jws.js";
import * as JwtKey from "../src/JwtKey.js";
import { CryptoLive } from "./crypto.js";

const ISSUER = "https://issuer.example";
const DISCOVERY = `${ISSUER}/.well-known/openid-configuration`;
const JWKS_URI = `${ISSUER}/keys`;

layer(CryptoLive, { buildPerTest: true })("JwksResolver trace context", (it) => {
	it.effect("sends the issuer no trace context under a live tracer", () =>
		Effect.gen(function* () {
			const key = yield* JwtKey.generate("ES256", { kid: "a" });
			const token = yield* Jws.sign({ sub: "x" }, key.signing);
			const seen: Array<Readonly<Record<string, string>>> = [];
			const http = HttpClient.make((request, url) =>
				Effect.sync(() => {
					seen.push(request.headers);
					return HttpClientResponse.fromWeb(
						request,
						url.toString() === DISCOVERY
							? Response.json({ issuer: ISSUER, jwks_uri: JWKS_URI })
							: Response.json({ keys: [key.jwk] }),
					);
				}),
			);
			// The control: the same client, used directly, propagates, so the recorder sees the headers when sent.
			yield* http.get("https://elsewhere.example/");
			assert.property(seen[0], "traceparent");
			assert.property(seen[0], "b3");
			yield* Jws.verify(token, JwksResolver.forIssuer(ISSUER)).pipe(
				Effect.provide(
					JwksResolver.layer.pipe(
						Layer.provide(Layer.mergeAll(Layer.succeed(HttpClient.HttpClient, http), JwksStore.layerMemory)),
					),
				),
			);
			assert.strictEqual(seen.length, 3);
			for (const headers of seen.slice(1)) {
				assert.notProperty(headers, "traceparent");
				assert.notProperty(headers, "b3");
			}
		}),
	);
});
