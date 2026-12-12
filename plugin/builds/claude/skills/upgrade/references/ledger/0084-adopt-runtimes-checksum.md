---
id: "0084"
title: "runtimes: RuntimeDistribution names its checksum source, and RuntimeChecksum.sha256 from @effected/runtimes/checksum fetches the archive's digest for provisionArchive's sha256"
kind: adopt
shows: none
applies:
  "@effected/runtimes": ">=0.23.0"
detect: ["RuntimeDistribution\\.(resolve|resolveResult|node|nodeResult|bun|bunResult|deno|denoResult)\\(", "SHASUMS256|sha256sum"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["runtime-downloads-name-their-checksum"]
closes: [1660]
---

`RuntimeDistribution` from `@effected/runtimes/distribution` gains an optional `checksum` (`RuntimeChecksumSource`, `{ url, name }`): the publisher's checksum file for the archive and the archive's entry in it. Node.js carries it from `16.0.0`, Bun from `1.0.0`, Deno from `2.0.1`; before those the key is absent, not `undefined`. The subpath stays pure.

A new subpath, `@effected/runtimes/checksum`, exports `RuntimeChecksum.sha256(distribution)`, which needs only `HttpClient` and answers the archive's SHA-256 as 64 lowercase hex digits in an `Option`, ready for `ToolInstaller.provisionArchive`'s `sha256`. It keeps three outcomes apart: `Option.none()` with no request when the publisher ships no checksum, `ChecksumFetchError` (`reason` `network`, `timeout`, `status` or `too-large`) when the file could not be fetched, and `ChecksumFileError` (`malformed`, `missing` or `ambiguous`) when the file arrived but does not name exactly one digest. Like `./distribution`, it imports none of the resolvers or snapshots, so an action bundle can carry it.

Check each match:

- **Where code resolves a runtime archive and provisions it with no `sha256`**, fetch the digest with `RuntimeChecksum.sha256` and pass it. Decide what a `ChecksumFetchError` does (fail, or fall back to an unverified install) separately from `Option.none()`. With a digest, the installer's hit rule requires a record of it, so the first run reinstalls a cached entry once.
- **Where code downloads or parses `SHASUMS256.txt` or a `.sha256sum` asset by hand**, replace it with `RuntimeChecksum.sha256`.
- **A test that compares a resolved distribution with `deepStrictEqual`** against a literal now sees a `checksum` key for a Node.js, Bun or recent Deno release; add it to the literal or compare the fields you mean.

Check each shape against the installed `.d.ts`.
