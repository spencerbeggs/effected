import { sign } from "@effected/crypto/SigV4";

type Input = Parameters<typeof sign>;

// No namespace is in scope here, so the emitted declaration has to reach the errors by a specifier of its own.
export const signed = (request: Input[0], credentials: Input[1]) => sign(request, credentials);
