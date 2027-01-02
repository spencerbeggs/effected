import { assert, describe, it } from "@effect/vitest";
import { SpanCapture } from "@effected/testing";
import { Effect, Exit } from "effect";
import * as AuthenticatedApp from "../src/AuthenticatedApp.js";
import * as CodeScanning from "../src/CodeScanning.js";
import * as DeploymentEnvironment from "../src/DeploymentEnvironment.js";
import type * as GitHubClient from "../src/GitHubClient.js";
import type * as GitHubError from "../src/GitHubError.js";
import * as Repo from "../src/Repo.js";
import * as RepositorySecurity from "../src/RepositorySecurity.js";
import * as RepositoryVariable from "../src/RepositoryVariable.js";
import * as Ruleset from "../src/Ruleset.js";
import { REPO, defectMessage, harness } from "./harness.js";

/*
 * A read that takes no argument is an effect the service holds, not a function that answers one. Holding it sends
 * nothing and opens no span; each run sends its own request in its own span.
 */

interface ReadCase {
	/** `<Service>.<member>`, which is also the end of the span's name. */
	readonly name: string;
	/** The member, taken off the live service and not run. */
	readonly held: Effect.Effect<
		Effect.Effect<unknown, GitHubError.GitHubError, Repo.Repo>,
		never,
		GitHubClient.GitHubClient
	>;
	/** The same member of a double with no overrides. */
	readonly unstubbed: () => Effect.Effect<unknown, GitHubError.GitHubError, Repo.Repo>;
	readonly path: string;
	/** Whether the member reads its repository from `Repo`. */
	readonly perRepo: boolean;
	readonly body: unknown;
	readonly answer: unknown;
}

const app = { id: 1, slug: "octoapp", name: "Octo", node_id: "N", html_url: "https://github.com/apps/octoapp" };

const cases: ReadonlyArray<ReadCase> = [
	{
		name: "AuthenticatedApp.get",
		held: Effect.map(AuthenticatedApp.AuthenticatedApp, (service) => service.get).pipe(
			Effect.provide(AuthenticatedApp.layer),
		),
		unstubbed: () => AuthenticatedApp.makeTest().get,
		path: "/app",
		perRepo: false,
		body: app,
		answer: AuthenticatedApp.AppInfo.make({ id: 1, slug: "octoapp", name: "Octo", nodeId: "N", htmlUrl: app.html_url }),
	},
	{
		name: "CodeScanning.languages",
		held: Effect.map(CodeScanning.CodeScanning, (service) => service.languages).pipe(
			Effect.provide(CodeScanning.layer),
		),
		unstubbed: () => CodeScanning.makeTest().languages,
		path: "/repos/acme/widget/languages",
		perRepo: true,
		body: { TypeScript: 12, Go: 3 },
		answer: ["TypeScript", "Go"],
	},
	{
		name: "DeploymentEnvironment.list",
		held: Effect.map(DeploymentEnvironment.DeploymentEnvironment, (service) => service.list).pipe(
			Effect.provide(DeploymentEnvironment.layer),
		),
		unstubbed: () => DeploymentEnvironment.makeTest().list,
		path: "/repos/acme/widget/environments",
		perRepo: true,
		body: { total_count: 1, environments: [{ name: "production" }] },
		answer: [{ name: "production" }],
	},
	{
		name: "RepositorySecurity.vulnerabilityAlerts",
		held: Effect.map(RepositorySecurity.RepositorySecurity, (service) => service.vulnerabilityAlerts).pipe(
			Effect.provide(RepositorySecurity.layer),
		),
		unstubbed: () => RepositorySecurity.makeTest().vulnerabilityAlerts,
		path: "/repos/acme/widget/vulnerability-alerts",
		perRepo: true,
		body: {},
		answer: true,
	},
	{
		name: "RepositorySecurity.automatedSecurityFixes",
		held: Effect.map(RepositorySecurity.RepositorySecurity, (service) => service.automatedSecurityFixes).pipe(
			Effect.provide(RepositorySecurity.layer),
		),
		unstubbed: () => RepositorySecurity.makeTest().automatedSecurityFixes,
		path: "/repos/acme/widget/automated-security-fixes",
		perRepo: true,
		body: { enabled: true },
		answer: true,
	},
	{
		name: "RepositorySecurity.privateVulnerabilityReporting",
		held: Effect.map(RepositorySecurity.RepositorySecurity, (service) => service.privateVulnerabilityReporting).pipe(
			Effect.provide(RepositorySecurity.layer),
		),
		unstubbed: () => RepositorySecurity.makeTest().privateVulnerabilityReporting,
		path: "/repos/acme/widget/private-vulnerability-reporting",
		perRepo: true,
		body: { enabled: true },
		answer: true,
	},
	{
		name: "RepositoryVariable.list",
		held: Effect.map(RepositoryVariable.RepositoryVariable, (service) => service.list).pipe(
			Effect.provide(RepositoryVariable.layer),
		),
		unstubbed: () => RepositoryVariable.makeTest().list,
		path: "/repos/acme/widget/actions/variables",
		perRepo: true,
		body: { total_count: 1, variables: [{ name: "REGION", value: "eu" }] },
		answer: [{ name: "REGION", value: "eu" }],
	},
	{
		name: "Ruleset.list",
		held: Effect.map(Ruleset.Ruleset, (service) => service.list).pipe(Effect.provide(Ruleset.layer)),
		unstubbed: () => Ruleset.makeTest().list,
		path: "/repos/acme/widget/rulesets",
		perRepo: true,
		body: [{ id: 1, name: "main", source_type: "Repository" }],
		answer: [{ id: 1, name: "main", source_type: "Repository" }],
	},
];

