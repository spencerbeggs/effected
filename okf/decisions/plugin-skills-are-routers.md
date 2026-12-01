---
type: Decision
title: The plugin's skills are six routers over topic pages
description: "The effected plugin ships six model-invocable router skills (effect, effect-testing, effect-cli-and-mcp, effected-packages, actions, effected-tool) and two user-only task skills, each former skill a topic page under its router, so every description fits pluginfinity's listing budget and each agent preloads routers, not a domain's every page."
status: stable
x-okfit-supersedes: front-end-skills-stay-separate.md
tags:
  - architecture
  - dx
sources:
  - id: issue-1486
    resource: https://github.com/spencerbeggs/effected/issues/1486
    title: "Restructure the effected plugin to fit pluginfinity's listing and preload budgets"
  - id: plugin-skills
    resource: ../../plugin/skills
  - id: pluginfinity-npm
    resource: "npm:pluginfinity"
generated:
  by: "okfit/claude-code"
  at: 2026-11-30T23:32:47Z
x-okfit-integrity:
  generated:
    body: 24e1a7c83bffcf4a
  verified:
    by: human:spencer
    at: 2026-12-01T00:44:32Z
    content: 1d794de01b09c87a
verified:
  - by: human:spencer
    at: 2026-12-01T00:44:32Z
---

# The plugin's skills are six routers over topic pages

## Context

The plugin had grown to 35 skills. pluginfinity 0.5 reports a listing budget of 3,000 characters of descriptions per
plugin, about eight model-invocable skills, 300 characters per description and 6,000 words of skill bodies per agent
preload.[^pluginfinity-npm] The plugin used about 24,000 listing characters on Claude Code, and its three code-writing
agents preloaded between 30,000 and 35,000 words each. Both hosts drop descriptions once the listing budget is spent,
and in one measured session 28 of the 35 skills were listed by name only.[^issue-1486] The session-start briefing listed
every skill to make up for it, at a cost paid in every session.

[D6](front-end-skills-stay-separate.md) kept the CLI and MCP skills separate from `design-patterns` so that each
front end loaded alone. Under the budgets, separate skills cost a listing slot each and a second decision at trigger
time, while a page behind a router costs nothing until a task reaches it.

## Decision

The plugin ships eight skills:[^plugin-skills]

| Skill | Holds |
| --- | --- |
| `effect` | planning, house style, idioms, Schema, services and layers, observability, source lookup, the core module index, hardening untrusted input |
| `effect-testing` | testing Effect code with `@effect/vitest` |
| `effect-cli-and-mcp` | CLIs, MCP servers and the carrier pattern for a tool with several bins |
| `effected-packages` | the package index, the construct index, running commands and tools |
| `actions` | GitHub Actions, the GitHub API, release and publish, supply-chain attestation |
| `effected-tool` | `effected package build`, TSDoc and API Extractor, `effected schema` |
| `upgrade` | user-only: move a repository onto a new kit release |
| `bootstrapping-an-action` | user-only: the action-template interview |

- **Each former `SKILL.md` is a topic page** at `references/<topic>.md`, and its references sit under
  `references/<topic>/`.
- **A router's body holds the rules that bite for every task in its domain** and a table naming each topic page with a
  condition for reading it. A router with more than about thirty pages also ships a generated `references/index.md`.
- **Each agent preloads routers, not pages.** `effect-developer` preloads `effect`, `effected-packages` and
  `effect-testing`. `effect-reviewer` preloads `effect-testing`, `effect` and `effected-packages`. `action-engineer`
  preloads `actions` and `effected-packages`, and `tsdoc-fixer` preloads `effected-tool`.
- **Testing stays its own skill.** It has its own moment and is the reviewer's first preload.
- **Repository knowledge leaves the plugin.** `building-a-format-package` moved to this repository's
  `.claude/skills/`. The repository framing of `hardening-a-parser-port` moved to
  [the input-hardening standards](../conventions/input-hardening-standards.md), and its general half is the `effect`
  skill's untrusted-input page.

## Alternatives rejected

**One skill per front end, as D6 decided.** The CLI and MCP pages share their moment, building a tool's front end,
and their references already cross-link. Two skills cost two listing slots and a choice between them that the router's
table makes instead.

**Shortening every description and keeping 35 skills.** The budgets cap the count as well as the length. Thirty-five
300-character descriptions are still 10,500 characters, three times the listing budget.

## Consequences

- No budget note remains on either build target, and each agent's preload is under 6,000 words.
- The session-start briefing names the routers instead of every skill.
- A command a page runs with the `{{skill_dir}}` token lives in its router's `SKILL.md`, because the token is only known
  to expand in a body.
- `plugin/__test__/skill-structure.bats` pins the shape: every relative link and anchor resolves, each small router
  names every page, and each indexed router's index is current.

[^issue-1486]: [#1486](https://github.com/spencerbeggs/effected/issues/1486) — the measurements on 2026-11-29.
[^plugin-skills]: `plugin/skills` — one directory per skill.
[^pluginfinity-npm]: `npm:pluginfinity` — the 0.5 budget notes `description-long`, `listing-over-budget`,
    `skills-over-budget` and `preload-over-budget`.
