---
id: "0055"
title: "kit-wide: every span the kit opens ends without its success value"
kind: breaking
shows: behavioural
applies:
  "@effected/bun": ">=0.4.0"
  "@effected/bundler": ">=0.16.0"
  "@effected/changesets": ">=0.27.0"
  "@effected/cli-kit": ">=0.45.0"
  "@effected/cli": ">=0.41.0"
  "@effected/commands": ">=0.31.0"
  "@effected/config-file": ">=0.47.0"
  "@effected/crypto": ">=0.12.0"
  "@effected/engine": ">=0.30.0"
  "@effected/env": ">=0.16.0"
  "@effected/files": ">=0.18.0"
  "@effected/git": ">=0.51.0"
  "@effected/github-actions": ">=0.47.0"
  "@effected/github": ">=0.47.0"
  "@effected/glob": ">=0.28.0"
  "@effected/images": ">=0.14.0"
  "@effected/jsonc": ">=0.28.0"
  "@effected/jsonl": ">=0.23.0"
  "@effected/jwt": ">=0.14.0"
  "@effected/kit": ">=0.26.0"
  "@effected/lockfiles": ">=0.39.0"
  "@effected/lsp": ">=0.17.0"
  "@effected/markdown-lint": ">=0.6.0"
  "@effected/markdown": ">=0.46.0"
  "@effected/mcp-kit": ">=0.27.0"
  "@effected/npm": ">=0.42.0"
  "@effected/oauth": ">=0.3.0"
  "@effected/oidc": ">=0.8.0"
  "@effected/package-json": ">=0.38.0"
  "@effected/pnpm": ">=0.11.0"
  "@effected/runtimes": ">=0.26.0"
  "@effected/s3": ">=0.5.0"
  "@effected/sbom": ">=0.25.0"
  "@effected/schema-org": ">=0.18.0"
  "@effected/schemastore": ">=0.39.0"
  "@effected/semver": ">=0.27.0"
  "@effected/shell": ">=0.8.0"
  "@effected/spdx": ">=0.23.0"
  "@effected/store": ">=0.28.0"
  "@effected/templates": ">=0.25.0"
  "@effected/toml": ">=0.26.0"
  "@effected/tsconfig-json": ">=0.34.0"
  "@effected/walker": ">=0.41.0"
  "@effected/webhooks": ">=0.9.0"
  "@effected/workspaces": ">=0.54.0"
  "@effected/xdg": ">=0.40.0"
  "@effected/yaml": ">=0.36.0"
detect: ["SpanCapture|CapturedSpan", "Tracer[.]make[(]|Tracer[.]externalSpan|Tracer[.]Tracer", "span[.]exit|[.]exit[.]value|spanExit", "OidcTokenIssuer"]
exclude: ["*.md"]
closes: ["#1818"]
changesets: ["telemetry-bun", "telemetry-bundler", "telemetry-changesets", "telemetry-cli-kit", "telemetry-cli", "telemetry-commands", "telemetry-config-file", "telemetry-crypto", "telemetry-engine", "telemetry-env", "telemetry-files", "telemetry-git", "telemetry-github-actions", "telemetry-github", "telemetry-glob", "telemetry-images", "telemetry-jsonc", "telemetry-jsonl", "telemetry-jwt", "telemetry-kit", "telemetry-lockfiles", "telemetry-lsp", "telemetry-markdown-lint", "telemetry-markdown", "telemetry-mcp-kit", "telemetry-npm", "telemetry-oauth", "telemetry-oidc", "telemetry-package-json", "telemetry-pnpm", "telemetry-runtimes", "telemetry-s3", "telemetry-sbom", "telemetry-schema-org", "telemetry-schemastore", "telemetry-semver", "telemetry-shell", "telemetry-spdx", "telemetry-store", "telemetry-templates", "telemetry-toml", "telemetry-tsconfig-json", "telemetry-walker", "telemetry-webhooks", "telemetry-workspaces", "telemetry-xdg", "telemetry-yaml", "breaking-floor-effected-app"]
---

- Every span an `@effected` package opens now ends with an empty success. A tracer, an exporter or a test that read a kit span's success value from the span's exit sees `Exit.void` in its place. The value the caller receives is unchanged, and so are the span's name, attributes, events, timing and failures: a failed span still ends with its cause.
- No compiler error marks this. Find every test that asserts the exit of a captured kit span (`SpanCapture`, a hand-written `Tracer.make`) and expect the empty success, or assert on the effect's own result instead.
- Find any tracer or exporter of yours that derives data from a kit span's success value, and take it from span attributes or from the call's result instead.
- `effected.github_actions.OidcTokenIssuer.claims` ended with the token's claims on purpose and no longer does. Read the claims from the call.
- Spans that already hid their values (the ones over a child process's output, a response body or a token) are unchanged.
- Your own spans are not changed by this. Entry 0056 covers applying the same rule to them.
- Tracking issue: #1818.