describe("a read that takes no argument", () => {
	it.effect.each(cases)("$name sends one request in one span each time it runs", ({ name, held, path, body, answer }) =>
		Effect.gen(function* () {
			const { script, base } = harness([{ status: 200, body }]);
			const { exit, spans } = yield* Effect.gen(function* () {
				const read = yield* SpanCapture.run(held);
				assert.strictEqual(script.count(), 0, "holding the member sends nothing");
				assert.deepStrictEqual(read.spans, [], "holding the member opens no span");
				return yield* SpanCapture.run(
					Effect.gen(function* () {
						const member = yield* read.exit;
						const first = yield* member;
						const sentByOne = script.count();
						return { first, sentByOne, second: yield* member };
					}),
				);
			}).pipe(Effect.provide(base));

			assert.deepStrictEqual(exit, Exit.succeed({ first: answer, sentByOne: 1, second: answer }));
			assert.deepStrictEqual(
				script.calls.map((call) => [call.method, new URL(call.url).pathname]),
				[
					["GET", path],
					["GET", path],
				],
			);
			const own = spans.filter((span) => span.name === `effected.github.${name}`);
			assert.deepStrictEqual(
				own.map((span) => [span.outcome, span.timesEnded]),
				[
					["success", 1],
					["success", 1],
				],
			);
			assert.strictEqual(new Set(own.map((span) => span.spanId)).size, 2);
		}),
	);

	it.effect.each(cases.filter((read) => read.perRepo))("$name reads its repository on each run", ({ held, body }) =>
		Effect.gen(function* () {
			const { script, base } = harness([{ status: 200, body }]);
			yield* Effect.gen(function* () {
				const read = yield* held;
				yield* read;
				yield* read.pipe(Repo.provide(Repo.RepoRef.make({ owner: "other", repo: "thing" })));
			}).pipe(Effect.provide(base));
			assert.deepStrictEqual(
				script.calls.map((call) => new URL(call.url).pathname.split("/").slice(2, 4)),
				[
					["acme", "widget"],
					["other", "thing"],
				],
			);
		}),
	);

	it.effect.each(cases)("$name of a double with no override dies when it runs, not when it is read", (read) =>
		Effect.gen(function* () {
			const member = read.unstubbed();
			const exit = yield* Effect.exit(Effect.provide(member, Repo.layer(REPO)));
			const [service, key] = read.name.split(".");
			assert.strictEqual(
				defectMessage(exit),
				`${service}.makeTest: ${key} was read but not stubbed — pass a \`${key}\` override.`,
			);
		}),
	);
});
