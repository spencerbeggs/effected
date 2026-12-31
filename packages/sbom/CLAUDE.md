# @effected/sbom

Software-supply-chain artifacts: a CycloneDX 1.6 SBOM, the NTIA minimum-elements
report, in-toto statements and SLSA provenance, and Sigstore DSSE signing.
Phase 4 of the GitHub/Actions split — the middle piece of the old `Attest` knot,
whose other two are `@effected/github`'s `Attestation` (the REST surface) and
consumer composition (the pipeline).

**Design doc:** `@./okf/modules/sbom.md`

## Dependencies and IO

No `@sigstore/*` package is a runtime dependency. Signing is the kit's own code
over WebCrypto and core's `HttpClient`, in `SigstoreSigner.ts` and
`src/internal/`: the ephemeral key (`ecdsa.ts`), the DSSE encoding
(`dsse.ts`), the Fulcio and Rekor clients (`fulcio.ts`, `rekor.ts`) and the
one transport they share (`send.ts`, `metrics.ts`). `@sigstore/sign`,
`@sigstore/bundle`, `@sigstore/verify` and `@sigstore/mock` are
**devDependencies**: the tests compare against the library and verify with it,
and nothing under `src/` may import them (`reachability.test.ts`).

| Edge | Why |
| --- | --- |
| `@effected/jwt` (`workspace:^`), its `IdentityToken` subpath alone | `IdentityToken`, the contract the signer asks for a token |
| `@effected/http` (`workspace:^`) | the capped body read, the outbound metric family, no trace context |
| `@effected/telemetry` (`workspace:^`) | the sealed spans |
| `@effected/spdx` (`workspace:^`) | license identifier vs expression, on components |
| `@effected/crypto` (`workspace:^`) | `Sha256Digest` is its `Sha256Hex.Sha256Hex`: upper case lowered at every site, schema decode included |
| `@effected/package-json` (`workspace:^`) | manifest-derived metadata (**type-only** in `src/`; `Package` / `Person` / `Repository` re-exported from the entry point) |
| `effect` (peer) | core |

**`@cyclonedx/cyclonedx-library` is deliberately absent** — 6.6 MB with seven
optional peer dependencies for ~10 used symbols, all of them an object model and
a JSON normalizer. The parts that earn the weight (XML, ajv validation, SPDX
expression parsing) are exactly the parts an emitter never calls, and its
`spdx-expression-parse` peer would have installed a second SPDX engine beside
our own. Reversal triggers, recorded: CycloneDX **XML** output, or *consuming
and validating* third-party BOMs. Neither is anyone's need today.

**No `@effected/github` edge, in either direction.** A `SigstoreBundle` crosses
that seam as a structural JSON value (`{ mediaType, verificationMaterial,
dsseEnvelope }`); github types the parameter structurally and the consumer wires
the two together.

## Two capabilities, and the wall between them

Emitting an SBOM is pure computation over a manifest. Signing is network-bound
cryptography. **A consumer that only wants an SBOM must not reach the signing
clients**, and that constraint drives the module split more than anything else.

`__test__/reachability.test.ts` walks the runtime import graph and asserts it,
with a control (the signer *does* reach the clients and `effect/http`) so the
suite can fail. The entry point legitimately reaches the signer — it re-exports
it — and the test says so rather than pretending otherwise; the property that
matters is that every pure module is reachable **without** it. The same suite
holds that no module under `src/` imports `@sigstore/*` or a `node:` module.

**Never introduce a namespace object** — a `Sbom = { generate, sign }`
convenience would make every SBOM consumer reachable to Fulcio's client,
silently. This is the [config-file codec rule](../config-file/CLAUDE.md).

## Source modules

- `SbomDocument.ts` — the owned CycloneDX 1.6 model and the JSON normalizer.
  **1.6 only**: no 1.5 path, no dual-emission branch, no version option.
