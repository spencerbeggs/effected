import { assert, describe, it } from "@effect/vitest";
import { Git, GitCommandError, NotARepositoryError, UnknownRefError } from "@effected/git";
import { Effect, Layer, PlatformError, Redacted, Schema } from "effect";
import type { ActionRunOptions, CheckoutFailure, CheckoutFailureKind, CheckoutShape } from "../src/index.js";
import {
	Action,
	ActionEnvironmentError,
	ActionStateError,
	Checkout,
	CheckoutAuth,
	CheckoutAuthError,
	CheckoutCommitMismatchError,
	CheckoutDefaultBranchError,
	CheckoutGitTooOldError,
	CheckoutPathError,
	CheckoutRef,
	CheckoutRefNotFoundError,
	CheckoutResult,
	CheckoutServerUrlError,
	CheckoutStateKeyInUseError,
	CheckoutUnqualifiedRefPinError,
	CheckoutUnsafePullRequestError,
} from "../src/index.js";
import type { KindTable } from "../src/internal/checkout/classify.js";
import { defaultBranchKinds, kinds, serverUrlKinds } from "../src/internal/checkout/classify.js";

describe("Checkout errors", () => {
	it("render every field in the message, never undefined", () => {
		const errors = [
			new CheckoutGitTooOldError({ found: "2.30.0", required: "2.39.0" }),
			new CheckoutUnsafePullRequestError({ event: "pull_request_target", repository: "o/r", ref: "refs/pull/1/head" }),
			new CheckoutRefNotFoundError({ ref: "refs/heads/nope" }),
			new CheckoutCommitMismatchError({ ref: "main", expected: "abc123" }),
			new CheckoutAuthError({ repository: "o/r", detail: "bad credentials" }),
			new CheckoutPathError({ path: "../x", workspace: "/w" }),
			new CheckoutDefaultBranchError({
				repository: "o/r",
				reason: "listingFailed",
				detail: "GET /repos/{owner}/{repo} failed (401): Bad credentials",
			}),
		];
		for (const error of errors) {
			assert.notInclude(error.message, "undefined", error._tag);
		}
		assert.include(errors[0]?.message, "2.30.0");
		assert.include(errors[0]?.message, "2.39.0");
		assert.include(errors[1]?.message, "pull_request_target");
		assert.strictEqual(
			errors[1]?.message,
			"Refusing to check out fork pull request code from a 'pull_request_target' workflow. " +
				"This workflow runs with the base repository's GITHUB_TOKEN, secrets, default-branch " +
				"cache scope, and runner access. Fetching and executing a fork's code in that trusted " +
				'context commonly leads to "pwn request" vulnerabilities. To opt in, review the risks ' +
				"at https://gh.io/securely-using-pull_request_target and set 'allow-unsafe-pr-checkout: true' " +
				"on the checkout.",
		);
		assert.include(errors[2]?.message, "refs/heads/nope");
		assert.include(errors[3]?.message, "abc123");
		assert.include(errors[4]?.message, "bad credentials");
		assert.include(errors[5]?.message, "../x");
		assert.include(errors[5]?.message, "/w");
		// A failed listing's detail is what git printed, so the message names the repository and the failure alone,
		// and messageWithOutput adds the detail.
		assert.strictEqual(errors[6]?.message, "Could not determine the default branch of o/r: listing the remote failed");
		assert.include((errors[6] as CheckoutDefaultBranchError).messageWithOutput(), "failed (401): Bad credentials");
	});
});

describe("CheckoutResult", () => {
	it("round-trips through its schema", () => {
		const result = new CheckoutResult({
			ref: "refs/heads/main",
			commit: "a".repeat(40),
			path: "/w",
			repository: { owner: "o", name: "r" },
		});
		const encoded = Schema.encodeSync(CheckoutResult)(result);
		const decoded = Schema.decodeUnknownSync(CheckoutResult)(encoded);
		assert.deepStrictEqual(decoded, result);
	});
});

