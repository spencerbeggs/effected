import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import * as GitCommit from "../src/GitCommit.js";
import * as GitHubError from "../src/GitHubError.js";
import * as Repo from "../src/Repo.js";
import type { Reply } from "./fixtures.js";
import { REPO, defectMessage, harness } from "./harness.js";

const SHA = "c0ffee";
const URL_DOTCOM = `https://github.com/acme/widget/commit/${SHA}`;
const URL_GHES = `https://ghe.example.com/acme/widget/commit/${SHA}`;

const commitReply = (htmlUrl: string): Reply => ({
	status: 201,
	body: { sha: SHA, html_url: htmlUrl, tree: { sha: "t" }, parents: [] },
});

const run = <A, E>(
	replies: ReadonlyArray<Reply>,
	use: (commits: GitCommit.GitCommit["Service"]) => Effect.Effect<A, E, Repo.Repo>,
) =>
	Effect.gen(function* () {
		const { script, base } = harness(replies);
		const value = yield* Effect.provide(
			Effect.flatMap(GitCommit.GitCommit, use),
			GitCommit.layer.pipe(Layer.provideMerge(base)),
		);
		return { value, script };
	});

const input = { message: "m", tree: "t", parents: ["p"] } as const;

/** The replies `commitFiles` consumes: read ref, read head, create tree, create commit, move ref. */
const commitFilesReplies = (htmlUrl: string): ReadonlyArray<Reply> => [
	{ status: 200, body: { ref: "refs/heads/b", object: { sha: "head", type: "commit" } } },
	{ status: 200, body: { sha: "head", tree: { sha: "headtree" }, parents: [] } },
	{ status: 201, body: { sha: "newtree" } },
	commitReply(htmlUrl),
	{ status: 200, body: {} },
];

const changes = [GitCommit.FileContent.make({ path: "a.md", content: "a" })];

describe("GitCommit commit URLs", () => {
	it.effect("createCommit returns the sha and the html_url the reply carried", () =>
		Effect.gen(function* () {
			const { value } = yield* run([commitReply(URL_DOTCOM)], (c) => c.createCommit(input));
			assert.instanceOf(value, GitCommit.CreatedCommit);
			assert.strictEqual(value.sha, SHA);
			assert.strictEqual(value.htmlUrl, URL_DOTCOM);
		}),
	);

	it.effect("a host other than github.com passes through unchanged", () =>
		Effect.gen(function* () {
			const { value } = yield* run([commitReply(URL_GHES)], (c) => c.createCommit(input));
			assert.strictEqual(value.htmlUrl, URL_GHES);
		}),
	);

	it.effect("commitFiles returns the created commit's sha and url", () =>
		Effect.gen(function* () {
			const { value, script } = yield* run(commitFilesReplies(URL_GHES), (c) =>
				c.commitFiles({ branch: "b", message: "m", changes }),
			);
			assert.strictEqual(value.sha, SHA);
			assert.strictEqual(value.htmlUrl, URL_GHES);
			assert.strictEqual(script.count(), 5);
			// The ref move targets the created commit, not the head it was built on.
			assert.strictEqual(JSON.parse(script.calls[4]?.body ?? "{}").sha, SHA);
		}),
	);

	it.effect("a reply with no html_url fails decode, naming the commit that was made", () =>
		Effect.gen(function* () {
			const bare: Reply = { status: 201, body: { sha: SHA } };
			const direct = yield* Effect.flip(run([bare], (c) => c.createCommit(input)).pipe(Effect.map((r) => r.value)));
			assert.instanceOf(direct, GitHubError.GitHubError);
			assert.deepStrictEqual([direct.kind, direct.operation], ["decode", "GitCommit.createCommit"]);
			assert.include(direct.reason, `the commit ${SHA} was created`);
			const replies = commitFilesReplies(URL_DOTCOM).map((r, i) => (i === 3 ? bare : r));
			const files = yield* run(replies, (c) => Effect.flip(c.commitFiles({ branch: "b", message: "m", changes })));
			assert.instanceOf(files.value, GitHubError.GitHubError);
			assert.deepStrictEqual([files.value.kind, files.value.operation], ["decode", "GitCommit.commitFiles"]);
			assert.include(files.value.reason, `the commit ${SHA} was created`);
			// The commit exists and the ref was already moved onto it before the check.
			assert.strictEqual(files.script.calls[4]?.method, "PATCH");
			assert.strictEqual(JSON.parse(files.script.calls[4]?.body ?? "{}").sha, SHA);
		}),
	);

	it.effect("makeTest carries both members and each dies unstubbed, naming itself", () =>
		Effect.gen(function* () {
			const double = GitCommit.makeTest();
			const withUrl = yield* Effect.exit(double.createCommit(input));
			assert.include(defectMessage(withUrl) ?? "", "createCommit");
			const filesWithUrl = yield* Effect.exit(double.commitFiles({ branch: "b", message: "m", changes }));
			assert.include(defectMessage(filesWithUrl) ?? "", "commitFiles");
		}).pipe(Effect.provide(Repo.layer(REPO))),
	);

	it("has no second member for the url", () => {
		assert.sameMembers(Object.keys(GitCommit.makeTest()), [
			"get",
			"readTree",
			"createTree",
			"createCommit",
			"commitFiles",
		]);
	});

	it.effect("makeTest answers a stubbed member", () =>
		Effect.gen(function* () {
			const stub = GitCommit.CreatedCommit.make({ sha: "s", htmlUrl: "u" });
			const double = GitCommit.makeTest({ createCommit: () => Effect.succeed(stub) });
			assert.strictEqual(yield* double.createCommit(input), stub);
		}).pipe(Effect.provide(Repo.layer(REPO))),
	);
});

