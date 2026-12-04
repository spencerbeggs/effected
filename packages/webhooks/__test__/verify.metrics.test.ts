import { assert, layer } from "@effect/vitest";
import { Effect, Metric } from "effect";
import { GitHub } from "../src/GitHub.js";
import { StandardWebhooks } from "../src/StandardWebhooks.js";
import { Stripe } from "../src/Stripe.js";
import { GITHUB_SECRET, NOON, STRIPE_SECRET } from "./fixtures/generate-vectors.js";
import { MacLive, bytes, hmac, request } from "./helpers.js";

/**
 * The verification instrument, counted once at the choke point every preset shares.
 *
 * @remarks
 * Every test provides a fresh `Metric.MetricRegistry`: the default registry is one process-wide map, so a value read
 * from it would carry every earlier test's updates.
 */
const isolated = <A, E, R>(self: Effect.Effect<A, E, R>) =>
	Effect.provideService(self, Metric.MetricRegistry, new Map());

const ID = "effected.webhooks.verify.outcomes";

const outcomes = Effect.map(Metric.snapshot, (all) =>
	all
		.filter((entry) => entry.id === ID)
		.map((entry) => ({ attributes: entry.attributes, state: entry.state }))
		.sort((a, b) => String(a.attributes?.outcome).localeCompare(String(b.attributes?.outcome))),
);

const counted = (outcome: string, count: number) => ({
	attributes: { unit: "{verification}", outcome },
	state: { count, incremental: true },
});

const BODY = '{"action":"opened"}';
const githubGood = `sha256=${hmac(GITHUB_SECRET, [BODY], "hex")}`;
const github = (head: Record<string, string>) => GitHub.verify(request(head, bytes(BODY), GITHUB_SECRET, NOON));

layer(MacLive)("webhook verification metrics", (it) => {
	it.effect("counts a verified delivery as valid", () =>
		isolated(
			Effect.gen(function* () {
				yield* github({ "x-hub-signature-256": githubGood });
				assert.deepStrictEqual(yield* outcomes, [counted("valid", 1)]);
			}),
		),
	);

	it.effect("counts each typed failure under its reason, and the verification still fails with its own error", () =>
		isolated(
			Effect.gen(function* () {
				const bad = yield* Effect.flip(github({ "x-hub-signature-256": "sha256=00" }));
				assert.strictEqual(bad.reason, "bad_signature");
				yield* Effect.flip(github({}));
				yield* Effect.flip(github({}));
				assert.deepStrictEqual(yield* outcomes, [counted("bad_signature", 1), counted("missing_signature", 2)]);
			}),
		),
	);

	it.effect("counts a malformed delivery, whichever preset reads it", () =>
		isolated(
			Effect.gen(function* () {
				const noId = request({ "svix-signature": "v1,abc" }, bytes(BODY), "whsec_AAAA", NOON);
				assert.strictEqual((yield* Effect.flip(StandardWebhooks.verify(noId))).reason, "malformed");
				assert.deepStrictEqual(yield* outcomes, [counted("malformed", 1)]);
			}),
		),
	);

	it.effect("counts a stale timestamp", () =>
		isolated(
			Effect.gen(function* () {
				const T = NOON / 1000;
				const signed = hmac(STRIPE_SECRET, [`${T}.`, BODY], "hex");
				const stale = request(
					{ "stripe-signature": `t=${T},v1=${signed}` },
					bytes(BODY),
					STRIPE_SECRET,
					NOON + 3_600_000,
				);
				assert.strictEqual((yield* Effect.flip(Stripe.verify(stale))).reason, "stale_timestamp");
				assert.deepStrictEqual(yield* outcomes, [counted("stale_timestamp", 1)]);
			}),
		),
	);

	it.effect("counts a failure that is none of the typed reasons as other", () =>
		isolated(
			Effect.gen(function* () {
				const T = NOON / 1000;
				const headers = { "svix-signature": "v1,abc", "svix-id": "msg_1", "svix-timestamp": String(T) };
				// A secret that is not a whsec_ base64 secret is a wiring defect, not a typed reason.
				const exit = yield* Effect.exit(
					StandardWebhooks.verify(request(headers, bytes(BODY), "not-a-svix-secret", NOON)),
				);
				assert.strictEqual(exit._tag, "Failure");
				assert.deepStrictEqual(yield* outcomes, [counted("other", 1)]);
			}),
		),
	);

	it.effect("tags a series by outcome alone, never the preset, secret or a header", () =>
		isolated(
			Effect.gen(function* () {
				yield* github({ "x-hub-signature-256": githubGood });
				const [series] = yield* outcomes;
				assert.deepStrictEqual(Object.keys(series?.attributes ?? {}).sort(), ["outcome", "unit"]);
			}),
		),
	);
});