describe("CheckoutRef and CheckoutAuth", () => {
	it("decode each ref member by tag", () => {
		for (const value of [
			{ _tag: "Event" },
			{ _tag: "Default" },
			{ _tag: "Branch", name: "main" },
			{ _tag: "Tag", name: "v1", commit: "abc" },
			{ _tag: "Commit", sha: "abc" },
			{ _tag: "PullRequest", number: 3, kind: "merge" },
			{ _tag: "Ref", ref: "refs/heads/x" },
		]) {
			assert.strictEqual(Schema.decodeUnknownSync(CheckoutRef)(value)._tag, value._tag);
		}
	});

	it("carries secrets as Redacted", () => {
		const auth = Schema.decodeUnknownSync(CheckoutAuth)({ _tag: "Token", token: Redacted.make("t") });
		assert.strictEqual(auth._tag, "Token");
		assert.notInclude(String(auth), '"t"');
	});

	it("declares its statics, and checkout and cleanup only as service members", () => {
		for (const name of ["fromInputs", "inputs", "writeOutputs", "makeTest", "layerTest", "recording"] as const) {
			assert.isFunction(Checkout[name], name);
		}
		assert.isTrue(Layer.isLayer(Checkout.layer));
		for (const name of ["checkout", "cleanup"]) {
			assert.notProperty(Checkout, name);
		}
	});
});

describe("Checkout.layer under Action.run", () => {
	it("compiles as Action.run's layer over Git.layer, and with provideMerge when the program uses Git", () => {
		// Type-level: these bindings fail the typecheck if Checkout.layer needs anything ActionRuntime.layer does not
		// provide beyond Git.
		const checkoutOnly: ActionRunOptions<Checkout> = { layer: Checkout.layer.pipe(Layer.provide(Git.layer)) };
		const withGit: ActionRunOptions<Checkout | Git> = { layer: Checkout.layer.pipe(Layer.provideMerge(Git.layer)) };
		const program = Effect.scoped(
			Effect.gen(function* () {
				const checkout = yield* Checkout;
				yield* Git;
				yield* Checkout.writeOutputs(yield* checkout.checkout(yield* Checkout.fromInputs()));
			}),
		);
		// Never called: `Action.run` runs the program as soon as it is invoked.
		const entry = () => Action.run(program, withGit);
		assert.isTrue(Layer.isLayer(checkoutOnly.layer));
		assert.isTrue(Layer.isLayer(withGit.layer));
		assert.isFunction(entry);
	});
});

/** Whether two types are the same type, both ways. */
type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

const git = (over: Partial<{ access: "authentication" | "not-found" | "unreachable" }> = {}) =>
	new GitCommandError({ kind: "failed", args: ["fetch"], cwd: "/w", stderr: "", ...over });

/** One instance of every member of the union, with the kind it must land in. */
const every: ReadonlyArray<readonly [CheckoutFailure, CheckoutFailureKind]> = [
	[new CheckoutRefNotFoundError({ ref: "refs/heads/gone" }), "notFound"],
	[
		new CheckoutDefaultBranchError({ repository: "o/r", reason: "noHead", detail: "the remote names no HEAD" }),
		"notFound",
	],
	[new CheckoutCommitMismatchError({ ref: "refs/heads/main", expected: "a".repeat(40) }), "commitMismatch"],
	[new CheckoutAuthError({ repository: "o/r", detail: "Authentication failed" }), "auth"],
	[new CheckoutPathError({ path: "../x", workspace: "/w" }), "options"],
	[new CheckoutUnqualifiedRefPinError({ ref: "main" }), "options"],
	[new CheckoutServerUrlError({ serverUrl: "ghe.example.com", origin: "option", detail: "no scheme" }), "options"],
	[new CheckoutStateKeyInUseError({ stateKey: "k", path: "/w/a" }), "options"],
	[
		new CheckoutUnsafePullRequestError({ event: "pull_request_target", repository: "o/r", ref: "refs/pull/1/head" }),
		"options",
	],
	[new CheckoutGitTooOldError({ found: "2.30.0", required: "2.39.0" }), "runner"],
	[new ActionStateError({ reason: "writeFailed", key: "k" }), "runner"],
	[new ActionEnvironmentError({ reason: "missing", name: "RUNNER_TEMP" }), "runner"],
	[
		PlatformError.systemError({ _tag: "NotFound", module: "FileSystem", method: "readFile", pathOrDescriptor: "/x" }),
		"runner",
	],
	[git(), "git"],
	[new NotARepositoryError({ cwd: "/w" }), "git"],
	[new UnknownRefError({ ref: "x", cwd: "/w" }), "git"],
];

