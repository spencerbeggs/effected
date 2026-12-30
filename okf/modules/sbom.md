---
type: Module
title: sbom
description: The software-supply-chain artifact half of attestation — a CycloneDX 1.6 SBOM, the NTIA report, SLSA provenance and Sigstore DSSE signing.
status: stable
x-okfit-kind: package
resource: ../../packages/sbom
tags:
  - architecture
  - bundle
generated:
  by: "okfit/claude-code"
  at: 2026-12-30T23:40:08Z
x-okfit-integrity:
  generated:
    body: ee7f7141418ac783
---

# sbom

## Purpose

`@effected/sbom` owns the software-supply-chain artifact half of
attestation: producing a CycloneDX 1.6 SBOM, reporting it against the NTIA
minimum elements, modelling in-toto statements and SLSA provenance, and
signing a statement into a Sigstore DSSE bundle. The attestation REST
surface belongs to [`github`](github.md); the mint-sign-build-attest
pipeline is consumer composition; this package owns the artifacts and the
signing.

Two capabilities live in one package and must stay independently
reachable. Generating and validating an SBOM is pure computation over a
manifest. Signing is network-bound cryptography against Fulcio and Rekor.
A consumer that only wants an SBOM must not pull the signing clients into
its bundle, and a consumer that only signs provenance must not pull an
SBOM emitter — see [bundle reachability](#bundle-reachability).

## The dependency decision

No `@sigstore/*` package is a runtime dependency. Signing is the kit's own
code over WebCrypto and core's `HttpClient`: `SigstoreSigner.ts` and, under
`src/internal/`, the ephemeral key, the DSSE encoding, the Fulcio and Rekor
clients and the transport they share. So the package's main entry loads in any
JavaScript runtime that has both. The Sigstore libraries are test-only
devDependencies, which is what the signer is held against: see
[testing](#testing). See
[sbom owns its emitter](../decisions/sbom-owns-its-emitter.md) for the
declined `@cyclonedx/cyclonedx-library` alternative.

Kit edges: [`spdx`](spdx.md) for license identifier-versus-expression
classification on components (never a second SPDX engine), and
[`package-json`](package-json.md) for manifest-derived metadata — imported
as **types only** in the metadata module, so nothing in the emitter's own
graph links `package-json`'s IO. The one runtime link is the entry
point's re-export of `Package`, `Person` and `Repository`, because a
caller assembling components must be able to name its parameter type
without declaring an edge on a package it only touches through this one.
[`crypto`](crypto.md) supplies the digest: `Sha256Digest` is its
`Sha256Hex.Sha256Hex` schema with the `sha256:`-stripping statics added, so upper
case decodes and is lowered at every site (`isValid`, `parseResult`,
`parse` and a schema decode alike), as the kit's other digest sites do,
and a digest `runtimes` or `Fingerprint` computes is the same type.
`crypto` peers only `effect`, so the statement module stays verifier-safe.
[`jwt`](jwt.md) declares the identity contract the signer asks, on its `IdentityToken` subpath,
[`http`](http.md) gives it the capped body read, the outbound metric family
and the client that sends no trace context, and
[`telemetry`](telemetry.md), which itself depends only on `effect`, seals its
spans.
No `github` edge exists in either direction: a `SigstoreBundle` crosses
that seam as a structural JSON value
(`{ mediaType, verificationMaterial, dsseEnvelope }`), `github` types the
parameter structurally, and the consumer wires the two together — the
same call `github` makes for its subject digest versus lockfiles'
integrity hash, a small deliberate duplication in preference to dragging
a package across a seam.

## Module map

Module-per-concept; `packages/sbom/src/index.ts` re-exports only.
`src/internal/` holds the signer's mechanisms and nothing public. The SBOM
half keeps none there: the JSON normalizer sits in the module whose serializer
it is, git-URL normalization belongs to [`package-json`](package-json.md), and
purl encoding is public because a caller assembling its own components or
naming an in-toto subject needs the same encoder.

| Module | Owns | Reaches |
| --- | --- | --- |
| `SbomDocument.ts` | the CycloneDX 1.6 model and its normalizing serializer | spdx |
| `Sbom.ts` | the emitter facade: `generate`, `toJson` (both total), `write` (the package's only IO, over core `FileSystem`) | `SbomDocument.ts` only |
| `SbomMetadataSource.ts` | derivation from a `Package` manifest plus explicit overrides, and the purl encoder | package-json (types) |
| `NtiaReport.ts` | the seven-element report | — |
| `InTotoStatement.ts` | statements, subjects, digests, predicate types | crypto (`Sha256Hex.Sha256Hex`) |
| `SlsaProvenance.ts` | the typed SLSA Provenance v1 predicate and its GitHub-workflow constructor | — |
| `SigstoreBundle.ts` | the DSSE bundle value and its media types | — |
| `SigstoreSigner.ts` | the signer service, its layers, `SigningError` | `jwt/IdentityToken`, telemetry, `src/internal/` |
| `internal/{ecdsa,dsse}.ts` | the ephemeral P-256 key and the DSSE encoding | WebCrypto |
| `internal/{fulcio,rekor}.ts` | the certificate request and the log entry | `internal/send.ts` |
| `internal/{send,metrics}.ts` | the one transport: redirects, redaction, capped reads, retries, metrics | http, `effect/http` |

`Sbom` and `SbomMetadataSource` are static classes with a private
constructor, not `as const` namespace objects, because an `as const`
object's member types are inferred in the built `.d.ts` and lose their
TSDoc; `static readonly` keeps it, with call syntax unaffected
(`Sbom.generate(...)`).

## Assembly is total; only IO can fail

Assembling a document and serializing it are plain functions with no
error channel. A predecessor typed them as effects that could only fail
because a CycloneDX library might throw — a failure mode introduced *by*
the dependency, not the domain. With an owned model whose inputs are
already-validated schema values, neither `generate` nor `toJson` can fail;
only `write` keeps an error channel, because the filesystem has one. Every
error channel is audited for whether it can actually fire: an
`Effect.try` around pure string interpolation in the provenance
constructor, and an NTIA check testing a field the model declares
required, were both deleted for the same reason — a channel that cannot
fire is worse than no channel, because it forces every caller to handle a
case that does not exist.

A license is an **expression** field, and the emitter picks between three
shapes: a catalog identifier emits `{license:{id}}` (the schema constrains
`id` to the SPDX enumeration), a valid expression like `MIT OR
Apache-2.0` emits the schema's one-element `{expression}` tuple, and
anything else (`UNLICENSED`, `SEE LICENSE IN …`) emits a named license.
The branches are exclusive because the expression tuple caps at one
element. This is where the [`spdx`](spdx.md) edge becomes real:
`License.isKnownId` and `SpdxExpression.isValid` decide the branch, never a
local regex.

The purl encoder follows the package-url spec rather than intuition:
`encodeURIComponent(name)` collapses a scope's separating slash, but the
spec's own npm vector is `pkg:npm/%40angular/animation@12.3.1` — the scope
is the purl namespace, its `@` percent-encoded and the slash literal.
Versions pass through verbatim, because every character semver permits is
a legal RFC 3986 path character. Both are pinned against published
vectors.

## What a manifest cannot say

See [what a manifest cannot say](../limitations/what-a-manifest-cannot-say.md).

## The NTIA report

See [the NTIA report is not a gate](../decisions/ntia-report-not-a-gate.md).

## SLSA provenance

The predicate is a typed schema class, not a `Record<string, unknown>`,
and its GitHub-workflow constructor is total. There is no ambient
environment read: the server URL is a required field on the constructor's
input, so the constructor is a pure projection and the ambient read moves
to the caller — see
[`actions-attestation`](../interfaces/actions-attestation.md) for where
that caller lives. The build-type identifier stays in this package,
because it names a provenance shape rather than an Actions runtime
detail, and the constructor's input is a plain record, not a contract
service, since there is nothing to swap and no IO to invert.

The emitted shape is byte-compatible with what the upstream Actions
attestation toolkit produces, pinned by a fixture test with a deep-equal
so an extra field fails as loudly as a missing one — the fixture's claims
deliberately give the workflow ref and the job workflow ref **different**
values, because with them equal a constructor that confuses the two
passes every assertion. One divergence from upstream favours this
package: upstream reads its server URL with no default and writes the
literal string `undefined` into every URL it builds when the variable is
unset.

## Signing and the identity seam

`SigstoreSigner.sign(statement)` is the whole surface: it serializes the
statement, asks for a token, makes an ephemeral key, has Fulcio certify it,
signs the DSSE envelope, records it in Rekor and assembles a v0.3 bundle. The
audience string for Sigstore stays inside this package rather than becoming a
caller parameter, because it is Sigstore's requirement, not the caller's
knowledge. `IdentityToken` is an inverted contract: OIDC token issuance
belongs to the Actions runtime, and this package must not depend on
[`github-actions`](github-actions.md), since that package has external
dependencies with a required `@effect/platform-node` peer and taking the edge
would drag a platform peer into every SBOM consumer. The contract is declared
in [`jwt`](jwt.md) (see
[the OpenID Connect modules](../decisions/oidc-in-jwt.md)), whose
`IdentityToken` subpath imports nothing but `effect`, so this package links
no JWT code by requiring it. `layerStatic` serves a consumer that already
holds a token; `github-actions` ships the implementing layer,
`ActionsIdentityToken` (see
[`actions-attestation`](../interfaces/actions-attestation.md)).

The live layers require `IdentityToken` and core's `HttpClient`, under
[require core in R](../conventions/require-in-r-default.md). The options are
`fulcioBaseUrl` and `rekorBaseUrl` (the public-good instances by default;
staging is `https://fulcio.sigstage.dev` and `https://rekor.sigstage.dev`),
`transparencyLog` (on by default) and `timeout` (60 seconds by default, over
everything from the token request on). With the log off the bundle has no
`tlogEntries` key at all, because protobuf JSON omits empty repeated fields.

`SigningError`'s `kind` is the step that was running: `identity`,
`certificate`, `transparencyLog` or `bundle`. A time limit reached takes that
step's kind, with core's `TimeoutError` as `cause`. There is no
cause-chain-to-string flattener, because `cause: Schema.Defect()` keeps the
failure structurally. A log entry without an inclusion proof fails, since a
v0.3 bundle that holds it does not verify.

### What the transport will not do

A request body holds the identity token (Fulcio) or the whole signed payload
(Rekor), so both clients go through one transport that keeps neither in a
failure. It writes each failure itself, and gives a refusal's body 3 seconds
before reporting the status alone. A refusal's message is dropped when it
repeats the identity token or a whole segment of it (Fulcio), or the signed
payload (Rekor), as text, base64, base64url or hex; a part of a segment, or
another encoding, is not recognized. The transport refuses redirects, sends no
trace context and runs with tracing off, so no core client span holds the
request. It records the
[outbound HTTP metric family](../conventions/observability-standards.md).

Retries cover fast failures: a lost connection, a 5xx, a 408 or a 429 is
retried twice. A hang is ended by `timeout` and is not retried.

### What is checked in the answers

The certificate Fulcio returns must be for the generated key: its DER has to
hold the key's SubjectPublicKeyInfo, and it is capped at 16 KiB. This is a
byte search and not an X.509 parse. The log entry Rekor returns is not matched
to the envelope that was sent, as in `@sigstore/sign`; a verifier catches a
mismatch.

The redirect rule has two limits a caller can cross, and the signer's TSDoc
states both: a client wrapped in core's `HttpClient.followRedirects`, and
`fetch` options given to the client's layer alone.

## The attestation seam

This package produces a signed bundle; `github`'s attestation surface
accepts one. If `github` typed that parameter as this package's class,
`github` would depend on `sbom`; if this package performed the upload,
`sbom` would depend on `github`. Both are avoided because the bundle
crossing the seam is a serialized JSON value with a stable published
shape.

## Bundle reachability

The invariant: an SBOM-only consumer must not reach the signing clients, and a
signing-only consumer must not reach the SBOM emitter. Three mechanisms
hold it, in order of how load-bearing they are:

1. **One public module reaches the clients** — `SigstoreSigner.ts` — and
   nothing in the document, emitter, report, metadata or provenance
   modules names it, transitively or otherwise.
2. **Free-standing named exports, never a namespace object** — see
   [no barrel re-exports](../conventions/no-barrel-re-exports.md). A
   `Sbom = { generate, sign }` convenience object would make every SBOM
   consumer reachable to Fulcio's client, silently.
3. **A reachability test with a control** —
   `packages/sbom/__test__/reachability.test.ts` walks the runtime import
   graph of `src` statically and asserts that no pure module reaches
   `effect/http` or the transport, **and** that the signer does, so the suite
   can fail. It also holds that no module under `src` imports `@sigstore/*`
   or a `node:` module. See
   [the bundle-reachability suite convention](../conventions/bundle-reachability-suite.md).

[`github-actions`](github-actions.md) depends on this package for the
predicate `ActionsProvenance` builds (see
[`actions-attestation`](../interfaces/actions-attestation.md)), which reaches
no signer, so it installs this package's kit dependencies and no Sigstore
library.

The reachability walker in this package's test suite strips **line**
comments before block comments, deliberately: the reverse order lets a
`/*`-containing token inside prose, such as `` `@sigstore/*` ``, open a
phantom block comment that deletes everything up to the next doc comment,
imports included — reported as a module that imports `effect` appearing to
import nothing.

## Testing

`@effect/vitest`, `it.effect`, `assert.*` — never `expect`.

The signer is held against the library it does not depend on, at test time
only. `__test__/support/sigstore-harness.ts` serves Fulcio and Rekor on
`127.0.0.1` with `@sigstore/mock`'s certificate authority and logs.
`SigstoreSigner.parity.test.ts` signs one statement with `@sigstore/sign` and
with the kit and compares request bodies and bundles as text, masking a value
only when it equals what that signing's own exchange says it should be, and
then judges the bundles with `@sigstore/verify`. Both halves are needed: the
signatures are masked in the comparison, so only the verifier sees what was
signed. A recorded entry of Sigstore's public log covers the long inclusion
proof a local log cannot make.

`SigstoreSigner`'s own test double dies **when run** unstubbed (calling
`sign` only builds the effect; the defect is in its `Exit`), because a
fabricated bundle would be a signature-shaped lie. CycloneDX
conformance is pinned against the published JSON schema, vendored as a
test fixture at `packages/sbom/__test__/fixtures/bom-1.6.SNAPSHOT.schema.json`,
so declining the object-model library costs no conformance confidence.
The NTIA suite's discriminating direction is the negative case: a
validator that returns satisfied unconditionally passes every positive
test. `SigstoreSigner.staging.e2e.test.ts` signs against Sigstore *staging* to
catch upstream protocol drift. It proves acceptance by Fulcio and Rekor and
does not verify the bundle, and it is skipped unless `SIGSTORE_STAGING_E2E=1`
and `SIGSTORE_STAGING_OIDC_TOKEN` are both set. No secrets appear in spans or failures:
the identity token stays `Redacted` until the Fulcio client opens it, for the
subject the proof of possession signs, the request body, and the check of a
refusal's text.

## Deliberately not here

- A CycloneDX object-model dependency, and the lazy-import cache that
  existed to defer its optional peers — see
  [sbom owns its emitter](../decisions/sbom-owns-its-emitter.md).
- In-flight sibling merge semantics: a package depending on a sibling
  released in the same wave and therefore absent from the registry is a
  release-planning decision, not an SBOM one — the caller assembles the
  component list, and [`workspaces`](workspaces.md) already knows the
  release set.
- OIDC token issuance and JWT claim decoding — both belong beside the
  runner that issues the token, in
  [`github-actions`](github-actions.md).
- Archive production: attestation's subject is a digest of an artifact
  that already exists, so this package hashes a file and never creates
  one. The trigger for a future archive-producing package is a consumer
  needing the kit to produce the artifact whose digest it attests,
  reproducibly, so two builds agree.
- A CycloneDX dependency graph: the flat component list plus a declared
  root satisfies the NTIA element, and no consumer has asked for a
  transitive graph.
