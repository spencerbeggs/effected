# Fixtures

## encoded-classes.json

- **What it pins:** the encoded form, the identifier and the message of every
  class the package exports, and what the download tables answer for eight
  lookups, two refusals among them. A value or an error stored by an earlier
  release has to decode, and a lookup has to get the same answer.
- **Producing tool:** `Schema.toCodecJson` of each class, and
  `RuntimeDistribution.resolveResult`, run once over the package as built at
  commit `82f1f509d`. Do not regenerate it from the current code: it would then
  prove nothing.
- **Shape:** `classes` holds one encoded instance by class identifier,
  `messages` the `message` of each instance that has one, and `distributions`
  the `runtime`, the `request` and the `answer` of each lookup.
