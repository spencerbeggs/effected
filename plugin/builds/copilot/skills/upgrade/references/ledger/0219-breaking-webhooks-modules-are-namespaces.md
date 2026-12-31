---
id: "0219"
title: "webhooks: one namespace per module, the verified and options types move into their modules and Webhooks.DEFAULT_TOLERANCE is Webhooks.defaultTolerance"
kind: breaking
shows: typed
applies:
  "@effected/webhooks": ">=0.10.0"
detect: ["(^|[^A-Za-z0-9_])Webhooks\\.DEFAULT_TOLERANCE([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_.])WebhookVerificationError\\.make\\([[:space:]]*\\{", "(^|[^A-Za-z0-9_])WebhookVerificationError\\.of\\(", "(import|export).*[^A-Za-z0-9_]+(HmacHeaderOptions|SharedSecretOptions|SharedSecretAttestOptions|SharedSecretAttestedOptions|SanityVerified|StripeVerified|StandardWebhooksVerified|FreshnessOptions|AttestationContextError|WebhookPreset|WebhookVerificationReason)[^A-Za-z0-9_].*from[[:space:]]+[\"']@effected/webhooks[\"']", "^[[:space:]]*(type[[:space:]]+)?(HmacHeaderOptions|SharedSecretOptions|SharedSecretAttestOptions|SharedSecretAttestedOptions|SanityVerified|StripeVerified|StandardWebhooksVerified|WebhookPreset|WebhookVerificationReason),?[[:space:]]*$"]
exclude: ["*.md"]
---

- `@effected/webhooks` exports nine namespaces, `GitHub`, `HmacHeader`, `Sanity`, `SharedSecret`, `StandardWebhooks`, `Stripe`, `WebhookRequest`, `WebhookVerificationError` and `Webhooks`, from the root and from the subpaths of the same names. Check the names against the installed `.d.ts`.
- Every `verify`, `SharedSecret.attest`, `SharedSecret.verifyAttested`, `SharedSecret.ATTESTATION_TAG` and `Webhooks.checkFreshness` keeps its spelling, its arguments and its behaviour.
- Old name to new name:

| Old | New |
| --- | --- |
| `GitHub`, `HmacHeader`, `Sanity`, `SharedSecret`, `StandardWebhooks`, `Stripe`, `Webhooks` (classes of statics) | namespaces of the same names |
| `HmacHeaderOptions` | `HmacHeader.Options` |
| `SanityVerified` | `Sanity.Verified` |
| `StripeVerified` | `Stripe.Verified` |
| `StandardWebhooksVerified` | `StandardWebhooks.Verified` |
| `SharedSecretOptions` | `SharedSecret.Options` |
| `SharedSecretAttestOptions` | `SharedSecret.AttestOptions` |
| `SharedSecretAttestedOptions` | `SharedSecret.VerifyAttestedOptions` |
| `AttestationContextError` | `SharedSecret.AttestationContextError` |
| `WebhookRequest` (the type) | `WebhookRequest.WebhookRequest` |
| `FreshnessOptions` | `WebhookRequest.FreshnessOptions` |
| `WebhookVerificationError` (the class, as a type or with `instanceof`) | `WebhookVerificationError.WebhookVerificationError` |
| `WebhookVerificationError.make({ reason, preset })`, `WebhookVerificationError.fields` | `WebhookVerificationError.WebhookVerificationError.make(...)`, `.WebhookVerificationError.fields` |
| `WebhookVerificationError.of(preset, reason, detail)` | `WebhookVerificationError.make(preset, reason, detail)` |
| `WebhookVerificationReason` | `WebhookVerificationError.Reason` |
| `WebhookPreset` | `WebhookVerificationError.Preset` |
| `Webhooks.DEFAULT_TOLERANCE` | `Webhooks.defaultTolerance` |

- Error `_tag`s are unchanged, so a `catchTag("WebhookVerificationError", ...)` or `catchTag("AttestationContextError", ...)` stays as it is.
- No pattern finds `WebhookRequest` or `WebhookVerificationError` used as a type, a schema or with `instanceof`; `WebhookVerificationError.fields` or another inherited member of the class; `new WebhookVerificationError({ ... })`, now `new WebhookVerificationError.WebhookVerificationError({ ... })`; `FreshnessOptions` or `AttestationContextError` alone on a line of an import of several lines; several names on one line of an import of several lines; a dynamic `import()` of the package; or a name read through a namespace import of the root (`Webhook.StripeVerified`, now `Webhook.Stripe.Verified`). The typecheck reports each one.
- The second pattern also matches correct code that imports the class by name from its subpath, `import { WebhookVerificationError } from "@effected/webhooks/WebhookVerificationError"`, where `WebhookVerificationError.make({ ... })` is the class's own `make`. Leave such a hit.
- A test that replaces one member with `vi.spyOn(SharedSecret, "verify")` or another spy on these no longer works on a module. Use `vi.mock("@effected/webhooks/SharedSecret", { spy: true })`, which spies on the copy that a caller importing that subpath sees.
- Under esbuild, import the module subpath to drop the members you do not use.
