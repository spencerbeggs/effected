---
id: "0021"
title: "github: the mint has one span, and a list reply that is no list fails"
kind: behaviour
shows: behavioural
applies:
  "@effected/github": ">=0.46.0"
detect: ["effected\\.github\\.GitHubClient\\.request", "\\.paginate(Stream)?\\(", "GitHubApp\\.(layer|clientLayer|cachedToken|cachedClientLayer)"]
exclude: ["*.md"]
closes: ["#1805"]
changesets: ["github-app-replies"]
---

- The request that mints an installation token has no `effected.github.GitHubClient.request` or HTTP span any more, because both ended with the raw token. If a dashboard or a test counts those, read `effected.github.GitHubApp.token` for the mint.
- `paginate` and `paginateStream` fail with `kind: "decode"` when a successful reply holds no list. They answered an empty list before. A test whose fake answers a list route with an object now fails: make it answer an array, or an object that holds one.
- `paginate` on `GET /repos/{owner}/{repo}/compare/{basehead}`, `GET /repos/{owner}/{repo}/commits/{ref}/status` and `GET /orgs/{org}/copilot/billing/seats` answers the items. Remove a workaround for the empty list these gave.
