import * as GitHubClient from "@effected/github/GitHubClient";
import { makeDocument } from "@effected/github/GraphQL";
import * as RetryPolicy from "@effected/github/RetryPolicy";
import { Redacted, Schema } from "effect";

// No namespace of the root is in scope here, so the emitted declaration has to reach the types by the subpaths.
export const client = GitHubClient.layerFromToken({ token: Redacted.make("ghp_example"), retry: RetryPolicy.none });
export const viewer = makeDocument({
	name: "viewer",
	document: "query { viewer { login } }",
	response: Schema.Struct({ viewer: Schema.Struct({ login: Schema.String }) }),
});
export const policy = RetryPolicy.standard;
