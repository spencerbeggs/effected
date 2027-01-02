import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import * as DeploymentEnvironment from "../src/DeploymentEnvironment.js";
import * as GitHubClient from "../src/GitHubClient.js";
import * as RepositoryPatch from "../src/RepositoryPatch.js";
import { defectMessage, harness } from "./harness.js";

/** The text of each refusal of a request option, as a consumer reads it. */
describe("the refusal of a request option", () => {
	const raw = (params: Record<string, unknown>) =>
		Effect.gen(function* () {
			const { script, base } = harness([{ status: 200, body: {} }]);
			const error = yield* Effect.flatMap(GitHubClient.GitHubClient, (client) =>
				Effect.flip(client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r", ...params } as never)),
			).pipe(Effect.provide(base));
			assert.strictEqual(script.count(), 0);
			return error.reason;
		});

	it.effect("names the option on a raw call", () =>
		Effect.gen(function* () {
			assert.strictEqual(
				yield* raw({ baseUrl: "https://x.example" }),
				'the parameter "baseUrl" is a request option the raw surface does not accept',
			);
		}),
	);

	it.effect("says where a body field called url goes", () =>
		Effect.gen(function* () {
			assert.strictEqual(
				yield* raw({ url: "https://x.example" }),
				'the parameter "url" is read as the request URL; send a body field called url inside data',
			);
		}),
	);

	it("names the option in a repository patch", () => {
		assert.throws(
			() => RepositoryPatch.makeUnsafe({}, { extra: { headers: {} } as never }),
			RepositoryPatch.RepositoryPatchError,
			'RepositoryPatch: "headers" is a request option, not a repository setting; it is never sent',
		);
	});

	it.effect("names the option in an environment's configuration", () =>
		Effect.gen(function* () {
			const { base } = harness([{ status: 200, body: {} }]);
			const exit = yield* Effect.flatMap(DeploymentEnvironment.DeploymentEnvironment, (environments) =>
				Effect.exit(environments.upsert("production", { headers: {} })),
			).pipe(Effect.provide(DeploymentEnvironment.layer.pipe(Layer.provideMerge(base))));
			assert.strictEqual(
				defectMessage(exit),
				'DeploymentEnvironment.upsert: "headers" is a request option, not an environment setting',
			);
		}),
	);
});
