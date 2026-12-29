import { readLimited } from "@effected/http/ResponseBody";
import type { HttpClientResponse } from "effect/http";

// No namespace is in scope here, so the emitted declaration has to reach the error by a specifier of its own.
export const read = (response: HttpClientResponse.HttpClientResponse) => readLimited(response, { maxBytes: "1 MiB" });
