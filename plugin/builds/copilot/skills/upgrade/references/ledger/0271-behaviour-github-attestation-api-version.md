---
id: "0271"
title: "github: attestation calls go out under the client's apiVersion, not a fixed one"
kind: behaviour
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])apiVersion([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])listForSubject([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])Attestation\\.(layer|upload|pipe)([^A-Za-z0-9_]|$)"]
---

- `Attestation.upload` and `Attestation.listForSubject` send the `x-github-api-version` the client was built with. They always sent `2026-03-10`, whatever the client's `apiVersion` option said.
- A client with no `apiVersion` option is unaffected: its default is the same version.
- An Enterprise Server older than that version refused these two calls even when `apiVersion` was set for it. They now work there: delete a workaround that catches the refusal or calls the routes by hand.
- A client given an older `apiVersion` for github.com now gets that version's listing. An entry with neither a bundle address nor an id fails the call with kind `"decode"`, so check that `listForSubject` still answers what you expect.
- Only a program that both sets `apiVersion` and uses `Attestation` is affected, and the two can be in different files. The option can also reach the client as a variable or a spread object, which no pattern finds.
