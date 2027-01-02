import { assert, describe, it } from "@effect/vitest";
import { Effect, Option } from "effect";
import type * as GitHubClient from "../src/GitHubClient.js";
import * as Repo from "../src/Repo.js";
import * as Ruleset from "../src/Ruleset.js";
import { GitHubFixtures } from "../src/testing.js";
import { harness } from "./harness.js";

const run = <A, E>(
	effect: Effect.Effect<A, E, Ruleset.Ruleset | GitHubClient.GitHubClient | Repo.Repo>,
	fixtures: Record<string, unknown>,
	paginate: Record<string, ReadonlyArray<unknown>> = {},
) =>
	Effect.gen(function* () {
		const requested: GitHubFixtures.RecordedCall[] = [];
		const value = yield* effect.pipe(
			Effect.provide(Ruleset.layer),
			Effect.provide(GitHubFixtures.layer({ request: fixtures, paginate, requested })),
			Effect.provide(Repo.layer(Repo.RepoRef.make({ owner: "acme", repo: "widget" }))),
		);
		return { value, requested };
	});

const PAYLOAD = { name: "main", target: "branch", enforcement: "active" };

describe("Ruleset.upsert", () => {
	it.effect("PUTs against a ruleset the repository owns", () =>
		Effect.gen(function* () {
			const { requested } = yield* run(
				Effect.flatMap(Ruleset.Ruleset, (r) => r.upsert(PAYLOAD)),
				{
					"PUT /repos/{owner}/{repo}/rulesets/{ruleset_id}": {},
				},
				{ "GET /repos/{owner}/{repo}/rulesets": [{ id: 99, name: "main", source_type: "Repository" }] },
			);

			assert.deepStrictEqual(
				requested.map((call) => call.route),
				["GET /repos/{owner}/{repo}/rulesets", "PUT /repos/{owner}/{repo}/rulesets/{ruleset_id}"],
			);
			assert.strictEqual(requested[1]?.params.ruleset_id, 99);
		}),
	);

	it.effect("POSTs a new ruleset rather than writing to the ORGANIZATION'S ruleset of the same name", () =>
		Effect.gen(function* () {
			const { requested } = yield* run(
				Effect.flatMap(Ruleset.Ruleset, (r) => r.upsert(PAYLOAD)),
				{
					// The repository's listing includes the org's. Matching on name
					// alone would PUT at id 7 and rewrite policy for every repository
					// the organization owns.
					"POST /repos/{owner}/{repo}/rulesets": {},
				},
				{ "GET /repos/{owner}/{repo}/rulesets": [{ id: 7, name: "main", source_type: "Organization" }] },
			);

			assert.deepStrictEqual(
				requested.map((call) => call.route),
				["GET /repos/{owner}/{repo}/rulesets", "POST /repos/{owner}/{repo}/rulesets"],
			);
			// Nothing was written to the organization's ruleset.
			assert.strictEqual(
				requested.some((call) => call.route.includes("{ruleset_id}")),
				false,
			);
			assert.notInclude(JSON.stringify(requested), '"ruleset_id":7');
		}),
	);

	it.effect("prefers the repository's own ruleset when both exist under one name", () =>
		Effect.gen(function* () {
			const { requested } = yield* run(
				Effect.flatMap(Ruleset.Ruleset, (r) => r.upsert(PAYLOAD)),
				{
					"PUT /repos/{owner}/{repo}/rulesets/{ruleset_id}": {},
				},
				{
					"GET /repos/{owner}/{repo}/rulesets": [
						{ id: 7, name: "main", source_type: "Organization" },
						{ id: 99, name: "main", source_type: "Repository" },
					],
				},
			);

			// The org's comes FIRST in the listing, so a `find` without the filter
			// would take it.
			assert.strictEqual(requested[1]?.params.ruleset_id, 99);
		}),
	);

	it.effect("omits conditions, rules and bypass_actors when the payload has none", () =>
		Effect.gen(function* () {
			const { requested } = yield* run(
				Effect.flatMap(Ruleset.Ruleset, (r) => r.upsert(PAYLOAD)),
				{ "POST /repos/{owner}/{repo}/rulesets": {} },
				{ "GET /repos/{owner}/{repo}/rulesets": [] },
			);

			assert.deepStrictEqual(requested[1]?.params, {
				owner: "acme",
				repo: "widget",
				name: "main",
				target: "branch",
				enforcement: "active",
			});
		}),
	);

	it.effect("sends the bypass actors as given", () =>
		Effect.gen(function* () {
			const bypass_actors: ReadonlyArray<Ruleset.BypassActor> = [
				{ actor_id: 5, actor_type: "RepositoryRole", bypass_mode: "pull_request" },
				{ actor_id: null, actor_type: "DeployKey" },
			];
			const { requested } = yield* run(
				Effect.flatMap(Ruleset.Ruleset, (r) => r.upsert({ ...PAYLOAD, bypass_actors })),
				{ "POST /repos/{owner}/{repo}/rulesets": {} },
				{ "GET /repos/{owner}/{repo}/rulesets": [] },
			);

			assert.deepStrictEqual(requested[1]?.params.bypass_actors, bypass_actors);
		}),
	);
});