- `Sbom.ts` — `generate` / `toJson` (both **total**, plain functions) and
  `write` (the package's only IO, over core `FileSystem`).
- `SbomMetadataSource.ts` — manifest → CycloneDX derivation: `npmPurl`,
  `componentFor`, `rootComponent`, `externalReferences`, `fromPackage`,
  `formatCopyright`, `merge`.

`Sbom` and `SbomMetadataSource` are static classes with a private constructor,
not `as const` namespace objects — an `as const` object's member types are
inferred in the built `.d.ts` and lose their TSDoc; `static readonly` keeps
it. Call syntax is unaffected (`Sbom.generate(...)`), and the conversion
stayed within each file — no new imports, so the reachability wall holds.

- `NtiaReport.ts` — the seven minimum elements as a report.
- `InTotoStatement.ts` — `Sha256Digest`, `InTotoSubject`, `InTotoStatement`.
  `Sha256Digest` is crypto's `Sha256Hex.Sha256Hex` (a copy made with `.annotate({})`, so
  the statics never land on crypto's exported schema) plus statics that strip
  `sha256:`. The module reaches `effect` and `@effected/crypto` only, which
  the reachability suite pins.
- `SlsaProvenance.ts` — the typed SLSA Provenance v1 predicate.
- `SigstoreBundle.ts` — the bundle value and the media-type constants. Reaches
  `effect` alone.
- `SigstoreSigner.ts` — the service, its layers, `SigningError`. The **only**
  module outside `src/internal/` that reaches the signing clients.
- The inverted OIDC contract, `IdentityToken`, lives in `@effected/jwt/IdentityToken` and is
  **not** re-exported here; the signer imports it from there.

## The signer

- `SigstoreSigner.layer` and `.layerWith` require `IdentityToken.IdentityToken | HttpClient`.
- `SigstoreSignerOptions` is `fulcioBaseUrl`, `rekorBaseUrl`, `transparencyLog`
  (default `true`) and `timeout` (default 60 seconds, over everything from the
  token request on). Staging is `https://fulcio.sigstage.dev` and
  `https://rekor.sigstage.dev`.
- **A request body holds the token (Fulcio) or the whole payload (Rekor).** So
  no failure keeps an `HttpClientError`, a defect of the transport or a
  refusal's text unchecked: `send.ts` writes each failure itself and gives a
  refusal's body 3 seconds, after which the status stands alone. A refusal's
  message is dropped when it repeats the identity token or a whole segment of
  it (Fulcio), or the signed payload (Rekor), as text, base64, base64url or
  hex. A part of a segment, or another encoding, gets through.
- Retries cover fast failures: a lost connection, a 5xx, a 408 or a 429 is
  retried twice. A hang is ended by `timeout` and is not retried.
- The leaf certificate must hold the generated key's DER
  SubjectPublicKeyInfo and be at most 16 KiB. That is a byte search, not an
  X.509 parse, so a stand-in certificate in a test must embed the key.
- The entry Rekor returns is **not** matched to the envelope that was sent, as
  in `@sigstore/sign`. A verifier catches a mismatch.
- Slashes at the end of the two base URLs are dropped.
- Redirects are refused: a followed 307 would send the body on. Core's
  `HttpClient.followRedirects` wrapper defeats that, and so would
  `FetchHttpClient.RequestInit` given to the client's layer alone, which the
  per-request value replaces.
- Both requests run with tracing off (core's client span ends holding the
  request) and send no trace context. They record
  `effected.sbom.http.requests`, `.duration` and `.retries`.

## The things that will bite you

### Three error channels the port deleted, and why they could not fire

`Sbom.generate` and `Sbom.toJson` were `Effect<_, SbomError>` with
`reason: "build" | "serialize"` — failures that existed only because the
CycloneDX library might throw. `SlsaError { reason: "env" }` guarded string
interpolation over already-present claims. The NTIA "dependency relationship"
check was `sbom.components !== undefined` against a **required** field.

Owned models over validated `Schema.Class` values cannot fail, so those are
plain functions now. `write` keeps an error channel because the filesystem has
one. **When porting anything else from that source package, audit every error
channel for whether it can actually fire** — three in one package is a pattern.

### A license is an EXPRESSION field, and CycloneDX renders three shapes

`MIT`, `MIT OR Apache-2.0` and `UNLICENSED` are all legal `package.json`
licenses and all serialize differently: `{license:{id}}` only for a catalog
identifier (the schema constrains `id` to the SPDX enumeration), a one-element
`[{expression}]` tuple for an expression, `{license:{name}}` for anything else.
Emitting every value as an `id` produces a document that looks right and fails
validation — which the first cut did. The id-versus-expression question is
`@effected/spdx`'s (`License.isKnownId`, `SpdxExpression.isValid`), **never** a local
regex.

### The purl is `pkg:npm/%40scope/name@version`

The scope is the purl **namespace**: the `@` is percent-encoded, the separating
slash stays literal. `encodeURIComponent(name)` — what the predecessor did —
collapses that slash to `%2F` and parses back as a namespace-less name. Pinned
against the package-url spec's own roundtrip vector.

### Nothing reads an ambient clock or environment

`formatCopyright` takes the year as an argument (the predecessor defaulted to
`new Date().getFullYear()`, which made it untestable). `SbomMetadata.timestamp`
is supplied by the caller. `GitHubWorkflowProvenance.serverUrl` is a required
field — upstream `@actions/attest` reads `process.env.GITHUB_SERVER_URL` with
**no default**, so an unset variable writes the literal string `undefined` into
every URL it builds. A test sets that variable to a decoy and asserts the output
does not move.

### `SbomMetadataSource` imports `Package` as a TYPE only

A value import would put `@effected/package-json` — and its `FileSystem` IO
module — on the runtime graph of a package whose SBOM half is otherwise pure.
The reachability suite asserts the resulting edge set exactly, so a stray value
import fails there rather than in a consumer's bundle.

`src/index.ts` does re-export `Package`, `Person` and `Repository` as values,
and that is the one sanctioned place: `SbomMetadataSource.fromPackage` takes a
`Package`, and without the re-export a caller could not name its argument type
without declaring a dependency it does not otherwise have. Same posture as the
entry point re-exporting the signer — the property that matters is that every
pure **module** stays reachable without the heavy graph. **Do not copy the
pattern into `src/`.**

### The signer's error `kind` is the step that was running

`identity`, `certificate`, `transparencyLog` or `bundle` (serializing, signing
and assembling). A timeout takes the kind of the step it cut off, with core's
`TimeoutError` as `cause`. There is no cause-chain-to-string flattener:
`cause: Schema.Defect()` keeps the failure structurally. A log entry with no
inclusion proof fails as `transparencyLog`, since a v0.3 bundle that holds it
does not verify.

### A bundle signed without a log has no `tlogEntries` key at all

Protobuf JSON omits empty repeated fields, so with `transparencyLog: false`
there is **no** `tlogEntries` property rather than an empty array, and
`timestampVerificationData` is `{}`. Reading `.tlogEntries.length` blindly
throws on such a bundle. The same rule drops a zero `logIndex` or `treeSize`
and an empty proof hash list.

### The test doubles do not default the same way, on purpose

`SigstoreSigner.makeTest().sign` **dies when run** (calling it only builds the
effect; the defect sits in its `Exit`): a fabricated bundle would be a
signature-shaped lie, and that is the strongest case in the kit for the
die-loudly default. A test wanting a real bundle without a network runs the
real signer over an `HttpClient` that answers as Fulcio and Rekor do.

`IdentityToken.makeTest` **answers** — a fabricated OIDC token is a real answer
to "give me a token", the same judgement that made `LocalExec.makeTest` return
`Option.none()`. The test remains "would a real implementation legitimately
answer this?"

### The reachability walker strips LINE comments first

Ordering is load-bearing, not stylistic. Prose can hold a token like
`` `@sigstore/*` ``, whose `/*` opens a block comment as far as a regex is
concerned; stripping blocks first deleted everything from that word to the end
of the next doc comment — **imports included** — and reported a module that
imports `effect` as importing nothing. It fails in the *safe* direction, which
for a confinement test is the worst direction. Sibling packages that copied this
walker have the opposite order and are safe only by luck.

## Testing

`@effect/vitest`, `it.effect`, `assert.*` — never `expect`. Run root-relative;
coverage is off unless the run passes `--coverage`.

**Two vendored oracles, both in `__test__/fixtures/` with a `VENDORED.md` pin.**
Never hand-write an expectation either one can derive:

- `bom-1.6.SNAPSHOT.schema.json` — the published CycloneDX schema. Conformance
  expectations are read **from it** (`required` arrays, `enum` members, property
  names), which is how declining the library costs no conformance confidence.
- `actions-attest-provenance.json` — the predicate `@actions/attest` emits for a
  fixed claim set, transcribed from `actions/toolkit`'s own source. The
  assertion is a deep-equal, so an **extra** field fails as loudly as a missing
  one.

In that fixture's claims, `workflowRef` and `jobWorkflowRef` are deliberately
**different** (a reusable workflow in another repository). Upstream builds the
builder id from one and the workflow path from the other; set equal, a
constructor that confuses them passes everything. A survived mutant found
exactly that — do not collapse them.

**The third fixture, `fixtures/rekor/entry.json`, is a recorded entry of
Sigstore's public log** (a proof of 32 hashes, a tree size above 2^31), which a
local log cannot make.

**The signing harness is `__test__/support/sigstore-harness.ts`**: Fulcio and
Rekor on `127.0.0.1` over `@sigstore/mock`, with a certificate authority and
logs of their own. It also checks the proof of possession, refuses a signature
that is not standard base64, and turns a proposed `dsse` entry into Rekor's
record, which the mock leaves out.

`SigstoreSigner.parity.test.ts` signs the same statement with `@sigstore/sign`
and with the kit and compares both request bodies and the bundle as text, then
judges the bundles with `@sigstore/verify`. A value is masked only when it
equals what that signing's own exchange says it should be. Parity alone is not
enough: the signatures are masked, so only the verifier sees what was signed.

`SigstoreSigner.staging.e2e.test.ts` signs against Sigstore **staging**, the
way to catch upstream protocol drift. It proves that Fulcio and Rekor accept
what the signer sends, and does not verify the bundle. It is skipped unless
`SIGSTORE_STAGING_E2E=1` is set **and** `SIGSTORE_STAGING_OIDC_TOKEN` holds a
token with audience `sigstore`: each run writes a public log entry, so an
exported token alone must not start it.

## Build

```bash
pnpm vitest run packages/sbom --coverage.enabled=false
pnpm build --filter @effected/sbom
```

The bundler's default config carries the **narrow** `_base` suppression for Effect's
class-factory heritage types. **Never widen it** — an internal type named on a
`@public` signature is a different symbol and stays unmasked (two public input
interfaces here spell their shared members out twice rather than extend a
private base, for exactly that reason).
