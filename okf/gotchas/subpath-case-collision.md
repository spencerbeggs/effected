---
type: Gotcha
title: Two subpaths that differ only in case can build clean
description: 'An export key that differs only in case from a module name builds with no diagnostic today, and fails the build once the package takes "./*".'
status: stable
stale_after: "2027-06-28T00:00:00Z"
resource: ../../packages/bundler/src/entries/expand-wildcards.ts
tags:
  - bundle
  - dx
sources:
  - id: expand-wildcards
    resource: ../../packages/bundler/src/entries/expand-wildcards.ts
  - id: bundler
    resource: ../../packages/bundler/src/Bundler.ts
  - id: gate
    resource: ../../__test__/exports-case.test.ts
  - id: schema-org-package-json
    resource: ../../packages/schema-org/package.json
generated:
  by: "okfit/claude-code"
  at: 2026-12-28T18:34:48Z
x-okfit-integrity:
  generated:
    body: f971834fb5c5d70a
---

# Two subpaths that differ only in case can build clean

## What a reader sees

A package gets a hand-written key such as `"./conformance"`, over an entry
file of another name, while it also has a module `src/Conformance.ts`. The
build succeeds with no warning. The published files hold `conformance.js`
for the key and `Conformance2.js` for the module, under both declaration
layouts.

## What a reader wrongly concludes

The two names do not clash, or the bundler would have said so.

## What is actually true

On macOS and Windows, `conformance.js` and `Conformance.js` are one file.
The build's output shows the module's file renamed to `Conformance2.js`, with no
message about it. The `exports-case-collision` check reads only export keys, and
a module that no key names has none.[^expand-wildcards]

The check is `exports-case-collision`, and its severity depends on the map:

- A map with a `"./*"` pattern gives every module a key. Two keys that differ
  only in case then fail the build with a `BuildConfigError`.[^expand-wildcards]
- A map written by hand warns with `exports-case-collision`. The warning never
  fails a build, and a `suppressWarnings` rule can silence it.[^bundler]

So a shape that builds today breaks when the package takes `"./*"`.

The root test `exports-case.test.ts` refuses it before any build. It reads
every package's export keys and the module files directly in `src/`, and
compares them in lower case.[^gate]

## The check

Name a subpath for what it does, and give its entry file a name of its own.
`@effected/schema-org` publishes `./validate` from
`src/conformance-entry.ts`, beside the module `Conformance.ts`.[^schema-org-package-json] Do not rename
the module: its name is the API name, per
[module-per-concept layout](../conventions/module-per-concept-layout.md).

To keep a module from becoming a subpath, set its key to `null`.

[^expand-wildcards]: `packages/bundler/src/entries/expand-wildcards.ts`
[^bundler]: `packages/bundler/src/Bundler.ts`
[^gate]: `__test__/exports-case.test.ts`
[^schema-org-package-json]: `packages/schema-org/package.json`
