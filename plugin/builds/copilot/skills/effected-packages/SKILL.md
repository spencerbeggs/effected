---
name: effected-packages
description: >-
  Use before writing a helper the @effected kit's 58 packages may already ship: YAML, JSONC, TOML or Markdown, globs,
  directory walks, package.json, lockfiles, semver, commands, the GitHub API, memfs, CLI output, MCP, tokens, OAuth
  sign-in, memoized derived values. Also when choosing dependencies.
---

# The @effected package index

`@effected/*` is an Effect v4-first app kit: 58 packages (53 libraries, the `pnpm-plugin-effected` companion, and the
four packages of the `effected` tool). Every `effect` dependency comes from one pnpm catalog range, held to one Effect
minor.

## Look it up first

Run these steps before you write a helper, a parser, a layer or a test double. A kit capability rebuilt by hand costs
a review round, a second copy to maintain, and the kit's typed errors.

1. **Read core's map first.** Read the "Routing by task" table in the `effect` skill's
   [module index](../effect/references/module-index.md). The kit builds on core and never duplicates it.
2. **Grep the construct index by what you want done,** with two or three intent words, then a second phrasing:

   ```bash
   grep -ri "<intent words>" "<skill base directory>/references/constructs/"
   grep -ri "glob\|match a path" "<skill base directory>/references/constructs/"
   ```

   One file per package (`constructs/glob.md` is `@effected/glob`) and one row per export:
   `| Construct | Kind | Purpose | Reach for it when |`. A last column ending `from @effected/<pkg>/<sub>` names a
   subpath import. One ending `implements … from` or `implemented by … in` names the other half of a contract split.
3. **Read the package's reference** before the first import. It gives the import line, what the layers need in `R`,
   and the traps.
4. **Confirm the signature in what you installed:**
   `grep -rn --include='*.d.ts' "<Construct>" node_modules/@effected/<pkg>/`.
5. **Treat no match as "not found yet", never as "absent".** Try another phrasing. If you still write it yourself, tell
   the user the kit lacks it: the kit is dogfooded, and that report is how it grows.

## Rules for every consumer

- **Every published kit package is `0.x`, so a minor is a breaking line.**
- **Import exactly the config codec you use.** `JsonCodec`, `JsoncCodec`, `YamlCodec` and `TomlCodec` are free-standing
  exports. A namespace object of them drags every parsing engine into the bundle.
- **No library depends on `@effected/app`.** The application is its consumer, and libraries compose `xdg`, `store` and
  `config-file` directly.
- **Provide one platform layer at the edge.** `NodeServices.layer` provides no crypto service, `Digest` included, so a
  package that hashes or signs also needs `NodeCrypto.layerDigest` or a Web Crypto layer.
- **Bind a parameterized layer factory's result to a `const` once.** `ConfigFile.layer(...)` and `Store.layerSqlite(...)`
  mint a fresh layer per call, and layers memoize by reference.
- **A `FileSystem` test double is `@effected/memfs`**, never `FileSystem.layerNoop`.

[The facts page](references/using-the-kit/facts.md) has the rest: optional peers, re-export shims, subpath entrypoints
and the test layers each package ships.

## Index

**Tiers** say what depending on a package costs you. **Pure** peers on `effect` only and does no IO. **Boundary** does
IO through core contracts required in `R`. **Integrated** carries a real backend that reaches consumers. A companion
or tool package has no tier. Read a package's reference before you import from it, design against its services, or
test code that uses it.

