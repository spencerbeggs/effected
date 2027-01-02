import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { Attestation } from "../src/Attestation.js";
import { webBaseUrlFor } from "../src/internal/uploads.js";
import type { Reply } from "./fixtures.js";
import { harness } from "./harness.js";

const drive = (reply: Reply, options?: Parameters<typeof harness>[1]) => {
	const { script, base } = harness([reply], options);
	return {
		script,
		layer: Attestation.layer.pipe(Layer.provideMerge(base)),
	};
};

const upload = Effect.flatMap(Attestation, (attestations) => attestations.upload({ dsseEnvelope: {} }));
const list = Effect.flatMap(Attestation, (attestations) => attestations.listForSubject("sha256:abc"));

const GHES = "https://ghe.example/api/v3";

describe("Attestation's web addresses", () => {
	for (const [what, baseUrl, host] of [
		["github.com", undefined, "https://github.com"],
		["a GitHub Enterprise Server", GHES, "https://ghe.example"],
	] as const) {
		it.effect(`upload answers an address on ${what}`, () =>
			Effect.gen(function* () {
				const { layer } = drive({ status: 201, body: { id: 3 } }, { ...(baseUrl === undefined ? {} : { baseUrl }) });
				const record = yield* upload.pipe(Effect.provide(layer));
				assert.strictEqual(record.id, 3);
				assert.strictEqual(record.url, `${host}/acme/widget/attestations/3`);
			}),
		);

		it.effect(`a listed entry with no bundle address gets one on ${what}`, () =>
			Effect.gen(function* () {
				const { layer } = drive(
					{ status: 200, body: { attestations: [{ id: 4 }] } },
					{ ...(baseUrl === undefined ? {} : { baseUrl }) },
				);
				const entries = yield* list.pipe(Effect.provide(layer));
				assert.deepStrictEqual(
					entries.map((entry) => entry.url),
					[`${host}/acme/widget/attestations/4`],
				);
			}),
		);
	}

	it.effect("an upload GitHub answers without an id fails the decode", () =>
		Effect.gen(function* () {
			for (const body of [{}, { id: null }, { id: 1.5 }]) {
				const { layer } = drive({ status: 201, body });
				const error = yield* Effect.flip(upload).pipe(Effect.provide(layer));
				assert.strictEqual(error.kind, "decode");
			}
		}),
	);

	it("derives the web host from the configured REST base alone", () => {
		for (const [base, expected] of [
			[undefined, "https://github.com"],
			["https://api.github.com", "https://github.com"],
			["https://api.github.com/", "https://github.com"],
			["https://API.GitHub.com", "https://github.com"],
			["https://API.GitHub.com:443/", "https://github.com"],
			["https://ghe.example/api/v3/", "https://ghe.example"],
			["https://ghe.example:8443/api/v3", "https://ghe.example:8443"],
			// GitHub Enterprise Cloud with data residency: one subdomain, its API under `api.`.
			["https://api.octocorp.ghe.com", "https://octocorp.ghe.com"],
			// Not a recognised shape: stay on the configured host, never invent one.
			["http://127.0.0.1:8080/github", "http://127.0.0.1:8080"],
		] as const) {
			assert.strictEqual(webBaseUrlFor(base), expected, String(base));
		}
	});
});

describe("Attestation's api-version", () => {
	for (const [options, expected] of [
		[{}, "2026-03-10"],
		[{ apiVersion: "2022-11-28" }, "2022-11-28"],
	] as const) {
		it.effect(`both calls go out under the client's version: ${expected}`, () =>
			Effect.gen(function* () {
				const uploaded = drive({ status: 201, body: { id: 3 } }, options);
				yield* upload.pipe(Effect.provide(uploaded.layer));
				const listed = drive({ status: 200, body: { attestations: [] } }, options);
				yield* list.pipe(Effect.provide(listed.layer));
				for (const script of [uploaded.script, listed.script]) {
					assert.strictEqual(script.calls[0]?.headers["x-github-api-version"], expected);
				}
			}),
		);
	}
});
