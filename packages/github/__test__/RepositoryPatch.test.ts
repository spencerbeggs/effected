import { assert, describe, it } from "@effect/vitest";
import { Effect, Result, Schema } from "effect";
import * as entry from "../src/index.js";
import * as RepositoryPatch from "../src/RepositoryPatch.js";

/** An open record with one own enumerable key, `__proto__` included. */
const open = (key: string, value: unknown): Record<string, unknown> =>
	Object.defineProperty({}, key, { value, enumerable: true, configurable: true, writable: true });

const thrownBy = (run: () => unknown): unknown => {
	try {
		run();
	} catch (error) {
		return error;
	}
	return assert.fail("nothing was thrown");
};

const OPTION = "is a request option, not a repository setting; it is never sent";
const ROUTE = "is the route's own path parameter, not a repository setting; it is never sent";
const PROTO = "would set the body's prototype instead of a field; it is never sent";
const GRAPHQL = "can only be set through GraphQL; use GitHubRepository.applySettings, not a REST patch";
const DECLARED = "is a declared repository setting; pass it in the draft, where its type is checked, not in extra";

const RESERVED = [
	["method", OPTION],
	["baseUrl", OPTION],
	["url", OPTION],
	["headers", OPTION],
	["request", OPTION],
	["mediaType", OPTION],
	["data", OPTION],
	["owner", ROUTE],
	["repo", ROUTE],
	["__proto__", PROTO],
] as const;

/** Every refusal: where the key sits, the key, the failure's kind and its reason. */
const REFUSALS: ReadonlyArray<
	readonly ["draft" | "extra", string, RepositoryPatch.RepositoryPatchError["kind"], string]
> = [
	...RESERVED.map(([key, reason]) => ["draft", key, "reserved", reason] as const),
	...RESERVED.map(([key, reason]) => ["extra", key, "reserved", reason] as const),
	["extra", "has_sponsorships", "graphqlOnly", GRAPHQL],
	["extra", "has_pull_requests", "graphqlOnly", GRAPHQL],
	["extra", "has_discussions", "graphqlOnly", GRAPHQL],
	["extra", "has_issues", "declared", DECLARED],
];

const inputOf = (where: "draft" | "extra", key: string, value: unknown) =>
	where === "draft" ? ([open(key, value)] as const) : ([{ has_wiki: true }, { extra: open(key, value) }] as const);

describe("RepositoryPatch.makeUnsafe", () => {
	it("drops explicitly-undefined fields rather than sending them", () => {
		// PATCH treats an absent field as "leave it alone"; an explicit undefined
		// is a value. Sending one would overwrite a setting the user never named.
		const patch = RepositoryPatch.makeUnsafe({ has_issues: true, has_wiki: undefined, description: "x" });
		assert.deepStrictEqual(patch, { has_issues: true, description: "x" });
		assert.isFalse("has_wiki" in patch, "an unset field must not reach the wire at all");
	});

	it("keeps a field whose value is legitimately false or empty", () => {
		// The filter is on `undefined`, NOT on falsiness: `has_issues: false` is
		// the whole point of a patch that disables a feature, and a truthiness
		// check here would silently refuse to turn anything off.
		const patch = RepositoryPatch.makeUnsafe({ has_issues: false, description: "" });
		assert.deepStrictEqual(patch, { has_issues: false, description: "" });
	});

	it("answers an empty patch when nothing was configured", () => {
		assert.deepStrictEqual(RepositoryPatch.makeUnsafe({ has_issues: undefined, has_wiki: undefined }), {});
	});

	it("accepts a draft built from a settings source, which is the shape that would not assign", () => {
		// A value typed `boolean | undefined` does not satisfy octokit's
		// `has_issues?: boolean` under exactOptionalPropertyTypes, so the draft type
		// is the thing that makes the natural call site compile without a cast.
		const configured: { has_issues?: boolean | undefined; has_projects?: boolean | undefined } = {
			has_issues: true,
		};
		const patch = RepositoryPatch.makeUnsafe({
			has_issues: configured.has_issues,
			has_projects: configured.has_projects,
		});
		assert.deepStrictEqual(patch, { has_issues: true });
	});

	it("carries a setting octokit's types do not declare, beside the checked draft", () => {
		const patch = RepositoryPatch.makeUnsafe(
			{ has_issues: true, has_wiki: undefined },
			{ extra: { has_new_feature: "on" } },
		);
		assert.deepStrictEqual<unknown>(patch, { has_issues: true, has_new_feature: "on" });
	});

	it("drops an undefined extra, as the draft does", () => {
		assert.deepStrictEqual(RepositoryPatch.makeUnsafe({}, { extra: { has_new_feature: undefined } }), {});
	});
});

