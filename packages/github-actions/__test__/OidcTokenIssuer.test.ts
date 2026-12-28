import { Buffer } from "node:buffer";
import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import { ActionsOidcClaims, ActionsOidcClaimsFromWire } from "@effected/github";
import type { CapturedSpan } from "@effected/testing";
import { SpanCapture } from "@effected/testing";
import { Cause, Effect, Exit, Layer, Option, Redacted, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import {
	ActionEnvironment,
	ActionOutputs,
	OidcTokenError,
	OidcTokenFailedError,
	OidcTokenIssuer,
	OidcTokenRefusedError,
} from "../src/index.js";

const TOKEN_ENV = {
	ACTIONS_ID_TOKEN_REQUEST_TOKEN: "runner-bearer",
	ACTIONS_ID_TOKEN_REQUEST_URL: "https://token.actions.example/?api-version=2.0",
};

const CLAIMS = ActionsOidcClaims.make({
	iss: "https://token.actions.githubusercontent.com",
	sub: "repo:acme/example:ref:refs/heads/main",
	aud: "sigstore",
	exp: 1_800_000_600,
	iat: 1_800_000_000,
	ref: "refs/heads/main",
	refProtected: true,
	refType: "branch",
	baseRef: "",
	headRef: "",
	sha: "0000000000000000000000000000000000000000",
	repository: "acme/example",
	eventName: "push",
	jobWorkflowRef: "acme/example/.github/workflows/release.yml@refs/heads/main",
	workflowRef: "acme/example/.github/workflows/release.yml@refs/heads/main",
	repositoryId: 1,
	repositoryOwner: "acme",
	repositoryOwnerId: 2,
	runnerEnvironment: "github-hosted",
	runId: 3,
	runAttempt: 1,
	actor: "octocat",
	actorId: 583231,
});

/** The claims as the runner's token carries them: snake_case keys, string ids. */
const wire = (claims: ActionsOidcClaims): unknown => Schema.encodeSync(ActionsOidcClaimsFromWire)(claims);

/** A JWT whose payload is `claims` (wire-shaped when a class instance), built the way the runner would. */
const jwtFor = (claims: unknown, signature = "sig"): string => {
	const segment = (value: unknown): string => Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
	const payload = claims instanceof ActionsOidcClaims ? wire(claims) : claims;
	return `${segment({ alg: "RS256", typ: "JWT" })}.${segment(payload)}.${signature}`;
};

const json = (body: unknown, init: ResponseInit = {}): Response =>
	new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" }, ...init });

/**
 * The test seam: a fake `fetch` under the real client, so request construction,
 * status mapping and body decoding all actually run.
 */
const live = (
	fake: typeof globalThis.fetch,
	env: Record<string, string> = TOKEN_ENV,
	outputs: Layer.Layer<ActionOutputs> = ActionOutputs.recording().layer,
) =>
	OidcTokenIssuer.layer.pipe(
		Layer.provide(
			Layer.mergeAll(
				ActionEnvironment.layerTest(env),
				FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(fake))),
				outputs,
			),
		),
	);

/** A fetch that answers every request with this JWT. */
const answering =
	(jwt: string): typeof globalThis.fetch =>
	async () =>
		json({ value: jwt });

