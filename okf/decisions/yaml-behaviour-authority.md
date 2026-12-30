---
type: Decision
title: The YAML 1.2.2 specification decides what @effected/yaml does, not another parser
description: "What a YAML text means in @effected/yaml follows the specification; yaml-test-suite checks the reading of it, a case that contradicts its text is skipped singly with a reason, and the yaml npm package is a bulk comparison only."
status: draft
tags:
  - architecture
  - compat
  - testing
sources:
  - id: owner-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2026-12-29T00:00:00Z"
  - id: skip-map
    resource: ../../packages/yaml/__test__/e2e/support/skip-map.ts
generated:
  by: okfit/claude-code
  at: 2026-12-30T13:05:23Z
x-okfit-integrity:
  generated:
    body: 6d3b103e2ab1a1e3
---

# The YAML 1.2.2 specification decides what @effected/yaml does, not another parser

## Context

The engine of [`@effected/yaml`](../modules/yaml.md) is a port of the `yaml` npm package, and three things say what a text should mean: the YAML 1.2.2 specification, the yaml-test-suite corpus and that package. They do not always agree. `yaml` reads some text the specification refuses, and it counts a second `...` as another document where production 211 lets several close one.

## Decision

The order, decided by the owner on 2026-12-29:[^owner-ruling]

1. **The YAML 1.2.2 specification decides.** A change of what the reader accepts names the production it follows.
2. **yaml-test-suite checks the reading of the specification.** A case that contradicts the specification's text is skipped singly, with its reason in the skip map. No case is skipped.[^skip-map]
3. **The `yaml` npm package is a bulk comparison only.** It finds candidates over many generated texts. A difference from it is a question for the specification and never a defect by itself.

A place where the kit departs from the specification on purpose is a rule of the package, documented as one. It refuses an alias inside the node its own anchor names, a cycle the specification allows, because a plain value of it has no end.

## Alternatives rejected

- **Follow the `yaml` npm package.** It is what most JavaScript programs read YAML with, so agreement would surprise fewest users. It also accepts malformed text, and a new release of it could change what the kit's own files mean.
- **Follow yaml-test-suite alone.** It covers a fixed list of cases and says nothing of the texts between them: the harness passed in full while the reader still accepted malformed text.

## Consequences

- The reader refuses text that `yaml` reads. A user who meets this has to correct the text, and the upgrade ledger lists each such form.
- A report that the kit and `yaml` differ is settled by a production number, and the test that follows cites it.
- Comparing with `yaml` in bulk leaves differences to read by hand.

[^owner-ruling]: conversation with the repository owner, 2026-12-29: the order of the three authorities.
[^skip-map]: `packages/yaml/__test__/e2e/support/skip-map.ts`: `SKIP` and `SKIP_ASSERTIONS`, both empty.
