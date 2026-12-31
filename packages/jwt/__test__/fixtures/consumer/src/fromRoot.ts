import { IdentityToken, IdTokenClaims, JwksResolver, JwksStore, Jws, Oidc } from "@effected/jwt";
import { Effect, Layer } from "effect";

// No return annotation: the emitted declaration has to name the types itself.
export const verified = Oidc.verify("token", {
	issuer: "https://issuer.example",
	audience: "app",
	claims: IdTokenClaims.IdTokenClaims,
});
export const decoded = Jws.decodeUnverifiedResult("token");
export const resolver = JwksResolver.layer.pipe(Layer.provide(JwksStore.layerMemory));
export const token = Effect.flatMap(IdentityToken.IdentityToken, (identity) => identity.token("app"));
