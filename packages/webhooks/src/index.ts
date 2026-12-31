/**
 * Inbound webhook signature verification, safe for Cloudflare Workers: pure verifiers over a header lookup, the raw
 * body, the receive time and the secret. Every preset takes its HMAC from core's `Mac.Mac` (`effect/crypto`),
 * required in `R`.
 *
 * @packageDocumentation
 */

/** GitHub's `x-hub-signature-256` scheme. */
export * as GitHub from "./GitHub.js";
/** A generic HMAC of the body in a caller-named header. */
export * as HmacHeader from "./HmacHeader.js";
/** Sanity's `sanity-webhook-signature` scheme. */
export * as Sanity from "./Sanity.js";
/** A shared secret sent verbatim in a header, and the attestation of an archived delivery. */
export * as SharedSecret from "./SharedSecret.js";
/** Standard Webhooks, the scheme Svix signs with. */
export * as StandardWebhooks from "./StandardWebhooks.js";
/** Stripe's `stripe-signature` scheme. */
export * as Stripe from "./Stripe.js";
/** The delivery every verifier takes. */
export * as WebhookRequest from "./WebhookRequest.js";
/** Freshness of a timestamp a scheme does not sign in its headers. */
export * as Webhooks from "./Webhooks.js";
/** The one error a verifier fails with. */
export * as WebhookVerificationError from "./WebhookVerificationError.js";
