---
id: "0270"
title: "github: an attestation always has an id, and its url is on the GitHub the client talks to"
kind: breaking
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])AttestationRecord([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])AttestationListEntry([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])Attestation\\.(layer|layerTest|makeTest|upload|listForSubject|pipe)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])listForSubject([^A-Za-z0-9_]|$)", "github\\.com/.*/attestations/"]
---

- The `id` of `Attestation.AttestationRecord` is required. It was optional. The compiler finds a test double that builds a record without one: give it an id. A check for `id === undefined` is now dead code.
- `Attestation.upload` fails with a `GitHubError` of kind `"decode"` when GitHub's answer names no id. It used to succeed with a `url` ending in `/attestations/`, which opens nothing. The bundle may still have been stored: ask `listForSubject` before you upload it again.
- `Attestation.listForSubject` fails with kind `"decode"` when GitHub lists an attestation with neither a `bundle_url` nor an `id`. It used to leave that entry out, so a verifier saw fewer attestations than exist. An entry with either field is read as before.
- `Attestation.listForSubject` reads every page. It read the first only, 30 entries, and answered that as the whole list. A listing is now complete or a failure: any failure on a later page fails the call, a 404 or a 422 included, which mean "none" on the first page only. An answer without an `attestations` list fails `"decode"`; it read as none.
- It pages through `GitHubClient.paginateStream`, where it called `requestDecoded`. A `GitHubFixtures.layer` client needs the recorded attestations under `paginate`, as a bare array and not as `{ attestations }`, and a `makeTest` client needs a `paginateStream`.
- The `url` that `upload` answers, and the one `listForSubject` builds for an entry without a bundle address, is on the web host of the client's `baseUrl`. It was always `https://github.com`.

| Client `baseUrl` | Web host |
| --- | --- |
| none, or `https://api.github.com` in any letter case | `https://github.com`, as before |
| `https://ghe.example/api/v3` | `https://ghe.example` |
| `https://api.octocorp.ghe.com` | `https://octocorp.ghe.com` |
| anything else, such as a proxy | the origin of the `baseUrl` |

- The `ghe.com` row follows the host GitHub documents and is not checked against a live server. Check one `url` by hand before you rely on it.
- A `baseUrl` of github.com written with capitals, such as `https://API.github.com`, now also sends release uploads to `uploads.github.com`. They went to the API host, which does not take them.
- Delete code that swaps the host of these addresses for an Enterprise Server. Behind a proxy to github.com, build the address from the record's `id`.
- A client built by `GitHubClient.makeTest` or a fixture has no `baseUrl` and answers `https://github.com`.
- No pattern finds a wrapper that holds the service under another name and reads only `url`.