describe("OidcTokenIssuer", () => {
	describe("requesting a token", () => {
		it.effect("authenticates with the runner's bearer token", () =>
			Effect.gen(function* () {
				const seen: Array<{ url: string; authorization: string | null }> = [];
				const fake: typeof globalThis.fetch = async (input, init) => {
					seen.push({ url: String(input), authorization: new Headers(init?.headers).get("authorization") });
					return json({ value: jwtFor(CLAIMS) });
				};
				const token = yield* Effect.gen(function* () {
					return yield* (yield* OidcTokenIssuer).token();
				}).pipe(Effect.provide(live(fake)));

				assert.strictEqual(seen[0]?.authorization, "Bearer runner-bearer");
				assert.strictEqual(seen[0]?.url, TOKEN_ENV.ACTIONS_ID_TOKEN_REQUEST_URL);
				assert.include(Redacted.value(token), ".");
			}),
		);

		it.effect("appends the audience with & because the runner's url already has a query", () =>
			Effect.gen(function* () {
				const seen: Array<string> = [];
				const fake: typeof globalThis.fetch = async (input) => {
					seen.push(String(input));
					return json({ value: jwtFor(CLAIMS) });
				};
				yield* Effect.gen(function* () {
					return yield* (yield* OidcTokenIssuer).token("sigstore");
				}).pipe(Effect.provide(live(fake)));

				// A "?" here would produce a second query string and the runner would
				// hand back a token bound to the wrong audience — or none at all.
				assert.strictEqual(seen[0], `${TOKEN_ENV.ACTIONS_ID_TOKEN_REQUEST_URL}&audience=sigstore`);
			}),
		);

		it.effect("url-encodes an audience that needs it", () =>
			Effect.gen(function* () {
				const seen: Array<string> = [];
				const fake: typeof globalThis.fetch = async (input) => {
					seen.push(String(input));
					return json({ value: jwtFor(CLAIMS) });
				};
				yield* Effect.gen(function* () {
					return yield* (yield* OidcTokenIssuer).token("https://example.test/a b");
				}).pipe(Effect.provide(live(fake)));
				assert.include(seen[0] ?? "", "audience=https%3A%2F%2Fexample.test%2Fa%20b");
			}),
		);

		it.effect("sends no audience parameter at all when none is asked for", () =>
			Effect.gen(function* () {
				const seen: Array<string> = [];
				const fake: typeof globalThis.fetch = async (input) => {
					seen.push(String(input));
					return json({ value: jwtFor(CLAIMS) });
				};
				yield* Effect.gen(function* () {
					return yield* (yield* OidcTokenIssuer).token();
				}).pipe(Effect.provide(live(fake)));
				// The runner's default audience is not the empty string, so an
				// `audience=` parameter would change which token comes back.
				assert.notInclude(seen[0] ?? "", "audience");
			}),
		);
	});

	describe("failure paths", () => {
		const failing = <A, E>(program: Effect.Effect<A, E, OidcTokenIssuer>, layer: Layer.Layer<OidcTokenIssuer>) =>
			Effect.flip(program.pipe(Effect.provide(layer)));

		it.effect("fails typed when the workflow did not grant id-token: write", () =>
			Effect.gen(function* () {
				const fake: typeof globalThis.fetch = async () => json({ value: jwtFor(CLAIMS) });
				const error = yield* failing(
					Effect.flatMap(OidcTokenIssuer, (issuer) => issuer.token()),
					live(fake, {}),
				);
				assert.strictEqual(error.reason, "unavailable");
				assert.include(error.message, "id-token: write");
			}),
		);

		it.effect("fails typed on a non-2xx status, carrying it", () =>
			Effect.gen(function* () {
				const fake: typeof globalThis.fetch = async () => new Response("nope", { status: 403 });
				const error = yield* failing(
					Effect.flatMap(OidcTokenIssuer, (issuer) => issuer.token()),
					live(fake),
				);
				assert.strictEqual(error.reason, "refused");
				assert.strictEqual(error.status, 403);
				assert.include(error.message, "403");
			}),
		);

		it.effect("fails typed when the transport itself fails, apart from a refusal and with no status", () =>
			Effect.gen(function* () {
				const fake: typeof globalThis.fetch = async () => {
					throw new Error("connection reset");
				};
				const error = yield* failing(
					Effect.flatMap(OidcTokenIssuer, (issuer) => issuer.token()),
					live(fake),
				);
				assert.strictEqual(error.reason, "unreachable");
				assert.isUndefined(error.status);
				assert.strictEqual(error.message, "The OIDC token service could not be reached");
			}),
		);

		it.effect("tells a 5xx from a 4xx on refused, so a caller can retry one and stop on the other", () =>
			Effect.gen(function* () {
				const answering = (status: number) =>
					failing(
						Effect.flatMap(OidcTokenIssuer, (issuer) => issuer.token()),
						live(async () => new Response("", { status })),
					);
				const outage = yield* answering(503);
				const forbidden = yield* answering(403);
				assert.deepStrictEqual([outage.reason, outage.status], ["refused", 503]);
				assert.deepStrictEqual([forbidden.reason, forbidden.status], ["refused", 403]);
			}),
		);

		it.effect("fails typed when the envelope is the wrong shape", () =>
			Effect.gen(function* () {
				const fake: typeof globalThis.fetch = async () => json({ token: "wrong-key" });
				const error = yield* failing(
					Effect.flatMap(OidcTokenIssuer, (issuer) => issuer.token()),
					live(fake),
				);
				assert.strictEqual(error.reason, "malformedResponse");
			}),
		);

		it.effect("fails typed when the token is not a three-segment JWT", () =>
			Effect.gen(function* () {
				const fake: typeof globalThis.fetch = async () => json({ value: "not-a-jwt" });
				const error = yield* failing(
					Effect.flatMap(OidcTokenIssuer, (issuer) => issuer.claims()),
					live(fake),
				);
				assert.strictEqual(error.reason, "malformedToken");
				assert.include(error.message, "3 segments");
			}),
		);

		it.effect("fails typed when the payload is not base64url JSON", () =>
			Effect.gen(function* () {
				const fake: typeof globalThis.fetch = async () => json({ value: "aaa.!!!not-base64!!!.ccc" });
				const error = yield* failing(
					Effect.flatMap(OidcTokenIssuer, (issuer) => issuer.claims()),
					live(fake),
				);
				assert.strictEqual(error.reason, "malformedToken");
			}),
		);

		it.effect("fails typed when the claims a provenance statement needs are absent", () =>
			Effect.gen(function* () {
				const fake: typeof globalThis.fetch = async () => json({ value: jwtFor({ iss: "https://x", ref: "main" }) });
				const error = yield* failing(
					Effect.flatMap(OidcTokenIssuer, (issuer) => issuer.claims()),
					live(fake),
				);
				assert.strictEqual(error.reason, "missingClaims");
			}),
		);
	});

	describe("claims", () => {
		it.effect("decodes the runner's claims without verifying the signature", () =>
			Effect.gen(function* () {
				// The signature here is deliberate nonsense. Decoding it anyway is the
				// documented choice: the token came from the runner's own endpoint over
				// TLS, and the claims populate a provenance predicate rather than a
				// trust decision.
				const fake: typeof globalThis.fetch = async () => json({ value: jwtFor(CLAIMS, "not-a-real-signature") });
				const claims = yield* Effect.gen(function* () {
					return yield* (yield* OidcTokenIssuer).claims();
				}).pipe(Effect.provide(live(fake)));
				assert.deepStrictEqual(claims, CLAIMS);
			}),
		);

		it.effect("decodes a payload whose base64url alphabet differs from base64", () =>
			Effect.gen(function* () {
				// `~~~??>>>` encodes to segments containing `-` and `_`, the two
				// characters base64url swaps. A real GitHub token hits them constantly;
				// a corpus that never does would keep passing under a decoder that
				// rejects them.
				const urlSafe = ActionsOidcClaims.make({ ...CLAIMS, ref: "refs/heads/~~~??>>>" });
				const token = jwtFor(urlSafe);
				assert.match(token.split(".")[1] ?? "", /[-_]/, "the fixture must actually exercise the url alphabet");
				const fake: typeof globalThis.fetch = async () => json({ value: token });
				const claims = yield* Effect.gen(function* () {
					return yield* (yield* OidcTokenIssuer).claims();
				}).pipe(Effect.provide(live(fake)));
				assert.strictEqual(claims.ref, "refs/heads/~~~??>>>");
			}),
		);

		it.effect("decodes a payload whose base64url needs padding", () =>
			Effect.gen(function* () {
				// Segment lengths that are not a multiple of four are the common case,
				// and a decoder that demands padding fails on most real tokens.
				const padded = ActionsOidcClaims.make({ ...CLAIMS, runId: 31415926535 });
				const fake: typeof globalThis.fetch = async () => json({ value: jwtFor(padded) });
				const claims = yield* Effect.gen(function* () {
					return yield* (yield* OidcTokenIssuer).claims();
				}).pipe(Effect.provide(live(fake)));
				assert.strictEqual(claims.runId, 31415926535);
			}),
		);
	});

	describe("test doubles", () => {
		it.effect("layerFor makes the provenance path reachable: the token really decodes", () =>
			Effect.gen(function* () {
				const issuer = yield* OidcTokenIssuer;
				const token = yield* issuer.token();
				// This is the whole point of the double. A consumer that decodes the
				// token ITSELF — which is what a provenance builder does — must get the
				// same claims the service reports, or the path stays untested while
				// looking tested.
				const payload = Redacted.value(token).split(".")[1] ?? "";
				const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
					job_workflow_ref?: string;
				};
				assert.strictEqual(decoded.job_workflow_ref, CLAIMS.jobWorkflowRef);
				assert.deepStrictEqual(yield* issuer.claims(), CLAIMS);
			}).pipe(Effect.provide(OidcTokenIssuer.layerFor(CLAIMS))),
		);

		it.effect("an unstubbed member dies loudly", () =>
			Effect.gen(function* () {
				const exit = yield* Effect.exit(Effect.flatMap(OidcTokenIssuer, (issuer) => issuer.token()));
				assert.strictEqual(exit._tag, "Failure");
			}).pipe(Effect.provide(OidcTokenIssuer.layerTest())),
		);
	});
});

