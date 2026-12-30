// `Checkout.show` over every member of `CheckoutFailure`, and the scrub the checkout applies to git's text before it
// fails: one line each, and never the token or its basic credential.

import { assert, describe, it } from "@effect/vitest";
import { GitCommandError, NotARepositoryError, UnknownRefError } from "@effected/git";
import * as CommandNeutralizer from "@effected/github-commands/CommandNeutralizer";
import { PlatformError } from "effect";
import { Base64 } from "effect/encoding";
import { ActionEnvironmentError } from "../../src/ActionEnvironment.js";
import { ActionStateError } from "../../src/ActionState.js";
import type { CheckoutFailure } from "../../src/Checkout.js";
import { Checkout } from "../../src/Checkout.js";
import {
	CheckoutAuthError,
	CheckoutCommitMismatchError,
	CheckoutDefaultBranchError,
	CheckoutGitTooOldError,
	CheckoutPathError,
	CheckoutRefNotFoundError,
	CheckoutServerUrlError,
	CheckoutStateKeyInUseError,
	CheckoutUnqualifiedRefPinError,
	CheckoutUnsafePullRequestError,
} from "../../src/CheckoutError.js";
import { scrubFailure } from "../../src/internal/checkout/show.js";

const TOKEN = "ghs_0123456789abcdefTOKEN";
const BASIC = Base64.encode(`x-access-token:${TOKEN}`);
const scrub = (text: string): string => text.replaceAll(TOKEN, "***").replaceAll(BASIC, "***");

/** git's stderr under `GIT_TRACE_CURL=1` and `GIT_TRACE_REDACT=0`, carrying both forms over two lines. */
const LEAKY_STDERR = `=> Send header: Authorization: Basic ${BASIC}\nfatal: unable to access 'https://x-access-token:${TOKEN}@github.com/own/repo/': The requested URL returned error: 403\n`;

const gitError = () =>
	new GitCommandError({
		kind: "failed",
		args: ["fetch", `https://github.com/${TOKEN}/repo`],
		cwd: "/work/repo",
		exitCode: 128,
		stderr: LEAKY_STDERR,
		detail: `fetch of ${BASIC} failed`,
		access: "authentication",
		displayDetail: "git fetch failed (exit 128): the remote demanded credentials and none were usable",
	});

/** One of each member, keyed by tag, so a member added to the union without a case here fails to compile. */
const members: { readonly [Tag in CheckoutFailure["_tag"]]: Extract<CheckoutFailure, { readonly _tag: Tag }> } = {
	CheckoutGitTooOldError: new CheckoutGitTooOldError({ found: "2.30.0", required: "2.39.0" }),
	CheckoutUnsafePullRequestError: new CheckoutUnsafePullRequestError({
		event: "pull_request_target",
		repository: "own/repo",
		ref: "refs/pull/1/merge",
	}),
	CheckoutRefNotFoundError: new CheckoutRefNotFoundError({ ref: "refs/heads/gone" }),
	CheckoutCommitMismatchError: new CheckoutCommitMismatchError({ ref: "refs/heads/main", expected: "a".repeat(40) }),
	CheckoutAuthError: new CheckoutAuthError({ repository: "own/repo", detail: "Authentication failed" }),
	CheckoutPathError: new CheckoutPathError({ path: "../x", workspace: "/work" }),
	CheckoutDefaultBranchError: new CheckoutDefaultBranchError({
		repository: "own/repo",
		reason: "listingFailed",
		detail: LEAKY_STDERR,
	}),
	CheckoutUnqualifiedRefPinError: new CheckoutUnqualifiedRefPinError({ ref: "main" }),
	CheckoutStateKeyInUseError: new CheckoutStateKeyInUseError({ stateKey: "k", path: "/work/a" }),
	CheckoutServerUrlError: new CheckoutServerUrlError({
		serverUrl: "ghe.example.com",
		origin: "option",
		detail: "it has no scheme",
	}),
	GitCommandError: gitError(),
	NotARepositoryError: new NotARepositoryError({ cwd: "/work/repo" }),
	UnknownRefError: new UnknownRefError({ ref: "refs/heads/gone", cwd: "/work/repo" }),
	ActionStateError: new ActionStateError({ reason: "missing", key: "effected-checkout" }),
	ActionEnvironmentError: new ActionEnvironmentError({ reason: "missing", name: "GITHUB_WORKSPACE" }),
	PlatformError: PlatformError.systemError({
		_tag: "NotFound",
		module: "FileSystem",
		method: "readFile",
		pathOrDescriptor: "/work/x",
	}),
};

