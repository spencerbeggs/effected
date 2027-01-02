import { assert, describe, it } from "@effect/vitest";
import * as GitHubError from "../src/GitHubError.js";
import { readRateLimitHeaders } from "../src/internal/headers.js";

/** A failed response as the live client hands it to the classifier: a status, its headers and its JSON body. */
const failed = (options: {
	status: number;
	message?: string;
	headers?: Record<string, string>;
	errors?: ReadonlyArray<unknown>;
}) => ({
	status: options.status,
	headers: options.headers ?? {},
	body: { message: options.message ?? "boom", ...(options.errors !== undefined ? { errors: options.errors } : {}) },
});

const NOW = 1_700_000_000_000;

describe("GitHubError.fromResponse classification", () => {
	it("classifies a 404 as notFound", () => {
		const error = GitHubError.fromResponse("GitBranch.sha", failed({ status: 404, message: "Not Found" }), NOW);
		assert.strictEqual(error.kind, "notFound");
		assert.strictEqual(error.status, 404);
		assert.strictEqual(error.reason, "Not Found");
		assert.isFalse(error.retryable);
	});

	it("classifies a 401 as unauthorized", () => {
		const error = GitHubError.fromResponse("x", failed({ status: 401, message: "Bad credentials" }), NOW);
		assert.strictEqual(error.kind, "unauthorized");
		assert.isFalse(error.retryable);
	});

	it("classifies a bare 403 as unauthorized, not rate limited", () => {
		// A 403 with no rate-limit evidence is a permission problem. The package
		// this replaces retried these, because its retry had no predicate.
		const error = GitHubError.fromResponse("x", failed({ status: 403, message: "Resource not accessible" }), NOW);
		assert.strictEqual(error.kind, "unauthorized");
		assert.isFalse(error.retryable);
		assert.strictEqual(error.retryAfterMillis, undefined);
	});

	it("classifies a 403 with an exhausted budget as rateLimited, with the reset as a delay", () => {
		const resetEpochSeconds = Math.floor(NOW / 1000) + 90;
		const error = GitHubError.fromResponse(
			"x",
			failed({
				status: 403,
				message: "API rate limit exceeded",
				headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(resetEpochSeconds) },
			}),
			NOW,
		);
		assert.strictEqual(error.kind, "rateLimited");
		assert.strictEqual(error.retryAfterMillis, 90_000);
		assert.isTrue(error.retryable);
	});

	it("prefers an explicit retry-after over the rate-limit reset", () => {
		const error = GitHubError.fromResponse(
			"x",
			failed({
				status: 403,
				headers: {
					"retry-after": "12",
					"x-ratelimit-remaining": "0",
					"x-ratelimit-reset": String(Math.floor(NOW / 1000) + 3600),
				},
			}),
			NOW,
		);
		assert.strictEqual(error.retryAfterMillis, 12_000);
	});

	it("ignores a reset header when the budget is NOT exhausted", () => {
		// Every successful response carries a reset header. Reading it as a delay
		// would make an unrelated failure look rate limited.
		const error = GitHubError.fromResponse(
			"x",
			failed({
				status: 403,
				headers: { "x-ratelimit-remaining": "4999", "x-ratelimit-reset": String(Math.floor(NOW / 1000) + 60) },
			}),
			NOW,
		);
		assert.strictEqual(error.retryAfterMillis, undefined);
		assert.strictEqual(error.kind, "unauthorized");
	});

	it("classifies a 429 as rateLimited even with no headers", () => {
		const error = GitHubError.fromResponse("x", failed({ status: 429 }), NOW);
		assert.strictEqual(error.kind, "rateLimited");
		assert.isTrue(error.retryable);
	});

	it("classifies 5xx as transport", () => {
		for (const status of [500, 502, 503]) {
			const error = GitHubError.fromResponse("x", failed({ status }), NOW);
			assert.strictEqual(error.kind, "transport", `status ${status}`);
			assert.isTrue(error.retryable);
		}
	});

	it("reads already-exists off the top-level message", () => {
		const error = GitHubError.fromResponse(
			"GitBranch.create",
			failed({ status: 422, message: "Reference already exists" }),
			NOW,
		);
		assert.strictEqual(error.kind, "alreadyExists");
	});

	it("reads already-exists out of the nested errors array", () => {
		// GitHub often puts the useful sentence in data.errors[].message and leaves
		// the top-level message as "Validation Failed".
		const error = GitHubError.fromResponse(
			"GitTag.create",
			failed({ status: 422, message: "Validation Failed", errors: [{ message: "Reference already exists" }] }),
			NOW,
		);
		assert.strictEqual(error.kind, "alreadyExists");
	});

	for (const status of [409, 422]) {
		it(`reads already-exists out of a ${status} whose errors are bare strings`, () => {
			// Some endpoints answer errors[] as plain strings, not entry objects.
			const error = GitHubError.fromResponse(
				"GitBranch.create",
				failed({ status, message: "Validation Failed", errors: ["Reference already exists"] }),
				NOW,
			);
			assert.strictEqual(error.kind, "alreadyExists");
			assert.deepStrictEqual(
				error.validation?.map((entry) => entry.message),
				["Reference already exists"],
			);
		});
	}

	it("reads already-exists out of a mixed array of object and string entries", () => {
		const error = GitHubError.fromResponse(
			"GitTag.create",
			failed({
				status: 422,
				message: "Validation Failed",
				errors: [{ resource: "Ref", code: "custom", field: "ref" }, "Reference already exists", 7, null],
			}),
			NOW,
		);
		assert.strictEqual(error.kind, "alreadyExists");
		assert.deepStrictEqual(
			error.validation?.map((entry) => [entry.code, entry.message]),
			[
				["custom", undefined],
				[undefined, "Reference already exists"],
			],
		);
	});

	it("classifies a 422 whose string entry says nothing about existence as rejected", () => {
		const error = GitHubError.fromResponse(
			"x",
			failed({ status: 422, message: "Validation Failed", errors: ["sha is not a valid object"] }),
			NOW,
		);
		assert.strictEqual(error.kind, "rejected");
		assert.strictEqual(error.validation?.[0]?.message, "sha is not a valid object");
	});

	it("reads already-exists off a structured already_exists code with no message", () => {
		// The exact body POST /repos/{owner}/{repo}/releases answers for a tag that
		// already has a release: no errors[].message, only the documented code.
		const error = GitHubError.fromResponse(
			"Release.create",
			failed({
				status: 422,
				message: "Validation Failed",
				errors: [{ resource: "Release", code: "already_exists", field: "tag_name" }],
			}),
			NOW,
		);
		assert.strictEqual(error.kind, "alreadyExists");
	});

	it("classifies a 422 whose structured code is something else as rejected", () => {
		const error = GitHubError.fromResponse(
			"x",
			failed({
				status: 422,
				message: "Validation Failed",
				errors: [{ resource: "Release", code: "invalid", field: "tag_name" }],
			}),
			NOW,
		);
		assert.strictEqual(error.kind, "rejected");
	});

	it("classifies a 409 saying so as alreadyExists", () => {
		const error = GitHubError.fromResponse("x", failed({ status: 409, message: "Ref already exists" }), NOW);
		assert.strictEqual(error.kind, "alreadyExists");
	});

	it("classifies a 422 that says nothing about existence as rejected", () => {
		const error = GitHubError.fromResponse(
			"x",
			failed({ status: 422, message: "Validation Failed", errors: [{ message: "body is too long" }] }),
			NOW,
		);
		assert.strictEqual(error.kind, "rejected");
		assert.isFalse(error.retryable);
	});

	it("carries each validation entry, reading a string as its message and skipping ones with nothing GitHub-shaped in them", () => {
		const error = GitHubError.fromResponse(
			"x",
			failed({
				status: 422,
				message: "Validation Failed",
				errors: [
					{ resource: "Label", code: "invalid", field: "color" },
					{ code: "custom", message: "name is reserved" },
					"a bare string",
					{},
					{ code: 7 },
					42,
				],
			}),
			NOW,
		);
		assert.deepStrictEqual(
			error.validation?.map((entry) => ({ ...entry })),
			[
				{ resource: "Label", field: "color", code: "invalid" },
				{ code: "custom", message: "name is reserved" },
				{ message: "a bare string" },
			],
		);
	});

	it("omits validation when GitHub sent no errors array", () => {
		const error = GitHubError.fromResponse("x", failed({ status: 422, message: "Update is not a fast forward" }), NOW);
		assert.isUndefined(error.validation);
	});

	it("classifies an undocumented code as rejected rather than failing to build the error", () => {
		const error = GitHubError.fromResponse(
			"x",
			failed({ status: 422, message: "Validation Failed", errors: [{ code: "too_many" }] }),
			NOW,
		);
		assert.strictEqual(error.kind, "rejected");
		assert.strictEqual(error.validation?.[0]?.code, "too_many");
	});

	it("replaces an HTML error page with a sentence", () => {
		const error = GitHubError.fromResponse(
			"x",
			failed({ status: 500, message: "<html><body>unicorn</body></html>" }),
			NOW,
		);
		assert.notInclude(error.reason, "<html>");
		assert.include(error.reason, "HTML error page");
	});

	it("truncates an absurdly long reason", () => {
		const error = GitHubError.fromResponse("x", failed({ status: 500, message: "x".repeat(5000) }), NOW);
		assert.isBelow(error.reason.length, 600);
		assert.isTrue(error.reason.endsWith("…"));
	});
});

