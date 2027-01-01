# Fixtures

## encoded-classes.json

- **What it pins:** the encoded form, the identifier and the message of every
  class the package exports, and what `Conformance.check` reports on one graph.
  A document stored by an earlier release has to decode, and a graph has to get
  the same issues.
- **Producing tool:** `Schema.toCodecJson` of each class, and
  `Conformance.check`, run once over the package as built at commit `49a603436`.
  Do not regenerate it from the current code: it would then prove nothing.
- **Shape:** `classes` holds one encoded instance by class identifier,
  `messages` the `message` of each instance that has one, `graph` an encoded
  `JsonLdDocument.JsonLdDocument` and `issues` what the check reported on it, in
  order.
