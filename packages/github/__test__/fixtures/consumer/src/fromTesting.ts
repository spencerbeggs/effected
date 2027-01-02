import { GitHubFixtures } from "@effected/github/testing";

export const fixtures = GitHubFixtures.layer({
	request: {
		"GET /repos/{owner}/{repo}": { default_branch: "main" },
		"POST /repos/{owner}/{repo}/releases": GitHubFixtures.makeRawFailure({ status: 422 }),
	},
});
