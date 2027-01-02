// A store and a client that are not for the same sign-in: `Session.make` says so before anything is read or sent.
import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import { Cause, Effect, Exit, Redacted } from "effect";
import type { TokenStoreShape } from "../src/node.js";
import { Session, TokenStore } from "../src/node.js";
import * as OAuthClient from "../src/OAuthClient.js";
import type * as OAuthMetadata from "../src/OAuthMetadata.js";
import { TestAuthServer } from "../src/testing.js";
import { CLIENT_ID, ENDPOINTS, ISSUER, RESOURCE } from "./support/client.js";
import type { FileLayer } from "./support/store.js";
import { DIRECTORY, RECORD, makeMachine } from "./support/store.js";

type Identity = Pick<OAuthClient.Options<never, never>, "issuer" | "clientId" | "resource">;

const PLAIN: Identity = { issuer: ISSUER, clientId: CLIENT_ID };
const FULL: Identity = { ...PLAIN, resource: RESOURCE };
/** An issuer whose address holds what no error may show. */
const PRIVATE = "https://person:hunter2@issuer.example.com";

const clientFor = (identity: Identity, endpoints?: OAuthMetadata.Endpoints) =>
	OAuthClient.make({ ...identity, scopes: ["read"], ...(endpoints === undefined ? {} : { endpoints }) }).pipe(
		Effect.provide(TestAuthServer.make({ issuer: identity.issuer }).layer),
	);

const makeWith = <E>(client: OAuthClient.OAuthClient<E>, store: TokenStoreShape) =>
	Effect.exit(Session.make({ client }).pipe(Effect.provideService(TokenStore, store)));

/** The defect's message, or `undefined` for a session that was made. */
const defectOf = <A, E>(exit: Exit.Exit<A, E>): string | undefined => {
	if (Exit.isSuccess(exit)) return undefined;
	assert.isFalse(Exit.hasFails(exit));
	const defect = Cause.squash(exit.cause);
	assert.instanceOf(defect, Error);
	return defect.message;
};

const cases: ReadonlyArray<readonly [what: string, store: Identity, client: Identity, differs: ReadonlyArray<string>]> =
	[
		["the same three", FULL, { ...FULL }, []],
		["no resource on either side", PLAIN, { ...PLAIN }, []],
		["another issuer", FULL, { ...FULL, issuer: PRIVATE }, ["issuer"]],
		["an issuer with a slash more", FULL, { ...FULL, issuer: `${ISSUER}/` }, ["issuer"]],
		["another client id", FULL, { ...FULL, clientId: "other-client" }, ["clientId"]],
		["another resource", FULL, { ...FULL, resource: "https://other.example.com" }, ["resource"]],
		["a resource that the client alone has", PLAIN, FULL, ["resource"]],
		["a resource that the store alone has", FULL, PLAIN, ["resource"]],
		["an empty resource and none", PLAIN, { ...PLAIN, resource: "" }, ["resource"]],
		["all three", FULL, { issuer: PRIVATE, clientId: "other-client" }, ["issuer", "clientId", "resource"]],
	];

describe("Session.make over a store in a file", () => {
	for (const [what, ofStore, ofClient, differs] of cases) {
		it.effect(
			`${what}: ${differs.length === 0 ? "makes a session" : `is a defect that names ${differs.join(", ")}`}`,
			() =>
				Effect.gen(function* () {
					const { store, disk } = yield* makeMachine();
					for (const layer of ["layer", "layerFile", "layerKeychain"] satisfies ReadonlyArray<FileLayer>) {
						const kept = yield* store(layer, ofStore);
						for (const endpoints of [ENDPOINTS, undefined]) {
							const client = yield* clientFor(ofClient, endpoints);
							const exit = yield* makeWith(client, kept);
							const message = defectOf(exit);
							if (differs.length === 0) assert.isUndefined(message);
							else assert.include(message ?? "", `They differ in: ${differs.join(", ")}.`);
							for (const value of ["hunter2", "example.com", "other-client", CLIENT_ID]) {
								assert.notInclude(message ?? "", value);
							}
							// The client was made with it, and is as easily printed.
							assert.notInclude(inspect(client, { depth: null, showHidden: true }), "hunter2");
						}
					}
					// The check and the file's name agree on what one sign-in is.
					yield* (yield* store("layerFile", ofStore)).write(RECORD);
					yield* (yield* store("layerFile", ofClient)).write(RECORD);
					const files = yield* disk.fileSystem.readDirectory(DIRECTORY);
					assert.lengthOf(files, differs.length === 0 ? 1 : 2);
				}),
		);
	}

	it.effect("a copy of the store and one of the client are checked as well", () =>
		Effect.gen(function* () {
			const { store } = yield* makeMachine();
			const other = { ...(yield* store("layerKeychain", FULL)) };
			const client = { ...(yield* clientFor(PLAIN, ENDPOINTS)) };
			assert.include(defectOf(yield* makeWith(client, other)) ?? "", "They differ in: resource.");
			const own = { ...(yield* store("layerFile", PLAIN)) };
			assert.isUndefined(defectOf(yield* makeWith(client, own)));
		}),
	);
});

