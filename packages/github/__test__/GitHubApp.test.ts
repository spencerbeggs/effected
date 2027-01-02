import { generateKeyPairSync, verify } from "node:crypto";
import { inspect } from "node:util";
import { assert, layer } from "@effect/vitest";
import * as JwtError from "@effected/jwt/JwtError";
import { SpanCapture } from "@effected/testing";
import { Cause, DateTime, Duration, Effect, Exit, Layer, Logger, Option, Redacted, Schema, Tracer } from "effect";
import type { Signature } from "effect/crypto";
import { TestClock } from "effect/testing";
import * as BotIdentity from "../src/BotIdentity.js";
import * as GitHubApp from "../src/GitHubApp.js";
import * as GitHubClient from "../src/GitHubClient.js";
import * as GitHubError from "../src/GitHubError.js";
import * as InstallationTokenStore from "../src/InstallationTokenStore.js";
import * as RetryPolicy from "../src/RetryPolicy.js";
import type * as TokenPermissions from "../src/TokenPermissions.js";
import { CryptoLive } from "./crypto.js";
import type { Reply } from "./fixtures.js";
import { fetchClient, scriptedFetch } from "./fixtures.js";
import { defectMessage } from "./harness.js";

/**
 * A real PKCS#8 RSA key, generated once. The JWT signer performs genuine RS256
 * signing, so there is nothing to stub — and this is what proves the signer
 * works at all, which a stubbed one could not.
 */
const { privateKey } = generateKeyPairSync("rsa", {
	modulusLength: 2048,
	privateKeyEncoding: { type: "pkcs8", format: "pem" },
	publicKeyEncoding: { type: "spki", format: "pem" },
});

const CREDENTIALS = { appId: "Iv1.test", privateKey: Redacted.make(privateKey) };

const NO_RETRY = RetryPolicy.none;

/** An installation-token payload as GitHub sends it. */
const tokenReply = (options: { expiresAt?: string; token?: string } = {}): Reply => ({
	status: 201,
	body: {
		token: options.token ?? "ghs_installation",
		expires_at: options.expiresAt ?? "2099-01-01T00:00:00Z",
		permissions: { contents: "write", metadata: "read" },
	},
});

const withApp = <A, E>(
	replies: ReadonlyArray<Reply>,
	use: (app: GitHubApp.GitHubApp["Service"], script: ReturnType<typeof scriptedFetch>) => Effect.Effect<A, E>,
): Effect.Effect<A, E, Signature.Signature> =>
	Effect.gen(function* () {
		const script = scriptedFetch(replies);
		return yield* Effect.provide(
			Effect.flatMap(GitHubApp.GitHubApp, (app) => use(app, script)),
			GitHubApp.layerWith({ retry: NO_RETRY }).pipe(Layer.provide(fetchClient(script.fetch))),
		);
	});

layer(CryptoLive, { buildPerTest: true })("GitHubApp.token", (it) => {
	it.effect("mints an installation token against a known installation", () =>
		withApp([tokenReply()], (app, script) =>
			Effect.gen(function* () {
				const token = yield* app.token({ ...CREDENTIALS, installationId: 42 });
				assert.strictEqual(Redacted.value(token.token), "ghs_installation");
				assert.strictEqual(token.installationId, 42);
				assert.deepStrictEqual({ ...token.permissions }, { contents: "write", metadata: "read" });
				// One call: a known installation id needs no discovery.
				assert.strictEqual(script.count(), 1);
				assert.include(script.calls[0]?.url ?? "", "/app/installations/42/access_tokens");
			}),
		),
	);

	it.effect("authenticates the mint with a JWT bearer, not a token", () =>
		withApp([tokenReply()], (app, script) =>
			Effect.gen(function* () {
				yield* app.token({ ...CREDENTIALS, installationId: 42 });
				const authorization = script.calls[0]?.headers.authorization ?? "";
				// octokit's auth-token emits `bearer` for a three-segment JWT and
				// `token` otherwise, which is exactly the distinction the app and
				// installation credentials need — so no separate auth strategy exists.
				assert.isTrue(authorization.startsWith("bearer "), authorization);
				assert.lengthOf(authorization.slice("bearer ".length).split("."), 3);
			}),
		),
	);

	it.effect("discovers the installation for an owner", () =>
		withApp(
			[
				{
					status: 200,
					body: [
						{ id: 7, account: { login: "Acme" } },
						{ id: 9, account: { login: "other" } },
					],
				},
				tokenReply(),
			],
			(app, script) =>
				Effect.gen(function* () {
					// Case-insensitive: GitHub's login casing is display casing.
					const token = yield* app.token({ ...CREDENTIALS, owner: "acme" });
					assert.strictEqual(token.installationId, 7);
					assert.include(script.calls[1]?.url ?? "", "/app/installations/7/access_tokens");
				}),
		),
	);

	it.effect("names the available installations when the owner has none", () =>
		withApp([{ status: 200, body: [{ id: 7, account: { login: "acme" } }] }], (app) =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(app.token({ ...CREDENTIALS, owner: "nobody" }));
				assert.strictEqual(error.kind, "installation");
				assert.include(error.reason, "nobody");
				assert.include(error.reason, "acme");
			}),
		),
	);

	it.effect("uses the sole installation when neither id nor owner is given", () =>
		withApp([{ status: 200, body: [{ id: 5, account: { login: "solo" } }] }, tokenReply()], (app) =>
			Effect.gen(function* () {
				const token = yield* app.token(CREDENTIALS);
				assert.strictEqual(token.installationId, 5);
			}),
		),
	);

	it.effect("refuses to guess between several installations", () =>
		withApp(
			[
				{
					status: 200,
					body: [
						{ id: 1, account: { login: "a" } },
						{ id: 2, account: { login: "b" } },
					],
				},
			],
			(app) =>
				Effect.gen(function* () {
					const error = yield* Effect.flip(app.token(CREDENTIALS));
					assert.strictEqual(error.kind, "installation");
					assert.include(error.reason, "2 installations");
				}),
		),
	);

	it.effect("reports no installations honestly", () =>
		withApp([{ status: 200, body: [] }], (app) =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(app.token(CREDENTIALS));
				assert.include(error.reason, "no installations");
			}),
		),
	);

	it.effect("surfaces a mint rejection as a token failure", () =>
		withApp([{ status: 404, body: { message: "Not Found" } }], (app) =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(app.token({ ...CREDENTIALS, installationId: 42 }));
				assert.strictEqual(error.kind, "token");
				assert.strictEqual(error._tag, "GitHubAppError");
			}),
		),
	);

	it.effect("fails as a jwt error on an unusable private key", () =>
		withApp([tokenReply()], (app) =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(
					app.token({ appId: "x", privateKey: Redacted.make("not a key"), installationId: 1 }),
				);
				assert.strictEqual(error.kind, "jwt");
			}),
		),
	);

	it.effect("signs with a PKCS#1 key, the format github.com hands out, and the JWT verifies", () =>
		Effect.gen(function* () {
			const pkcs1 = generateKeyPairSync("rsa", {
				modulusLength: 2048,
				privateKeyEncoding: { type: "pkcs1", format: "pem" },
				publicKeyEncoding: { type: "spki", format: "pem" },
			});
			// The control: this really is the PKCS#1 armour, not PKCS#8 under another name.
			assert.isTrue(pkcs1.privateKey.startsWith("-----BEGIN RSA PRIVATE KEY-----"));
			const nowMillis = 1_800_000_000_000;
			yield* TestClock.setTime(nowMillis);
			yield* withApp([tokenReply()], (app, script) =>
				Effect.gen(function* () {
					yield* app.token({ appId: "Iv1.pkcs1", privateKey: Redacted.make(pkcs1.privateKey), installationId: 42 });
					const authorization = script.calls[0]?.headers.authorization ?? "";
					assert.isTrue(authorization.startsWith("bearer "), authorization);
					const [header = "", payload = "", signature = ""] = authorization.slice("bearer ".length).split(".");
					const signed = verify(
						"RSA-SHA256",
						Buffer.from(`${header}.${payload}`),
						pkcs1.publicKey,
						Buffer.from(signature, "base64url"),
					);
					assert.isTrue(signed, "the JWT signature verifies against the public key");
					// The exact wire shape GitHub accepts: header bytes and claim order are pinned.
					assert.strictEqual(Buffer.from(header, "base64url").toString("utf8"), '{"alg":"RS256","typ":"JWT"}');
					const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
						iss: string;
						iat: number;
						exp: number;
					};
					assert.deepStrictEqual(Object.keys(claims), ["iat", "exp", "iss"]);
					assert.strictEqual(claims.iss, "Iv1.pkcs1");
					assert.strictEqual(claims.exp - claims.iat, 600);
					// Time comes from Clock, so TestClock drives it: iat is backdated 60 s.
					assert.strictEqual(claims.iat, nowMillis / 1000 - 60);
				}),
			);
		}),
	);

	it.effect("signs with a key whose newlines arrive escaped, as from an environment variable", () =>
		Effect.gen(function* () {
			const pkcs1 = generateKeyPairSync("rsa", {
				modulusLength: 2048,
				privateKeyEncoding: { type: "pkcs1", format: "pem" },
				publicKeyEncoding: { type: "spki", format: "pem" },
			});
			const escaped = pkcs1.privateKey.replace(/\n/g, "\\n");
			// The control: one line, every newline spelled as backslash-n.
			assert.notInclude(escaped, "\n");
			yield* withApp([tokenReply()], (app, script) =>
				Effect.gen(function* () {
					yield* app.token({ appId: "Iv1.escaped", privateKey: Redacted.make(escaped), installationId: 42 });
					const authorization = script.calls[0]?.headers.authorization ?? "";
					const [header = "", payload = "", signature = ""] = authorization.slice("bearer ".length).split(".");
					const signed = verify(
						"RSA-SHA256",
						Buffer.from(`${header}.${payload}`),
						pkcs1.publicKey,
						Buffer.from(signature, "base64url"),
					);
					assert.isTrue(signed, "the JWT signature verifies against the public key");
				}),
			);
		}),
	);

	it.effect("refuses an RSA key under 2048 bits and a P-256 key as a jwt failure caused by a key error", () =>
		Effect.gen(function* () {
			const weak = generateKeyPairSync("rsa", {
				modulusLength: 1024,
				privateKeyEncoding: { type: "pkcs1", format: "pem" },
				publicKeyEncoding: { type: "spki", format: "pem" },
			}).privateKey;
			const ec = generateKeyPairSync("ec", {
				namedCurve: "P-256",
				privateKeyEncoding: { type: "pkcs8", format: "pem" },
				publicKeyEncoding: { type: "spki", format: "pem" },
			}).privateKey;
			for (const [name, pem] of [
				["1024-bit PKCS#1", weak],
				["P-256 PKCS#8", ec],
			] as const) {
				const error = yield* withApp([tokenReply()], (app) =>
					Effect.flip(app.token({ appId: "x", privateKey: Redacted.make(pem), installationId: 1 })),
				);
				assert.strictEqual(error.kind, "jwt", name);
				const cause = error.cause;
				assert.instanceOf(cause, JwtError.JwtError, name);
				if (cause instanceof JwtError.JwtError) {
					assert.strictEqual(cause.reason, "key", name);
					// The reason carries the detail alone, with no "JWT key:" prefix stuttered into it.
					assert.strictEqual(error.reason, cause.detail, name);
				}
			}
		}),
	);
});