describe("GitHubError statics", () => {
	it("notFound builds a 404-shaped error from a subject", () => {
		const error = GitHubError.notFound("GitHubRelease.getByTag", "v1.2.3");
		assert.strictEqual(error.kind, "notFound");
		assert.strictEqual(error.status, 404);
		assert.include(error.message, "GitHubRelease.getByTag");
		assert.include(error.message, "v1.2.3");
	});

	it("alreadyExists is reachable without a live failure", () => {
		const error = GitHubError.alreadyExists("GitTag.create", "refs/tags/v1");
		assert.strictEqual(error.kind, "alreadyExists");
		assert.include(error.reason, "already exists");
	});

	it("rejected carries the status a caller branches on", () => {
		const error = GitHubError.rejected("Repository.updateSettings", 422, "rejected by org policy");
		assert.strictEqual(error.status, 422);
		assert.strictEqual(error.kind, "rejected");
	});

	it("decode records the underlying schema failure", () => {
		const cause = new Error("expected string");
		const error = GitHubError.decodeFailed("Attestation.listForSubject", "bad payload", cause);
		assert.strictEqual(error.kind, "decode");
		assert.strictEqual(error.cause, cause);
		assert.strictEqual(error.status, undefined);
	});

	it("message omits the status when there is none", () => {
		const error = GitHubError.decodeFailed("x", "nope");
		assert.strictEqual(error.message, "x failed: nope");
	});

	it("hasKind matches any of the listed kinds and nothing else", () => {
		const predicate = GitHubError.hasKind("notFound", "alreadyExists");
		assert.isTrue(predicate(GitHubError.notFound("x", "y")));
		assert.isTrue(predicate(GitHubError.alreadyExists("x", "y")));
		assert.isFalse(predicate(GitHubError.rejected("x", 422, "no")));
	});

	it("hasValidationCode matches any listed code and is false without validation", () => {
		const error = GitHubError.fromResponse(
			"x",
			failed({ status: 422, message: "Validation Failed", errors: [{ code: "missing_field", field: "tag_name" }] }),
			NOW,
		);
		assert.isTrue(GitHubError.hasValidationCode("invalid", "missing_field")(error));
		assert.isFalse(GitHubError.hasValidationCode("missing")(error));
		assert.isFalse(GitHubError.hasValidationCode("missing_field")(GitHubError.rejected("x", 422, "no")));
	});

	it("is a tagged error whose tag is stable", () => {
		assert.strictEqual(GitHubError.notFound("x", "y")._tag, "GitHubError");
	});
});