describe("Checkout.classify", () => {
	it("lands every member of the union in its kind", () => {
		for (const [error, kind] of every) {
			assert.strictEqual(Checkout.classify(error), kind, error._tag);
		}
		// The table is the union: every tag above has an entry, and nothing else does.
		assert.deepStrictEqual([...new Set(every.map(([error]) => error._tag))].sort(), Object.keys(kinds).sort());
	});

	it("reads a GitCommandError's access refusal", () => {
		assert.strictEqual(Checkout.classify(git({ access: "authentication" })), "auth");
		assert.strictEqual(Checkout.classify(git({ access: "not-found" })), "notFound");
		assert.strictEqual(Checkout.classify(git({ access: "unreachable" })), "git");
		assert.strictEqual(Checkout.classify(git()), "git");
	});

	it("reads the access refusal a default-branch listing failed with", () => {
		const listing = (access?: "authentication" | "not-found" | "unreachable") =>
			new CheckoutDefaultBranchError({
				repository: "o/r",
				reason: "listingFailed",
				detail: "what git said",
				...(access === undefined ? {} : { access }),
			});
		assert.strictEqual(Checkout.classify(listing("unreachable")), "git");
		assert.strictEqual(Checkout.classify(listing("authentication")), "auth");
		assert.strictEqual(Checkout.classify(listing("not-found")), "notFound");
	});

	it("reads a server URL the runner supplied as runner, and one the caller supplied as options", () => {
		const error = (origin: "option" | "runner") =>
			new CheckoutServerUrlError({ serverUrl: "ghe.example.com", origin, detail: "no scheme" });
		assert.strictEqual(Checkout.classify(error("runner")), "runner");
		assert.strictEqual(Checkout.classify(error("option")), "options");
	});

	it("tells a failed listing from a remote that names no HEAD", () => {
		const error = (reason: "noHead" | "listingFailed") =>
			new CheckoutDefaultBranchError({ repository: "o/r", reason, detail: "what git said" });
		// A TLS error, a timeout or a spawn failure takes no access reading: nothing says the repository is missing.
		assert.strictEqual(Checkout.classify(error("listingFailed")), "git");
		assert.strictEqual(Checkout.classify(error("noHead")), "notFound");
	});

	it("is total over exactly the checkout's error channel, at the type level", () => {
		// The union `classify` takes is the one `checkout` fails with: widening one without the other fails here.
		const sameChannel: Equals<CheckoutFailure, Effect.Error<ReturnType<CheckoutShape["checkout"]>>> = true;
		// Every member's `_tag` is a literal, so the table's mapped type has one required key per member.
		const literalTags: string extends CheckoutFailure["_tag"] ? false : true = true;
		class AddedError extends Schema.TaggedError<AddedError>()("AddedError", {}) {}
		// @ts-expect-error the union grew a member the table does not classify
		const unclassified: KindTable<CheckoutFailure | AddedError> = kinds;
		// The default-branch table has one required key per reason, and the reasons are the schema's literals.
		// @ts-expect-error a reason the table does not classify
		const unclassifiedReason: { readonly [R in CheckoutDefaultBranchError["reason"] | "added"]: CheckoutFailureKind } =
			defaultBranchKinds;
		assert.deepStrictEqual(
			Object.keys(defaultBranchKinds).sort(),
			[...CheckoutDefaultBranchError.fields.reason.literals].sort(),
		);
		assert.isObject(unclassifiedReason);
		// @ts-expect-error an origin the table does not classify
		const unclassifiedOrigin: { readonly [O in CheckoutServerUrlError["origin"] | "added"]: CheckoutFailureKind } =
			serverUrlKinds;
		assert.deepStrictEqual(
			Object.keys(serverUrlKinds).sort(),
			[...CheckoutServerUrlError.fields.origin.literals].sort(),
		);
		assert.isObject(unclassifiedOrigin);
		assert.isTrue(sameChannel);
		assert.isTrue(literalTags);
		assert.isObject(unclassified);
	});
});
