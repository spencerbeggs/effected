import { layerStatic } from "@effected/jwt/IdentityToken";
import { fromJwk } from "@effected/jwt/JwtKey";

// No namespace is in scope here, so the emitted declaration has to reach the types by a specifier of its own.
export const identity = layerStatic("token");
export const key = fromJwk({ kty: "RSA" });
