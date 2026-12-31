import { assert, describe, it } from "@effect/vitest";
import * as IdentityToken from "../src/IdentityToken.js";
import * as IdTokenClaims from "../src/IdTokenClaims.js";
import * as Index from "../src/index.js";
import * as Jwk from "../src/Jwk.js";
import * as JwksResolver from "../src/JwksResolver.js";
import * as JwksStore from "../src/JwksStore.js";
import * as Jws from "../src/Jws.js";
import * as Jwt from "../src/Jwt.js";
import * as JwtError from "../src/JwtError.js";
import * as JwtKey from "../src/JwtKey.js";
import * as Oidc from "../src/Oidc.js";
import * as Testing from "../src/testing.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

describe("the module surfaces", () => {
	it("each module exports its members", () => {
		assert.deepStrictEqual(keys(IdentityToken), [
			"IdentityToken",
			"IdentityTokenError",
			"layerStatic",
			"layerTest",
			"makeTest",
		]);
		assert.deepStrictEqual(keys(IdTokenClaims), ["IdTokenClaims"]);
		assert.deepStrictEqual(keys(Jwk), ["Jwk", "Jwks"]);
		assert.deepStrictEqual(keys(JwksResolver), ["JwksResolver", "forIssuer", "layer", "layerUncoalesced", "layerWith"]);
		assert.deepStrictEqual(keys(JwksStore), ["JwksStore", "layerMemory"]);
		assert.deepStrictEqual(keys(Jws), ["JoseHeader", "decodeUnverifiedResult", "sign", "verify"]);
		assert.deepStrictEqual(keys(Jwt), ["RegisteredClaims", "sign", "verify"]);
		assert.deepStrictEqual(keys(JwtError), ["JwtError", "Reason", "make"]);
		assert.deepStrictEqual(keys(JwtKey), ["fromJwk", "fromPkcs8Pem", "generate", "verificationOf"]);
		assert.deepStrictEqual(keys(Oidc), ["decodeUnverified", "verify"]);
	});

	it("the index lists the ten modules", () => {
		const modules = {
			IdTokenClaims,
			IdentityToken,
			Jwk,
			JwksResolver,
			JwksStore,
			Jws,
			Jwt,
			JwtError,
			JwtKey,
			Oidc,
		};
		const listed: Readonly<Record<string, unknown>> = { ...Index };
		assert.deepStrictEqual(keys(listed), keys(modules));
		for (const [name, module] of Object.entries(modules)) assert.strictEqual(listed[name], module, name);
	});

	it("./testing lists the test issuer", () => {
		assert.deepStrictEqual(keys(Testing), ["TestIssuer"]);
		assert.deepStrictEqual(keys(Testing.TestIssuer), ["make", "rotate"]);
	});

	it("Jwt.sign is Jws.sign under the JWT name, not a second implementation", () => {
		assert.strictEqual(Jwt.sign, Jws.sign);
	});
});

describe("the identifiers a program can have stored or matched", () => {
	it("keeps the resolver and store keys, and names the identity contract's after this package", () => {
		assert.strictEqual(JwksResolver.JwksResolver.key, "@effected/jwt/JwksResolver");
		assert.strictEqual(JwksStore.JwksStore.key, "@effected/jwt/JwksStore");
		assert.strictEqual(IdentityToken.IdentityToken.key, "@effected/jwt/IdentityToken");
	});

	it("names each error's identifier and tag after its class", () => {
		assert.strictEqual(JwtError.JwtError.identifier, "JwtError");
		assert.strictEqual(JwtError.make("expired", "d")._tag, "JwtError");
		assert.strictEqual(IdentityToken.IdentityTokenError.identifier, "IdentityTokenError");
		assert.strictEqual(new IdentityToken.IdentityTokenError({ audience: "a", cause: "c" })._tag, "IdentityTokenError");
	});

	it("make omits an absent kid and cause and keeps given ones", () => {
		const bare = JwtError.make("expired", "too late");
		assert.isFalse("kid" in bare);
		assert.isFalse("cause" in bare);
		assert.strictEqual(bare.message, "JWT expired: too late");
		const full = JwtError.make("unknownKid", "none", { kid: "k", cause: "c" });
		assert.strictEqual(full.kid, "k");
		assert.strictEqual(full.cause, "c");
	});
});
