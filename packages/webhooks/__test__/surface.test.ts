import { assert, describe, it } from "@effect/vitest";
import * as GitHub from "../src/GitHub.js";
import * as HmacHeader from "../src/HmacHeader.js";
import * as Index from "../src/index.js";
import * as Sanity from "../src/Sanity.js";
import * as SharedSecret from "../src/SharedSecret.js";
import * as StandardWebhooks from "../src/StandardWebhooks.js";
import * as Stripe from "../src/Stripe.js";
import * as WebhookRequest from "../src/WebhookRequest.js";
import * as Webhooks from "../src/Webhooks.js";
import * as WebhookVerificationError from "../src/WebhookVerificationError.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

describe("the module surfaces", () => {
	it("each preset module exports its verify, and SharedSecret its attestation pair and error", () => {
		assert.deepStrictEqual(keys(GitHub), ["verify"]);
		assert.deepStrictEqual(keys(HmacHeader), ["verify"]);
		assert.deepStrictEqual(keys(Sanity), ["verify"]);
		assert.deepStrictEqual(keys(StandardWebhooks), ["verify"]);
		assert.deepStrictEqual(keys(Stripe), ["verify"]);
		assert.deepStrictEqual(keys(SharedSecret), [
			"ATTESTATION_TAG",
			"AttestationContextError",
			"attest",
			"verify",
			"verifyAttested",
		]);
	});

	it("Webhooks exports the freshness check and its default, and WebhookRequest only types", () => {
		assert.deepStrictEqual(keys(Webhooks), ["checkFreshness", "defaultTolerance"]);
		assert.deepStrictEqual(keys(WebhookRequest), []);
	});

	it("WebhookVerificationError exports the error, its two enumerations and make", () => {
		assert.deepStrictEqual(keys(WebhookVerificationError), ["Preset", "Reason", "WebhookVerificationError", "make"]);
	});

	it("the index lists the nine modules", () => {
		assert.deepStrictEqual(keys(Index), [
			"GitHub",
			"HmacHeader",
			"Sanity",
			"SharedSecret",
			"StandardWebhooks",
			"Stripe",
			"WebhookRequest",
			"WebhookVerificationError",
			"Webhooks",
		]);
		assert.strictEqual(Index.GitHub, GitHub);
		assert.strictEqual(Index.WebhookVerificationError, WebhookVerificationError);
	});

	it("keeps every class identifier and tag", () => {
		assert.strictEqual(WebhookVerificationError.WebhookVerificationError.identifier, "WebhookVerificationError");
		assert.strictEqual(WebhookVerificationError.make("GitHub", "malformed")._tag, "WebhookVerificationError");
		assert.strictEqual(SharedSecret.AttestationContextError.identifier, "AttestationContextError");
		assert.strictEqual(
			new SharedSecret.AttestationContextError({ context: [""], index: 0, reason: "empty" })._tag,
			"AttestationContextError",
		);
		assert.strictEqual(SharedSecret.ATTESTATION_TAG, "effected-attestation.v1");
	});

	it("make omits an absent detail and keeps a given one", () => {
		assert.isFalse("detail" in WebhookVerificationError.make("Stripe", "bad_signature"));
		const detailed = WebhookVerificationError.make("Stripe", "bad_signature", "why");
		assert.strictEqual(detailed.detail, "why");
		assert.strictEqual(detailed.message, "Stripe webhook bad_signature (why)");
	});
});