/** Scope fields the types refuse, as an untyped caller can still pass them. */
const untyped = (fields: Readonly<Record<string, unknown>>): NarrowingFields => fields as NarrowingFields;

type NarrowingFields = Pick<GitHubApp.TokenRequest, "permissions" | "repositories" | "repositoryIds">;

/** What GitHub answers when the installation has not accepted a permission that was asked for. */
const NOT_GRANTED = "The permissions requested are not granted to this installation.";

/** What GitHub answers when the installation has the permission at a lower level than the one asked for. */
const LEVEL_NOT_GRANTED = "The level of access for permissions requested are not granted to this installation.";

layer(CryptoLive, { buildPerTest: true })("GitHubApp.token narrowed to permissions and repositories", (it) => {
	const REQUEST: GitHubApp.TokenRequest = { ...CREDENTIALS, installationId: 42 };

	it.effect("sends each field in the body, under GitHub's names", () =>
		Effect.gen(function* () {
			const cases: ReadonlyArray<readonly [Partial<GitHubApp.TokenRequest>, unknown]> = [
				[{ permissions: { contents: "read" } }, { permissions: { contents: "read" } }],
				[{ repositories: ["Widgets", "gadgets"] }, { repositories: ["Widgets", "gadgets"] }],
				[{ repositoryIds: [7, 9] }, { repository_ids: [7, 9] }],
				// An undefined level counts as left out.
				[untyped({ permissions: { contents: "read", issues: undefined } }), { permissions: { contents: "read" } }],
				[
					{ permissions: { contents: "write", organization_projects: "admin" }, repositories: ["widgets"] },
					{ permissions: { contents: "write", organization_projects: "admin" }, repositories: ["widgets"] },
				],
				[
					{ permissions: { issues: "write" }, repositories: undefined, repositoryIds: [7] },
					{ permissions: { issues: "write" }, repository_ids: [7] },
				],
			];
			for (const [scope, body] of cases) {
				yield* withApp([tokenReply()], (app, script) =>
					Effect.gen(function* () {
						yield* app.token({ ...REQUEST, ...scope });
						assert.strictEqual(script.count(), 1);
						assert.deepStrictEqual(JSON.parse(script.calls[0]?.body ?? "null"), body);
					}),
				);
			}
		}),
	);

	it.effect("sends no body when every field is omitted or undefined", () =>
		Effect.gen(function* () {
			for (const scope of [{}, { permissions: undefined, repositories: undefined, repositoryIds: undefined }]) {
				yield* withApp([tokenReply()], (app, script) =>
					Effect.gen(function* () {
						yield* app.token({ ...REQUEST, ...scope });
						const call = script.calls[0];
						assert.isUndefined(call?.body);
						assert.isUndefined(call?.headers["content-type"]);
						assert.include(call?.url ?? "", "/app/installations/42/access_tokens");
					}),
				);
			}
		}),
	);

	it.effect("refuses an empty scope, and names together with ids, before anything is sent", () =>
		Effect.gen(function* () {
			const refused: ReadonlyArray<readonly [NarrowingFields, string]> = [
				[{ permissions: {} }, "permissions"],
				// A key whose value is undefined is left out of the JSON body, which would then be the empty map.
				[{ permissions: { contents: undefined as unknown as TokenPermissions.PermissionLevel } }, "permissions"],
				[{ repositories: [] }, "repositories"],
				[{ repositoryIds: [] }, "repositoryIds"],
				[{ repositories: ["widgets"], repositoryIds: [7] }, "repositoryIds"],
				...[Number.NaN, Number.POSITIVE_INFINITY, 0, -1, 1.5, 2 ** 53].map(
					(id) => [{ repositoryIds: [7, id] }, "repositoryIds"] as const,
				),
				[{ repositories: ["widgets", ""] }, "repositories"],
				// Values the types refuse, from an untyped caller.
				...[() => "read", null, 1, { level: "read" }].map(
					(level) => [untyped({ permissions: { contents: level } }), "permissions"] as const,
				),
				...[null, "contents", ["contents"], 1].map(
					(value) => [untyped({ permissions: value }), "permissions"] as const,
				),
				...[null, "widgets", { 0: "widgets" }, [undefined], [null], [7]].map(
					(value) => [untyped({ repositories: value }), "repositories"] as const,
				),
				...[null, 7, "7", ["7"], [undefined], [7n]].map(
					(value) => [untyped({ repositoryIds: value }), "repositoryIds"] as const,
				),
			];
			for (const [scope, named] of refused) {
				// By owner, so a check made after the installation is discovered would already have sent a request.
				yield* withApp([{ status: 200, body: [{ id: 7, account: { login: "acme" } }] }, tokenReply()], (app, script) =>
					Effect.gen(function* () {
						const error = yield* Effect.flip(app.token({ ...CREDENTIALS, owner: "acme", ...scope }));
						assert.strictEqual(error._tag, "GitHubAppError");
						assert.strictEqual(error.kind, "token", named);
						const cached = yield* Effect.flip(
							Effect.provide(
								app.cachedToken({ ...CREDENTIALS, installationId: 42, ...scope }),
								InstallationTokenStore.layerTest(),
							),
						);
						assert.strictEqual(cached.reason, error.reason, `${named}: cachedToken refuses it too`);
						assert.include(error.reason, named);
						assert.strictEqual(script.count(), 0, `${named}: nothing may reach the wire`);
					}),
				);
			}
		}),
	);

	it.effect("sends a level this package does not know, for GitHub to decide", () =>
		withApp([tokenReply()], (app, script) =>
			Effect.gen(function* () {
				yield* app.token({ ...REQUEST, ...untyped({ permissions: { contents: "maintain" } }) });
				assert.deepStrictEqual(JSON.parse(script.calls[0]?.body ?? "null"), { permissions: { contents: "maintain" } });
			}),
		),
	);

	it.effect("token and scopedToken mint what was asked for when the request changes during the discovery", () =>
		Effect.gen(function* () {
			const members: ReadonlyArray<
				(
					app: GitHubApp.GitHubApp["Service"],
					request: GitHubApp.TokenRequest,
				) => Effect.Effect<GitHubApp.InstallationToken, GitHubApp.GitHubAppError>
			> = [(app, request) => app.token(request), (app, request) => Effect.scoped(app.scopedToken(request))];
			for (const mint of members) {
				const script = scriptedFetch([
					{
						status: 200,
						body: [
							{ id: 7, account: { login: "acme" } },
							{ id: 9, account: { login: "other" } },
						],
					},
					tokenReply(),
					{ status: 204 },
				]);
				const permissions: Record<string, TokenPermissions.PermissionLevel> = { contents: "read" };
				const repositories = ["a"];
				const request: { -readonly [K in keyof GitHubApp.TokenRequest]: GitHubApp.TokenRequest[K] } = {
					...CREDENTIALS,
					owner: "acme",
					permissions,
					repositories,
				};
				const changing: typeof globalThis.fetch = (input, init) => {
					// The walk is in flight, so the token has not been asked for yet.
					if (script.count() === 0) {
						permissions.contents = "write";
						repositories.push("b");
						request.owner = "other";
						request.appId = "Iv1.other";
						request.repositories = undefined;
					}
					return script.fetch(input, init);
				};
				const token = yield* Effect.provide(
					Effect.flatMap(GitHubApp.GitHubApp, (app) => mint(app, request)),
					GitHubApp.layerWith({ retry: NO_RETRY }).pipe(Layer.provide(fetchClient(changing))),
				);
				assert.strictEqual(token.installationId, 7);
				assert.include(script.calls[1]?.url ?? "", "/app/installations/7/access_tokens");
				assert.deepStrictEqual(JSON.parse(script.calls[1]?.body ?? "null"), {
					permissions: { contents: "read" },
					repositories: ["a"],
				});
				const [, claims = ""] = (script.calls[1]?.headers.authorization ?? "").split(".");
				assert.include(Buffer.from(claims, "base64url").toString("utf8"), '"iss":"Iv1.test"');
			}
		}),
	);

	it.effect("token and scopedToken refuse an installation id that is given and malformed, and send nothing", () =>
		Effect.gen(function* () {
			const members: ReadonlyArray<
				(
					app: GitHubApp.GitHubApp["Service"],
					request: GitHubApp.TokenRequest,
				) => Effect.Effect<GitHubApp.InstallationToken, GitHubApp.GitHubAppError>
			> = [(app, request) => app.token(request), (app, request) => Effect.scoped(app.scopedToken(request))];
			for (const mint of members) {
				for (const id of [null, "42", 0, -1, 1.5, Number.NaN, 2 ** 53]) {
					yield* withApp([tokenReply()], (app, script) =>
						Effect.gen(function* () {
							// An owner is there too: a malformed id is an error, not a reason to look the installation up.
							const request = { ...CREDENTIALS, owner: "acme", installationId: id as number };
							const error = yield* Effect.flip(mint(app, request));
							assert.strictEqual(error.kind, "token", String(id));
							assert.include(error.reason, "installationId", String(id));
							assert.strictEqual(script.count(), 0, String(id));
						}),
					);
				}
			}
		}),
	);

	it.effect("scopedToken narrows too", () =>
		withApp([tokenReply(), { status: 204 }], (app, script) =>
			Effect.gen(function* () {
				yield* Effect.scoped(app.scopedToken({ ...REQUEST, permissions: { contents: "read" } }));
				assert.deepStrictEqual(JSON.parse(script.calls[0]?.body ?? "null"), { permissions: { contents: "read" } });
			}),
		),
	);

	it.effect(
		"a permission the installation lacks, or has at a lower level, fails with kind permission and GitHub's answer as its cause",
		() =>
			Effect.gen(function* () {
				const messages = [NOT_GRANTED, LEVEL_NOT_GRANTED].flatMap((text) => [
					text,
					text.slice(0, -1),
					text.toUpperCase(),
				]);
				for (const message of messages) {
					yield* withApp([{ status: 422, body: { message } }], (app) =>
						Effect.gen(function* () {
							const error = yield* Effect.flip(app.token({ ...REQUEST, permissions: { issues: "write" } }));
							assert.strictEqual(error.kind, "permission", message);
							assert.instanceOf(error.cause, GitHubError.GitHubError);
							if (error.cause instanceof GitHubError.GitHubError) assert.strictEqual(error.cause.status, 422);
						}),
					);
				}
			}),
	);

	it.effect("every other refusal keeps kind token", () =>
		Effect.gen(function* () {
			const others: ReadonlyArray<Reply> = [
				{ status: 422, body: { message: "Validation Failed" } },
				{
					status: 422,
					body: {
						message:
							"There is at least one repository that does not exist or is not accessible to the parent installation.",
					},
				},
				{ status: 422, body: { message: `${NOT_GRANTED} Something else is wrong.` } },
				{ status: 403, body: { message: NOT_GRANTED } },
				{ status: 403, body: { message: LEVEL_NOT_GRANTED } },
				{ status: 403, body: { message: "Resource not accessible by integration" } },
			];
			for (const reply of others) {
				yield* withApp([reply], (app) =>
					Effect.gen(function* () {
						const error = yield* Effect.flip(app.token({ ...REQUEST, permissions: { issues: "write" } }));
						assert.strictEqual(error.kind, "token", JSON.stringify(reply));
					}),
				);
			}
		}),
	);

	it.effect("a rotating layerClient mints the replacement with the same scope", () =>
		Effect.gen(function* () {
			const script = scriptedFetch([
				tokenReply({ expiresAt: "1970-01-01T00:00:00Z", token: "ghs_first" }),
				{ status: 204 }, // revoke of the first
				tokenReply({ token: "ghs_second" }),
				{ status: 200, body: { default_branch: "main" } },
				{ status: 204 }, // revoke on scope close
			]);
			const permissions: Record<string, TokenPermissions.PermissionLevel> = { contents: "read" };
			const repositories = ["widgets"];
			const request: { -readonly [K in keyof GitHubApp.TokenRequest]: GitHubApp.TokenRequest[K] } = {
				...REQUEST,
				permissions,
				repositories,
			};
			yield* Effect.provide(
				Effect.gen(function* () {
					const client = yield* GitHubClient.GitHubClient;
					// The layer is built: what the caller does to its request now is not the client's scope.
					permissions.contents = "write";
					repositories.push("gadgets");
					request.permissions = undefined;
					request.installationId = 7;
					yield* TestClock.adjust(Duration.seconds(1));
					yield* client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" });
				}),
				GitHubApp.layerClient(request, { retry: NO_RETRY }).pipe(Layer.provide(fetchClient(script.fetch))),
			);
			const mints = script.calls.filter((call) => call.url.includes("/access_tokens"));
			for (const mint of mints) assert.include(mint.url, "/app/installations/42/");
			assert.deepStrictEqual(
				mints.map((call) => JSON.parse(call.body ?? "null")),
				[
					{ permissions: { contents: "read" }, repositories: ["widgets"] },
					{ permissions: { contents: "read" }, repositories: ["widgets"] },
				],
			);
		}),
	);

	it.effect("writes neither the scope nor the token to a span or a log", () =>
		Effect.gen(function* () {
			const logged: Array<string> = [];
			const logger = Logger.make((entry) => {
				logged.push(JSON.stringify(entry.message));
			});
			const script = scriptedFetch([tokenReply()]);
			const { spans } = yield* Effect.provide(
				SpanCapture.run(
					Effect.gen(function* () {
						yield* GitHubApp.cachedToken({ ...CREDENTIALS, installationId: 42, repositories: ["secret-widgets"] });
						yield* Effect.logInfo("control");
					}),
				),
				Layer.mergeAll(
					GitHubApp.layerWith({ retry: NO_RETRY }).pipe(Layer.provide(fetchClient(script.fetch))),
					InstallationTokenStore.layerMemory,
					Logger.layer([logger]),
				),
			);
			assert.include(
				spans.map((span) => span.name),
				"effected.github.GitHubApp.cachedToken",
				"control: the spans were captured",
			);
			const written = JSON.stringify([spans.map((span) => [span.name, [...span.attributes]]), logged]);
			assert.include(written, "control");
			assert.notInclude(written, "secret-widgets");
			assert.notInclude(written, "ghs_installation");
		}),
	);

	it.effect("a failed mint writes neither the scope, the token nor the key to a failed span or a log", () =>
		Effect.gen(function* () {
			const failures: ReadonlyArray<readonly [string, Pick<GitHubApp.TokenRequest, "repositoryIds">, Reply]> = [
				["permission", {}, { status: 422, body: { message: NOT_GRANTED } }],
				["another refusal", {}, { status: 403, body: { message: "Resource not accessible by integration" } }],
				["an unreadable token", {}, { status: 201, body: { token: "ghs_installation", expires_at: "never" } }],
				["a refused scope", { repositoryIds: [7] }, tokenReply()],
			];
			// The middle of the PEM body: its armour lines are not secret.
			const keyText = privateKey.split("\n")[5] ?? assert.fail("no PEM body");
			for (const [name, extra, reply] of failures) {
				const started: Array<Tracer.NativeSpan> = [];
				const tracer = Tracer.make({
					span: (options) => {
						const span = new Tracer.NativeSpan(options);
						started.push(span);
						return span;
					},
				});
				const logged: Array<string> = [];
				const logger = Logger.make((entry) => {
					logged.push(inspect([entry.message, entry.cause], { depth: null, showHidden: true }));
				});
				const script = scriptedFetch([reply]);
				yield* Effect.provide(
					Effect.gen(function* () {
						yield* Effect.flip(
							GitHubApp.cachedToken({
								...CREDENTIALS,
								installationId: 42,
								repositories: ["secret-widgets"],
								...extra,
							}),
						);
						yield* Effect.logInfo("control");
					}),
					Layer.mergeAll(
						GitHubApp.layerWith({ retry: NO_RETRY }).pipe(Layer.provide(fetchClient(script.fetch))),
						InstallationTokenStore.layerMemory,
						Logger.layer([logger]),
					),
				).pipe(Effect.withTracer(tracer));
				const failed = started.filter((span) => span.status._tag === "Ended" && Exit.isFailure(span.status.exit));
				assert.include(
					failed.map((span) => span.name),
					"effected.github.GitHubApp.cachedToken",
					`control: ${name} failed inside the span`,
				);
				const written = [
					...logged,
					...started.flatMap((span) => {
						const exit = span.status._tag === "Ended" ? span.status.exit : assert.fail(`${span.name} did not end`);
						const beside = inspect([span.attributes, span.events], { depth: null, showHidden: true });
						// The exit of a request GitHub answered is the answer itself, for every route. This test is about failures.
						return Exit.isSuccess(exit)
							? [beside]
							: [
									beside,
									inspect(exit, { depth: null, showHidden: true }),
									JSON.stringify(exit),
									Cause.pretty(exit.cause),
								];
					}),
				].join("\n");
				assert.include(written, "control");
				assert.include(written, "GitHubAppError", `control: ${name} is in the exit that was searched`);
				for (const secret of ["secret-widgets", "ghs_installation", keyText]) {
					assert.notInclude(written, secret, name);
				}
			}
		}),
	);
});

