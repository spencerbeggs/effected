import { assert, describe, it } from "@effect/vitest";
import { Cause, Effect, Exit, Layer } from "effect";
import * as Attestation from "../src/Attestation.js";
import * as GitHubError from "../src/GitHubError.js";
import { webBaseUrlFor } from "../src/internal/uploads.js";
import type { Reply } from "./fixtures.js";
import { linkNext } from "./fixtures.js";
import { harness } from "./harness.js";

const drive = (reply: Reply | ReadonlyArray<Reply>, options?: Parameters<typeof harness>[1]) => {
	const { script, base } = harness(Array.isArray(reply) ? (reply as ReadonlyArray<Reply>) : [reply as Reply], options);
	return {
		script,
		layer: Attestation.layer.pipe(Layer.provideMerge(base)),
	};
};

const upload = Effect.flatMap(Attestation.Attestation, (attestations) => attestations.upload({ dsseEnvelope: {} }));
const list = Effect.flatMap(Attestation.Attestation, (attestations) => attestations.listForSubject("sha256:abc"));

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

	it.effect("a listed attestation with no bundle address and no id fails the decode, wherever it is in the list", () =>
		Effect.gen(function* () {
			for (const [attestations, position] of [
				[[{}], 1],
				[[{ id: 1 }, { predicate_type: "https://slsa.dev/provenance/v1" }, { id: 3 }], 2],
			] as const) {
				const { layer } = drive({ status: 200, body: { attestations } });
				const exit = yield* Effect.exit(list).pipe(Effect.provide(layer));
				if (Exit.isSuccess(exit)) return assert.fail(`answered ${exit.value.length} of ${attestations.length}`);
				const error = Cause.squash(exit.cause);
				assert.instanceOf(error, GitHubError.GitHubError);
				assert.deepStrictEqual(
					[error.kind, error.operation, error.reason, error.status],
					[
						"decode",
						"Attestation.listForSubject",
						`listed attestation ${position} of ${attestations.length} has no bundle_url and no id`,
						undefined,
					],
				);
			}
		}),
	);

	it.effect("a listed attestation with either field is read", () =>
		Effect.gen(function* () {
			const { layer } = drive({
				status: 200,
				body: { attestations: [{ bundle_url: "https://b/1" }, { id: 2 }, { id: 3, bundle_url: "https://b/3" }] },
			});
			const entries = yield* list.pipe(Effect.provide(layer));
			assert.deepStrictEqual(
				entries.map((entry) => entry.url),
				["https://b/1", "https://github.com/acme/widget/attestations/2", "https://b/3"],
			);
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

describe("Attestation.listForSubject over several pages", () => {
	const PAGE_2 = "https://api.github.com/repositories/1/attestations/sha256:abc?per_page=100&after=c1";
	const page = (ids: ReadonlyArray<number>, next?: string): Reply => ({
		status: 200,
		body: { attestations: ids.map((id) => ({ id })) },
		...(next === undefined ? {} : { headers: linkNext(next) }),
	});
	const addresses = (ids: ReadonlyArray<number>) =>
		ids.map((id) => `https://github.com/acme/widget/attestations/${id}`);

	it.effect("reads every page, and ends at one with no next link", () =>
		Effect.gen(function* () {
			const { script, layer } = drive([page([1, 2], PAGE_2), page([3])]);
			const entries = yield* list.pipe(Effect.provide(layer));
			assert.deepStrictEqual(
				entries.map((entry) => entry.url),
				addresses([1, 2, 3]),
			);
			assert.strictEqual(script.count(), 2);
			assert.strictEqual(script.queryOf(0).get("per_page"), "100");
			assert.strictEqual(script.calls[1]?.url, PAGE_2);
		}),
	);

	it.effect("a 404 or a 422 on the first page is none", () =>
		Effect.gen(function* () {
			for (const status of [404, 422]) {
				const { script, layer } = drive({ status, body: { message: "no" } });
				assert.deepStrictEqual(yield* list.pipe(Effect.provide(layer)), []);
				assert.strictEqual(script.count(), 1);
			}
		}),
	);

	it.effect("a 409 on the first page is a failure, not none", () =>
		Effect.gen(function* () {
			const { layer } = drive({ status: 409, body: { message: "Conflict" } });
			assert.strictEqual((yield* Effect.flip(list).pipe(Effect.provide(layer))).status, 409);
		}),
	);

	it.effect("any failure on a later page fails the listing, with no partial answer", () =>
		Effect.gen(function* () {
			for (const [status, kind] of [
				[404, "notFound"],
				[422, "rejected"],
				[409, "rejected"],
				[500, "transport"],
			] as const) {
				const { layer } = drive([page([1], PAGE_2), { status, body: { message: "no" } }]);
				const exit = yield* Effect.exit(list).pipe(Effect.provide(layer));
				if (Exit.isSuccess(exit)) return assert.fail(`${status}: answered ${exit.value.length}`);
				const error = Cause.squash(exit.cause);
				assert.instanceOf(error, GitHubError.GitHubError);
				assert.deepStrictEqual([error.status, error.kind], [status, kind]);
			}
		}),
	);

	it.effect("an entry that cannot be addressed on a later page is counted across the pages", () =>
		Effect.gen(function* () {
			const { layer } = drive([page([1, 2], PAGE_2), { status: 200, body: { attestations: [{}] } }]);
			const error = yield* Effect.flip(list).pipe(Effect.provide(layer));
			assert.strictEqual(error.kind, "decode");
			assert.strictEqual(error.reason, "listed attestation 3 of 3 has no bundle_url and no id");
		}),
	);

	it.effect("a next link that was already followed fails the listing instead of looping", () =>
		Effect.gen(function* () {
			const { script, layer } = drive([page([1], PAGE_2), page([2], PAGE_2), { status: 500 }]);
			const error = yield* Effect.flip(list).pipe(Effect.provide(layer));
			assert.strictEqual(error.kind, "decode");
			assert.strictEqual(script.count(), 2);
		}),
	);

	it.effect("an answer with no list of attestations is not read as none", () =>
		Effect.gen(function* () {
			const { layer } = drive({ status: 200, body: {} });
			assert.strictEqual((yield* Effect.flip(list).pipe(Effect.provide(layer))).kind, "decode");
		}),
	);

	it.effect("the predicate type is sent, and read back", () =>
		Effect.gen(function* () {
			const { script, layer } = drive({ status: 200, body: { attestations: [{ id: 1, predicate_type: "p" }] } });
			const entries = yield* Effect.flatMap(Attestation.Attestation, (attestations) =>
				attestations.listForSubject("abc", { predicateType: "p" }),
			).pipe(Effect.provide(layer));
			assert.strictEqual(script.queryOf(0).get("predicate_type"), "p");
			assert.strictEqual(entries[0]?.predicateType, "p");
		}),
	);
});