describe("Checkout.show", () => {
	it("answers one non-empty line for every member", () => {
		for (const [tag, error] of Object.entries(members)) {
			const shown = Checkout.show(error);
			assert.isAbove(shown.length, 0, tag);
			assert.notMatch(shown, /[\r\n]/, tag);
		}
	});

	it("shows a GitCommandError's display, never its stderr, its arguments or its directory", () => {
		const error = gitError();
		const shown = Checkout.show(error);
		assert.strictEqual(shown, error.display);
		assert.notInclude(shown, TOKEN);
		assert.notInclude(shown, BASIC);
		assert.notInclude(shown, "/work/repo");
	});

	it("names no directory for the two other git errors", () => {
		assert.notInclude(Checkout.show(members.NotARepositoryError), "/work/repo");
		assert.notInclude(Checkout.show(members.UnknownRefError), "/work/repo");
		assert.include(Checkout.show(members.UnknownRefError), "refs/heads/gone");
	});

	it("folds U+2028, U+2029 and NEL, with the whitespace around them, into one space as it does CR and LF", () => {
		for (const sep of ["\n", "\r", "\r\n", "\u2028", "\u2029", "\u0085"]) {
			const shown = Checkout.show(new CheckoutRefNotFoundError({ ref: `a ${sep} \u0085${sep}b${sep}c` }));
			assert.strictEqual(shown, 'The ref "a b c" was not found on the remote', JSON.stringify(sep));
		}
	});

	it("loses the directory a NotARepositoryError or UnknownRefError message names", () => {
		assert.include(members.NotARepositoryError.message, "/work/repo");
		assert.include(members.UnknownRefError.message, "/work/repo");
	});

	it("shows every other member's message", () => {
		assert.strictEqual(Checkout.show(members.CheckoutRefNotFoundError), members.CheckoutRefNotFoundError.message);
		assert.strictEqual(Checkout.show(members.ActionStateError), members.ActionStateError.message);
	});
});

describe("the checkout boundary's scrub", () => {
	it("removes the token and its basic credential from every text field of a GitCommandError", () => {
		const scrubbed = scrubFailure(gitError(), scrub);
		assert.instanceOf(scrubbed, GitCommandError);
		if (!(scrubbed instanceof GitCommandError)) return;
		for (const text of [scrubbed.stderr, scrubbed.detail ?? "", scrubbed.args.join(" "), scrubbed.message]) {
			assert.notInclude(text, TOKEN);
			assert.notInclude(text, BASIC);
		}
		assert.include(scrubbed.stderr, "Authorization: Basic ***");
		// What it does not touch survives, so classification and display read as before.
		assert.strictEqual(scrubbed.access, "authentication");
		assert.strictEqual(scrubbed.exitCode, 128);
		assert.strictEqual(scrubbed.display, gitError().display);
		assert.strictEqual(Checkout.classify(scrubbed), "auth");
	});

	it("removes both forms from a default-branch listing's detail, so its message and show hold neither", () => {
		const scrubbed = scrubFailure(members.CheckoutDefaultBranchError, scrub);
		assert.instanceOf(scrubbed, CheckoutDefaultBranchError);
		for (const text of [scrubbed.message, Checkout.show(scrubbed)]) {
			assert.notInclude(text, TOKEN);
			assert.notInclude(text, BASIC);
		}
	});

	it("keeps a default-branch listing's git text off the message, and renders it with messageWithOutput", () => {
		const error = new CheckoutDefaultBranchError({
			repository: "own/repo",
			reason: "listingFailed",
			detail: "fatal: GIT-SAID-THIS",
			access: "not-found",
		});
		assert.strictEqual(
			error.message,
			"Could not determine the default branch of own/repo: listing the remote failed: the remote repository was not found",
		);
		assert.notInclude(Checkout.show(error), "GIT-SAID-THIS");
		assert.strictEqual(error.messageWithOutput(), `${error.message}:\nfatal: GIT-SAID-THIS`);
		// The control: a remote that names no HEAD is the kit's own words, so its message says so, once.
		const noHead = new CheckoutDefaultBranchError({
			repository: "own/repo",
			reason: "noHead",
			detail: "the remote names no HEAD",
		});
		assert.strictEqual(noHead.message, "Could not determine the default branch of own/repo: the remote names no HEAD");
		assert.strictEqual(noHead.messageWithOutput(), noHead.message);
	});

	it("returns a member that carries no git text as it is", () => {
		const error = members.CheckoutRefNotFoundError;
		assert.strictEqual(scrubFailure(error, scrub), error);
	});
});