layer(CryptoLive, { buildPerTest: true })("GitHubAppError.status", (it) => {
	const REQUEST: GitHubApp.TokenRequest = { ...CREDENTIALS, installationId: 42 };
	type Call = (app: GitHubApp.GitHubApp["Service"]) => Effect.Effect<unknown, GitHubApp.GitHubAppError>;

	it.effect("is GitHub's status, for every kind GitHub can answer with a failure", () =>
		Effect.gen(function* () {
			const cases: ReadonlyArray<readonly [GitHubApp.GitHubAppError["kind"], number, string, Call]> = [
				["token", 403, "Resource not accessible by integration", (app) => app.token(REQUEST)],
				["permission", 422, NOT_GRANTED, (app) => app.token(REQUEST)],
				["installation", 401, "Bad credentials", (app) => app.installations(CREDENTIALS)],
				["installation", 502, "Bad gateway", (app) => app.token({ ...CREDENTIALS, owner: "acme" })],
				["identity", 404, "Not Found", (app) => app.identity(CREDENTIALS)],
				["identity", 404, "Not Found", (app) => app.botUser({ slug: "my-app" })],
				["revoke", 401, "Bad credentials", (app) => app.revoke(Redacted.make("ghs_spent"))],
			];
			for (const [kind, status, message, call] of cases) {
				yield* withApp([{ status, body: { message } }], (app) =>
					Effect.gen(function* () {
						const error = yield* Effect.flip(call(app));
						assert.deepStrictEqual([error.kind, error.status], [kind, status]);
						assert.strictEqual(error.message, `GitHub App ${kind} failed: ${message}`);
					}),
				);
			}
		}),
	);

	it.effect("is absent when no failure status came from GitHub", () =>
		Effect.gen(function* () {
			const unreadable: Reply = { status: 201, body: { token: "ghs_x", expires_at: "never" } };
			const cases: ReadonlyArray<readonly [string, GitHubApp.GitHubAppError["kind"], Reply, Call]> = [
				["a refused scope", "token", tokenReply(), (app) => app.token({ ...REQUEST, repositories: [] })],
				["a bad key", "jwt", tokenReply(), (app) => app.token({ ...REQUEST, privateKey: Redacted.make("not a key") })],
				["no installation", "installation", { status: 200, body: [] }, (app) => app.token(CREDENTIALS)],
				["an unreadable token", "token", unreadable, (app) => app.token(REQUEST)],
				["an unreadable user", "identity", { status: 200, body: {} }, (app) => app.botUser({ slug: "my-app" })],
			];
			for (const [name, kind, reply, call] of cases) {
				yield* withApp([reply], (app) =>
					Effect.gen(function* () {
						const error = yield* Effect.flip(call(app));
						assert.strictEqual(error.kind, kind, name);
						assert.notProperty(error, "status", name);
					}),
				);
			}
			const offline = yield* Effect.provide(
				Effect.flip(Effect.flatMap(GitHubApp.GitHubApp, (app) => app.token(REQUEST))),
				GitHubApp.layerWith({ retry: NO_RETRY }).pipe(
					Layer.provide(fetchClient(() => Promise.reject(new TypeError("fetch failed")))),
				),
			);
			assert.strictEqual(offline.kind, "token");
			assert.instanceOf(offline.cause, GitHubError.GitHubError, "control: the failure came from the transport");
			assert.notProperty(offline, "status");
		}),
	);

	it.effect("changes neither the message nor what a log writes", () =>
		Effect.gen(function* () {
			// Made on one line, so that their stacks are the same too.
			const [plain, answered] = [{}, { status: 422 }].map(
				(extra) => new GitHubApp.GitHubAppError({ kind: "token", reason: "no", ...extra }),
			);
			if (plain === undefined || answered === undefined) return assert.fail("two errors");
			assert.strictEqual(answered.status, 422, "control: only one has a status");
			assert.notProperty(plain, "status");
			const write = (error: GitHubApp.GitHubAppError) =>
				Effect.gen(function* () {
					const logged: Array<string> = [];
					const loggers = [Logger.formatJson, Logger.formatLogFmt, Logger.formatSimple].map((format) =>
						Logger.map(format, (line) => {
							logged.push(line);
						}),
					);
					yield* Effect.provide(Effect.logError("mint failed", Cause.fail(error)), Logger.layer(loggers));
					return [error.message, String(error), Cause.pretty(Cause.fail(error)), ...logged];
				});
			const written = yield* write(answered);
			assert.include(written.join("\n"), "GitHub App token failed: no", "control");
			assert.strictEqual(written.length, 6);
			assert.deepStrictEqual(written, yield* write(plain));
		}),
	);
});

