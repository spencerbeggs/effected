import { assert, layer } from "@effect/vitest";
import { SpanCapture } from "@effected/testing";
import { Effect } from "effect";
import * as GitHub from "../src/GitHub.js";
import { GITHUB_SECRET, NOON } from "./fixtures/generate-vectors.js";
import { MacLive, bytes, hmac, request } from "./helpers.js";

const BODY = '{"action":"opened"}';
const githubGood = `sha256=${hmac(GITHUB_SECRET, [BODY], "hex")}`;
const github = (head: Record<string, string>) => GitHub.verify(request(head, bytes(BODY), GITHUB_SECRET, NOON));

/** The outcome attribute of the one GitHub verify span the run ended. */
const outcomeOf = (head: Record<string, string>) =>
	Effect.map(SpanCapture.run(github(head)), ({ spans }) => {
		const span = spans.find((candidate) => candidate.name === "effected.webhooks.GitHub.verify");
		if (span === undefined) return assert.fail("no verify span");
		return span.attributes.get("effected.webhooks.outcome");
	});

layer(MacLive)("webhook verification spans", (it) => {
	it.effect("records the outcome in the metric's vocabulary: valid on success, the reason on failure", () =>
		Effect.gen(function* () {
			assert.strictEqual(yield* outcomeOf({ "x-hub-signature-256": githubGood }), "valid");
			assert.strictEqual(yield* outcomeOf({ "x-hub-signature-256": "sha256=00" }), "bad_signature");
		}),
	);
});
