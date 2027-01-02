import { assert, describe, it } from "@effect/vitest";
import type { Layer } from "effect";
import { Cause, Effect, Exit, Redacted, Schema } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import * as Layers from "effect/Layer";
import * as GitHubClient from "../src/GitHubClient.js";
import * as GitHubError from "../src/GitHubError.js";
import * as GraphQL from "../src/GraphQL.js";
import { GitHubFixtures } from "../src/testing.js";

// A double sends nothing, so an input JSON cannot hold passes it unless it
// runs the live client's own check. Each case runs on the live client too, and
// the double must fail with the same error, reason included.

const Anything = Schema.Unknown;
const ISSUES = "POST /repos/{owner}/{repo}/issues";
const COORDS = { owner: "acme", repo: "widget" } as const;
const ByOwner = GraphQL.makeDocument({
	name: "byOwner",
	document: "query byOwner($owner: String!) { viewer { login } }",
	variables: Schema.Record(Schema.String, Schema.Unknown),
	response: Schema.Unknown,
});

interface Client {
	readonly name: string;
	readonly layer: Layer.Layer<GitHubClient.GitHubClient>;
	/** Calls that reached the handler, the fixture or the wire. */
	readonly reached: () => number;
}

const live = (): Client => {
	let reached = 0;
	const http = HttpClient.make((request) =>
		Effect.sync(() => {
			reached += 1;
			return HttpClientResponse.fromWeb(request, Response.json({ data: {} }));
		}),
	);
	return {
		name: "live",
		layer: GitHubClient.layerFromToken({ token: Redacted.make("ghp_x") }).pipe(
			Layers.provide(Layers.succeed(HttpClient.HttpClient, http)),
		),
		reached: () => reached,
	};
};

const stubbed = (): Client => {
	let reached = 0;
	const hit = () =>
		Effect.sync(() => {
			reached += 1;
			return {};
		}) as never;
	return {
		name: "makeTest",
		layer: GitHubClient.layerTest({ request: hit, requestDecoded: hit, graphql: hit }),
		reached: () => reached,
	};
};

const fixture = (): Client => {
	const requested: Array<GitHubFixtures.RecordedCall> = [];
	return {
		name: "layerFixture",
		layer: GitHubFixtures.layer({ unstubbed: "empty", graphql: { byOwner: {} }, requested }),
		reached: () => requested.length,
	};
};

const cyclic: Record<string, unknown> = {};
cyclic.self = cyclic;

const UNSERIALIZABLE: ReadonlyArray<readonly [string, unknown]> = [
	["a bigint", 10n],
	["a cycle", cyclic],
];

const run = <A, E>(client: Client, call: (github: GitHubClient.GitHubClient["Service"]) => Effect.Effect<A, E>) =>
	Effect.exit(Effect.flatMap(GitHubClient.GitHubClient, call)).pipe(Effect.provide(client.layer));

const failureOf = (exit: Exit.Exit<unknown, unknown>, label: string): unknown =>
	Exit.isFailure(exit) ? Cause.squash(exit.cause) : assert.fail(`${label}: the call succeeded`);

describe("the shipped doubles refuse what the live client cannot serialize", () => {
	it.effect("a REST body JSON cannot hold, on request and requestDecoded", () =>
		Effect.gen(function* () {
			for (const [what, value] of UNSERIALIZABLE) {
				for (const params of [
					{ ...COORDS, title: value },
					{ ...COORDS, data: { title: value } },
				]) {
					for (const member of ["request", "requestDecoded"] as const) {
						const call = (github: GitHubClient.GitHubClient["Service"]) =>
							member === "request"
								? github.request(ISSUES, params as never)
								: github.requestDecoded(ISSUES, params, Anything);
						const real = live();
						const expected = failureOf(yield* run(real, call), `live ${member} ${what}`);
						assert.instanceOf(expected, GitHubError.GitHubError);
						assert.strictEqual(real.reached(), 0);
						for (const make of [stubbed, fixture]) {
							const double = make();
							const label = `${double.name} ${member} ${what}`;
							const error = failureOf(yield* run(double, call), label);
							assert.instanceOf(error, GitHubError.GitHubError, label);
							assert.deepStrictEqual(
								[error.kind, error.operation, error.reason, error.status],
								["refused", ISSUES, expected.reason, undefined],
								label,
							);
							assert.strictEqual(double.reached(), 0, label);
						}
					}
				}
			}
		}),
	);

	it.effect("a GraphQL variable JSON cannot hold", () =>
		Effect.gen(function* () {
			for (const [what, owner] of UNSERIALIZABLE) {
				const call = (github: GitHubClient.GitHubClient["Service"]) => github.graphql(ByOwner, { owner });
				const expected = failureOf(yield* run(live(), call), `live ${what}`);
				assert.instanceOf(expected, GraphQL.GitHubGraphQLError);
				for (const make of [stubbed, fixture]) {
					const double = make();
					const label = `${double.name} graphql ${what}`;
					const error = failureOf(yield* run(double, call), label);
					assert.instanceOf(error, GraphQL.GitHubGraphQLError, label);
					assert.deepStrictEqual(
						[error.kind, error.operation, error.reason],
						["refused", "byOwner", expected.reason],
						label,
					);
					assert.strictEqual(double.reached(), 0, label);
				}
			}
		}),
	);

	it.effect("a body that is no JSON, text or bytes, and a method that is not HTTP's", () =>
		Effect.gen(function* () {
			for (const [route, params] of [
				[ISSUES, { ...COORDS, data: new Date(0) }],
				["FETCH /repos/{owner}/{repo}", COORDS],
			] as const) {
				const call = (github: GitHubClient.GitHubClient["Service"]) => github.requestDecoded(route, params, Anything);
				const expected = failureOf(yield* run(live(), call), `live ${route}`) as GitHubError.GitHubError;
				assert.strictEqual(expected.kind, "refused");
				for (const make of [stubbed, fixture]) {
					const double = make();
					const label = `${double.name} ${route}`;
					const error = failureOf(yield* run(double, call), label);
					assert.instanceOf(error, GitHubError.GitHubError, label);
					assert.deepStrictEqual([error.kind, error.reason], ["refused", expected.reason], label);
					assert.strictEqual(double.reached(), 0, label);
				}
			}
		}),
	);

	it.effect("control: what the live client sends, each double serves", () =>
		Effect.gen(function* () {
			const calls: ReadonlyArray<(github: GitHubClient.GitHubClient["Service"]) => Effect.Effect<unknown, unknown>> = [
				// A bigint in a path or a query string is text, not JSON.
				(github) => github.requestDecoded("GET /repos/{owner}/{repo}/issues", { ...COORDS, page: 10n }, Anything),
				(github) => github.requestDecoded(ISSUES, { ...COORDS, data: new Uint8Array([1]) }, Anything),
				(github) => github.requestDecoded(ISSUES, { ...COORDS, title: "t" }, Anything),
				(github) => github.graphql(ByOwner, { owner: "acme" }),
			];
			for (const call of calls) {
				for (const make of [live, stubbed, fixture]) {
					const client = make();
					assert.isTrue(Exit.isSuccess(yield* run(client, call)), client.name);
					assert.strictEqual(client.reached(), 1, client.name);
				}
			}
		}),
	);
});