layer(CryptoLive, { buildPerTest: true })("GitHubApp.revoke and scopedToken", (it) => {
	it.effect("revokes with a token credential, not a bearer", () =>
		withApp([{ status: 204 }], (app, script) =>
			Effect.gen(function* () {
				yield* app.revoke(Redacted.make("ghs_installation"));
				assert.strictEqual(script.calls[0]?.method, "DELETE");
				assert.include(script.calls[0]?.url ?? "", "/installation/token");
				assert.strictEqual(script.calls[0]?.headers.authorization, "token ghs_installation");
			}),
		),
	);

	it.effect("scopedToken revokes when the scope closes", () =>
		withApp([tokenReply(), { status: 204 }], (app, script) =>
			Effect.gen(function* () {
				yield* Effect.scoped(
					Effect.gen(function* () {
						const token = yield* app.scopedToken({ ...CREDENTIALS, installationId: 42 });
						assert.strictEqual(Redacted.value(token.token), "ghs_installation");
						assert.strictEqual(script.count(), 1, "not revoked while the scope is open");
					}),
				);
				assert.strictEqual(script.count(), 2);
				assert.strictEqual(script.calls[1]?.method, "DELETE");
			}),
		),
	);

	it.effect("a failed revoke does not fail the scope", () =>
		withApp([tokenReply(), { status: 500, body: { message: "boom" } }], (app) =>
			Effect.gen(function* () {
				// Best-effort by design: a token GitHub would not revoke expires on its
				// own within the hour, and failing the caller's program over it is worse.
				yield* Effect.scoped(app.scopedToken({ ...CREDENTIALS, installationId: 42 }));
			}),
		),
	);
});

