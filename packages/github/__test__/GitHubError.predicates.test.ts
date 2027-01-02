import { assert, describe, it } from "@effect/vitest";
import { assertSame } from "@effected/testing";
import { Effect } from "effect";
import * as GitHubError from "../src/GitHubError.js";
import * as GraphQL from "../src/GraphQL.js";

/** The error channel of an effect. */
type ErrorOf<T> = T extends Effect.Effect<infer _A, infer E, infer _R> ? E : never;

type Mixed = GitHubError.GitHubError | GraphQL.GitHubGraphQLError;

const failing = (error: Mixed): Effect.Effect<string, Mixed> => Effect.fail(error);

const graphql = (kind: "notFound" | "unauthorized") =>
	new GraphQL.GitHubGraphQLError({ kind, operation: "viewer", reason: "no", errors: [] });

const invalid = new GitHubError.GitHubError({
	kind: "rejected",
	operation: "create",
	reason: "Validation Failed",
	status: 422,
	validation: [GitHubError.ValidationEntry.make({ code: "invalid", field: "name" })],
});

const badCredentials = GitHubError.fromResponse("read", { status: 401 }, 0);

describe("the predicates of GitHubError on a mixed error channel", () => {
	it.effect("hasKind recovers the REST error and leaves the GraphQL error of the same kind", () =>
		Effect.gen(function* () {
			const recover = (error: Mixed) =>
				failing(error).pipe(
					Effect.catchIf(GitHubError.hasKind("notFound"), (caught) => {
						assertSame<(typeof caught)["kind"], "notFound">();
						const rest: GitHubError.GitHubError = caught;
						return Effect.succeed(rest.operation);
					}),
				);
			assert.strictEqual(yield* recover(GitHubError.notFound("read", "repo")), "read");
			const left = graphql("notFound");
			assert.strictEqual(yield* Effect.flip(recover(left)), left);
		}),
	);

	it.effect("hasValidationCode and isBadCredentials do the same", () =>
		Effect.gen(function* () {
			const recover = (error: Mixed) =>
				failing(error).pipe(
					Effect.catchIf(GitHubError.hasValidationCode("invalid"), (caught) =>
						Effect.succeed(caught.validation.map((entry) => entry.field).join()),
					),
					Effect.catchIf(GitHubError.isBadCredentials, (caught) => Effect.succeed(`${caught.kind} ${caught.status}`)),
				);
			assert.strictEqual(yield* recover(invalid), "name");
			assert.strictEqual(yield* recover(badCredentials), "unauthorized 401");
			const left = graphql("unauthorized");
			assert.strictEqual(yield* Effect.flip(recover(left)), left);
		}),
	);

	it.effect("a REST error the predicate does not match stays in the channel, as a value and as a type", () =>
		Effect.gen(function* () {
			const rest: Effect.Effect<string, GitHubError.GitHubError> = Effect.fail(GitHubError.rejected("read", 409, "no"));
			const any: (typeof GitHubError.Kind.literals)[number] = "notFound";
			const effects = {
				kind: Effect.catchIf(rest, GitHubError.hasKind("notFound", "unauthorized"), () => Effect.succeed("")),
				// A kind known only when it runs could be any, so nothing leaves the channel.
				anyKind: rest.pipe(
					Effect.catchIf(GitHubError.hasKind(any as (typeof GitHubError.Kind.literals)[number]), () =>
						Effect.succeed(""),
					),
				),
				someKind: rest.pipe(
					Effect.catchIf(GitHubError.hasKind(any as "notFound" | "unauthorized"), (caught) => {
						assertSame<(typeof caught)["kind"], "notFound" | "unauthorized">();
						return Effect.succeed("");
					}),
				),
				code: rest.pipe(Effect.catchIf(GitHubError.hasValidationCode("missing"), () => Effect.succeed(""))),
				status: rest.pipe(Effect.catchIf(GitHubError.isBadCredentials, () => Effect.succeed(""))),
			};
			assertSame<ErrorOf<typeof effects.kind>, GitHubError.GitHubError>();
			assertSame<ErrorOf<typeof effects.anyKind>, GitHubError.GitHubError>();
			assertSame<ErrorOf<typeof effects.code>, GitHubError.GitHubError>();
			assertSame<ErrorOf<typeof effects.status>, GitHubError.GitHubError>();
			for (const [name, effect] of Object.entries(effects)) {
				assert.strictEqual((yield* Effect.flip(effect)).kind, "rejected", name);
			}
		}),
	);

	it("know the error of another resolved copy of the package by its tag", () => {
		const foreign: unknown = {
			_tag: "GitHubError",
			kind: "unauthorized",
			status: 401,
			validation: [{ code: "invalid" }],
		};
		assert.isTrue(GitHubError.hasKind("unauthorized")(foreign));
		assert.isTrue(GitHubError.hasValidationCode("invalid")(foreign));
		assert.isTrue(GitHubError.isBadCredentials(foreign));
	});

	it("answer false for anything else, a value that only carries the tag included", () => {
		const predicates = [
			GitHubError.hasKind("notFound", "unauthorized"),
			GitHubError.hasValidationCode("invalid"),
			GitHubError.isBadCredentials,
		];
		const values: ReadonlyArray<unknown> = [
			undefined,
			null,
			"notFound",
			new Error("notFound"),
			{ kind: "notFound", status: 401, validation: [{ code: "invalid" }] },
			graphql("notFound"),
			graphql("unauthorized"),
			{ _tag: "GitHubError", validation: "invalid" },
			{ _tag: "GitHubError", validation: [null, "invalid", {}] },
		];
		for (const [index, predicate] of predicates.entries()) {
			for (const value of values) assert.isFalse(predicate(value), `${index}: ${String(value)}`);
		}
	});
});
