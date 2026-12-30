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
  at: 2026-12-30T13:14:03Z
x-okfit-integrity:
  generated:
    body: 07a20205909868c9
---

# The YAML 1.2.2 specification decides what @effected/yaml does, not another parser

## Context

The engine of [`@effected/yaml`](../modules/yaml.md) is a port of the `yaml` npm package, and three things say what a text should mean: the YAML 1.2.2 specification, the yaml-test-suite corpus and that package. They do not always agree. `yaml` reads some text the specification refuses, and it counts a second `...` as another document where production 211 lets several close one.

## Decision

The order, decided by the owner on 2026-12-29:[^owner-ruling]

1. **The YAML 1.2.2 specification decides.** What the reader accepts follows its productions.
2. **yaml-test-suite checks the reading of the specification.** A case that contradicts the specification's text is skipped singly, with its reason in the skip map. No case is skipped.[^skip-map]
3. **The `yaml` npm package is a bulk comparison only.** It finds candidates over many generated texts. A difference from it is a question for the specification and never a defect by itself.

A place where the kit departs from the specification on purpose is a rule of the package, documented as one. It refuses an alias inside the node its own anchor names, a cycle the specification allows, because a plain value of it has no end.

## Alternatives rejected

The owner stated a preference for the specification, with cases of the suite switched off selectively, and gave no reasons against the other two.[^owner-ruling] The order rejects:

- **Follow yaml-test-suite where it contradicts the specification.** Such a case is skipped.
- **Follow the `yaml` npm package.** It ranks last and settles nothing.

## Consequences

- The reader refuses some malformed text that `yaml` reads. The upgrade ledger lists the forms the kit read before and refuses now.
- A report that the kit and `yaml` differ is settled by the specification's productions.
- Comparing with `yaml` in bulk leaves differences to read by hand.

[^owner-ruling]: conversation with the repository owner, 2026-12-29: the order of the three authorities.
[^skip-map]: `packages/yaml/__test__/e2e/support/skip-map.ts`: `SKIP` and `SKIP_ASSERTIONS`, both empty.
