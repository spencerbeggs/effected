// The keys of every converted module, and the strings of the public surface that programs match on, each pinned whole.
import { assert, describe, it } from "@effect/vitest";
import { assertSame } from "@effected/testing";
import { Effect, Redacted, Schema } from "effect";
import * as Index from "../src/index.js";
import { expectIssuer } from "../src/internal/callbackIssuer.js";
import { identify } from "../src/internal/identity.js";
import * as internalErrors from "../src/internal/oauthError.js";
import { Reached } from "../src/internal/reached.js";
import * as internalTokenSet from "../src/internal/tokenSet.js";
import * as Browser from "../src/node/Browser.js";
import { LastPageMillis } from "../src/node/internal/callbackServer.js";
import { Platform, SystemRoot } from "../src/node/internal/platform.js";
import { withPreflight } from "../src/node/internal/preflight.js";
import * as LoopbackCallback from "../src/node/LoopbackCallback.js";
import * as Session from "../src/node/Session.js";
import * as TokenStore from "../src/node/TokenStore.js";
import * as Node from "../src/node.js";
import * as OAuthClient from "../src/OAuthClient.js";
import * as OAuthMetadata from "../src/OAuthMetadata.js";
import * as Pkce from "../src/Pkce.js";
import * as TokenSet from "../src/TokenSet.js";
import * as TestAuthServer from "../src/testing/TestAuthServer.js";
import * as Testing from "../src/testing.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

describe("module keys", () => {
	// `OAuthClient.OAuthClient`, `OAuthMetadata.Endpoints`, `Pkce.Pair`, `TokenSet.Stored`, `Session.Session` and each
	// `Options` are types, and no keys.
	for (const [name, module, listed, expected] of [
		[
			"OAuthClient",
			OAuthClient,
			Index.OAuthClient,
			[
				"OAuthExpiredError",
				"OAuthRequestFailedError",
				"OAuthSaveFailedError",
				"callbackIssuer",
				"isRefreshTokenUnspent",
				"make",
			],
		],
		["OAuthMetadata", OAuthMetadata, Index.OAuthMetadata, ["OAuthMetadataError", "discover"]],
		["Pkce", Pkce, Index.Pkce, ["challengeOf", "make", "makeState"]],
		["TokenSet", TokenSet, Index.TokenSet, ["FromStored", "TokenSet", "isExpired"]],
		["Browser", Browser, Node.Browser, ["BrowserError", "open"]],
		["LoopbackCallback", LoopbackCallback, Node.LoopbackCallback, ["CallbackError", "listen"]],
		["Session", Session, Node.Session, ["SignInRequiredError", "make"]],
		[
			"TokenStore",
			TokenStore,
			Node.TokenStore,
			["TokenStore", "TokenStoreError", "layer", "layerFile", "layerKeychain", "layerMemory", "layerTest", "makeTest"],
		],
		["TestAuthServer", TestAuthServer, Testing.TestAuthServer, ["TestAuthServer", "make"]],
	] as const) {
		it(name, () => {
			assert.deepStrictEqual(keys(module), expected);
			assert.strictEqual<unknown>(listed, module);
		});
	}

	it("each entry lists its modules and nothing else", () => {
		assert.deepStrictEqual(keys(Index), ["OAuthClient", "OAuthMetadata", "Pkce", "TokenSet"]);
		assert.deepStrictEqual(keys(Node), ["Browser", "LoopbackCallback", "Session", "TokenStore"]);
		assert.deepStrictEqual(keys(Testing), ["TestAuthServer"]);
	});
});

describe("a part that src/internal declares is one value however it is reached", () => {
	for (const [name, parts] of [
		[
			"OAuthRequestFailedError",
			[
				internalErrors.OAuthRequestFailedError,
				OAuthClient.OAuthRequestFailedError,
				Index.OAuthClient.OAuthRequestFailedError,
			],
		],
		[
			"OAuthMetadataError",
			[internalErrors.OAuthMetadataError, OAuthMetadata.OAuthMetadataError, Index.OAuthMetadata.OAuthMetadataError],
		],
		[
			"isRefreshTokenUnspent",
			[
				internalErrors.isRefreshTokenUnspent,
				OAuthClient.isRefreshTokenUnspent,
				Index.OAuthClient.isRefreshTokenUnspent,
			],
		],
		["TokenSet", [internalTokenSet.TokenSet, TokenSet.TokenSet, Index.TokenSet.TokenSet]],
		["FromStored", [internalTokenSet.FromStored, TokenSet.FromStored, Index.TokenSet.FromStored]],
	] as const) {
		it(name, () => {
			const [declared, ...others] = parts;
			assert.isDefined(declared);
			for (const other of others) assert.strictEqual<unknown>(other, declared);
		});
	}
});

