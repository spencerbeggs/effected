---
id: "0032"
title: "github-actions: OidcTokenIssuer's mask line prints the token once the runner has stopped parsing commands"
kind: security
shows: behavioural
applies:
  "@effected/github-actions": ">=0.41.0"
detect: ["OidcTokenIssuer\\.layer", "stdio: *[\"']inherit[\"']|stdout: *[\"']inherit[\"']"]
exclude: ["*.md"]
changesets: ["steady-checkout-serves-well"]
closes: []
---

`OidcTokenIssuer.layer` registers every token it issues with the runner by writing an `::add-mask::` line to the step's stdout. The runner redacts the token from then on, but only while it is still parsing that step's workflow commands. A process that shares the action's stdout can print `::stop-commands::<token>` and exit without resuming; every mask line written afterwards then appears in the log with the token in clear.

This matters only when both search patterns match: the action issues OIDC tokens **and** runs a child process whose stdout is inherited. If so, choose one:

- **Stop inheriting stdout.** Run the child through `ActionLogger.command`, which reads its output line by line and neutralizes workflow commands. This keeps the runner's redaction and is the stronger fix.
- **Build the issuer with `OidcTokenIssuer.layerUnmasked`.** It is the same issuer without the mask line, and it does not require `ActionOutputs`. The token stays `Redacted`. What you give up: the runner no longer redacts the token if anything else in the step prints it, so make sure nothing does.

An action whose children do not share its stdout needs no change: keep `OidcTokenIssuer.layer`. A detached worker, whose stdout no runner parses, is the other case where a mask line is a leak; it uses `ActionOutputs.layerDetached`.
