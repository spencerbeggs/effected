import { GitHubClient, GraphQL } from "@effected/github";
import { Effect, Layer, Redacted, Schema } from "effect";
import { FetchHttpClient } from "effect/http";

// No return annotation: the emitted declaration has to name the types itself.
export const client = GitHubClient.layerFromToken({ token: Redacted.make("ghp_example") }).pipe(
	Layer.provide(FetchHttpClient.layer),
);

export const OwnerLogin = GraphQL.makeDocument({
	name: "ownerLogin",
	document: "query ($owner: String!) { repositoryOwner(login: $owner) { login } }",
	variables: Schema.Struct({ owner: Schema.String }),
	response: Schema.Struct({ repositoryOwner: Schema.NullOr(Schema.Struct({ login: Schema.String })) }),
});

export const login = Effect.flatMap(GitHubClient.GitHubClient, (github) =>
	github.graphql(OwnerLogin, { owner: "effect-ts" }),
);

export const defaultBranch = Effect.flatMap(GitHubClient.GitHubClient, (github) =>
	Effect.map(
		github.request("GET /repos/{owner}/{repo}", { owner: "effect-ts", repo: "effect" }),
		(repository) => repository.default_branch,
	),
);