describe("readRateLimitHeaders", () => {
	it("reads a complete header triple", () => {
		const snapshot = readRateLimitHeaders({
			"x-ratelimit-remaining": "4321",
			"x-ratelimit-limit": "5000",
			"x-ratelimit-reset": "1700000090",
		});
		assert.deepStrictEqual(snapshot, { remaining: 4321, limit: 5000, resetEpochSeconds: 1_700_000_090 });
	});

	it("accepts numeric header values", () => {
		const snapshot = readRateLimitHeaders({
			"x-ratelimit-remaining": 1,
			"x-ratelimit-limit": 60,
			"x-ratelimit-reset": 100,
		});
		assert.deepStrictEqual(snapshot, { remaining: 1, limit: 60, resetEpochSeconds: 100 });
	});

	it("returns undefined when any of the three is missing", () => {
		assert.strictEqual(readRateLimitHeaders({ "x-ratelimit-remaining": "1" }), undefined);
		assert.strictEqual(readRateLimitHeaders(undefined), undefined);
	});

	it("returns undefined when a header is not a number", () => {
		assert.strictEqual(
			readRateLimitHeaders({
				"x-ratelimit-remaining": "many",
				"x-ratelimit-limit": "5000",
				"x-ratelimit-reset": "1",
			}),
			undefined,
		);
	});
});