layer(CryptoLive, { buildPerTest: true })("GitHubApp.identity", (it) => {
	it.effect("resolves slug, name and bot user id", () =>
		withApp(
			[
				{ status: 200, body: { slug: "my-app", name: "My App", id: 1 } },
				{ status: 200, body: { id: 987654, login: "my-app[bot]" } },
			],
			(app, script) =>
				Effect.gen(function* () {
					const identity = yield* app.identity({ ...CREDENTIALS, installationToken: Redacted.make("ghs_x") });
					assert.deepStrictEqual(identity, GitHubApp.Identity.make({ slug: "my-app", name: "My App", userId: 987654 }));
					// The bot-user lookup rejects an app JWT, so it bears the
					// installation token when one is supplied.
					assert.strictEqual(script.calls[1]?.headers.authorization, "token ghs_x");
				}),
		),
	);

	it.effect("degrades to slug and name when the bot user cannot be read", () =>
		withApp(
			[
				{ status: 200, body: { slug: "my-app", name: "My App", id: 1 } },
				{ status: 403, body: { message: "rate limited" } },
			],
			(app) =>
				Effect.gen(function* () {
					const identity = yield* app.identity(CREDENTIALS);
					assert.strictEqual(identity.slug, "my-app");
					assert.strictEqual(identity.userId, undefined);
				}),
		),
	);

	it.effect("surfaces a failure to read the app itself", () =>
		withApp([{ status: 401, body: { message: "Bad credentials" } }], (app) =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(app.identity(CREDENTIALS));
				assert.strictEqual(error.kind, "identity");
			}),
		),
	);
});

