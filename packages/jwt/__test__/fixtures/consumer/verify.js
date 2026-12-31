// A program that signs a token with a test issuer and verifies it as an ID token through the real resolver, each
// entry the package has taking its part. It prints the subject it read and the reason a wrong audience is refused for.
import { IdTokenClaims, Oidc } from "@effected/jwt";
import * as Jws from "@effected/jwt/Jws";
import { TestIssuer } from "@effected/jwt/testing";
import { SecureRandom, Signature } from "effect/crypto";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Result from "effect/Result";

const CryptoLive = Signature.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto));

const program = Effect.gen(function* () {
	const issuer = yield* TestIssuer.make({ issuer: "https://issuer.test" });
	const token = yield* issuer.sign({ aud: "app", sub: "ada" });
	const verify = (audience) =>
		Oidc.verify(token, { issuer: issuer.issuer, audience, claims: IdTokenClaims.IdTokenClaims }).pipe(
			Effect.provide(issuer.layerResolver),
		);
	const claims = yield* verify("app");
	const refused = yield* Effect.flip(verify("other"));
	const decoded = Result.getOrThrow(Jws.decodeUnverifiedResult(token));
	return { sub: claims.sub, kid: decoded.header.kid, refused: refused.reason };
}).pipe(Effect.provide(CryptoLive));

process.stdout.write(JSON.stringify(await Effect.runPromise(program)));
