import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer, Schema } from "effect";
import * as GitHubError from "../src/GitHubError.js";
import * as GitHubRepository from "../src/GitHubRepository.js";
import * as Repo from "../src/Repo.js";
import type { Reply } from "./fixtures.js";
import { defectMessage, harness } from "./harness.js";

const drive = (reply: Reply) =>
	Effect.gen(function* () {
		const { script, base } = harness([reply]);
		const value = yield* Effect.provide(
			Effect.flatMap(GitHubRepository.GitHubRepository, (repository) => repository.visibility),
			GitHubRepository.layer.pipe(Layer.provideMerge(base)),
		);
		return { value, script };
	});

const driveFailure = (reply: Reply) =>
	Effect.gen(function* () {
		const { base } = harness([reply]);
		return yield* Effect.flip(
			Effect.provide(
				Effect.flatMap(GitHubRepository.GitHubRepository, (repository) => repository.visibility),
				GitHubRepository.layer.pipe(Layer.provideMerge(base)),
			),
		);
	});

describe("GitHubRepository.visibility", () => {
	it.effect("reads the repository route and answers public when both fields say so", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive({ status: 200, body: { visibility: "public", private: false } });
			assert.strictEqual(value, "public");
			assert.strictEqual(script.count(), 1);
			assert.strictEqual(script.calls[0]?.method, "GET");
			assert.strictEqual(script.calls[0]?.path, "/repos/acme/widget");
		}),
	);

	it.effect("answers private and internal as GitHub reports them", () =>
		Effect.gen(function* () {
			const hidden = yield* drive({ status: 200, body: { visibility: "private", private: true } });
			assert.strictEqual(hidden.value, "private");
			const internal = yield* drive({ status: 200, body: { visibility: "internal", private: true } });
			assert.strictEqual(internal.value, "internal");
		}),
	);

	it.effect("a non-public visibility wins over private: false", () =>
		Effect.gen(function* () {
			const { value } = yield* drive({ status: 200, body: { visibility: "internal", private: false } });
			assert.strictEqual(value, "internal");
		}),
	);

	it.effect("answers private for a payload with no visibility and private: true", () =>
		Effect.gen(function* () {
			const { value } = yield* drive({ status: 200, body: { private: true } });
			assert.strictEqual(value, "private");
		}),
	);

	const unusable: ReadonlyArray<readonly [string, unknown]> = [
		["a null body", null],
		["an empty object", {}],
		["private: false with no visibility", { private: false }],
		["visibility public with no private", { visibility: "public" }],
		["visibility public beside private: true", { visibility: "public", private: true }],
		["visibility public beside a non-boolean private", { visibility: "public", private: "false" }],
		["an unknown visibility beside private: true", { visibility: "enterprise", private: true }],
		["an unknown visibility beside private: false", { visibility: "enterprise", private: false }],
		["an array", [{ visibility: "public", private: false }]],
		["a string", "public"],
	];

	for (const [label, body] of unusable) {
		it.effect(`fails kind decode, never public, on ${label}`, () =>
			Effect.gen(function* () {
				const error = yield* driveFailure({ status: 200, body });
				assert.strictEqual(error._tag, "GitHubError");
				assert.strictEqual(error.kind, "decode");
				assert.strictEqual(error.operation, "GitHubRepository.visibility");
			}),
		);
	}

	it.effect("fails kind decode on a 200 with an empty body", () =>
		Effect.gen(function* () {
			const error = yield* driveFailure({ status: 200 });
			assert.strictEqual(error.kind, "decode");
		}),
	);

	it.effect("fails kind notFound on a 404, the answer for a missing or unseen repository", () =>
		Effect.gen(function* () {
			const error = yield* driveFailure({ status: 404, body: { message: "Not Found" } });
			assert.strictEqual(error.kind, "notFound");
			assert.isTrue(GitHubError.hasKind("notFound", "unauthorized", "decode")(error));
		}),
	);

	it.effect("fails kind unauthorized on a 403", () =>
		Effect.gen(function* () {
			const error = yield* driveFailure({ status: 403, body: { message: "Resource not accessible by integration" } });
			assert.strictEqual(error.kind, "unauthorized");
		}),
	);

	it.effect("fails kind unauthorized on a 401", () =>
		Effect.gen(function* () {
			const error = yield* driveFailure({ status: 401, body: { message: "Bad credentials" } });
			assert.strictEqual(error.kind, "unauthorized");
		}),
	);

	it.effect("fails kind transport on a 5xx", () =>
		Effect.gen(function* () {
			const error = yield* driveFailure({ status: 503, body: { message: "Unavailable" } });
			assert.strictEqual(error.kind, "transport");
			assert.isFalse(GitHubError.hasKind("notFound", "unauthorized", "decode")(error));
		}),
	);

	it.effect("the makeTest double dies on an unstubbed read and answers a stub", () =>
		Effect.gen(function* () {
			const acme = Repo.layer(Repo.RepoRef.make({ owner: "acme", repo: "widget" }));
			const exit = yield* Effect.exit(Effect.provide(GitHubRepository.makeTest().visibility, acme));
			assert.match(defectMessage(exit) ?? "", /visibility was read but not stubbed/);
			const stubbed = GitHubRepository.makeTest({ visibility: Effect.succeed("internal") });
			assert.strictEqual(yield* Effect.provide(stubbed.visibility, acme), "internal");
		}),
	);
});

describe("GitHubRepository.Visibility", () => {
	it.effect("accepts the three visibilities and nothing else", () =>
		Effect.gen(function* () {
			for (const value of ["public", "private", "internal"]) {
				assert.strictEqual(yield* Schema.decodeUnknownEffect(GitHubRepository.Visibility)(value), value);
			}
			const error = yield* Effect.flip(Schema.decodeUnknownEffect(GitHubRepository.Visibility)("enterprise"));
			assert.strictEqual(error._tag, "SchemaError");
		}),
	);
});