describe("OidcTokenIssuer masks at issuance", () => {
	it.effect("token registers the JWT with the runner's log filter before returning it", () =>
		Effect.gen(function* () {
			const outputs = ActionOutputs.recording();
			const jwt = jwtFor(CLAIMS);
			const token = yield* Effect.gen(function* () {
				return yield* (yield* OidcTokenIssuer).token("sigstore");
			}).pipe(Effect.provide(live(answering(jwt), TOKEN_ENV, outputs.layer)));
			assert.strictEqual(Redacted.value(token), jwt);
			assert.deepStrictEqual(
				outputs.entries().map((entry) => [entry.member, entry.value]),
				[["setSecret", jwt]],
			);
		}),
	);

	it.effect("claims masks the token it decoded too, though it never returns it", () =>
		Effect.gen(function* () {
			const outputs = ActionOutputs.recording();
			const jwt = jwtFor(CLAIMS);
			const claims = yield* Effect.gen(function* () {
				return yield* (yield* OidcTokenIssuer).claims();
			}).pipe(Effect.provide(live(answering(jwt), TOKEN_ENV, outputs.layer)));
			assert.strictEqual(claims.repository, "acme/example");
			assert.deepStrictEqual(
				outputs.entries().map((entry) => [entry.member, entry.value]),
				[["setSecret", jwt]],
			);
		}),
	);

	it.effect("a token that fails to decode was masked before the failure", () =>
		Effect.gen(function* () {
			const outputs = ActionOutputs.recording();
			const error = yield* Effect.gen(function* () {
				return yield* (yield* OidcTokenIssuer).claims();
			}).pipe(Effect.provide(live(answering("not-a-jwt"), TOKEN_ENV, outputs.layer)), Effect.flip);
			assert.strictEqual(error.reason, "malformedToken");
			assert.deepStrictEqual(
				outputs.entries().map((entry) => [entry.member, entry.value]),
				[["setSecret", "not-a-jwt"]],
			);
		}),
	);

	it.effect("nothing is masked when the token service refuses or answers badly", () =>
		Effect.gen(function* () {
			const outputs = ActionOutputs.recording();
			const refused: typeof globalThis.fetch = async () => json({ message: "no" }, { status: 403 });
			const malformed: typeof globalThis.fetch = async () => json({ nope: true });
			const ask = Effect.gen(function* () {
				return yield* (yield* OidcTokenIssuer).token();
			});
			const first = yield* ask.pipe(Effect.provide(live(refused, TOKEN_ENV, outputs.layer)), Effect.flip);
			const second = yield* ask.pipe(Effect.provide(live(malformed, TOKEN_ENV, outputs.layer)), Effect.flip);
			assert.strictEqual(first.reason, "refused");
			assert.strictEqual(second.reason, "malformedResponse");
			assert.lengthOf(outputs.entries(), 0);
		}),
	);

	it.effect("the default layer records exactly one mask per issued token", () =>
		Effect.gen(function* () {
			const outputs = ActionOutputs.recording();
			let minted = 0;
			const fake: typeof globalThis.fetch = async () => json({ value: jwtFor(CLAIMS, `sig${++minted}`) });
			const tokens = yield* OidcTokenIssuer.use((issuer) =>
				Effect.all([issuer.token("a"), issuer.token("b"), issuer.claims("c")]),
			).pipe(Effect.provide(live(fake, TOKEN_ENV, outputs.layer)));
			assert.deepStrictEqual(
				outputs.entries().map((entry) => [entry.member, entry.value]),
				[
					["setSecret", Redacted.value(tokens[0])],
					["setSecret", Redacted.value(tokens[1])],
					["setSecret", jwtFor(CLAIMS, "sig3")],
				],
			);
		}),
	);

	it.effect("layerUnmasked records no mask, and returns the same Redacted token", () =>
		Effect.gen(function* () {
			const outputs = ActionOutputs.recording();
			const jwt = jwtFor(CLAIMS);
			const unmasked = OidcTokenIssuer.layerUnmasked.pipe(
				Layer.provide(
					Layer.mergeAll(
						ActionEnvironment.layerTest(TOKEN_ENV),
						FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(answering(jwt)))),
					),
				),
			);
			// The action's own ActionOutputs is in scope, and the issuer leaves it alone.
			const { token, claims } = yield* OidcTokenIssuer.use((issuer) =>
				Effect.all({ token: issuer.token("sigstore"), claims: issuer.claims() }),
			).pipe(Effect.provide(unmasked), Effect.provide(outputs.layer));
			assert.isTrue(Redacted.isRedacted(token));
			assert.strictEqual(Redacted.value(token), jwt);
			assert.deepStrictEqual(claims, CLAIMS);
			assert.lengthOf(outputs.entries(), 0);
		}),
	);

	it.effect("under the detached layer the issuer still issues and the mask is the documented no-op", () =>
		Effect.gen(function* () {
			const jwt = jwtFor(CLAIMS);
			const token = yield* Effect.gen(function* () {
				return yield* (yield* OidcTokenIssuer).token();
			}).pipe(Effect.provide(live(answering(jwt), TOKEN_ENV, ActionOutputs.layerDetached)));
			assert.strictEqual(Redacted.value(token), jwt);
		}),
	);
});