it.effect("a client with a refresh of its own is still told apart from a store for another client id", () =>
	Effect.gen(function* () {
		const { store } = yield* makeMachine();
		const client = yield* clientFor(PLAIN, ENDPOINTS);
		const wrapped: OAuthClient.OAuthClient = { ...client, refresh: client.refresh };
		const other = yield* store("layerFile", { ...PLAIN, clientId: "other-client" });
		assert.include(defectOf(yield* makeWith(wrapped, other)) ?? "", "They differ in: clientId.");
		assert.isUndefined(defectOf(yield* makeWith(wrapped, yield* store("layerFile", PLAIN))));
	}),
);

describe("Session.make over a store that is for no sign-in of its own", () => {
	it.effect("layerMemory takes any client", () =>
		Effect.gen(function* () {
			const client = yield* clientFor(FULL, ENDPOINTS);
			const exit = yield* Effect.exit(Session.make({ client }).pipe(Effect.provide(TokenStore.layerMemory)));
			assert.isUndefined(defectOf(exit));
		}),
	);

	it.effect("so does a store of the caller's own", () =>
		Effect.gen(function* () {
			const { store } = yield* makeMachine();
			const { read, write, clear, withLock, protection } = yield* store("layerFile", PLAIN);
			const client = yield* clientFor(FULL, ENDPOINTS);
			assert.isUndefined(defectOf(yield* makeWith(client, { read, write, clear, withLock, protection })));
		}),
	);
});

describe("Session.make over a client with no issuer to check a callback against", () => {
	const ISSUER_MARK = Symbol.for("@effected/oauth/callback-issuer/1");
	const wiped = Redacted.make([ISSUER, false]);
	Redacted.wipeUnsafe(wiped);

	for (const [what, change] of [
		[
			"built member by member",
			({ authorizeUrl, exchange, refresh, revoke }: OAuthClient.OAuthClient) => ({
				authorizeUrl,
				exchange,
				refresh,
				revoke,
			}),
		],
		[
			"whose issuer is of another shape",
			(client: OAuthClient.OAuthClient) => ({ ...client, [ISSUER_MARK]: Redacted.make([ISSUER]) }),
		],
		[
			"whose issuer this copy of effect cannot open",
			(client: OAuthClient.OAuthClient) => ({ ...client, [ISSUER_MARK]: wiped }),
		],
	] as const) {
		it.effect(`${what}: is a defect that says how to build one, before the store is used`, () =>
			Effect.gen(function* () {
				for (const endpoints of [ENDPOINTS, undefined]) {
					const client = yield* clientFor({ ...PLAIN, issuer: PRIVATE }, endpoints);
					const untouched = Effect.die(new Error("the store was used"));
					const store: TokenStoreShape = {
						read: untouched,
						write: () => untouched,
						clear: untouched,
						withLock: () => untouched,
						protection: untouched,
					};
					// The control: the client itself and a copy of it make a session over the same store.
					assert.isUndefined(defectOf(yield* makeWith(client, store)));
					assert.isUndefined(defectOf(yield* makeWith({ ...client }, store)));
					const message = defectOf(yield* makeWith(change(client), store)) ?? "";
					assert.include(message, "Session.make: the client names no issuer");
					assert.include(message, "OAuthClient.make");
					assert.include(message, "{ ...client, refresh }");
					assert.notInclude(message, "hunter2");
					assert.notInclude(message, "example.com");
				}
			}),
		);
	}
});
