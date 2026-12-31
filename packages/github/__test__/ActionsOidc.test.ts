import { assert, layer } from "@effect/vitest";
import type * as JwtError from "@effected/jwt/JwtError";
import { TestIssuer } from "@effected/jwt/testing";
import { Duration, Effect, Schema } from "effect";
import type { Signature } from "effect/crypto";
import { TestClock } from "effect/testing";
import { ActionsOidc, ActionsOidcClaims, ActionsOidcClaimsFromWire } from "../src/ActionsOidc.js";
import { CryptoLive } from "./crypto.js";

const NOW_MILLIS = 1_800_000_000_000;

/** Run `use` against a fresh Actions-issuer double, with its resolver provided once around the whole test. */
const withActions = <A, E>(
	use: (actions: Effect.Success<ReturnType<typeof TestIssuer.make>>) => Effect.Effect<A, E, Signature.Signature>,
) =>
	Effect.gen(function* () {
		yield* TestClock.setTime(NOW_MILLIS);
		const actions = yield* TestIssuer.make({ issuer: ActionsOidc.issuer });
		return yield* use(actions);
	});

const reasonOf = (error: JwtError.JwtError): string => error.reason;

layer(CryptoLive, { buildPerTest: true })("ActionsOidc.verify", (it) => {
	it.effect("verifies a runner token into typed, camelCase claims with numeric ids", () =>
		withActions((actions) =>
			Effect.gen(function* () {
				const token = yield* actions.sign(ActionsOidc.testClaims({ aud: "silk" }));
				const claims = yield* ActionsOidc.verify(token, { audience: "silk" }).pipe(
					Effect.provide(actions.layerResolver),
				);
				assert.instanceOf(claims, ActionsOidcClaims);
				assert.strictEqual(claims.iss, ActionsOidc.issuer);
				assert.strictEqual(typeof claims.runId, "number");
				const wire = ActionsOidc.testClaims();
				assert.strictEqual(claims.runId, Number(wire.run_id));
				assert.strictEqual(claims.repositoryId, Number(wire.repository_id));
				assert.strictEqual(claims.repositoryOwnerId, Number(wire.repository_owner_id));
				assert.strictEqual(claims.runAttempt, Number(wire.run_attempt));
				assert.strictEqual(claims.actorId, Number(wire.actor_id));
				assert.strictEqual(claims.workflowRef, wire.workflow_ref);
				assert.strictEqual(claims.jobWorkflowRef, wire.job_workflow_ref);
				assert.strictEqual(claims.eventName, wire.event_name);
				assert.strictEqual(claims.runnerEnvironment, wire.runner_environment);
				assert.strictEqual(claims.repository, wire.repository);
			}),
		),
	);

	it.effect("refuses a token minted for another audience as wrongAudience", () =>
		withActions((actions) =>
			Effect.gen(function* () {
				const token = yield* actions.sign(ActionsOidc.testClaims({ aud: "someone-else" }));
				const error = yield* Effect.flip(
					ActionsOidc.verify(token, { audience: "silk" }).pipe(Effect.provide(actions.layerResolver)),
				);
				assert.strictEqual(reasonOf(error), "wrongAudience");
			}),
		),
	);

	it.effect("refuses an empty audience before looking at the token", () =>
		withActions((actions) =>
			Effect.gen(function* () {
				// A token whose aud is the empty string: verifying against "" would accept it.
				const token = yield* actions.sign(ActionsOidc.testClaims({ aud: "" }));
				const error = yield* Effect.flip(
					ActionsOidc.verify(token, { audience: "" }).pipe(Effect.provide(actions.layerResolver)),
				);
				assert.strictEqual(error._tag, "JwtError");
				assert.strictEqual(reasonOf(error), "wrongAudience");
			}),
		),
	);

	it.effect("refuses a token signed by the Actions key but naming another issuer as wrongIssuer", () =>
		withActions((actions) =>
			Effect.gen(function* () {
				const token = yield* actions.sign(ActionsOidc.testClaims({ aud: "silk", iss: "https://evil.example" }));
				const error = yield* Effect.flip(
					ActionsOidc.verify(token, { audience: "silk" }).pipe(Effect.provide(actions.layerResolver)),
				);
				assert.strictEqual(reasonOf(error), "wrongIssuer");
			}),
		),
	);

	it.effect("refuses a token from a second issuer: unknownKid under its own kid, badSignature under a reused one", () =>
		withActions((actions) =>
			Effect.gen(function* () {
				// The key is always looked up for the Actions issuer, never for the token's
				// own iss, so a foreign issuer's key is never fetched or trusted.
				const ownKid = yield* TestIssuer.make({ issuer: "https://evil.example", kid: "evil-key" });
				const reusedKid = yield* TestIssuer.make({ issuer: "https://evil.example" });
				const reasons = yield* Effect.forEach([ownKid, reusedKid], (foreign) =>
					Effect.gen(function* () {
						const token = yield* foreign.sign(ActionsOidc.testClaims({ aud: "silk" }));
						return reasonOf(
							yield* Effect.flip(
								ActionsOidc.verify(token, { audience: "silk" }).pipe(Effect.provide(actions.layerResolver)),
							),
						);
					}),
				);
				assert.deepStrictEqual(reasons, ["unknownKid", "badSignature"]);
			}),
		),
	);

	it.effect("refuses a payload missing workflow_ref as claims", () =>
		withActions((actions) =>
			Effect.gen(function* () {
				const { workflow_ref: _dropped, ...rest } = ActionsOidc.testClaims({ aud: "silk" });
				const token = yield* actions.sign(rest);
				const error = yield* Effect.flip(
					ActionsOidc.verify(token, { audience: "silk" }).pipe(Effect.provide(actions.layerResolver)),
				);
				assert.strictEqual(reasonOf(error), "claims");
			}),
		),
	);

	it.effect("refuses a non-numeric id as claims", () =>
		withActions((actions) =>
			Effect.gen(function* () {
				for (const run_id of ["abc", "", "12.5", "1e3"]) {
					const token = yield* actions.sign(ActionsOidc.testClaims({ aud: "silk", run_id }));
					const error = yield* Effect.flip(
						ActionsOidc.verify(token, { audience: "silk" }).pipe(Effect.provide(actions.layerResolver)),
					);
					assert.strictEqual(reasonOf(error), "claims", JSON.stringify(run_id));
				}
			}),
		),
	);

	it.effect("decodes ref_protected to a boolean, true for a protected ref and false for an unprotected one", () =>
		withActions((actions) =>
			Effect.gen(function* () {
				const read = (wire: string) =>
					Effect.gen(function* () {
						const token = yield* actions.sign(ActionsOidc.testClaims({ aud: "silk", ref_protected: wire }));
						return yield* ActionsOidc.verify(token, { audience: "silk" }).pipe(Effect.provide(actions.layerResolver));
					});
				const protectedRun = yield* read("true");
				const unprotectedRun = yield* read("false");
				// strictEqual against the literals: a truthy string "false" would pass an isTrue/isFalse on the wrong side.
				assert.strictEqual(protectedRun.refProtected, true);
				assert.strictEqual(unprotectedRun.refProtected, false);
			}),
		),
	);

	it.effect('refuses a ref_protected that is neither "true" nor "false" as claims', () =>
		withActions((actions) =>
			Effect.gen(function* () {
				for (const ref_protected of ["True", "1", "", "yes", true]) {
					const token = yield* actions.sign(ActionsOidc.testClaims({ aud: "silk", ref_protected }));
					const error = yield* Effect.flip(
						ActionsOidc.verify(token, { audience: "silk" }).pipe(Effect.provide(actions.layerResolver)),
					);
					assert.strictEqual(reasonOf(error), "claims", JSON.stringify(ref_protected));
				}
			}),
		),
	);

	it.effect("refuses a token missing ref_protected as claims, never defaulting it", () =>
		withActions((actions) =>
			Effect.gen(function* () {
				const { ref_protected: _dropped, ...rest } = ActionsOidc.testClaims({ aud: "silk" });
				const token = yield* actions.sign(rest);
				const error = yield* Effect.flip(
					ActionsOidc.verify(token, { audience: "silk" }).pipe(Effect.provide(actions.layerResolver)),
				);
				assert.strictEqual(reasonOf(error), "claims");
			}),
		),
	);

	it.effect("maps ref_type, base_ref and head_ref, and refuses a ref_type outside branch and tag", () =>
		withActions((actions) =>
			Effect.gen(function* () {
				const token = yield* actions.sign(
					ActionsOidc.testClaims({
						aud: "silk",
						event_name: "pull_request",
						ref: "refs/pull/7/merge",
						ref_type: "branch",
						base_ref: "main",
						head_ref: "feat/x",
					}),
				);
				const claims = yield* ActionsOidc.verify(token, { audience: "silk" }).pipe(
					Effect.provide(actions.layerResolver),
				);
				assert.strictEqual(claims.refType, "branch");
				assert.strictEqual(claims.baseRef, "main");
				assert.strictEqual(claims.headRef, "feat/x");
				const tag = yield* actions.sign(ActionsOidc.testClaims({ aud: "silk", ref: "refs/tags/v1", ref_type: "tag" }));
				const tagClaims = yield* ActionsOidc.verify(tag, { audience: "silk" }).pipe(
					Effect.provide(actions.layerResolver),
				);
				assert.strictEqual(tagClaims.refType, "tag");
				const bogus = yield* actions.sign(ActionsOidc.testClaims({ aud: "silk", ref_type: "commit" }));
				const error = yield* Effect.flip(
					ActionsOidc.verify(bogus, { audience: "silk" }).pipe(Effect.provide(actions.layerResolver)),
				);
				assert.strictEqual(reasonOf(error), "claims");
			}),
		),
	);

	it.effect("refuses an expired token as expired, after the tolerance", () =>
		withActions((actions) =>
			Effect.gen(function* () {
				const token = yield* actions.sign(ActionsOidc.testClaims({ aud: "silk" }));
				// TestIssuer stamps exp ten minutes out; the default tolerance is a minute.
				yield* TestClock.adjust(Duration.minutes(12));
				const error = yield* Effect.flip(
					ActionsOidc.verify(token, { audience: "silk" }).pipe(Effect.provide(actions.layerResolver)),
				);
				assert.strictEqual(reasonOf(error), "expired");
				// A wide enough tolerance accepts it, so the option reaches Jwt.verify.
				const accepted = yield* ActionsOidc.verify(token, {
					audience: "silk",
					clockTolerance: Duration.minutes(5),
				}).pipe(Effect.provide(actions.layerResolver));
				assert.instanceOf(accepted, ActionsOidcClaims);
			}),
		),
	);
});