describe("OidcTokenIssuer.recording with no claims", () => {
	it.effect("records each audience and answers with placeholder claims for that audience", () =>
		Effect.gen(function* () {
			const recorder = OidcTokenIssuer.recording();
			const program = Effect.gen(function* () {
				const issuer = yield* OidcTokenIssuer;
				const claims = yield* issuer.claims("https://registry.example");
				const token = yield* issuer.token("sigstore");
				const unnamed = yield* issuer.claims();
				return { claims, token, unnamed };
			});
			const { claims, token, unnamed } = yield* Effect.provide(program, recorder.layer);
			assert.deepStrictEqual(recorder.audiences(), ["https://registry.example", "sigstore", undefined]);
			assert.strictEqual(claims.aud, "https://registry.example");
			assert.strictEqual(unnamed.aud, "https://github.com/acme");
			// The token is a decodable JWT whose claims carry the audience it was asked for.
			const segment = Redacted.value(token).split(".")[1] ?? "";
			const payload = JSON.parse(Buffer.from(segment, "base64url").toString("utf8")) as {
				readonly aud: string;
				readonly repository: string;
			};
			assert.strictEqual(payload.aud, "sigstore");
			assert.strictEqual(payload.repository, "acme/example");
		}),
	);

	it.effect("control: given claims are answered as given, whatever the audience", () =>
		Effect.gen(function* () {
			const recorder = OidcTokenIssuer.recording(CLAIMS);
			const program = Effect.gen(function* () {
				const issuer = yield* OidcTokenIssuer;
				return yield* issuer.claims("other");
			});
			const claims = yield* Effect.provide(program, recorder.layer);
			assert.strictEqual(claims.aud, CLAIMS.aud);
		}),
	);
});