| Package | What it is | Tier | Reference |
| --- | --- | --- | --- |
| `@effected/semver` | Strict SemVer 2.0.0 versions, ranges and comparators as Effect schemas | pure | [semver.md](references/semver.md) |
| `@effected/jsonc` | Zero-dependency JSONC parsing, editing and formatting as Effect schemas | pure | [jsonc.md](references/jsonc.md) |
| `@effected/yaml` | YAML parsing, editing, formatting and linting as Effect schemas, with no IO and no dependency beyond effect and the kit's own position helpers | pure | [yaml.md](references/yaml.md) |
| `@effected/toml` | TOML 1.1.0 parsing, editing and formatting as Effect schemas: typed diagnostics, a lossless CST and first-class date-time values | pure | [toml.md](references/toml.md) |
| `@effected/markdown` | CommonMark and GFM markdown parse, edit and transform schemas for Effect | pure | [markdown.md](references/markdown.md) |
| `@effected/markdown-lint` | A markdownlint-compatible lint rule shape over @effected/markdown trees: one rule definition, a programmatic linter and a markdownlint-cli2 adapter | boundary (`./config`, the root and `./rules` do no IO) | [markdown-lint.md](references/markdown-lint.md) |
| `@effected/source` | Source-text positions as plain values: a line index over a text, LSP-style line and character, and the structural range and diagnostic shapes the kit's format packages share | pure | [source.md](references/source.md) |
| `@effected/spdx` | SPDX license expressions as Effect Schema classes | pure | [spdx.md](references/spdx.md) |
| `@effected/glob` | Full-fidelity glob matching as Effect schemas: the complete minimatch dialect compiled to pure string predicates | pure | [glob.md](references/glob.md) |
| `@effected/memfs` | In-memory implementation of Effect's FileSystem service: an isolated virtual POSIX volume for tests and dry-run programs | pure | [memfs.md](references/memfs.md) |
| `@effected/npm` | Shared npm dependency vocabulary, catalog and workspace resolver contracts, registry reads, npmrc config, tarballs and publishing | boundary | [npm.md](references/npm.md) |
| `@effected/pnpm` | Everything pnpm owns alone: its settings, versioning block, overrides grammar, workspace file editor and lockfile document | boundary | [pnpm.md](references/pnpm.md) |
| `@effected/bun` | Everything bun owns alone: its lockfile document and BunExtension | pure | [bun.md](references/bun.md) |
| `@effected/lockfiles` | Pure lockfile parsing for bun, npm, pnpm and yarn Berry into one unified Effect schema model, with pure integrity checking against workspace manifests | pure | [lockfiles.md](references/lockfiles.md) |
| `@effected/package-json` | package.json parsing, editing, validation and file IO as Effect schemas | boundary | [package-json.md](references/package-json.md) |
| `@effected/tsconfig-json` | Composable tsconfig.json handling for Effect: schemas, extends-chain resolution, and config discovery | boundary | [tsconfig-json.md](references/tsconfig-json.md) |
| `@effected/config-file` | Composable config file loading for Effect: JSON, JSONC, YAML and TOML codecs, resolution strategies, and merge behaviors | boundary | [config-file.md](references/config-file.md) |
| `@effected/kit` | Platform-free primitives shared by every front end of an Effect v4 tool: distribution identity, remediation, launch context, and transport-neutral process crash guards | pure | [kit.md](references/kit.md) |
| `@effected/files` | Atomic single-file replacement over core FileSystem: write a temp file beside the target, sync it, and rename it into place, so a crash never leaves a truncated file. A symlinked target is followed by default or replaced on request | boundary | [files.md](references/files.md) |
| `@effected/facts` | A memoized derivation graph: named sources, facts computed from them, keyed families and one-batch commits, recomputing only what a change reaches and stopping where a result comes out equal, over core's unstable `effect/reactivity` | pure | [facts.md](references/facts.md) |
| `@effected/images` | Image facts (format, MIME type, dimensions) from bytes, and a generated-image cache, for Effect | boundary (`./cache` needs `FileSystem`, `Path`, `Digest.Digest`) | [images.md](references/images.md) |
| `@effected/jwt` | JWS, JWT, JWK and JWKS sign and verify over WebCrypto for Effect v4, safe for Workers | boundary (signing and verifying need core `Signature`, `JwksResolver` needs `HttpClient` and `JwksStore`) | [jwt.md](references/jwt.md) |
| `@effected/crypto` | HMAC, message digests, constant-time comparison and AWS SigV4 request signing on Effect v4's core Mac and Digest services, safe for Workers | boundary (`Hmac`, `secretsEqual` and `SigV4` need `Mac.Mac`, `Hash`, `SigV4` and `Fingerprint.of` need `Digest.Digest`) | [crypto.md](references/crypto.md) |
| `@effected/http` | HTTP helpers for Effect v4: bounded body reads that refuse an oversized content-length, the outbound request metrics, and a client that sends no trace context, safe for Workers | boundary (reads a message's own stream; needs nothing in `R`) | [http.md](references/http.md) |
| `@effected/s3` | A minimal S3-compatible object client on Effect v4: conditional put, get, head, delete and strict ListObjectsV2 over SigV4, safe for Workers | boundary (`S3Client.layer` and `make` need `HttpClient`, `Digest.Digest`, `Mac.Mac`, methods then need nothing) | [s3.md](references/s3.md) |
| `@effected/webhooks` | Inbound webhook signature verification for Effect v4: Standard Webhooks, GitHub, Stripe, Sanity, HMAC header and shared-secret presets | boundary (every `verify` needs `Mac.Mac`) | [webhooks.md](references/webhooks.md) |
| `@effected/oidc` | OpenID Connect for Effect v4: the IdentityToken issuer contract, ID-token claims, and a discovery-backed verify over @effected/jwt | boundary (`Oidc.verify` needs `JwksResolver` and core `Signature`) | [oidc.md](references/oidc.md) |
| `@effected/oauth` | OAuth sign-in for a program that acts for a person: the authorization-code flow with PKCE and no client secret, refresh, revocation, and one stored sign-in shared by a CLI and an MCP server | boundary (`OAuthClient.make` needs `HttpClient`, `Pkce` needs `SecureRandom` and `Digest`; `./node` needs a Node platform layer) | [oauth.md](references/oauth.md) |
| `@effected/changesets` | Changeset files, `.changeset/config.json` and the release plan as Effect schemas and pure functions | boundary (`ReleasePlan.read` needs `FileSystem`, `Path`, `WorkspaceDiscovery`) | [changesets.md](references/changesets.md) |
| `@effected/bundler` | The kit's build pipeline: effected.toml config, tsdown JS and declaration passes, API Extractor meta, SEA, GitHub Action bundles and build journals | integrated (peers `typescript`) | [bundler.md](references/bundler.md) |
| `@effected/manifest` | The platform-neutral bundle.json manifest of a documentation bundle as a pure schema: the spec-1 shape, its encode and decode boundaries and the authoring-file shape, shared by the bundler that writes it and the doc-site readers that consume it | pure (peers `effect` only) | [manifest.md](references/manifest.md) |
| `@effected/jsonl` | Append-only, schema-validated JSONL journals as a definable Effect service | boundary (`./node` is Node-only) | [jsonl.md](references/jsonl.md) |
| `@effected/walker` | Path traversal as Effect primitives: ascend a directory chain to the first matching candidate, or descend a tree expanding a glob against the filesystem | boundary | [walker.md](references/walker.md) |
| `@effected/xdg` | XDG Base Directory resolution for Effect: environment paths, app-namespaced directories, native OS conventions and config-file resolvers | boundary | [xdg.md](references/xdg.md) |
| `@effected/git` | Typed git introspection over Effect's ChildProcessSpawner: read a repository's state at any ref without checking it out, plus a marked mutating tier | boundary | [git.md](references/git.md) |
| `@effected/runtimes` | Resolve semver-compatible Node.js, Bun and Deno runtime versions with offline fallback, and where each release downloads from | boundary | [runtimes.md](references/runtimes.md) |
| `@effected/commands` | Structured command running and CLI tool discovery over Effect's core ChildProcessSpawner contract | boundary | [commands.md](references/commands.md) |
| `@effected/shell` | A tolerant shell-syntax lexer and segmenter for guards and agent tooling: which simple commands a string would run, with which words, never evaluated | pure | [shell.md](references/shell.md) |
| `@effected/templates` | Managed-section blocks in user-editable files: parse, reconcile, sync and check delimited regions | boundary | [templates.md](references/templates.md) |
| `@effected/schema-org` | schema.org vocabulary as Effect Schema classes, with a script-safe JSON-LD serializer | pure | [schema-org.md](references/schema-org.md) |
| `@effected/schemastore` | Build, validate, version and publish SchemaStore-shaped Draft-07 JSON Schema documents from Effect Schema sources: document assembly, ajv strict-mode validation, structural lints, catalog entries, canonical JSON and a content-comparing emit pipeline | boundary | [schemastore.md](references/schemastore.md) |
| `@effected/store` | Durable local state for Effect: a schema-versioned, migrated SQLite store and a TTL cache with tag invalidation, eviction, and a cache event stream | integrated | [store.md](references/store.md) |
| `@effected/workspaces` | Monorepo workspace tooling as Effect services — root discovery, package enumeration, the dependency graph, package-manager detection, pnpm catalog resolution, lockfile IO and git-based change detection | boundary | [workspaces.md](references/workspaces.md) |
| `@effected/github` | Typed GitHub REST and GraphQL services over the application's HttpClient, with route-keyed octokit types, app auth and resource helpers | integrated | [github.md](references/github.md) |
| `@effected/github-references` | GitHub's issue-reference grammar as pure functions: inline-in-prose harvesting, bare-line parsing and the closing-list dialect | pure | [github-references.md](references/github-references.md) |
| `@effected/github-actions` | The GitHub Actions runtime: env, inputs, outputs, state, logging, cache, artifacts, blob storage, OIDC and the token bridge | integrated | [github-actions.md](references/github-actions.md) |
| `@effected/github-commands` | The GitHub Actions workflow-command grammar as pure functions: render a command, and neutralize text so the runner cannot read it as one | pure | [github-commands.md](references/github-commands.md) |
| `@effected/sbom` | CycloneDX 1.6 SBOM construction, SLSA provenance, NTIA validation and Sigstore signing as typed services | integrated | [sbom.md](references/sbom.md) |
| `@effected/app` | The application control plane for Effect: one layer wiring XDG-namespaced directories, a migrated SQLite store, a TTL cache and a config file to the same place | integrated | [app.md](references/app.md) |
| `@effected/env` | Effect-native environment detection: agent, CI, terminal colour level, hyperlinks, columns and audience, read once through Config | boundary | [env.md](references/env.md) |
| `@effected/cli-kit` | The presentation boundary of an effect/cli program: audience-aware output, a document IR and renderers, editor links, failure reports and logging | boundary (`./ui` integrated on opt-in) | [cli-kit.md](references/cli-kit.md) |
| `@effected/mcp-kit` | The boundary layer of an effect/ai MCP server: stdio wiring that keeps stdout the wire, tool-failure shaping, strict-input walkers, and test clients | boundary | [mcp-kit.md](references/mcp-kit.md) |
| `@effected/lsp` | Language Server Protocol base-protocol framing for Effect v4, plus a packed-install initialize probe for a Language Server bin | boundary | [lsp.md](references/lsp.md) |
| `@effected/pnpm-plugin-effected` | pnpm config dependency for centralized catalog management across the Effected ecosystem | — | [pnpm-plugin-effected.md](references/pnpm-plugin-effected.md) |
| `@effected/plugin` | Install this one package to get the effected command and the effected-mcp server, and the authoring surface of a schemastore.config.ts | tool (no tier) | [plugin.md](references/plugin.md) |
| `@effected/cli` | The effected command: the tool's command tree on the kit's front-end runtime | tool (no tier) | [cli.md](references/cli.md) |
| `@effected/mcp` | The effected-mcp server: the tool's MCP tools on the kit's MCP boundary | tool (no tier) | [mcp.md](references/mcp.md) |
| `@effected/engine` | The effected tool's shared logic, consumed by its CLI and MCP front ends | tool (no tier) | [engine.md](references/engine.md) |

## Pages

| Page | Load when |
| :-- | :-- |
| `references/<package>.md`, one per row above | About to import from a package, design against its services, or test code that uses it |
| `references/constructs/<package>.md`, one per package | Searching by intent for a construct: the generated index, one row per export |
| `references/spans/<package>.md`, one per package | Building a dashboard or alert on kit spans or metrics, or checking a span name, level or attribute key: the generated span index |
| [package-table.md](references/using-the-kit/package-table.md) | Choosing between packages by what each contains and when to reach for it, with every tier note |
| [facts.md](references/using-the-kit/facts.md) | Choosing dependencies, wiring platform layers, a subpath entrypoint, optional peers, or a package's shipped test layers |
| [running-commands.md](references/commands/running-commands.md) | Running a subprocess, capturing output and exit code, finding a CLI tool, the project's launcher, or redacting a secret |
| [run-combinators.md](references/commands/run-combinators.md) | Choosing a `Run` combinator, tuning `RunOptions`, or classifying a command failure |
| [tool-discovery.md](references/commands/tool-discovery.md) | Resolving a tool's presence or version, or wiring a project-local launcher |
| [subprocess-traps.md](references/commands/subprocess-traps.md) | Redacting a secret, retrying a transient command failure, or scripting a fake spawner for a test |

The construct index is generated from every package's API model, so it lists every export the kit ships. When the
tables and this file's prose disagree, the generated tables are right.
