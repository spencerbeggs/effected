---
id: "0088"
title: "github: a transport failure has no status (was 500), a REST error's reason drops the documentation URL, and the default user agent is @effected/github"
kind: behaviour
shows: behavioural
applies:
  "@effected/github": ">=0.39.0"
detect: ["status, 500\\)", "\\.status[[:space:]]*(===|!==|==|!=)[[:space:]]*500", "documentation_url|docs\\.github\\.com/rest", "octokit-core"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["quiet-merge-shas-opt-in"]
closes: [1638]
---

With octokit's runtime gone, `@effected/github` reports some failures differently. None of these is visible to the compiler.

- **A transport failure** (no response at all: a refused connection, a reset socket) is still `kind: "transport"`, but it now has no `status`. octokit gave it `status: 500`, so code that told a network failure from a server failure by `status === 500` misreads both now. Match on `error.kind === "transport"` and on `error.status === undefined` for "no response".
- **A REST error's `reason`** is the response body's `message`, or `HTTP <status>` when there is none. octokit appended the documentation URL (`"Not Found - https://docs.github.com/rest/..."`); the reason is now just `"Not Found"`. A GraphQL HTTP failure's `reason` drops the URL too, and a HEAD error's `reason` is `HTTP <status>`. Code or a test that parsed or matched the URL out of `reason` must stop; a non-JSON error body is read as raw text.
- **The user agent** is `@effected/github`, and the `userAgent` option is put in front of it (`"my-app/1.0 @effected/github"`). It used to name `octokit-core.js` and Node.js. Update a server-side allow-list, a recorded fixture or a test that asserts the header.
- **A bare-string entry in a REST error's `errors[]`** is carried on `error.validation` as `{ message }`, so a 409 or 422 whose string entry says "already exists" now classifies as `kind: "alreadyExists"`. Remove a workaround that matched such a body's text to detect a conflict, and check a branch on `kind` that expected another kind there. This one was not probed.
- **A request body holding a `bigint`, an unsupported body or an unsupported method** is refused as `kind: "rejected"` with nothing sent.

Probed on 0.38.0 and the new release against a fetch that rejects, a 404 carrying `documentation_url`, and a 200 that records the header. Check each shape against the installed `.d.ts`.