describe("RepositoryPatch.makeResult", () => {
	it("answers the patch makeUnsafe answers", () => {
		const draft = { has_issues: true, has_wiki: undefined };
		const options = { extra: { has_new_feature: "on", has_other: undefined } };
		assert.deepStrictEqual(
			RepositoryPatch.makeResult(draft, options),
			Result.succeed(RepositoryPatch.makeUnsafe(draft, options)),
		);
	});

	for (const [where, key, kind, reason] of REFUSALS) {
		it(`refuses ${key} in the ${where}, and makeUnsafe throws the same failure`, () => {
			const [draft, options] = inputOf(where, key, true);
			const result = RepositoryPatch.makeResult(draft, options);
			if (Result.isSuccess(result)) return assert.fail("the key was accepted");
			assert.strictEqual(result.failure.constructor, RepositoryPatch.RepositoryPatchError);
			assert.strictEqual(result.failure._tag, "RepositoryPatchError");
			assert.deepStrictEqual(
				{ key: result.failure.key, kind: result.failure.kind, reason: result.failure.reason },
				{ key, kind, reason },
			);
			assert.strictEqual(result.failure.message, `RepositoryPatch.makeUnsafe: "${key}" ${reason}`);
			const thrown = thrownBy(() => RepositoryPatch.makeUnsafe(draft, options));
			assert.notInstanceOf(thrown, RangeError);
			assert.instanceOf(thrown, RepositoryPatch.RepositoryPatchError);
			assert.deepStrictEqual(thrown, result.failure);
			assert.strictEqual(thrown.message, result.failure.message);
		});

		it(`refuses ${key} in the ${where} even when its value is undefined`, () => {
			const [draft, options] = inputOf(where, key, undefined);
			assert.isTrue(Result.isFailure(RepositoryPatch.makeResult(draft, options)));
		});
	}

	it("takes a declared or GraphQL-only key in the draft", () => {
		const draft = { has_issues: true, has_pull_requests: false, has_discussions: true };
		assert.deepStrictEqual<unknown>(RepositoryPatch.makeResult(draft), Result.succeed(draft));
	});

	it("reports the first key it refuses, the draft's before the extra's", () => {
		const result = RepositoryPatch.makeResult(open("owner", true), { extra: open("headers", true) });
		assert.strictEqual(Result.isFailure(result) ? result.failure.key : undefined, "owner");
	});

	it.effect("the failure is caught by its tag, and survives its schema", () =>
		Effect.gen(function* () {
			const caught = yield* Effect.fromResult(RepositoryPatch.makeResult({}, { extra: open("has_issues", true) })).pipe(
				Effect.catchTag("RepositoryPatchError", (error) => Effect.succeed(error)),
			);
			if (!(caught instanceof RepositoryPatch.RepositoryPatchError)) return assert.fail("nothing was refused");
			const encoded = yield* Schema.encodeEffect(RepositoryPatch.RepositoryPatchError)(caught);
			const decoded = yield* Schema.decodeUnknownEffect(RepositoryPatch.RepositoryPatchError)(encoded);
			assert.strictEqual(decoded.message, caught.message);
		}),
	);
});

describe("RepositoryPatch", () => {
	it("is published as a namespace, with the error's identifier", () => {
		assert.strictEqual(entry.RepositoryPatch.makeUnsafe, RepositoryPatch.makeUnsafe);
		assert.strictEqual(RepositoryPatch.RepositoryPatchError.identifier, "RepositoryPatchError");
		assert.sameMembers(Object.keys(RepositoryPatch), ["RepositoryPatchError", "makeResult", "makeUnsafe"]);
	});

	it("refuses a known key in a literal extra at compile time", () => {
		// The typecheck fails when a line below stops being an error.
		const draft: RepositoryPatch.Draft = { has_issues: undefined };
		// @ts-expect-error a declared setting goes in the draft
		const declared: RepositoryPatch.Extra = { has_issues: true };
		// @ts-expect-error a reserved name is never a setting
		const reserved: RepositoryPatch.Extra = { headers: {} };
		const options: RepositoryPatch.Options = { extra: { has_new_feature: true } };
		const key: RepositoryPatch.ReservedKey = "owner";
		const patch: RepositoryPatch.RepositoryPatch = RepositoryPatch.makeUnsafe(draft, options);
		assert.deepStrictEqual<unknown>(
			[patch, declared, reserved, key],
			[{ has_new_feature: true }, { has_issues: true }, { headers: {} }, "owner"],
		);
	});
});
