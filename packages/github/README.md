# @effected/github

[![npm](https://img.shields.io/npm/v/@effected%2Fgithub?label=npm&color=cb3837)](https://www.npmjs.com/package/@effected/github)
[![License: MIT](https://img.shields.io/badge/License-MIT-4caf50.svg)](https://opensource.org/licenses/MIT)
[![Node.js %3E%3D24.11.0](https://img.shields.io/badge/Node.js-%3E%3D24.11.0-5fa04e.svg)](https://nodejs.org/)
[![TypeScript 7.0](https://img.shields.io/badge/TypeScript-7.0-3178c6.svg)](https://www.typescriptlang.org/)

Typed GitHub REST and GraphQL for [Effect](https://effect.website) v4. `client.request("GET /repos/{owner}/{repo}", { owner, repo })` types both the parameters and the returned `data` from the route literal alone — no `operation: string`, no callback, no cast. One `GitHubError` covers every REST failure with a `kind` you branch on instead of grepping a message, one pagination engine backs every paginating route and `client.request`'s `Stream` form, and a set of resource services (`GitBranch`, `GitTag`, `CheckRun`, `PullRequest`, `PullRequestComment`, `GitHubRelease`, `Attestation`) turn multi-call dances — "does this branch already exist?", "conclude this check run no matter how the program exits" — into one call. A second tier writes the configuration half: secrets, variables, rulesets, deployment environments, the security toggles and CodeQL default setup. `GitHubApp` mints and revokes installation tokens for App auth.

> **Pre-`1.0.0`.** This package is part of the `@effected/*` kit, built on stable
> Effect v4 (`effect` `~4.1.0`) and still in `0.x` development. Stable Effect
> makes a kit `1.0.0` possible, not automatic. To keep your `effect` and
> `@effect/*` versions on the line the kit is built and tested against, install
> [`@effected/pnpm-plugin-effected`](https://www.npmjs.com/package/@effected/pnpm-plugin-effected).
>
> **Stability: unstable.** This package's API surface is not yet considered
> complete and may change across `0.x` releases. Pin an exact version — even a
> package marked *stable* before `1.0.0` can introduce a breaking change by
> accident, and an exact pin turns that into a type-check error rather than a
> runtime surprise. Full policy: [release strategy](https://github.com/spencerbeggs/effected#release-strategy).

## Why @effected/github

Hand-rolled octokit wrappers tend to converge on the same shape: a `rest<T>(operation: string, fn: (octokit) => Promise<{ data: T }>)` helper where `T` is whatever the caller wrote and nothing connects it to the endpoint. This package's route-keyed `request` closes that gap — `@octokit/types` already generates a map from GitHub's own OpenAPI description, so there was no reason to reinvent it. The types are all this package takes from octokit: route expansion, the request call and `Link`-header pagination are its own, over your `HttpClient`, so no `@octokit/*` module ships in your bundle.

The error model gets the same treatment. The `kind` of a `GitHubError.GitHubError` is a literal union (`notFound`, `alreadyExists`, `rejected`, `refused`, `unauthorized`, `rateLimited`, `transport`, `decode`) produced by one classification step, `GitHubError.fromResponse`, instead of one hand-written mapper per resource. `kind: "alreadyExists"` is what makes `GitBranch.upsert` and `GitTag.upsert` a single round trip in the common case, rather than a create-then-catch-then-check-then-reset dance repeated at every call site that needs it.

This package also owns GitHub's transport so nothing downstream has to. `@octokit/rest` and `@octokit/auth-app` are deliberately absent — the rest wrapper is a request-logging plugin plus 1.4 MB of duplicate endpoint types, and `auth-app` drags in `createOAuthUserAuth`, roughly 492 KB of OAuth machinery this package never calls. GitHub App JWTs are signed by the kit's own `@effected/jwt` instead, over core `effect/jose`: RS256 with no extra runtime dependencies, so App auth runs on Cloudflare Workers as well as Node. The App layers (`GitHubApp.layer`, `.layerWith`, `.layerClient`, `.layerAppClient`) require core's `Signature` service; provide `Signature.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto))` from `effect/crypto` once at the edge. Every live layer (the token client layers, the App layers and `GitHubUserAuth.layer`) also requires the application's `HttpClient.HttpClient`: provide `FetchHttpClient.layer` from `effect/http` at the edge (a GitHub Action's `ActionRuntime.layer` already does). Hand it a plain client, with no base URL, credential or retry of its own: the package sets those per request. A consumer that only authenticates with a token it already holds never links the JWT signer at all: the App-authenticated layer lives in its own module (`GitHubApp`), and nothing here is gathered into a namespace object that would defeat that split.

## Install

```bash
npm install @effected/github effect
```

```bash
pnpm add @effected/github effect
```

Requires Node.js >=24.11.0. `effect` v4 is a peer dependency.

All `@effected/*` packages are ESM-only: the exports maps publish only `import` conditions, so `require()` — including tools that resolve in CJS mode — fails with Node's `ERR_PACKAGE_PATH_NOT_EXPORTED` rather than loading a CJS build that does not exist. Import from an ES module.

## Quick start

The root exports one namespace per module, and each module is also a subpath (`import * as GitHubClient from "@effected/github/GitHubClient"`). A service is the class of the same name inside its namespace: `yield* GitHubClient.GitHubClient` is the client service, `GitHubClient.layerFromToken` a layer for it and `GitHubClient.Options` a type of it. The test clients are at `@effected/github/testing`.

```ts
import { GitHubClient, Repo } from "@effected/github";
import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";

const program = Effect.gen(function* () {
  const client = yield* GitHubClient.GitHubClient;
  const repo = yield* client.request("GET /repos/{owner}/{repo}", { owner: "effect-ts", repo: "effect" });
  return repo.default_branch; // string — typed from the route literal, no cast
});

// reads GITHUB_TOKEN through the ambient ConfigProvider; sends through the HttpClient the application provides
const ClientLayer = GitHubClient.layerFromConfig().pipe(Layer.provide(FetchHttpClient.layer));
const RepoLayer = Repo.layer(Repo.RepoRef.make({ owner: "effect-ts", repo: "effect" }));

Effect.runPromise(program.pipe(Effect.provide(ClientLayer), Effect.provide(RepoLayer))).then(console.log);
// the repository's default branch name, e.g. "main"
```

`Repo` carries the `{ owner, repo }` coordinate in `R` rather than as a per-call argument, so every resource method below reads as a single expression. A program acting on more than one repository uses `Repo.provide(otherRef)` around the part that needs it.

## Resource services

Each resource is a service over `GitHubClient`, with its own `layer`, `makeTest` and `layerTest`. `GitBranch.upsert` is the case that motivated the whole set:

```ts
import { GitBranch } from "@effected/github";
import { Effect } from "effect";

const program = Effect.gen(function* () {
  const branches = yield* GitBranch.GitBranch;
  return yield* branches.upsert("release/1.2", "abc123");
});
// Effect<GitBranch.Outcome, GitHubError.GitHubError, GitBranch.GitBranch | Repo.Repo>
// one round trip in the common case, two in the raced one — never four
```

`CheckRun.withCheckRun` runs a program inside a check run and concludes it on every exit path — success, typed failure, defect or interrupt — so a run does not get stuck `in_progress`. After an interrupt it waits at most 30 seconds for GitHub to answer the conclusion, and then lets the interrupt through:

```ts
import { CheckRun } from "@effected/github";
import { Effect } from "effect";

declare const lint: () => Effect.Effect<ReadonlyArray<string>>;
declare const deriveConclusion: (findings: ReadonlyArray<string>) => "success" | "neutral" | "failure";

const program = Effect.gen(function* () {
  const check = yield* CheckRun.CheckRun;
  return yield* check.withCheckRun("lint", "abc123", (_id, conclude) =>
    Effect.gen(function* () {
      const findings = yield* lint();
      yield* conclude(deriveConclusion(findings));
      return findings;
    }),
  );
});
```

A finished run can carry up to three buttons. `CheckRun.Action` enforces GitHub's length limits, and a fourth button is a compile error:

```ts
import { CheckRun } from "@effected/github";
import { Effect } from "effect";

const rerun = CheckRun.Action.make({
  label: "Re-run this lane",
  description: "Run this check again",
  identifier: "rerun-lane",
});

const finish = (id: number) =>
  Effect.gen(function* () {
    const check = yield* CheckRun.CheckRun;
    return yield* check.complete(id, "failure", undefined, { actions: [rerun] });
  });
```

A click sends your GitHub App a `check_run` webhook with the action `requested_action` and that `identifier`. Decode a list whose length is known only at run time with the `CheckRun.Actions` schema.

`GitTag.latestSemver` walks tags and picks the newest version-shaped one in a single pass, over `@effected/semver`'s synchronous comparator — no round trip per candidate. `PullRequest.upsert` and `PullRequestComment.upsert` (a marker-tagged sticky comment) follow the same one-call-one-intent shape.

## Issues and closing references

`GitHubIssue` covers issues: read, list, create, close, comment, and the GraphQL side that answers which issues a pull request closes. `commentOnce` is the create-or-skip counterpart to `PullRequestComment.upsert` — it posts a marked comment and never edits one, which is what you want for an announcement that would read as a rewrite of history if it changed after the fact:

```ts
import { GitHubIssue, PullRequestComment } from "@effected/github";
import { Effect } from "effect";

const marker = PullRequestComment.CommentMarker.make({ namespace: "release-bot", key: "shipped" });

const program = Effect.gen(function* () {
  const issues = yield* GitHubIssue.GitHubIssue;
  return yield* issues.commentOnce(1873, marker, "Shipped in the release just published.");
});
// GitHubIssue.CommentOnceResult — `wrote: true` when this call posted the comment,
// `wrote: false` when the marker was already there and nothing was sent.
// `comment` is the marked comment either way.
```

The existence check pages the issue's comments to the end and matches the marker in `upsert`'s exact spelling, so a comment either member writes stays findable by the other. It is a look-before-write: two runs racing on the same issue can both see no marker and both post, so treat the marker as the record rather than the check as a lock.

Whether a run should comment at all usually turns on which issues a pull request closes, and that is a grammar rather than an API call. The next section reads it.

## Issue references

Deciding which issues a pull request closes takes no request, only the spelling GitHub links: one of nine closing keywords and `#<number>`. A one-line regex written from memory tends to get it wrong. Accept a colon inline and you harvest references GitHub will not link; accept `closes 123` without the `#` and you report a link GitHub never made; read `Closes #1, #2 and #3` one reference per line and you lose two issues.

These functions are that grammar, with a function for each of the three dialects tools write: inline in prose, one reference per line, and one line naming several issues. They are pure and synchronous, with no client, no layer and no `Effect` to run, so a commit-message check or a release script uses them as plain functions. A bundle of one of them holds nothing of this package's client.

```ts
import { IssueReferences } from "@effected/github";

console.log(IssueReferences.harvest("Fixes #12 and closes #13."));
// [ { issueNumber: 12, keyword: "fixes", start: 0, end: 9 },
//   { issueNumber: 13, keyword: "closes", start: 14, end: 24 } ]

console.log(IssueReferences.parseClosingList("Closes #247, #248 and #251"));
// Option.some({ keyword: "closes", issueNumbers: [247, 248, 251] })
```

### Inline in prose

`IssueReferences.harvest` reads the **inline-in-prose** dialect: one of the nine closing keywords in `closingKeywords`, mandatory whitespace, then `#<number>`, anywhere in the text, case-insensitive, and **no colon** — that is the spelling GitHub itself scans a pull request body for. Every hit carries `start` and `end` offsets into the input, so a caller can underline the match, strip it, or rewrite it in place.

```ts
import { IssueReferences } from "@effected/github";

console.log(IssueReferences.harvest("closes: 123 and fixes #9"));
// [ { issueNumber: 9, keyword: "fixes", start: 16, end: 24 } ]
// — the colon spelling is not the inline dialect, and `123` has no `#`
```

Duplicates come back as written, because whether `fixes #1, fixes #1` means one intent or two is the caller's question. This is the dialect a release pipeline harvests from commit subjects and pull request descriptions.

### Bare lines

`IssueReferences.parseBareLine` reads the **bare-line** dialect: after trimming, the whole line *is* the reference, the colon is optional, and anything left over rejects the line. That is the shape a generated references block writes, one reference per line. There are no offsets, because in a dialect where the line is the reference an offset would restate a constant.

```ts
import { IssueReferences } from "@effected/github";

console.log(IssueReferences.parseBareLine("Closes: #12"));
// Option.some({ issueNumber: 12, keyword: "closes" })

console.log(IssueReferences.parseBareLine("closes #12 for real"));
// Option.none() — the bare-line dialect takes the whole line or nothing
```

### Closing lists

`IssueReferences.parseClosingList` reads one whole line naming several issues under a single keyword. Items are `#<digits>` separated by a comma, by `and`, or by the Oxford `, and`, and the keyword's colon is optional as in the bare-line dialect.

```ts
import { IssueReferences } from "@effected/github";

console.log(IssueReferences.parseClosingList("Fixes #1, #2, and #3"));
// Option.some({ keyword: "fixes", issueNumbers: [1, 2, 3] })

console.log(IssueReferences.parseClosingList("Closes #1 and please review"));
// Option.none() — trailing prose rejects the line rather than parsing a prefix
```

`parseReferenceList` is the wider reading of the same line. It additionally accepts the non-closing `referenceKeywords` — `ref`, `refs`, `references` — which associate an issue without closing it, and reports which set matched through a `closing` flag. `parseClosingList` is the closing-only view of exactly that engine, so a `Refs:` line is `Option.none()` there and `closing: false` here:

```ts
import { IssueReferences } from "@effected/github";

console.log(IssueReferences.parseReferenceList("Refs #7, #8"));
// Option.some({ keyword: "refs", closing: false, issueNumbers: [7, 8] })

console.log(IssueReferences.parseClosingList("Refs #7, #8"));
// Option.none() — a reference list, but not a closing one
```

### Harvesting reference lists inline

`IssueReferences.harvestLists` generalizes the closing-list grammar to the inline-in-prose posture: several lists can share one line of running text, each ending at its own last valid item.

```ts
import { IssueReferences } from "@effected/github";

console.log(IssueReferences.harvestLists("Closes #123, Fixes #456"));
// [ { keyword: "closes", closing: true, issueNumbers: [123], start: 0, end: 11 },
//   { keyword: "fixes", closing: true, issueNumbers: [456], start: 13, end: 23 } ]
```

Both keyword sets play, exactly as in `parseReferenceList`, and each hit carries `start` / `end` offsets like `harvest`. An issue number past `Number.MAX_SAFE_INTEGER` anywhere in a candidate drops the whole candidate, never a partial list, and scanning resumes after it.

### Reading a multi-line text

`parseBareLines`, `parseClosingLists` and `parseReferenceLists` apply their single-line parser across every line of a text and collect the hits in order. Rejected lines contribute nothing, and results carry no line numbers — a caller that needs positions keeps its own split loop.

```ts
import { IssueReferences } from "@effected/github";

console.log(IssueReferences.parseBareLines("Closes: #12\nsome unrelated line\nFixed #34"));
// [ { issueNumber: 12, keyword: "closes" }, { issueNumber: 34, keyword: "fixed" } ]

console.log(IssueReferences.parseClosingLists("Fixes #1, #2\nRefs #9\nCloses #3 and #4"));
// [ { keyword: "fixes", issueNumbers: [1, 2] }, { keyword: "closes", issueNumbers: [3, 4] } ]
```

`parseReferenceLists` reads the same lines the wider way, admitting `referenceKeywords` alongside the closing nine.

#### Collecting both postures at once

`collectReferenceLists` reads a text the way a real trailer/prose interleave actually looks: each line is tried as a whole-line reference list first (colon-tolerant, per `parseReferenceList`), and only a line that isn't one is harvested inline (no colon, per `harvestLists`). That preference order means a colon-less trailer line contributes its list exactly once, never once per posture. Results carry no offsets — this is the line-granular reading; a caller that needs spans reaches for `harvestLists` directly.

```ts
import { IssueReferences } from "@effected/github";

console.log(IssueReferences.collectReferenceLists("Fixes: #10\nprose mentioning closes #11"));
// [ { keyword: "fixes", closing: true, issueNumbers: [10] },
//   { keyword: "closes", closing: true, issueNumbers: [11] } ]
```

### Keyword families

`keywordFamily(keyword)` collapses any of the twelve keywords across both sets to one of four families — `"close"`, `"fix"`, `"resolve"`, `"ref"` — for a caller building a Closes/Fixes/Refs-style map instead of switching on all twelve spellings by hand.

```ts
import { IssueReferences } from "@effected/github";

console.log(IssueReferences.keywordFamily("resolved"));
// "resolve"
```

### Grammar rules worth knowing

- **The `#` is mandatory in every dialect.** `closes: 123` is not a reference; GitHub does not link it, and a parser that accepts it reports links that were never made.
- **The list dialects are whole-line.** Same-line whitespace is `[ \t]` only, so an embedded newline cannot smuggle a second line past a parser whose contract is one line, and trailing content rejects the line instead of yielding a partial reading.
- **A list never continues past a newline, inline or whole-line — though an inline one may open across one.** `harvestLists`'s continuation separators are `[ \t]` only, so once a candidate has its first item the list ends at the line; the one newline-tolerant spot is the opening gap between the keyword and the first `#`, which takes any whitespace exactly like `harvest`. And like that harvest, it takes no colon — the colon spelling belongs to `parseReferenceList` and the bare-line dialect.
- **Duplicates are preserved, in order.** Whether `#12, #12` means one issue or two is the caller's business; collapsing them would destroy evidence a caller may be linting for.
- **Keyword case does not matter, and the result is canonical.** `CLOSES`, `Closes` and `closes` all match, and `keyword` always comes back lowercased.
- **Unsafe issue numbers are treated differently on purpose.** Digits past `Number.MAX_SAFE_INTEGER` make the prose harvest *skip that one match*, while the list dialects — whole-line and inline — reject the *whole line or candidate*: surrounding prose makes no claim about a skipped number, but a list is a single claim about a set of issues that a partial result would misrepresent.
- **No input is truncated and no length cap applies.** The list dialect is parsed by a single character-by-character scan — no regular expressions at all — so a hostile line cannot trigger catastrophic backtracking and there is nothing to defend with truncation.

Cross-repo references (`owner/repo#12`) and full-URL references (`https://github.com/owner/repo/issues/12`) are real GitHub spellings that these functions do not read. Neither do they classify an issue's state, which is not grammar: ask `GitHubIssue`.

## Repository configuration

Six services cover the half of a repository that is policy rather than content: `RepositorySecret`, `RepositoryVariable`, `Ruleset`, `DeploymentEnvironment`, `RepositorySecurity` and `CodeScanning`. They are shaped for a program applying the same configuration across a fleet, so every list read paginates to the end and a truncated page never becomes a wrong decision.

Secrets carry the libsodium sealed box GitHub's API requires, which is why the value is a `Redacted<string>` rather than a plain one:

```ts
import { RepositorySecret } from "@effected/github";
import { Effect, Redacted } from "effect";

declare const token: string;

const program = Effect.gen(function* () {
  const secrets = yield* RepositorySecret.RepositorySecret;
  yield* secrets.set("NPM_TOKEN", Redacted.make(token)); // the "actions" store by default
  yield* secrets.setForEnvironment("production", "DEPLOY_KEY", Redacted.make(token));
  return yield* secrets.list("dependabot");
});
// ReadonlyArray<RepositorySecret.Info> — names only. GitHub returns a secret's value from no endpoint,
// so a diff against desired state detects a deleted secret and never an edited one.
```

`actions`, `dependabot` and `codespaces` are three stores on the same repository, each with its own public key, and the `scope` argument picks between them. The encryption lives in one module that only `RepositorySecret` imports, so a consumer that never writes a secret never links the crypto pair. `RepositoryVariable` mirrors the same six methods for the values that are not secret, where `set` reads first because GitHub splits create and update across two routes.

`Ruleset.upsert` matches an existing ruleset by name **and** `source_type`. That second field is why the projection carries it: `GET /repos/{owner}/{repo}/rulesets` returns the rulesets a repository inherits from its organization alongside its own, and matching on name alone would let a repository-scoped write `PUT` the organization's ruleset id — rewriting policy for every repository that organization owns. `Ruleset.teamId` and `Ruleset.roleId` resolve the numeric ids a bypass actor needs, scoped to the organization in `Repo`. `roleId` looks the name up in the organization's role list and answers an `Option`: `none` when the organization has no such role. `teamId` reads one team, so a slug that does not exist fails with `kind: "notFound"`.

The rest follow their endpoints' own grain. `DeploymentEnvironment.upsert` is a plain `PUT` because GitHub's route is idempotent, and its `delete` takes the environment's secrets and variables with it, which fixes the order of any cleanup pass. `RepositorySecurity` reads and writes the three toggles GitHub keeps off the repository endpoint: vulnerability alerts, automated security fixes and private vulnerability reporting. `CodeScanning.configure` applies a CodeQL default setup and returns as soon as GitHub accepts it — the endpoint answers `202` and configures asynchronously, and nothing here polls — while `CodeScanning.languages` reports what GitHub detects in the repository, which is what you filter a configured language list against before calling `configure`.

A read that takes no argument is an `Effect` value rather than a function: `get` of `AuthenticatedApp`, the `list` of `RepositoryVariable`, `Ruleset`, `DeploymentEnvironment` and `WorkflowDispatch`, the three reads of `RepositorySecurity`, `CodeScanning.languages`, and the `GitHubRepository` reads (`settings`, `defaultBranch`, `nodeId`, `ownerType`, `visibility`, `topics` and `customProperties`).

```ts
import { RepositoryVariable, Ruleset } from "@effected/github";
import { Effect } from "effect";

const inventory = Effect.gen(function* () {
  const variables = yield* (yield* RepositoryVariable.RepositoryVariable).list;
  const rulesets = yield* (yield* Ruleset.Ruleset).list;
  return { variables, rulesets };
});
```

`GitHubRepository` owns the repository's own settings. `updateSettings` is the faithfully typed `PATCH`; `applySettings` is the applicator above it, taking an open map, routing each key to whichever API can actually set it, and reporting what went out:

```ts
import { GitHubRepository } from "@effected/github";
import { Effect } from "effect";

const program = Effect.gen(function* () {
  const repository = yield* GitHubRepository.GitHubRepository;
  return yield* repository.applySettings({
    has_issues: true,
    has_sponsorships: false, // GraphQL-only: costs one extra read for the node id
    security_and_analysis: { secret_scanning: "enabled" },
  });
});
// GitHubRepository.AppliedSettings — { rest: [...], graphql: [...], ignored: [...] }, in the caller's own key names.
// The lists agree with the input right up until preparation drops a field
// GitHub would reject, which is what a person reading a dry run is checking for.
// `ignored` names keys neither API accepts (a typo, say): they are never sent,
// because the REST PATCH would ignore them and still answer 200. The REST key
// list is generated from GitHub's OpenAPI description; a key a later
// api-version removed is ignored only for a client pinned at or past it.
```

`updateSettings` takes octokit's own generated params, and those spell an optional field as `has_issues?: boolean` rather than `has_issues?: boolean | undefined` — so under `exactOptionalPropertyTypes` a `Partial<T>` built from your own settings schema does not assign to it at all. `RepositoryPatch.makeUnsafe` is the supported way out, and it exists so the answer is never a cast:

```ts
import { RepositoryPatch } from "@effected/github";

declare const config: { has_issues?: boolean | undefined; description?: string | undefined };

const patch = RepositoryPatch.makeUnsafe({ has_issues: config.has_issues, description: config.description });
// a RepositoryPatch.RepositoryPatch carrying only the fields that were actually set
```

Dropping the key is what the wire needs: `PATCH` reads an absent field as "leave it alone", while an explicit `null` is a value. `RepositoryPatch.Draft` is the input type — the same fields, each allowed to be an explicit `undefined`. Build the draft as an object literal where you can: a key-by-key loop defeats TypeScript's correlation between two indexed accesses, which no helper can repair.

A key that is not a repository setting, such as `headers` or `owner`, is refused before anything is sent, and so is a declared or GraphQL-only setting passed in `{ extra }`. `makeUnsafe` throws a `RepositoryPatch.RepositoryPatchError` whose `key` and `kind` say which and why. When the keys come from data, such as a settings file, use `RepositoryPatch.makeResult`, which answers the same failure in a `Result`.

`security_and_analysis` accepts both the bare `"enabled"` a human writes in a config file and the `{ status: "enabled" }` GitHub's own parameter type declares. A map touching neither GraphQL-only setting never reads the node id, so the common case stays one request. `ownerType` answers `"User"` or `"Organization"` for the repository in `Repo`, which is how a shared settings template drops the fields GitHub accepts only on an organization-owned repository before applying itself to a personal one.

`visibility` answers `"public"`, `"private"` or `"internal"` for the repository in `Repo`, and fails closed so a caller gating on "is this public?" never parses the payload itself. Only a payload saying public in both `visibility` and `private` is `"public"`; a 200 it cannot read (a null body, a missing field, an unknown value) fails `GitHubError.GitHubError` with `kind: "decode"`, and a missing repository or one the token cannot see fails `kind: "notFound"`:

```ts
import { GitHubError, GitHubRepository } from "@effected/github";
import { Effect } from "effect";

const isPublic = Effect.gen(function* () {
  const repository = yield* GitHubRepository.GitHubRepository;
  return (yield* repository.visibility) === "public";
}).pipe(Effect.catchIf(GitHubError.hasKind("notFound", "unauthorized", "decode"), () => Effect.succeed(false)));
```

## GitHub App authentication

`GitHubApp.layerClient` builds a `GitHubClient` authenticated as an app installation. The token is minted on build, re-minted a minute before it expires, and revoked on release — best effort — so a workflow does not leave live credentials behind:

```ts
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { GitHubApp } from "@effected/github";
import { Layer, Redacted } from "effect";
import { FetchHttpClient } from "effect/http";

// bind once — layers memoize by reference
const AppClient = GitHubApp.layerClient({
  appId: "Iv23liExample", // the client id, or the numeric app id as a string
  privateKey: Redacted.make(process.env.GITHUB_APP_PRIVATE_KEY as string),
  owner: "effect-ts",
}).pipe(Layer.provide(Layer.mergeAll(NodeCrypto.layerSignature, FetchHttpClient.layer)));
// Layer<GitHubClient.GitHubClient, GitHubApp.GitHubAppError> — provide it wherever a GitHubClient is needed
```

App auth requires two services: an `HttpClient`, and the `Signature` service from `effect/crypto` that signs the App JWT. An HTTP layer such as `NodeHttpClient.layerUndici` does not supply `Signature`. On Cloudflare Workers, or any runtime with WebCrypto, replace `NodeCrypto.layerSignature` with `Signature.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto))`, both from `effect/crypto`.

`appId` takes the app's client id or its numeric app id. GitHub accepts both as the JWT issuer and recommends the client id.

### Narrowing the token

A token has every permission of the installation and reaches every repository of it. `permissions`, with `repositories` (names without the owner) or `repositoryIds`, narrows it. Every member that takes a token request takes the three fields: `token`, `scopedToken`, `cachedToken`, `layerClient` and `layerCachedClient`:

```ts
import { GitHubApp } from "@effected/github";
import { Effect, Redacted } from "effect";

const readToken = GitHubApp.cachedToken({
  appId: "Iv23liExample",
  privateKey: Redacted.make("-----BEGIN PRIVATE KEY-----\n..."),
  installationId: 42,
  permissions: { contents: "read" },
  repositories: ["widgets"],
}).pipe(
  // someone who administers the account has to accept the permission, or the request has to ask for less; a retry does not help
  Effect.tapError((error) => (error.kind === "permission" ? Effect.logWarning(error.message) : Effect.void)),
);
```

`cachedToken` answers a request only with a token that was asked for with the same scope. An empty map, an empty list, and names together with ids are refused before anything is sent. A permission the installation lacks, or has at a lower level, fails with `kind: "permission"`, which rests on the wording of GitHub's message: any other refusal, or another wording, is `kind: "token"`. `status` is GitHub's HTTP status when GitHub answered with a failure.

`InstallationTokenStore` keeps the tokens under a string key: the installation id, followed for a narrowed token by a colon and a short digest of its scope. Store under the whole key. To delete every token of installation 42, delete the key `42` and the keys that begin with `42:`; `42` without the colon also matches installation 421.

Only the `GitHubApp` module imports the JWT signer for App auth — a consumer authenticating with a plain token never reaches it.

## Acting as a user: the OAuth web flow

`GitHubUserAuth` runs the OAuth web flow a GitHub App (or an OAuth App) uses to act as a user: `exchange` trades the code GitHub redirected back with, and its PKCE verifier, for the user's tokens; `refresh` renews an expiring grant; `revokeGrant` deletes the user's whole grant with HTTP Basic client authentication. It sends through the application's `HttpClient`, never through `GitHubClient`, so a Worker that only signs users in links neither the REST transport nor the JWT signer:

```ts
import { GitHubUserAuth } from "@effected/github";
import { Effect, Redacted } from "effect";

// bind once — layers memoize by reference
const UserAuth = GitHubUserAuth.layer({
  clientId: "Iv23liExample",
  clientSecret: Redacted.make(process.env.GITHUB_CLIENT_SECRET as string),
});

const renew = (refreshToken: Redacted.Redacted<string>) =>
  Effect.gen(function* () {
    const auth = yield* GitHubUserAuth.GitHubUserAuth;
    return yield* auth.refresh({ refreshToken });
  }).pipe(
    // "reconnect": the user's grant is dead; "reconfigure": the app's secret or settings
    // are wrong, so keep the tokens and let it fail on to an operator
    Effect.catchTag("GitHubUserAuthFinalError", (error) =>
      error.remedy === "reconnect" ? Effect.succeed("sign-in-again" as const) : Effect.fail(error),
    ),
  );
```

`exchange` answers `GitHubUserAuth.Tokens`: `ExpiringTokens` (access token, refresh token, and the instants both expire, from `Clock`) or `NonExpiringTokens` when the app does not expire user tokens; `refresh` always answers the expiring pair, and GitHub rotates the refresh token on every refresh. Both are encodable, with the tokens as plain strings and the times as ISO instants.

Every failure is `GitHubUserAuth.GitHubUserAuthFinalError` (GitHub refused; its `code`, `description` and `status` are kept) or `GitHubUserAuth.GitHubUserAuthTemporaryError` (network, timeout, 5xx or 429, or a body that is not a token reply — retry later and keep the tokens you hold). One temporary failure has already spent the refresh token: GitHub rotates it on every refresh it processes, so a refresh that failed after reaching GitHub (a 2xx `malformed`, or a `network` or `timeout` that ended mid-reply) answers `bad_refresh_token` when retried, and the user signs in again. GitHub refuses a bad code or refresh token with HTTP 200 and an `error` body, which is read as the refusal it is. **Branch on `remedy`, never on the tag alone:** `incorrect_client_credentials` is final too, and a handler that drops every user's tokens on any `GitHubUserAuthFinalError` signs everyone out the moment the client secret is rotated. The client secret, the code, the verifier and the tokens appear in no error message and no kept cause. `tokenUrl`, `apiUrl`, `apiVersion`, `userAgent`, `timeout` (ten seconds) are options, for GitHub Enterprise Server and Workers.

## Errors

`GitHubError.GitHubError` covers REST, `GraphQL.GitHubGraphQLError` covers GraphQL, `GitHubApp.GitHubAppError` covers app authentication, `GitHubUserAuth.GitHubUserAuthFinalError` / `.GitHubUserAuthTemporaryError` cover the OAuth user flow, `TokenPermissions.TokenPermissionError` comes from the permission comparator, and `RepositoryPatch.RepositoryPatchError` from the patch builder — shared errors, not one per resource. Some modules add an error of their own:

- `Repo.InvalidRepoRefError` from `Repo.parse`, `Repo.parseResult`, `Repo.layerFromSlug` and `Repo.layerFromConfig`, for a slug that is not `owner/repo`.
- `ChangelogInfo.InvalidChangelogRefError` from `commit` and `pullRequest` of `ChangelogInfo`, for a sha or a number that cannot name a commit or a pull request. Nothing is sent.
- `GitCommit.TreeTruncatedError` from `GitCommit.readTree`, for a tree that GitHub cut off.
- `WorkflowArtifact.ArtifactGoneError` from `WorkflowArtifact.download`, for an expired artifact.
- `WorkflowDispatch.RunTimeoutError` from `WorkflowDispatch.dispatchAndWait`, for a run not seen to finish in time.

Recover from a REST failure by its `kind`:

```ts
import { GitHubError } from "@effected/github";
import { Effect } from "effect";

declare const upsertBranch: Effect.Effect<"created" | "reset", GitHubError.GitHubError>;

const program = upsertBranch.pipe(
  Effect.catchIf(GitHubError.hasKind("rateLimited"), (error) => Effect.logWarning(`retry after ${error.retryAfterMillis}ms`)),
);
```

`GitHubError.hasKind`, `GitHubError.hasValidationCode` and `GitHubError.isBadCredentials` take any value and narrow it to the `GitHubError.GitHubError` they match, so each works on a channel that also holds a `GraphQL.GitHubGraphQLError`. The other error stays in the channel, and so does a `GitHubError` of another kind.

`kind: "refused"` means a check in this package refused the call, not GitHub: a request to another host, an empty branch or tag name, a directory read as a file, a tag that points at a tree, GraphQL variables that the document's schema refuses or that JSON cannot hold. It never carries a `status` and is never retried. Build one with `GitHubError.refused(operation, reason)`, or `GraphQL.errorRefused(operation, reason)` for a GraphQL call.

A 422 also carries GitHub's validation entries as `validation`, each a `GitHubError.ValidationEntry` with the `resource`, `field`, `code` and `message` GitHub sent. Only `already_exists` gets a `kind` of its own; for the other documented codes (`GitHubError.ValidationCode`), branch with `GitHubError.hasValidationCode` rather than reading `reason`:

```ts
import { GitHubError } from "@effected/github";
import { Effect } from "effect";

declare const createRelease: Effect.Effect<void, GitHubError.GitHubError>;

const program = createRelease.pipe(
  Effect.catchIf(GitHubError.hasValidationCode("missing_field", "invalid"), (error) =>
    Effect.logError(`bad release parameters: ${error.validation.map((entry) => entry.field).join(", ")}`),
  ),
);
```

Retrying is handled once, in the client: `RetryPolicy.standard` retries a `transport` or `rateLimited` failure with full-jitter backoff, honoring GitHub's `retry-after` header, seconds or a date, up to a configurable ceiling. `RetryPolicy.none` disables it. A `notFound`, `rejected`, `refused` or `unauthorized` failure never retries — it cannot change its mind between attempts.

## Testing

Every resource ships `makeTest(overrides?)` and `layerTest(overrides?)`: stub the members a test exercises, and every other member dies naming itself, so a test proves it touches nothing it did not stub:

```ts
import { GitBranch } from "@effected/github";
import { Effect } from "effect";

const TestBranches = GitBranch.layerTest({
  upsert: () => Effect.succeed("created"),
});
```

`GitHubFixtures.layer(fixtures)`, from `@effected/github/testing`, is the one recorded-response double that pages for real: it builds a `PageSource` over the recorded array and hands it to the same pagination engine the live client uses, so a truncation path behaves identically under test and in production. Three things about its contract are worth knowing before you write against it:

```ts
import { GitHubError } from "@effected/github";
import { GitHubFixtures } from "@effected/github/testing";

const fixtures = {
  request: {
    "GET /repos/{owner}/{repo}": { default_branch: "main" },
    // A recorded GitHubError *is* the response: this route fails with it.
    "PATCH /repos/{owner}/{repo}": GitHubError.notFound("updateSettings", "repo"),
  },
  paginate: { "GET /repos/{owner}/{repo}/rulesets": [{ id: 1, name: "main", source_type: "Repository" }] },
  requested: [], // filled in as the test runs
};

const TestClient = GitHubFixtures.layer(fixtures);
// A route with no entry above DIES naming itself, rather than failing typed.
```

- **An unstubbed route dies by default.** A missing fixture is test wiring rather than a domain outcome, and a typed failure is only loud in code that does not catch — a program handling `GitHubError.GitHubError` per resource turns a missing stub into a different execution path, and the assertions then fail for reasons that name no fixture. `unstubbed: "fail"` fails the route with a typed not-found instead, and `"empty"` serves an empty value for a suite whose subject is decisions rather than endpoints. A `graphql` document with no fixture follows the same setting, and its typed not-found is a `GraphQL.GitHubGraphQLError`.
- **A recorded `GitHubError.GitHubError` value is the response.** That is how a suite stubs a 404, a 422 or a rate limit deliberately. Leaning on a route's absence says only "unwired"; a recorded error says which route fails and why. Under `graphql`, keyed by the document's name, record a `GraphQL.GitHubGraphQLError`.
- **`fixtures.requested` records every call.** Each `GitHubFixtures.RecordedCall` carries the `kind` of surface used, the `route` (the document name for `graphql`), the `params` the call was made with (for `graphql`, the variables as the document's schema encodes them), and `perPage` for a paginated read. Params are what let a test assert what a method *sent*, which is the question any normalising write turns on.

`WorkflowArtifact.download` goes to a second host, which neither double reaches. `TestArtifactServer`, from the same entry, is an `HttpClient` with both hosts in memory, so a test runs the real redirect, retries and size limit:

```ts
import { GitHubClient, WorkflowArtifact } from "@effected/github";
import { TestArtifactServer } from "@effected/github/testing";
import { Layer, Redacted } from "effect";

const server = TestArtifactServer.make({
  artifacts: {
    77: [{ storage: 503 }, { bytes: Uint8Array.of(1, 2, 3) }], // refused once, then the bytes
    78: [{ api: 410 }], // expired
  },
});
const TestArtifacts = WorkflowArtifact.layer.pipe(
  Layer.provide(GitHubClient.layerFromToken({ token: Redacted.make("test-token") })),
  Layer.provide(server.layer),
);
```

`server.requests` has every request with its host and headers, to assert that storage never got the token. The default retry policy waits, so drive `TestClock` in a test of a retry.

## Features

- `GitHubClient` — the typed transport: `request`, `requestDecoded` (a mandatory-schema escape hatch for routes outside the generated map), `paginate` / `paginateStream`, `graphql`, and `rateLimit` (observation only — nothing here throttles on your behalf).
- `Repo` / `Repo.RepoRef` — the `{ owner, repo }` coordinate, resolved per call through `R`, with `Repo.provide` for multi-repository programs.
- `GitHubRepository` — the repository's settings as GitHub's own generated type, plus `defaultBranch`, `nodeId`, `ownerType` for gating organization-only fields, `visibility` answering `"public"`, `"private"` or `"internal"` and failing closed, `applySettings` reporting the keys it actually sent, and `topics` / `setTopics(names)`, where `setTopics` replaces the whole set and returns what GitHub stored (lowercased).
- `RepositoryPatch` — `makeUnsafe(draft)` and `makeResult(draft)` build an `updateSettings` patch from fields that may be `undefined`, under `exactOptionalPropertyTypes`, without a cast.
- `GitHubError.GitHubError` / `GraphQL.GitHubGraphQLError` — one error per transport, `kind`-routed with `hasKind` for `Effect.catchIf`; a REST 422's validation entries ride on `validation`, matched with `GitHubError.hasValidationCode`.
- `RetryPolicy` — the client's one retry policy: full-jitter backoff, server-advised delays honored up to a ceiling.
- `GitHubApp` — App JWT signing, installation token minting (narrowed to permissions and repositories on request) and revocation, app and installation identity, and `layerClient` for an App-authenticated `GitHubClient`.
- `GitHubUserAuth` — the OAuth web flow for acting as a user: PKCE code exchange, refresh, and grant revoke over the application's `HttpClient`, with failures split into final (`remedy: "reconnect"` or `"reconfigure"`) and temporary.
- `GitBranch` / `GitTag` — Git Database API refs, with `upsert` collapsing the create-or-reset dance to one call and `GitTag.latestSemver` picking the newest version-shaped tag in one pass.
- `CheckRun` — `withCheckRun` concludes on every exit path; the `truncated()` method of `CheckRun.Output` cuts rendered output to GitHub's byte limits.
- `PullRequest` / `PullRequestComment` — upserts for both, `listFiles` answering with the same full `GitHubCommit.CommitFile` records a commit read returns, `headSha`/`baseSha` on `PullRequest.Info`, plus `PullRequestComment.CommentMarker` for finding a sticky comment again. The `mergeCommitSha` of a `PullRequest.Info` is read from GraphQL `mergeCommit.oid` for merged pull requests only, because the REST object no longer carries it: `get`, `update` and `upsert` always fill it, while `list` and `listAssociatedWithCommit` fill it only with `mergeCommits: true` (one GraphQL call per 100 merged pull requests).
- `GitHubIssue` — issues and their comments, including `commentOnce` for a marked comment that is posted exactly once and never edited, `label` to look a label up before adding it, and `linkedIssues` for what a pull request closes.
- `IssueReferences.harvest` / `.harvestLists` — the closing references and reference lists in running text, each with `start` / `end` offsets.
- `IssueReferences.parseBareLine` / `.parseBareLines` — the one reference a whole line carries, for a line or every line of a text.
- `IssueReferences.parseClosingList` / `.parseReferenceList` and their `...Lists` forms — the issues one line names, for the closing keywords alone or with `ref`, `refs` and `references` too.
- `IssueReferences.collectReferenceLists` — every reference list in a multi-line text, whole-line first and inline otherwise, so no line counts twice.
- `IssueReferences.keywordFamily`, `.closingKeywords`, `.referenceKeywords` — the two keyword sets, and a keyword's family: `close`, `fix`, `resolve` or `ref`.
- `GitHubRelease` — releases and asset uploads, including the one route (`uploadAsset`, with the endpoint's optional display label) outside GitHub's generated endpoint map.
- `RepositorySecret` / `RepositoryVariable` — repository and environment secrets and variables, with the sealed-box encryption GitHub's secrets API demands kept in one module nothing else imports.
- `Ruleset` / `DeploymentEnvironment` / `RepositorySecurity` / `CodeScanning` — the rest of the configuration tier: rulesets matched by name and scope, idempotent environment writes, the three security toggles GitHub keeps off the repository endpoint, and CodeQL default setup with the language detection that gates it.
- `WorkflowDispatch` — fire a `workflow_dispatch` event, `list` the repository's workflows with the state string GitHub reports, dispatch and wait for the run it created (`WorkflowDispatch.RunTimeoutError` when it was not seen to finish in time), or cancel or re-run a run.
- `WorkflowArtifact` — download an artifact by id as the bytes of its zip, up to a size you choose, with the storage host's signed address kept out of errors, logs and spans and your token kept away from that host.
- `GitCommit` — read a tree with its file modes, build trees and commits, and commit files onto a branch without a checkout.
- `BotIdentity` — the author and committer a bot commits as, with `signoff` rendering the DCO trailer that a commit made through the Git Data API never gets from `git commit -s`.
- `Attestation` — upload and list attestations against a subject digest; building and signing the bundle is `@effected/sbom`'s job.
- `TokenPermissions` — a pure comparator between granted and required permissions, reaching nothing but `effect`.

## License

[MIT](LICENSE)