layer(CryptoLive, { buildPerTest: true })("ActionsOidc.testClaims", (it) => {
	it("is wire-shaped: snake_case keys and string ids", () => {
		const claims = ActionsOidc.testClaims();
		assert.strictEqual(typeof claims.run_id, "string");
		assert.strictEqual(typeof claims.repository_id, "string");
		assert.isUndefined(claims.runId);
		assert.strictEqual(claims.iss, ActionsOidc.issuer);
	});

	it("round-trips the ref claims through the wire codec, refProtected back to its string form", () => {
		// testClaims leaves exp and iat to the issuer that signs it; a bare decode needs them.
		const wire = ActionsOidc.testClaims({ ref_protected: "false", ref_type: "tag", exp: 2, iat: 1 });
		const claims = Schema.decodeUnknownSync(ActionsOidcClaimsFromWire)(wire);
		assert.strictEqual(claims.refProtected, false);
		const encoded = Schema.encodeSync(ActionsOidcClaimsFromWire)(claims);
		assert.strictEqual(encoded.ref_protected, "false");
		assert.strictEqual(encoded.ref_type, "tag");
		assert.strictEqual(encoded.base_ref, "");
		assert.strictEqual(encoded.head_ref, "");
	});

	it("applies overrides", () => {
		assert.strictEqual(ActionsOidc.testClaims({ ref: "refs/heads/dev" }).ref, "refs/heads/dev");
	});
});