describe("GitCommit.readTree", () => {
	const entries = [
		{ path: "src", mode: "040000", type: "tree", sha: "d1", url: "https://x/d1" },
		{ path: "src/run.sh", mode: "100755", type: "blob", sha: "f1", size: 12, url: "https://x/f1" },
		{ path: "vendor", mode: "160000", type: "commit", sha: "c1" },
	];
	const tree = (truncated?: boolean): Reply => ({
		status: 200,
		body: { sha: "root", tree: entries, ...(truncated === undefined ? {} : { truncated }) },
	});

	it.effect("answers every entry below the commit, with its mode", () =>
		Effect.gen(function* () {
			const { value, script } = yield* run([tree(false)], (c) => c.readTree(SHA));
			assert.deepStrictEqual(
				value.map((entry) => ({ ...entry })),
				[
					{ path: "src", mode: "040000", type: "tree", sha: "d1" },
					{ path: "src/run.sh", mode: "100755", type: "blob", sha: "f1", size: 12 },
					{ path: "vendor", mode: "160000", type: "commit", sha: "c1" },
				],
			);
			assert.strictEqual(script.calls[0]?.path, `/repos/acme/widget/git/trees/${SHA}`);
			assert.strictEqual(script.queryOf(0).get("recursive"), "1");
		}),
	);

	it.effect("reads one directory when asked, sending no recursive parameter", () =>
		Effect.gen(function* () {
			const { script } = yield* run([tree(false)], (c) => c.readTree("d1", { recursive: false }));
			assert.isFalse(script.queryOf(0).has("recursive"));
		}),
	);

	it.effect("fails on a tree GitHub cut off, and on one that does not say", () =>
		Effect.gen(function* () {
			const cut = yield* Effect.flip(run([tree(true)], (c) => c.readTree(SHA)));
			assert.instanceOf(cut, GitCommit.TreeTruncatedError);
			assert.strictEqual(cut.tree, SHA);
			const silent = yield* Effect.flip(run([tree()], (c) => c.readTree(SHA)));
			assert.instanceOf(silent, GitHubError.GitHubError);
			assert.strictEqual(silent.kind, "decode");
		}),
	);

	it.effect("an unstubbed readTree dies naming itself", () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(GitCommit.makeTest().readTree(SHA)).pipe(Effect.provide(Repo.layer(REPO)));
			assert.include(defectMessage(exit) ?? "", "readTree");
		}),
	);
});