it("the token set's identifier is the one stored schemas and errors hold", () => {
	assert.strictEqual(TokenSet.TokenSet.identifier, "@effected/oauth/TokenSet");
});

// Never called: the compiler alone reads it.
export const storedIsNoCodec = () =>
	// @ts-expect-error `Stored` is the type of what `FromStored` writes, and no value.
	Schema.fromJsonString(TokenSet.Stored);

it("the types of what the root answers and writes have the names it gives them", () => {
	assertSame<Effect.Success<typeof Pkce.make>, Pkce.Pair>();
	assertSame<(typeof TokenSet.FromStored)["Encoded"], TokenSet.Stored>();
});

describe("a key that another installed copy of the package looks for", () => {
	for (const [what, found, key] of [
		["the service TokenStore", TokenStore.TokenStore.key, "@effected/oauth/TokenStore"],
		["the reference Platform", Platform.key, "@effected/oauth/internal/Platform"],
		["the reference SystemRoot", SystemRoot.key, "@effected/oauth/internal/SystemRoot"],
		["the reference LastPageMillis", LastPageMillis.key, "@effected/oauth/internal/LastPageMillis"],
		["the reference Reached", Reached.key, "@effected/oauth/internal/Reached"],
	] as const) {
		it(what, () => assert.strictEqual<string>(found, key));
	}

	const marksOf = (target: object) => Object.getOwnPropertySymbols(target).map((symbol) => Symbol.keyFor(symbol));
	const untouched = Effect.die(new Error("the store was used"));
	const store: TokenStore.Shape = {
		read: untouched,
		write: () => untouched,
		clear: untouched,
		withLock: () => untouched,
		protection: untouched,
	};
	for (const [what, marked, key] of [
		["identity", identify({}, { issuer: "a", clientId: "b" }), "@effected/oauth/identity/1"],
		["callback issuer", expectIssuer({}, "a", true), "@effected/oauth/callback-issuer/1"],
		["preflight", withPreflight(store, Effect.void), "@effected/oauth/preflight/1"],
	] as const) {
		it(`the mark of the ${what}`, () => assert.deepStrictEqual(marksOf(marked), [key]));
	}
});

const message = "what happened";

describe("an error's tag is its class's name and its schema's identifier", () => {
	for (const [name, schema, error] of [
		["OAuthExpiredError", OAuthClient.OAuthExpiredError, OAuthClient.OAuthExpiredError.make({ message })],
		[
			"OAuthRequestFailedError",
			OAuthClient.OAuthRequestFailedError,
			OAuthClient.OAuthRequestFailedError.make({ operation: "refresh", reason: "not_sent", message }),
		],
		[
			"OAuthSaveFailedError",
			OAuthClient.OAuthSaveFailedError,
			OAuthClient.OAuthSaveFailedError.make({
				tokens: TokenSet.TokenSet.make({ accessToken: Redacted.make("test-access") }),
				cause: "disk full",
				message,
			}),
		],
		[
			"OAuthMetadataError",
			OAuthMetadata.OAuthMetadataError,
			OAuthMetadata.OAuthMetadataError.make({ issuer: "https://issuer.example.com", reason: "refused", message }),
		],
		["BrowserError", Browser.BrowserError, Browser.BrowserError.make({ reason: "not_opened", message })],
		[
			"CallbackError",
			LoopbackCallback.CallbackError,
			LoopbackCallback.CallbackError.make({ reason: "timeout", message }),
		],
		["SignInRequiredError", Session.SignInRequiredError, Session.SignInRequiredError.make({ reason: "none", message })],
		["TokenStoreError", TokenStore.TokenStoreError, TokenStore.TokenStoreError.make({ reason: "io", message })],
	] as const) {
		it(name, () => {
			assert.strictEqual<string>(error._tag, name);
			assert.strictEqual(error.name, name);
			assert.strictEqual(schema.name, name);
			assert.strictEqual(schema.identifier, name);
		});
	}
});