describe("OidcTokenError", () => {
	/**
	 * An exhaustive switch with no default: it compiles only while `refused` carries a `status: number` and the
	 * reasons are exactly these six, so a reason added, renamed or a status made optional upstream fails here.
	 */
	const classify = (error: OidcTokenError): string => {
		switch (error.reason) {
			case "refused": {
				const status: number = error.status;
				return `refused ${status}`;
			}
			case "unavailable":
			case "unreachable":
			case "malformedResponse":
			case "malformedToken":
			case "missingClaims":
				return error.reason;
		}
	};

	it("builds the member its reason names, and both are OidcTokenError by tag and instanceof", () => {
		const refused = new OidcTokenError({ reason: "refused", status: 503 });
		const unreachable = new OidcTokenError({ reason: "unreachable" });
		// Through `unknown`, so one assertion's narrowing does not feed the next.
		const values: ReadonlyArray<unknown> = [refused, unreachable];
		assert.instanceOf(values[0], OidcTokenRefusedError);
		assert.instanceOf(values[1], OidcTokenFailedError);
		assert.notInstanceOf(values[0], OidcTokenFailedError);
		assert.isTrue(values.every((value) => value instanceof OidcTokenError));
		assert.notInstanceOf(new Error("x"), OidcTokenError);
		assert.deepStrictEqual([refused._tag, unreachable._tag], ["OidcTokenError", "OidcTokenError"]);
		assert.deepStrictEqual([classify(refused), classify(unreachable)], ["refused 503", "unreachable"]);
		assert.strictEqual(refused.message, "The OIDC token service refused the request with status 503");
		assert.isUndefined(unreachable.status);
	});

	it("refuses a refused with no status at compile time", () => {
		// @ts-expect-error -- `refused` requires `status`.
		const built = () => new OidcTokenError({ reason: "refused" });
		assert.isFunction(built);
		// @ts-expect-error -- no other reason takes one.
		const misplaced = () => new OidcTokenError({ reason: "unreachable", status: 500 });
		assert.isFunction(misplaced);
	});

	it.effect("one catchTag catches both members", () =>
		Effect.gen(function* () {
			const caught = (error: OidcTokenError) =>
				Effect.fail(error).pipe(Effect.catchTag("OidcTokenError", (e) => Effect.succeed(e.reason)));
			assert.deepStrictEqual(
				[
					yield* caught(new OidcTokenError({ reason: "refused", status: 401 })),
					yield* caught(new OidcTokenError({ reason: "malformedToken" })),
				],
				["refused", "malformedToken"],
			);
		}),
	);

	it("isTransient: no answer, a 429 or a 5xx is worth another attempt, and nothing else is", () => {
		const transient = (error: OidcTokenError) => OidcTokenError.isTransient(error);
		assert.isTrue(transient(new OidcTokenError({ reason: "unreachable" })));
		for (const status of [429, 500, 502, 503, 599]) {
			assert.isTrue(transient(new OidcTokenError({ reason: "refused", status })), String(status));
		}
		for (const status of [400, 401, 403, 404, 408, 428, 430, 499]) {
			assert.isFalse(transient(new OidcTokenError({ reason: "refused", status })), String(status));
		}
		for (const reason of ["unavailable", "malformedResponse", "malformedToken", "missingClaims"] as const) {
			assert.isFalse(transient(new OidcTokenError({ reason })), reason);
		}
	});

	it("isTransientStatus: a 429 or 500 and above, which differs from core's retryTransient set", () => {
		for (const status of [429, 500, 501, 502, 503, 504, 505, 599]) {
			assert.isTrue(OidcTokenError.isTransientStatus(status), String(status));
		}
		for (const status of [200, 304, 400, 401, 403, 404, 408, 428, 430, 499]) {
			assert.isFalse(OidcTokenError.isTransientStatus(status), String(status));
		}
		// The two places core's `isTransientResponse` disagrees: it retries 408 and not 501.
		assert.isFalse(OidcTokenError.isTransientStatus(408));
		assert.isTrue(OidcTokenError.isTransientStatus(501));
	});

	it("isTransient agrees with isTransientStatus on every refused status", () => {
		for (let status = 100; status < 600; status++) {
			assert.strictEqual(
				OidcTokenError.isTransient(new OidcTokenError({ reason: "refused", status })),
				OidcTokenError.isTransientStatus(status),
				String(status),
			);
		}
	});

	it.effect("isTransient reads the live issuer's refusals: a 503 retries and a 403 stops", () =>
		Effect.gen(function* () {
			const refusal = (status: number) =>
				Effect.flip(
					Effect.flatMap(OidcTokenIssuer, (issuer) => issuer.token()).pipe(
						Effect.provide(live(async () => new Response("", { status }))),
					),
				);
			assert.isTrue(OidcTokenError.isTransient(yield* refusal(503)));
			assert.isFalse(OidcTokenError.isTransient(yield* refusal(403)));
		}),
	);

	describe("schema", () => {
		const decode = Schema.decodeUnknownEffect(OidcTokenError.schema);
		const encode = Schema.encodeEffect(OidcTokenError.schema);

		it.effect("round-trips both members through their encoded form, each back to its own class", () =>
			Effect.gen(function* () {
				const refused = new OidcTokenError({ reason: "refused", status: 503, detail: "outage" });
				const failed = new OidcTokenError({ reason: "unavailable", detail: "ACTIONS_ID_TOKEN_REQUEST_URL" });
				const refusedWire = yield* encode(refused);
				const failedWire = yield* encode(failed);
				assert.deepStrictEqual(refusedWire, {
					_tag: "OidcTokenError",
					reason: "refused",
					status: 503,
					detail: "outage",
				});
				assert.deepStrictEqual(failedWire, {
					_tag: "OidcTokenError",
					reason: "unavailable",
					detail: "ACTIONS_ID_TOKEN_REQUEST_URL",
				});
				const refusedBack = yield* decode(refusedWire);
				const failedBack = yield* decode(failedWire);
				assert.instanceOf(refusedBack, OidcTokenRefusedError);
				assert.instanceOf(failedBack, OidcTokenFailedError);
				assert.strictEqual(refusedBack.reason === "refused" ? refusedBack.status : undefined, 503);
				assert.strictEqual(failedBack.message, failed.message);
			}),
		);

		it.effect("rejects a refused with no status, and drops a status from any other reason", () =>
			Effect.gen(function* () {
				const rejected = yield* Effect.flip(decode({ _tag: "OidcTokenError", reason: "refused" }));
				assert.strictEqual(rejected._tag, "SchemaError");
				const unknownReason = yield* Effect.flip(decode({ _tag: "OidcTokenError", reason: "requestFailed" }));
				assert.strictEqual(unknownReason._tag, "SchemaError");
				const dropped = yield* decode({ _tag: "OidcTokenError", reason: "unreachable", status: 500 });
				assert.instanceOf(dropped, OidcTokenFailedError);
				assert.isUndefined(dropped.status);
			}),
		);
	});
});