layer(CryptoLive, { buildPerTest: true })("GitHubApp.botUser", (it) => {
	it.effect("reads <slug>[bot] bearing the installation token", () =>
		withApp([{ status: 200, body: { id: 987654, login: "my-app[bot]", type: "Bot" } }], (app, script) =>
			Effect.gen(function* () {
				const user = yield* app.botUser({ slug: "my-app", installationToken: Redacted.make("ghs_x") });
				assert.deepStrictEqual(user, GitHubApp.BotUser.make({ id: 987654, login: "my-app[bot]" }));
				assert.strictEqual(script.calls[0]?.path, "/users/my-app[bot]");
				assert.strictEqual(script.calls[0]?.headers.authorization, "token ghs_x");
			}),
		),
	);

	it.effect("runs unauthenticated without a token", () =>
		withApp([{ status: 200, body: { id: 1, login: "my-app[bot]" } }], (app, script) =>
			Effect.gen(function* () {
				yield* app.botUser({ slug: "my-app" });
				assert.isUndefined(script.calls[0]?.headers.authorization);
			}),
		),
	);

	it.effect("a null body fails with kind identity instead of dying", () =>
		withApp([{ status: 200, body: null }], (app) =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(app.botUser({ slug: "my-app" }));
				assert.strictEqual(error.kind, "identity");
			}),
		),
	);

	// identity() degrades the same 403 to a missing userId; botUser must not.
	it.effect("fails with kind identity instead of degrading", () =>
		withApp([{ status: 403, body: { message: "rate limited" } }], (app) =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(app.botUser({ slug: "my-app" }));
				assert.strictEqual(error.kind, "identity");
			}),
		),
	);
});