describe("Ruleset.list and delete", () => {
	it.effect("list carries source_type, so a caller can tell inherited from own", () =>
		Effect.gen(function* () {
			const { value } = yield* run(
				Effect.flatMap(Ruleset.Ruleset, (r) => r.list),
				{},
				{
					"GET /repos/{owner}/{repo}/rulesets": [
						{ id: 1, name: "own", source_type: "Repository" },
						{ id: 2, name: "inherited", source_type: "Organization" },
					],
				},
			);

			assert.deepStrictEqual(value, [
				{ id: 1, name: "own", source_type: "Repository" },
				{ id: 2, name: "inherited", source_type: "Organization" },
			]);
		}),
	);

	it.effect("delete removes by id", () =>
		Effect.gen(function* () {
			const { requested } = yield* run(
				Effect.flatMap(Ruleset.Ruleset, (r) => r.delete(99)),
				{ "DELETE /repos/{owner}/{repo}/rulesets/{ruleset_id}": {} },
			);

			assert.deepStrictEqual(requested[0]?.params, { owner: "acme", repo: "widget", ruleset_id: 99 });
		}),
	);
});

describe("Ruleset bypass-actor lookups", () => {
	it.effect("teamId sources the org from Repo.owner", () =>
		Effect.gen(function* () {
			const { value, requested } = yield* run(
				Effect.flatMap(Ruleset.Ruleset, (r) => r.teamId("platform")),
				{ "GET /orgs/{org}/teams/{team_slug}": { id: 4242 } },
			);

			assert.strictEqual(value, 4242);
			assert.deepStrictEqual(requested[0]?.params, { org: "acme", team_slug: "platform" });
		}),
	);

	it.effect("roleId finds a role by name", () =>
		Effect.gen(function* () {
			const { value, requested } = yield* run(
				Effect.flatMap(Ruleset.Ruleset, (r) => r.roleId("security_manager")),
				{ "GET /orgs/{org}/organization-roles": { roles: [{ id: 5, name: "security_manager" }] } },
			);

			assert.deepStrictEqual(value, Option.some(5));
			assert.deepStrictEqual(requested[0]?.params, { org: "acme" });
		}),
	);

	it.effect.each([
		["whose organization has other roles", { total_count: 1, roles: [{ id: 5, name: "other" }] }],
		["that differs in case", { total_count: 1, roles: [{ id: 5, name: "Missing" }] }],
		["whose organization has no roles", { total_count: 0, roles: [] }],
		["when the answer names no roles at all", {}],
	] as const)("roleId is none for a name %s", ([, body]) =>
		Effect.gen(function* () {
			const { value, requested } = yield* run(
				Effect.flatMap(Ruleset.Ruleset, (r) => r.roleId("missing")),
				{ "GET /orgs/{org}/organization-roles": body },
			);

			assert.deepStrictEqual(value, Option.none());
			assert.lengthOf(requested, 1);
		}),
	);

	it.effect.each([
		[404, "notFound"],
		[403, "unauthorized"],
	] as const)("roleId fails when GitHub answers the role list with %i", ([status, kind]) =>
		Effect.gen(function* () {
			const { script, base } = harness([{ status, body: { message: "no" } }]);
			const error = yield* Effect.flatMap(Ruleset.Ruleset, (r) => r.roleId("security_manager")).pipe(
				Effect.provide(Ruleset.layer),
				Effect.provide(base),
				Effect.flip,
			);

			assert.deepStrictEqual([error.kind, error.status], [kind, status]);
			assert.strictEqual(script.calls[0]?.path, "/orgs/acme/organization-roles");
		}),
	);
});