/** Text a remote or a caller controls, carrying both command forms the runner reads: a leading `::` and a `##[`. */
const HOSTILE = "::add-mask::x ##[error]spoofed ##\u200b[warning]hidden\n::warning::next line";

// `display` is `displayDetail`, so a hostile one is the leading-`::` case.
const hostileGit = new GitCommandError({
	kind: "failed",
	args: ["fetch"],
	cwd: "/w",
	stderr: HOSTILE,
	displayDetail: HOSTILE,
});

/** Every member, with every field that carries foreign or caller text set to {@link HOSTILE}. */
const hostile: ReadonlyArray<CheckoutFailure> = [
	new CheckoutUnsafePullRequestError({ event: HOSTILE, repository: HOSTILE, ref: HOSTILE }),
	new CheckoutRefNotFoundError({ ref: HOSTILE }),
	new CheckoutCommitMismatchError({ ref: HOSTILE, expected: HOSTILE }),
	new CheckoutAuthError({ repository: HOSTILE, detail: HOSTILE }),
	new CheckoutPathError({ path: HOSTILE, workspace: HOSTILE }),
	new CheckoutDefaultBranchError({ repository: HOSTILE, reason: "listingFailed", detail: `remote: ${HOSTILE}` }),
	new CheckoutUnqualifiedRefPinError({ ref: HOSTILE }),
	new CheckoutStateKeyInUseError({ stateKey: HOSTILE, path: HOSTILE }),
	new CheckoutServerUrlError({ serverUrl: HOSTILE, origin: "option", detail: HOSTILE }),
	new CheckoutGitTooOldError({ found: HOSTILE, required: "2.39.0" }),
	hostileGit,
	new UnknownRefError({ ref: HOSTILE, cwd: "/w" }),
	new ActionStateError({ reason: "missing", key: HOSTILE }),
	new ActionEnvironmentError({ reason: "malformed", name: HOSTILE, detail: HOSTILE }),
	PlatformError.systemError({ _tag: "NotFound", module: "FileSystem", method: "readFile", pathOrDescriptor: HOSTILE }),
];

describe("Checkout.show against text that spells a workflow command", () => {
	it("answers a line no runner parser reads as a command, for every member carrying foreign or caller text", () => {
		for (const error of hostile) {
			const shown = Checkout.show(error);
			assert.notMatch(shown, /[\r\n]/, error._tag);
			// Legacy: `##[` anywhere, with an ICU-ignorable character between its characters too.
			assert.notMatch(shown, /#[\p{Cf}]*#[\p{Cf}]*\[/u, error._tag);
			// V2: a line that starts `::` after whitespace.
			assert.notMatch(shown, /^[\s\p{Cf}]*:[\p{Cf}]*:/u, error._tag);
		}
	});

	it("neutralizes the leading `::` of a display that begins with one", () => {
		const shown = Checkout.show(hostileGit);
		assert.isTrue(shown.startsWith(`${String.fromCodePoint(0x2800)}::add-mask::`));
	});

	it("is idempotent under the logger's second pass", () => {
		for (const error of [...hostile, ...Object.values(members)]) {
			const shown = Checkout.show(error);
			assert.strictEqual(CommandNeutralizer.text(shown), shown, error._tag);
		}
	});

	it("leaves text with no command in it as it was", () => {
		assert.strictEqual(
			Checkout.show(members.CheckoutRefNotFoundError),
			'The ref "refs/heads/gone" was not found on the remote',
		);
	});

	it("folds a long run of whitespace with no line break in it without backtracking", () => {
		// A hundred thousand tabs between two words: quadratic matching would not finish inside the test timeout.
		const detail = `left${"\t".repeat(100_000)}right\n${" ".repeat(100_000)}after`;
		const shown = Checkout.show(new CheckoutAuthError({ repository: "o/r", detail }));
		assert.notInclude(shown, "\n");
		assert.include(shown, `left${"\t".repeat(100_000)}right after`);
	});
});