layer(CryptoLive, { buildPerTest: true })("GitHubApp.layerClient", (it) => {
	const withClientLayer = <A, E>(
		replies: ReadonlyArray<Reply>,
		use: (
			client: GitHubClient.GitHubClient["Service"],
			script: ReturnType<typeof scriptedFetch>,
		) => Effect.Effect<A, E>,
	): Effect.Effect<A, E | GitHubApp.GitHubAppError, Signature.Signature> =>
		Effect.gen(function* () {
			const script = scriptedFetch(replies);
			return yield* Effect.provide(
				Effect.flatMap(GitHubClient.GitHubClient, (client) => use(client, script)),
				GitHubApp.layerClient({ ...CREDENTIALS, installationId: 42 }, { retry: NO_RETRY }).pipe(
					Layer.provide(fetchClient(script.fetch)),
				),
			);
		});

	it.effect("mints on build and authenticates requests with the installation token", () =>
		withClientLayer(
			[tokenReply(), { status: 200, body: { default_branch: "main" } }, { status: 204 }],
			(client, script) =>
				Effect.gen(function* () {
					const repo = yield* client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" });
					assert.strictEqual(repo.default_branch, "main");
					assert.strictEqual(script.calls[1]?.headers.authorization, "token ghs_installation");
				}),
		),
	);

	it.effect("passes apiVersion through to every client it builds", () =>
		Effect.gen(function* () {
			const script = scriptedFetch([tokenReply(), { status: 200, body: { default_branch: "main" } }, { status: 204 }]);
			yield* Effect.provide(
				Effect.flatMap(GitHubClient.GitHubClient, (client) =>
					client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" }),
				),
				GitHubApp.layerClient(
					{ ...CREDENTIALS, installationId: 42 },
					{ retry: NO_RETRY, apiVersion: "2022-11-28" },
				).pipe(Layer.provide(fetchClient(script.fetch))),
			);
			// The mint (as the app) and the read (as the installation) both carry it.
			assert.strictEqual(script.calls[0]?.headers["x-github-api-version"], "2022-11-28");
			assert.strictEqual(script.calls[1]?.headers["x-github-api-version"], "2022-11-28");
		}),
	);

	it.effect("a malformed apiVersion dies at layer construction, before any mint", () =>
		Effect.gen(function* () {
			const script = scriptedFetch([]);
			const exits = [
				yield* Effect.exit(
					Effect.provide(
						Effect.map(GitHubClient.GitHubClient, (client) => client.apiVersion),
						GitHubApp.layerClient({ ...CREDENTIALS, installationId: 42 }, { retry: NO_RETRY, apiVersion: "next" }).pipe(
							Layer.provide(fetchClient(script.fetch)),
						),
					),
				),
				yield* Effect.exit(
					Effect.provide(
						Effect.map(GitHubApp.GitHubApp, () => undefined),
						GitHubApp.layerWith({ apiVersion: "next" }).pipe(Layer.provide(fetchClient(script.fetch))),
					),
				),
			];
			for (const exit of exits) assert.match(defectMessage(exit) ?? "", /apiVersion option must be a calendar version/);
			assert.strictEqual(script.count(), 0);
		}),
	);

	it.effect("the rotating client exposes the version it pins", () =>
		Effect.gen(function* () {
			const script = scriptedFetch([tokenReply(), { status: 204 }]);
			const version = yield* Effect.provide(
				Effect.map(GitHubClient.GitHubClient, (client) => client.apiVersion),
				GitHubApp.layerClient(
					{ ...CREDENTIALS, installationId: 42 },
					{ retry: NO_RETRY, apiVersion: "2022-11-28" },
				).pipe(Layer.provide(fetchClient(script.fetch))),
			);
			assert.strictEqual(version, "2022-11-28");
		}),
	);

	it.effect("revokes the token when the layer's scope closes", () =>
		Effect.gen(function* () {
			const script = scriptedFetch([tokenReply(), { status: 200, body: {} }, { status: 204 }]);
			yield* Effect.provide(
				Effect.flatMap(GitHubClient.GitHubClient, (client) =>
					client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" }),
				),
				GitHubApp.layerClient({ ...CREDENTIALS, installationId: 42 }, { retry: NO_RETRY }).pipe(
					Layer.provide(fetchClient(script.fetch)),
				),
			);
			const last = script.calls[script.count() - 1];
			assert.strictEqual(last?.method, "DELETE", "the layer must not leave live credentials behind");
			assert.include(last?.url ?? "", "/installation/token");
		}),
	);

	it.effect("re-mints a token that has expired, revoking the old one", () =>
		Effect.gen(function* () {
			const expiresAt = DateTime.toDateUtc(DateTime.makeUnsafe(0)).toISOString();
			const script = scriptedFetch([
				tokenReply({ expiresAt, token: "ghs_first" }),
				{ status: 204 }, // revoke of the first
				tokenReply({ expiresAt: "2099-01-01T00:00:00Z", token: "ghs_second" }),
				{ status: 200, body: { default_branch: "main" } },
				{ status: 204 }, // revoke on scope close
			]);
			yield* Effect.provide(
				Effect.gen(function* () {
					const client = yield* GitHubClient.GitHubClient;
					// The first token expired at the epoch, which is where the TestClock
					// starts, so the very next request must rotate.
					yield* TestClock.adjust(Duration.seconds(1));
					yield* client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" });
				}),
				GitHubApp.layerClient({ ...CREDENTIALS, installationId: 42 }, { retry: NO_RETRY }).pipe(
					Layer.provide(fetchClient(script.fetch)),
				),
			);
			assert.strictEqual(
				script.calls[1]?.method,
				"DELETE",
				"the spent token is revoked before the replacement is minted",
			);
			assert.strictEqual(script.calls[3]?.headers.authorization, "token ghs_second");
		}),
	);

	it.effect("rotates once when concurrent requests find the token spent, revoking only the old one", () =>
		Effect.gen(function* () {
			const mints: Array<string> = [];
			const revoked: Array<string> = [];
			const used: Array<string> = [];
			const json = (status: number, body: unknown) =>
				new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
			const fetch: typeof globalThis.fetch = async (input, init) => {
				const request = new Request(input as string, init);
				const authorization = request.headers.get("authorization") ?? "";
				if (request.url.includes("/access_tokens")) {
					const token = `ghs_${mints.length + 1}`;
					mints.push(token);
					// A real delay, so every waiting fiber is parked while the mint is in flight.
					await new Promise((resolve) => setTimeout(resolve, 5));
					const expires_at = mints.length === 1 ? "1970-01-01T00:00:00Z" : "2099-01-01T00:00:00Z";
					return json(201, { token, expires_at, permissions: {} });
				}
				if (request.method === "DELETE") {
					revoked.push(authorization.replace(/^token /, ""));
					return new Response(null, { status: 204 });
				}
				used.push(authorization.replace(/^token /, ""));
				return json(200, { default_branch: "main" });
			};
			yield* Effect.provide(
				Effect.gen(function* () {
					const client = yield* GitHubClient.GitHubClient;
					// The eager token expired at the epoch, where the TestClock starts.
					yield* TestClock.adjust(Duration.seconds(1));
					yield* Effect.all(
						Array.from({ length: 3 }, () => client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" })),
						{ concurrency: "unbounded" },
					);
					assert.deepStrictEqual(mints, ["ghs_1", "ghs_2"], "the eager mint plus exactly one rotation");
					assert.deepStrictEqual(revoked, ["ghs_1"], "only the spent token is revoked while the layer is open");
					assert.deepStrictEqual(used, ["ghs_2", "ghs_2", "ghs_2"], "no request uses a revoked token");
				}),
				GitHubApp.layerClient({ ...CREDENTIALS, installationId: 42 }, { retry: NO_RETRY }).pipe(
					Layer.provide(fetchClient(fetch)),
				),
			);
			assert.deepStrictEqual(revoked, ["ghs_1", "ghs_2"], "release revokes the last token");
		}),
	);

	it.effect("fails layer construction with a GitHubAppError when credentials are bad", () =>
		Effect.gen(function* () {
			const script = scriptedFetch([{ status: 401, body: { message: "Bad credentials" } }]);
			const error = yield* Effect.flip(
				Effect.provide(
					Effect.flatMap(GitHubClient.GitHubClient, (client) =>
						client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" }),
					),
					GitHubApp.layerClient({ ...CREDENTIALS, installationId: 42 }, { retry: NO_RETRY }).pipe(
						Layer.provide(fetchClient(script.fetch)),
					),
				),
			);
			// At construction the caller gets the App error, which says what is
			// actually wrong — not an opaque authorization failure on first use.
			assert.strictEqual(error._tag, "GitHubAppError");
			assert.strictEqual(error.kind, "token");
		}),
	);
});

layer(CryptoLive, { buildPerTest: true })("InstallationToken", (it) => {
	const token = GitHubApp.InstallationToken.make({
		token: Redacted.make("ghs_x"),
		expiresAt: DateTime.makeUnsafe("2026-01-01T00:00:00Z"),
		installationId: 1,
		permissions: { contents: "write" },
	});

	it("is expired once the clock passes its expiry, minus the skew", () => {
		const expiry = DateTime.toEpochMillis(token.expiresAt);
		assert.isFalse(token.isExpired(expiry - 120_000));
		assert.isTrue(token.isExpired(expiry - 30_000), "the skew re-mints before GitHub starts refusing");
		assert.isTrue(token.isExpired(expiry + 1));
	});

	it("honors a caller-supplied skew", () => {
		const expiry = DateTime.toEpochMillis(token.expiresAt);
		assert.isTrue(token.isExpired(expiry - 120_000, Duration.minutes(5)));
	});

	it.effect("encodes to JSON a process boundary can carry", () =>
		Effect.gen(function* () {
			// @effected/github-actions persists this through GITHUB_STATE, which is
			// plaintext by GitHub's protocol — hence the raw string on the wire.
			const encoded = yield* Schema.encodeUnknownEffect(GitHubApp.InstallationToken)(token);
			assert.deepStrictEqual(encoded, {
				token: "ghs_x",
				expiresAt: "2026-01-01T00:00:00.000Z",
				installationId: 1,
				permissions: { contents: "write" },
			});
			const decoded = yield* Schema.decodeUnknownEffect(GitHubApp.InstallationToken)(encoded);
			assert.strictEqual(Redacted.value(decoded.token), "ghs_x");
			assert.isTrue(DateTime.toEpochMillis(decoded.expiresAt) === DateTime.toEpochMillis(token.expiresAt));
		}),
	);

	it("derives the github-actions identity when the app is unidentified", () => {
		assert.deepStrictEqual(token.botIdentity(), BotIdentity.githubActions);
	});

	it("derives the app's identity when it is known", () => {
		const identified = GitHubApp.InstallationToken.make({ ...token, appSlug: "my-app", appUserId: 42 });
		assert.deepStrictEqual(
			identified.botIdentity(),
			BotIdentity.BotIdentity.make({ name: "my-app[bot]", email: "42+my-app[bot]@users.noreply.github.com" }),
		);
	});
});

layer(CryptoLive, { buildPerTest: true })("BotIdentity", (it) => {
	it("builds the full identity from slug and user id", () => {
		const identity = BotIdentity.fromApp({ appSlug: "my-app", appUserId: 42 });
		assert.strictEqual(identity.name, "my-app[bot]");
		assert.strictEqual(identity.email, "42+my-app[bot]@users.noreply.github.com");
	});

	it("omits the numeric prefix when the user id is unknown", () => {
		assert.strictEqual(BotIdentity.fromApp({ appSlug: "my-app" }).email, "my-app[bot]@users.noreply.github.com");
	});

	it("knows the well-known github-actions identity", () => {
		assert.strictEqual(BotIdentity.githubActions.email, "41898282+github-actions[bot]@users.noreply.github.com");
	});

	it("is reachable with no layer, no client and no credentials", () => {
		// The point of moving it off the service shape: a consumer rendering a
		// committer line needs none of the machinery.
		assert.instanceOf(BotIdentity.fromApp({ appSlug: "x" }), BotIdentity.BotIdentity);
	});

	it("renders its own DCO sign-off trailer", () => {
		// Git Data API commits bypass `git commit -s`, so the trailer has no
		// porcelain to come from — and a hand-built one that is subtly wrong
		// surfaces as a red DCO check on someone else's PR. DCO 1.1's exact
		// casing, spacing and angle brackets, from the type that owns the data.
		assert.strictEqual(
			BotIdentity.githubActions.signoff,
			"Signed-off-by: github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>",
		);
		assert.strictEqual(
			BotIdentity.fromApp({ appSlug: "my-app", appUserId: 42 }).signoff,
			"Signed-off-by: my-app[bot] <42+my-app[bot]@users.noreply.github.com>",
		);
	});
});

layer(CryptoLive, { buildPerTest: true })("AppIdentity", (it) => {
	it("derives a bot identity", () => {
		const identity = GitHubApp.Identity.make({ slug: "my-app", name: "My App", userId: 7 });
		assert.strictEqual(identity.botIdentity().email, "7+my-app[bot]@users.noreply.github.com");
	});
});

layer(CryptoLive, { buildPerTest: true })("GitHubApp.makeTest", (it) => {
	it.effect("answers a stubbed member", () =>
		Effect.gen(function* () {
			const double = GitHubApp.makeTest({
				identity: () => Effect.succeed(GitHubApp.Identity.make({ slug: "s", name: "n" })),
			});
			const identity = yield* double.identity(CREDENTIALS);
			assert.strictEqual(identity.slug, "s");
		}),
	);

	it.effect("dies when run on an unstubbed member", () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(GitHubApp.makeTest({}).token(CREDENTIALS));
			assert.match(defectMessage(exit) ?? "", /GitHubApp\.makeTest: token\(\) was called but not stubbed/);
		}),
	);

	it.effect("layerTest provides the double", () =>
		Effect.gen(function* () {
			const observed = yield* Effect.provide(
				Effect.flatMap(GitHubApp.GitHubApp, (app) => app.installations(CREDENTIALS)),
				GitHubApp.layerTest({ installations: () => Effect.succeed([]) }),
			);
			assert.deepStrictEqual(observed, []);
		}),
	);
});

