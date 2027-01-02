import { generateKeyPairSync } from "node:crypto";
import { inspect } from "node:util";
import { assert, layer } from "@effect/vitest";
import type { Cause, Tracer as TracerTypes } from "effect";
import { Effect, Exit, Layer, Redacted, Tracer } from "effect";
import type { HttpClientResponse } from "effect/http";
import type { GitHubAppShape } from "../src/GitHubApp.js";
import { GitHubApp, GitHubAppError } from "../src/GitHubApp.js";
import { RetryPolicy } from "../src/RetryPolicy.js";
import { CryptoLive } from "./crypto.js";
import type { Reply } from "./fixtures.js";
import { fetchClient, scriptedFetch } from "./fixtures.js";

const { privateKey } = generateKeyPairSync("rsa", {
	modulusLength: 2048,
	privateKeyEncoding: { type: "pkcs8", format: "pem" },
	publicKeyEncoding: { type: "spki", format: "pem" },
});

const CREDENTIALS = { appId: "Iv1.replies", privateKey: Redacted.make(privateKey) };
const MINTED = "ghs_minted-do-not-record";
const GOOD = { token: MINTED, expires_at: "2099-01-01T00:00:00Z", permissions: { contents: "read" } };

const withApp = <A, E>(replies: ReadonlyArray<Reply>, use: (app: GitHubAppShape) => Effect.Effect<A, E>) =>
	Effect.flatMap(GitHubApp, use).pipe(
		Effect.provide(
			GitHubApp.layerWith({ retry: RetryPolicy.none }).pipe(Layer.provide(fetchClient(scriptedFetch(replies).fetch))),
		),
	);

const recording = () => {
	const spans: Array<TracerTypes.Span> = [];
	const tracer = Tracer.make({
		span: (options) => {
			const span = new Tracer.NativeSpan(options);
			spans.push(span);
			return span;
		},
	});
	return { spans, tracer };
};

/** Everything of a value, Effect's own abbreviated renderings turned off. */
const everything = (value: unknown) =>
	inspect(value, { depth: null, showHidden: true, customInspect: false, maxStringLength: null, maxArrayLength: null });

/** What a span ended with, and the text of a response among it, which core keeps where no rendering shows it. */
const recordedBy = (span: TracerTypes.Span) =>
	Effect.gen(function* () {
		if (span.status._tag !== "Ended") return assert.fail(`${span.name} did not end`);
		const { exit } = span.status;
		const value: unknown = Exit.isSuccess(exit) ? exit.value : undefined;
		const text =
			typeof value === "object" && value !== null && "text" in value && Effect.isEffect(value.text)
				? yield* Effect.orElseSucceed((value as HttpClientResponse.HttpClientResponse).text, () => "")
				: "";
		return everything([exit, [...span.attributes]]) + text;
	});

layer(CryptoLive)("GitHubApp and a minted token in the trace", (it) => {
	for (const [what, body] of [
		["a token", GOOD],
		["a reply it cannot read", { ...GOOD, expires_at: 5 }],
		["a reply that is the token alone", MINTED],
	] as const) {
		it.effect(`no span holds it after ${what}`, () =>
			Effect.gen(function* () {
				const { spans, tracer } = recording();
				const exit = yield* Effect.exit(
					withApp([{ status: 201, body }], (app) => app.token({ ...CREDENTIALS, installationId: 42 })),
				).pipe(Effect.withTracer(tracer));
				assert.include(
					spans.map((span) => span.name),
					"effected.github.GitHubApp.token",
				);
				for (const span of spans) assert.notInclude(yield* recordedBy(span), MINTED, span.name);
				if (Exit.isSuccess(exit)) assert.strictEqual(Redacted.value(exit.value.token), MINTED);
				else assert.notInclude(everything(exit.cause), MINTED);
			}),
		);
	}

	it.effect("the other requests of the app keep their spans", () =>
		Effect.gen(function* () {
			const { spans, tracer } = recording();
			yield* withApp(
				[
					{ status: 200, body: [{ id: 42 }] },
					{ status: 201, body: GOOD },
				],
				(app) => app.token(CREDENTIALS),
			).pipe(Effect.withTracer(tracer));
			const names = spans.map((span) => span.name);
			assert.include(names, "effected.github.GitHubApp.installations");
			assert.include(names, "effected.github.GitHubClient.paginate");
		}),
	);
});

