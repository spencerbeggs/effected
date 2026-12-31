import { SharedSecret, Stripe, WebhookRequest, WebhookVerificationError } from "@effected/webhooks";

// No return annotations: the emitted declarations have to name the request, the results and the errors themselves.
export const verify = (request: WebhookRequest.WebhookRequest) => Stripe.verify(request);
export const replay = (request: WebhookRequest.WebhookRequest) =>
	SharedSecret.verifyAttested(request, { attestation: "x-proof", context: ["a"] });
export const failure = () => WebhookVerificationError.make("Stripe", "malformed");