describe("GitHubError.fromResponse", () => {
	/** The #823 body: a duplicate release, which carries the code and no prose. */
	const DUPLICATE_RELEASE = {
		message: "Validation Failed",
		errors: [{ resource: "Release", code: "already_exists", field: "tag_name" }],
	};

	it("classifies raw responses through the shared table", () => {
		const cases: ReadonlyArray<{
			status: number;
			headers?: Record<string, string>;
			body?: unknown;
			kind: string;
			retryAfterMillis?: number;
		}> = [
			{ status: 503, kind: "transport" },
			{ status: 429, kind: "rateLimited" },
			{ status: 403, headers: { "retry-after": "30" }, kind: "rateLimited", retryAfterMillis: 30_000 },
			{ status: 403, kind: "unauthorized" },
			{ status: 404, kind: "notFound" },
			{ status: 422, body: DUPLICATE_RELEASE, kind: "alreadyExists" },
			{ status: 422, body: { message: "Validation Failed", errors: [{ code: "invalid" }] }, kind: "rejected" },
			// Prose only: /git/refs says so in words, with no structured code.
			{ status: 422, body: { message: "Reference already exists" }, kind: "alreadyExists" },
		];
		for (const entry of cases) {
			const error = GitHubError.fromResponse("op", entry, NOW);
			const label = `${entry.status} ${JSON.stringify(entry.headers ?? {})}`;
			assert.strictEqual(error.kind, entry.kind, label);
			assert.strictEqual(error.status, entry.status, label);
			assert.strictEqual(error.operation, "op", label);
			assert.strictEqual(error.retryAfterMillis, entry.retryAfterMillis, label);
		}
	});

	it("reads the reason from body.message, else the status, and keeps the validation entries", () => {
		const duplicate = GitHubError.fromResponse("op", { status: 422, body: DUPLICATE_RELEASE }, NOW);
		assert.strictEqual(duplicate.reason, "Validation Failed");
		assert.deepStrictEqual(
			duplicate.validation?.map((entry) => ({ ...entry })),
			[{ resource: "Release", code: "already_exists", field: "tag_name" }],
		);
		assert.strictEqual(GitHubError.fromResponse("op", { status: 502 }, NOW).reason, "HTTP 502");
		assert.strictEqual(
			GitHubError.fromResponse("op", { status: 502, body: "<html>oops</html>" }, NOW).reason,
			"HTTP 502",
		);
	});

	it("sanitizes an HTML or overlong body message", () => {
		const html = GitHubError.fromResponse("op", { status: 500, body: { message: "<!DOCTYPE html><p>down</p>" } }, NOW);
		assert.strictEqual(html.reason, "GitHub returned an HTML error page instead of a JSON response");
		const long = GitHubError.fromResponse("op", { status: 500, body: { message: "x".repeat(2000) } }, NOW);
		assert.isBelow(long.reason.length, 600);
	});

	it("reads headers in any case", () => {
		const titled = GitHubError.fromResponse("op", { status: 403, headers: { "Retry-After": "5" } }, NOW);
		assert.strictEqual(titled.kind, "rateLimited");
		assert.strictEqual(titled.retryAfterMillis, 5_000);
		const reset = GitHubError.fromResponse(
			"op",
			{ status: 403, headers: { "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": String(NOW / 1000 + 60) } },
			NOW,
		);
		assert.strictEqual(reset.kind, "rateLimited");
		assert.strictEqual(reset.retryAfterMillis, 60_000);
	});

	it("turns a rate-limit reset into a delay relative to the now it is given", () => {
		// An absolute epoch-second reset, 90 s after NOW. Measured from the epoch
		// instead, it would be a delay of decades.
		const error = GitHubError.fromResponse(
			"op",
			{ status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(NOW / 1000 + 90) } },
			NOW,
		);
		assert.strictEqual(error.kind, "rateLimited");
		assert.strictEqual(error.retryAfterMillis, 90_000);
		const later = GitHubError.fromResponse(
			"op",
			{ status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(NOW / 1000 + 90) } },
			NOW + 30_000,
		);
		assert.strictEqual(later.retryAfterMillis, 60_000);
		// `now` is required, so a call that forgets it does not type-check.
		// @ts-expect-error -- nowMillis is required
		assert.strictEqual(GitHubError.fromResponse("op", { status: 404 }).kind, "notFound");
	});
});

describe("GitHubError.isBadCredentials", () => {
	const now = 1_700_000_000_000;

	it("answers true for a 401, the missing or invalid token", () => {
		const error = GitHubError.fromResponse("read", { status: 401, body: { message: "Bad credentials" } }, now);
		assert.strictEqual(error.kind, "unauthorized");
		assert.isTrue(GitHubError.isBadCredentials(error));
	});

	it("answers false for a 403 without permission, which shares the kind", () => {
		const error = GitHubError.fromResponse(
			"read",
			{ status: 403, body: { message: "Resource not accessible by integration" } },
			now,
		);
		assert.strictEqual(error.kind, "unauthorized");
		assert.isFalse(GitHubError.isBadCredentials(error));
	});

	it("answers false for a rate-limited 403, a 404 and an error with no status", () => {
		const limited = GitHubError.fromResponse(
			"read",
			{ status: 403, headers: { "retry-after": "30" }, body: { message: "secondary rate limit" } },
			now,
		);
		assert.strictEqual(limited.kind, "rateLimited");
		assert.isFalse(GitHubError.isBadCredentials(limited));
		assert.isFalse(GitHubError.isBadCredentials(GitHubError.notFound("read", "repo")));
		assert.isFalse(GitHubError.isBadCredentials(GitHubError.decodeFailed("read", "bad")));
	});
});
