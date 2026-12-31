import { verify } from "@effected/webhooks/Sanity";
import type { WebhookRequest } from "@effected/webhooks/WebhookRequest";

// No namespace is in scope here, so the emitted declaration has to reach the result and the error by itself.
export const read = (request: WebhookRequest) => verify(request);
