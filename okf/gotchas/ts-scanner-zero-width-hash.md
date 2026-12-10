---
type: Gotcha
title: TypeScript's token scanner answers a zero-width token on a hash and a hand-steered walk spins forever
description: "TypeScript 7's typescript/ast scanner returns a zero-width PrivateIdentifier for a # not followed by an identifier character, as inside a regular expression like /[#]/ scanned as division; a test that steps the scanner by hand hangs unless it bounds its steps and rescans a slash as a regex."
status: draft
resource: ../../packages/github-actions/__test__/ambientReads.test.ts
stale_after: "2027-03-10T00:00:00Z"
tags:
  - testing
sources:
  - id: ambient-reads-test
    resource: ../../packages/github-actions/__test__/ambientReads.test.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-10T06:41:09Z
x-okfit-integrity:
  generated:
    body: 5ec133fec2d1b51d
---

# TypeScript's token scanner answers a zero-width token on a hash and a hand-steered walk spins forever

## What a reader sees

A test walks source text with the scanner from `typescript/ast`, token by
token, to find reads of ambient state without false matches in strings,
templates and comments. On one input it never finishes: the suite times out,
or the process spins, with no failure to read.

## What they will wrongly conclude

That the walk's own loop has a bug, or that the file under test is enormous.
The input is often a single short line holding a regular expression such as
`/[#]/`.

## What is actually true

The scanner reads a `/` as division unless told otherwise, so a regular
expression's body is scanned as code. A `#` there that is not followed by an
identifier character makes it answer a zero-width `PrivateIdentifier`: the
token ends where it began, the next scan starts at the same position, and the
walk never advances.[^ambient-reads-test]

Two guards, both in the suite that hit it: where the previous token cannot end
an expression, rescan the `/` as a regular expression literal, which makes the
body one token; and bound the walk, so every scan must end past the token
before it, throwing with the position and line when one does not. The bound
turns a scanner that stalls on some other input into a failing test with a
position instead of a hang. The same rescan is how a template's remaining text
stays a template span after a `}`. The heuristic for "where a regex may
follow" is imperfect at the edges (a `)` closing an `if` condition, a `}`
closing a block), which the bound catches rather than the heuristic.

[^ambient-reads-test]: `packages/github-actions/__test__/ambientReads.test.ts`