const failureOf = <A>(exit: Exit.Exit<A, GitHubAppError>): GitHubAppError => {
	if (Exit.isSuccess(exit)) return assert.fail(`expected a failure, got ${inspect(exit.value)}`);
	const [reason] = (exit.cause as Cause.Cause<GitHubAppError>).reasons;
	if (reason?._tag !== "Fail") return assert.fail(`expected a typed failure, got ${everything(reason).slice(0, 300)}`);
	assert.instanceOf(reason.error, GitHubAppError);
	return reason.error;
};

layer(CryptoLive)("GitHubApp and a reply GitHub should not send", (it) => {
	it.effect("token fails as a token error", () =>
		Effect.gen(function* () {
			for (const body of [null, [], "text", 5, {}, { ...GOOD, token: null }, { ...GOOD, expires_at: "soon" }]) {
				const exit = yield* Effect.exit(
					withApp([{ status: 201, body }], (app) => app.token({ ...CREDENTIALS, installationId: 42 })),
				);
				assert.strictEqual(failureOf(exit).kind, "token", inspect(body));
			}
		}),
	);

	it.effect("installations fails as an installation error, whichever entry it is", () =>
		Effect.gen(function* () {
			for (const entry of [null, "text", 5, [], {}, { id: "x" }, { id: null }, { id: 1.5 }]) {
				const exit = yield* Effect.exit(
					withApp([{ status: 200, body: [{ id: 1 }, entry] }], (app) => app.installations(CREDENTIALS)),
				);
				assert.strictEqual(failureOf(exit).kind, "installation", inspect(entry));
			}
		}),
	);

	it.effect("installations fails on a reply that is no list, and token does not call that no installations", () =>
		Effect.gen(function* () {
			for (const body of [null, 5, true, "text", {}, { message: "x" }, { total_count: 1, installations: null }]) {
				const listed = yield* Effect.exit(withApp([{ status: 200, body }], (app) => app.installations(CREDENTIALS)));
				assert.strictEqual(failureOf(listed).kind, "installation", inspect(body));
				const minted = failureOf(yield* Effect.exit(withApp([{ status: 200, body }], (app) => app.token(CREDENTIALS))));
				assert.strictEqual(minted.kind, "installation", inspect(body));
				assert.notInclude(minted.reason, "no installations", inspect(body));
			}
		}),
	);

	it.effect("installations leaves out an account it cannot read", () =>
		Effect.gen(function* () {
			for (const account of [null, "text", 5, { login: 5, id: "x" }]) {
				const [read] = yield* withApp([{ status: 200, body: [{ id: 1, account }] }], (app) =>
					app.installations(CREDENTIALS),
				);
				assert.deepStrictEqual<unknown>({ ...read }, { id: 1 }, inspect(account));
			}
		}),
	);

	it.effect("identity fails as an identity error", () =>
		Effect.gen(function* () {
			for (const body of [null, [], "text", 5, { slug: "my-app" }, { slug: 5, name: "My App" }]) {
				const exit = yield* Effect.exit(withApp([{ status: 200, body }], (app) => app.identity(CREDENTIALS)));
				assert.strictEqual(failureOf(exit).kind, "identity", inspect(body));
			}
		}),
	);

	it.effect("identity fails on an app with no slug, and looks up no user", () =>
		Effect.gen(function* () {
			for (const body of [{ name: "My App" }, { slug: null, name: "My App" }, { slug: "", name: "My App" }]) {
				const script = scriptedFetch([
					{ status: 200, body },
					{ status: 200, body: { id: 7, login: "[bot]" } },
				]);
				const exit = yield* Effect.flatMap(GitHubApp, (app) => app.identity(CREDENTIALS)).pipe(
					Effect.provide(
						GitHubApp.layerWith({ retry: RetryPolicy.none }).pipe(Layer.provide(fetchClient(script.fetch))),
					),
					Effect.exit,
				);
				assert.strictEqual(failureOf(exit).kind, "identity", inspect(body));
				assert.deepStrictEqual(
					script.calls.map((call) => call.path),
					["/app"],
					inspect(body),
				);
			}
		}),
	);

	it.effect("identity omits a bot user it cannot read, and botUser fails on one", () =>
		Effect.gen(function* () {
			const app = { status: 200, body: { slug: "my-app", name: "My App" } };
			for (const body of [null, [], "text", {}, { id: "x", login: "l" }, { id: null, login: "l" }]) {
				const identity = yield* withApp([app, { status: 200, body }], (service) => service.identity(CREDENTIALS));
				assert.deepStrictEqual<unknown>({ ...identity }, { slug: "my-app", name: "My App" }, inspect(body));
				const exit = yield* Effect.exit(
					withApp([{ status: 200, body }], (service) => service.botUser({ slug: "my-app" })),
				);
				assert.strictEqual(failureOf(exit).kind, "identity", inspect(body));
			}
		}),
	);
});