describe("OidcTokenIssuer's spans", () => {
	const TOKEN = "effected.github_actions.OidcTokenIssuer.token";
	const CLAIMS_SPAN = "effected.github_actions.OidcTokenIssuer.claims";

	/** The spans of these names, every one of which must be there and ended. */
	const named = (spans: ReadonlyArray<CapturedSpan>, names: ReadonlyArray<string>): ReadonlyArray<CapturedSpan> =>
		names.map((name) => {
			const span = spans.find((candidate) => candidate.name === name);
			if (span === undefined || Option.isNone(span.exit)) return assert.fail(`${name} did not end`);
			return span;
		});

	/** Everything a tracer could render from a span: its attributes and the whole object it ended with. */
	const written = (span: CapturedSpan): string => {
		const exit = Option.getOrThrow(span.exit);
		return [
			...[true, false].map((customInspect) =>
				inspect(span, { depth: null, showHidden: true, customInspect, maxArrayLength: null, maxStringLength: null }),
			),
			JSON.stringify([[...span.attributes], exit]),
			...(Exit.isFailure(exit) ? [Cause.pretty(exit.cause)] : []),
		].join("\n");
	};

	const assertAbsent = (spans: ReadonlyArray<CapturedSpan>, jwt: string, name = ""): void => {
		for (const span of spans) {
			for (const secret of [jwt, ...jwt.split(".")]) assert.notInclude(written(span), secret, `${name} ${span.name}`);
		}
	};

	it.effect("token answers the JWT and ends its span without it", () =>
		Effect.gen(function* () {
			const jwt = jwtFor(CLAIMS, "c2lnbmF0dXJl");
			const { exit, spans } = yield* SpanCapture.run(OidcTokenIssuer.use((issuer) => issuer.token("sigstore"))).pipe(
				Effect.provide(live(answering(jwt))),
			);
			if (!Exit.isSuccess(exit)) return assert.fail("no token was issued");
			assert.strictEqual(Redacted.value(exit.value), jwt);
			const ended = named(spans, [TOKEN]);
			assert.strictEqual(ended[0]?.outcome, "success");
			assertAbsent(ended, jwt);
			// Core names its client span for the method. It would end with the response that holds the token, so the
			// request records none.
			assert.notInclude(
				spans.map((span) => span.name),
				"GET",
			);
		}),
	);

	it.effect("claims ends its span without the claims, and neither its span nor the token's holds the JWT", () =>
		Effect.gen(function* () {
			const jwt = jwtFor(CLAIMS, "c2lnbmF0dXJl");
			const { exit, spans } = yield* SpanCapture.run(OidcTokenIssuer.use((issuer) => issuer.claims())).pipe(
				Effect.provide(live(answering(jwt))),
			);
			if (!Exit.isSuccess(exit)) return assert.fail("no claims were read");
			assert.deepStrictEqual(exit.value, CLAIMS);
			const ended = named(spans, [CLAIMS_SPAN, TOKEN]);
			const claimsSpan = ended[0] ?? assert.fail("no span");
			assert.deepStrictEqual(claimsSpan.exit, Option.some(Exit.void));
			assert.notInclude(written(claimsSpan), CLAIMS.jobWorkflowRef);
			// Control: the exit is searched, so the absence above means something.
			assert.include(JSON.stringify(Exit.succeed(CLAIMS)), CLAIMS.jobWorkflowRef);
			assert.deepStrictEqual(ended[1]?.parent, Option.some(CLAIMS_SPAN));
			assertAbsent(ended, jwt);
		}),
	);

	it.effect("a failure after the token arrived ends no span with it", () =>
		Effect.gen(function* () {
			const jwt = jwtFor(CLAIMS, "c2lnbmF0dXJl");
			const text =
				(body: string): typeof globalThis.fetch =>
				async () =>
					new Response(body, { status: 200, headers: { "content-type": "application/json" } });
			// Without its signature, so the token no longer splits into three.
			const cut = `${jwt.split(".")[0]}.${jwt.split(".")[1]}`;
			// Its own signature: `jwtFor`'s default, "sig", is found in a stack trace under a directory such as "sigstore".
			const unclaimed = jwtFor({ ref: "main" }, "c2lnbmF0dXJl");
			const cases: ReadonlyArray<readonly [string, string, string, typeof globalThis.fetch]> = [
				["an envelope with a bad field", "malformedResponse", jwt, async () => json({ value: jwt, count: "one" })],
				["an envelope that is not JSON", "malformedResponse", jwt, text(jwt)],
				["a token that is not a JWT", "malformedToken", cut, answering(cut)],
				["a payload without the claims", "missingClaims", unclaimed, answering(unclaimed)],
			];
			for (const [name, reason, token, fake] of cases) {
				const { exit, spans } = yield* SpanCapture.run(OidcTokenIssuer.use((issuer) => issuer.claims())).pipe(
					Effect.provide(live(fake)),
				);
				const error = Option.getOrUndefined(Exit.findErrorOption(exit));
				assert.strictEqual(error?.reason, reason, name);
				const ended = named(spans, [CLAIMS_SPAN, TOKEN]);
				assert.strictEqual(ended[0]?.outcome, "failure", name);
				assertAbsent(ended, token, name);
			}
		}),
	);
});
