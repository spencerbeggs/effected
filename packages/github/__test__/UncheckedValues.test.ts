import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { GitHubClient } from "../src/GitHubClient.js";
import * as GitHubCommit from "../src/GitHubCommit.js";
import type * as GitHubError from "../src/GitHubError.js";
import * as GitHubRelease from "../src/GitHubRelease.js";
import * as PullRequest from "../src/PullRequest.js";
import * as Repo from "../src/Repo.js";
import { REPO, harness } from "./harness.js";

describe("release and asset ids", () => {
	const release = {
		id: 5n,
		tag_name: "v1",
		name: null,
		body: null,
		draft: false,
		prerelease: false,
		html_url: "u",
		upload_url: "https://uploads.github.com/x{?name,label}",
	};
	const asset = { id: 6n, name: "a", browser_download_url: "u", size: 1 };
	// GitHub's route types allow a bigint id, which JSON never holds: only a double can answer one.
	const client = GitHubClient.layerFixture({
		request: {
			"GET /repos/{owner}/{repo}/releases/tags/{tag}": release,
			"POST /repos/{owner}/{repo}/releases": release,
			"PATCH /repos/{owner}/{repo}/releases/{release_id}": release,
		},
		paginate: {
			"GET /repos/{owner}/{repo}/releases": [release],
			"GET /repos/{owner}/{repo}/releases/{release_id}/assets": [asset],
		},
	});

	for (const [member, expected, run] of [
		["getByTag", 5, (releases) => Effect.map(releases.getByTag("v1"), (found) => found.id)],
		["create", 5, (releases) => Effect.map(releases.create({ tag: "v1" }), (found) => found.id)],
		["update", 5, (releases) => Effect.map(releases.update(5, { name: "n" }), (found) => found.id)],
		["list", 5, (releases) => Effect.map(releases.list(), (found) => found[0]?.id)],
		["listAssets", 6, (releases) => Effect.map(releases.listAssets(5), (found) => found[0]?.id)],
	] as ReadonlyArray<
		readonly [
			string,
			number,
			(
				releases: (typeof GitHubRelease.GitHubRelease)["Service"],
			) => Effect.Effect<number | undefined, GitHubError.GitHubError, Repo.Repo>,
		]
	>) {
		it.effect(`${member} answers a number for a bigint id`, () =>
			Effect.gen(function* () {
				const id = yield* Effect.flatMap(GitHubRelease.GitHubRelease, run).pipe(
					Effect.provide(GitHubRelease.layer.pipe(Layer.provideMerge(client))),
					Effect.provide(Repo.layer(REPO)),
				);
				assert.strictEqual(id, expected);
			}),
		);
	}
});

describe("a comparison status this package does not know", () => {
	const compare = (status: unknown) => {
		const { base } = harness([{ status: 200, body: { status, ahead_by: 1, behind_by: 0, commits: [], files: [] } }]);
		return Effect.flatMap(GitHubCommit.GitHubCommit, (service) => service.compare("a", "b")).pipe(
			Effect.provide(GitHubCommit.layer.pipe(Layer.provideMerge(base))),
		);
	};

	it.effect("fails the decode", () =>
		Effect.gen(function* () {
			for (const status of ["unrelated", "", null]) {
				const error = yield* Effect.flip(compare(status));
				assert.strictEqual(error.kind, "decode");
				assert.strictEqual(error.operation, "GitHubCommit.compare");
				assert.include(error.reason, JSON.stringify(status));
			}
		}),
	);

	it.effect("passes every status it knows", () =>
		Effect.gen(function* () {
			for (const status of ["diverged", "ahead", "behind", "identical"]) {
				assert.strictEqual((yield* compare(status)).status, status);
			}
		}),
	);
});

describe("a file status this package does not know", () => {
	const file = (status: unknown) => ({ filename: "src/a.ts", status, additions: 1, deletions: 0 });
	const commits = (
		use: (
			service: (typeof GitHubCommit.GitHubCommit)["Service"],
		) => Effect.Effect<unknown, GitHubError.GitHubError, Repo.Repo>,
	) => Effect.flatMap(GitHubCommit.GitHubCommit, use);

	for (const [operation, body, run] of [
		[
			"GitHubCommit.compare",
			(files: unknown) => ({ status: "ahead", ahead_by: 1, behind_by: 0, commits: [], files }),
			commits((service) => service.compare("a", "b")),
		],
		["GitHubCommit.changedFiles", (files: unknown) => ({ files }), commits((service) => service.changedFiles("a"))],
		[
			"PullRequest.listFiles",
			(files: unknown) => files,
			Effect.flatMap(PullRequest.PullRequest, (pulls) => pulls.listFiles(1)) as Effect.Effect<
				unknown,
				GitHubError.GitHubError,
				Repo.Repo | GitHubCommit.GitHubCommit | PullRequest.PullRequest
			>,
		],
	] as const) {
		it.effect(`${operation} fails the decode`, () =>
			Effect.gen(function* () {
				for (const status of ["typechanged", "", null]) {
					const { base } = harness([{ status: 200, body: body([file("added"), file(status)]) }]);
					const error = yield* Effect.flip(
						run as Effect.Effect<
							unknown,
							GitHubError.GitHubError,
							Repo.Repo | GitHubCommit.GitHubCommit | PullRequest.PullRequest
						>,
					).pipe(Effect.provide(Layer.mergeAll(GitHubCommit.layer, PullRequest.layer).pipe(Layer.provideMerge(base))));
					assert.strictEqual(error._tag, "GitHubError");
					assert.strictEqual(error.kind, "decode");
					assert.strictEqual(error.operation, operation);
					assert.include(error.reason, JSON.stringify(status));
				}
			}),
		);
	}
});