layer(CryptoLive, { buildPerTest: true })("Option is not needed to read a missing installation account", (it) => {
	it.effect("keeps an installation with no account", () =>
		withApp([{ status: 200, body: [{ id: 3, account: null }] }, tokenReply()], (app) =>
			Effect.gen(function* () {
				const all = yield* app.installations(CREDENTIALS);
				assert.strictEqual(all[0]?.id, 3);
				assert.strictEqual(all[0]?.account, undefined);
				assert.isTrue(Option.isNone(Option.fromUndefinedOr(all[0]?.account)));
			}),
		),
	);
});

/** Two installations, the first with an unreadable date, timestamp and account id. */
const LENIENT_PAGE = [
	{
		id: 4,
		suspended_at: "garbage",
		updated_at: 12,
		account: { login: "acme", type: "Organization", id: "not-a-number" },
	},
	{ id: 5, suspended_at: null, account: { login: "other", type: "User", id: 7 } },
];

layer(CryptoLive, { buildPerTest: true })("Installation suspension, account type and id", (it) => {
	it.effect("decodes suspended_at, updated_at and the account's type and id", () =>
		withApp(
			[
				{
					status: 200,
					body: [
						{
							id: 1,
							suspended_at: "2026-10-01T00:00:00Z",
							updated_at: "2026-10-02T12:30:00Z",
							account: { login: "acme", type: "Organization", id: 42 },
						},
						{ id: 2, suspended_at: null, updated_at: "2026-09-01T00:00:00Z", account: null },
					],
				},
			],
			(app) =>
				Effect.gen(function* () {
					const [suspended, active] = yield* app.installations(CREDENTIALS);
					assert.isDefined(suspended);
					assert.isDefined(active);
					if (suspended === undefined || active === undefined) return;

					assert.strictEqual(suspended.account, "acme", "account stays the login string");
					assert.strictEqual(suspended.accountType, "Organization");
					assert.strictEqual(suspended.accountId, 42);
					assert.isTrue(suspended.suspendedAt !== undefined && Option.isSome(suspended.suspendedAt));
					if (suspended.suspendedAt !== undefined && Option.isSome(suspended.suspendedAt)) {
						assert.isTrue(DateTime.isDateTime(suspended.suspendedAt.value));
						assert.strictEqual(DateTime.formatIso(suspended.suspendedAt.value), "2026-10-01T00:00:00.000Z");
					}
					assert.isDefined(suspended.updatedAt);
					if (suspended.updatedAt !== undefined) {
						assert.strictEqual(DateTime.formatIso(suspended.updatedAt), "2026-10-02T12:30:00.000Z");
					}

					// suspended_at: null is an active installation, not an absent field.
					assert.isTrue(active.suspendedAt !== undefined && Option.isNone(active.suspendedAt));
					assert.strictEqual(active.account, undefined);
					assert.strictEqual(active.accountType, undefined);
					assert.strictEqual(active.accountId, undefined);
				}),
		),
	);

	it.effect("leaves suspendedAt and updatedAt absent when the response carries neither key", () =>
		withApp([{ status: 200, body: [{ id: 3, account: null }] }], (app) =>
			Effect.gen(function* () {
				const [only] = yield* app.installations(CREDENTIALS);
				assert.isDefined(only);
				assert.isFalse(only !== undefined && "suspendedAt" in only);
				assert.isFalse(only !== undefined && "updatedAt" in only);
			}),
		),
	);

	it.effect("omits an unreadable field from its installation and still returns every installation", () =>
		withApp([{ status: 200, body: LENIENT_PAGE }], (app) =>
			Effect.gen(function* () {
				const all = yield* app.installations(CREDENTIALS);
				assert.deepStrictEqual(
					all.map((entry) => entry.id),
					[4, 5],
				);
				const [garbled, healthy] = all;
				assert.isFalse(garbled !== undefined && "suspendedAt" in garbled, "the garbage date is omitted");
				assert.isFalse(garbled !== undefined && "updatedAt" in garbled);
				assert.isFalse(garbled !== undefined && "accountId" in garbled, "a non-integer account id is omitted");
				// The fields that did read survive on the same entry.
				assert.strictEqual(garbled?.account, "acme");
				assert.strictEqual(garbled?.accountType, "Organization");
				assert.isTrue(healthy?.suspendedAt !== undefined && Option.isNone(healthy.suspendedAt));
			}),
		),
	);

	it.effect("still mints for an owner when an installation carries an unreadable field", () =>
		withApp([{ status: 200, body: LENIENT_PAGE }, tokenReply()], (app, script) =>
			Effect.gen(function* () {
				const token = yield* app.token({ ...CREDENTIALS, owner: "acme" });
				assert.strictEqual(token.installationId, 4);
				assert.include(script.calls[1]?.url ?? "", "/app/installations/4/access_tokens");
			}),
		),
	);

	it("still builds a test double from an id alone", () => {
		const double = GitHubApp.Installation.make({ id: 7 });
		assert.strictEqual(double.id, 7);
		assert.strictEqual(double.suspendedAt, undefined);
	});

	it.effect("round-trips through JSON with suspendedAt encoded as an ISO string or null", () =>
		Effect.gen(function* () {
			const decoded = yield* Schema.decodeUnknownEffect(GitHubApp.Installation)({
				id: 1,
				suspendedAt: "2026-10-01T00:00:00.000Z",
				updatedAt: "2026-10-02T00:00:00.000Z",
			});
			const encoded = yield* Schema.encodeUnknownEffect(GitHubApp.Installation)(decoded);
			assert.deepStrictEqual(encoded, {
				id: 1,
				suspendedAt: "2026-10-01T00:00:00.000Z",
				updatedAt: "2026-10-02T00:00:00.000Z",
			});
			const active = yield* Schema.decodeUnknownEffect(GitHubApp.Installation)({ id: 2, suspendedAt: null });
			assert.deepStrictEqual(yield* Schema.encodeUnknownEffect(GitHubApp.Installation)(active), {
				id: 2,
				suspendedAt: null,
			});
		}),
	);
});
