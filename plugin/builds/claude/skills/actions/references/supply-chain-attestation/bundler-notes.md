# Confinement, dependency choices, and the reachability walker

Load when: auditing why a dependency is (or isn't) declared in
`@effected/sbom`, or debugging a reachability-suite false result.

## Never introduce a namespace object

An `Sbom = { generate, sign }` convenience object would make every
SBOM-only consumer reachable to the signer, silently: its Fulcio and Rekor
clients and core's `effect/http`. It is the config-codec barrel hazard with
sharper teeth, because here the extra weight can send requests, not just bundle
size. A reachability test
measures the confinement with a control (the signer *does* reach its Fulcio
and Rekor clients and `effect/http`) so the suite can fail meaningfully rather
than passing vacuously.

- **Only the signer module reaches the signing clients.** The bundle module
  that defines the wire shape reaches `effect` alone, so code that stores or
  forwards a bundle loads no client.
- **`SbomMetadataSource` imports `Package` as a type only.** A value import
  would put `@effected/package-json` — and its `FileSystem` IO module — on
  the runtime graph of an otherwise-pure half of the package; the
  reachability suite asserts the exact edge set.

## The reachability walker strips LINE comments before BLOCK comments, deliberately

Prose can contain a token like the `@sigstore/*` package pattern, whose `/*`-shaped substring opens a block comment as far
as a naive regex is concerned. Stripping blocks first would delete
everything from that word to the next doc comment's close — imports
included — and report a module that imports `effect` as importing nothing
at all. That failure mode is the *safe* direction for most checks, but the
*worst* one for a confinement test, which exists to catch exactly this
kind of silent broadening. Order the stripping line-comments-first, and
give the stripper its own discriminating test.

## Why `@cyclonedx/cyclonedx-library` is absent, and when that reverses

An off-the-shelf CycloneDX library is several megabytes with multiple
optional peers, for perhaps ten symbols this package actually uses — an
object model and a JSON normalizer. The parts that earn that weight (XML
output, schema validation via a bundled validator, SPDX expression
parsing) are exactly the parts an emitter never calls, and its SPDX-parsing
peer would install a second SPDX engine beside `@effected/spdx`. Recorded
reversal triggers: CycloneDX **XML** output, or *consuming and validating*
third-party BOMs — neither is anyone's need today. Revisit the decision
explicitly if either becomes true; don't quietly add the dependency back
for a narrower need it wasn't chosen to serve.

## No `@sigstore/*` package at runtime

The signer is the package's own code over WebCrypto and core's `HttpClient`, so
it brings no Node module and no second HTTP stack: the package loads in any
JavaScript runtime that has both. Cryptography and a wire protocol are only
safe to own when something else judges them, so the tests compare the requests
and the bundle with `@sigstore/sign`'s and verify the bundle with
`@sigstore/verify`. Keep the Sigstore libraries devDependencies; the
reachability suite fails on an import of one under `src/`.
