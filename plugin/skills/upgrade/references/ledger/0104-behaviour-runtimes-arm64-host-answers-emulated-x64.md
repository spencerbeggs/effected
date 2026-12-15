---
id: "0104"
title: "runtimes: an arm64 Windows or macOS host with no native build answers the x64 build with emulated: true instead of failing UnsupportedHostError"
kind: behaviour
shows: behavioural
applies:
  "@effected/runtimes": ">=0.25.0"
detect: ["UnsupportedHostError", "arch: \"x64\""]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["plain-arm-hosts-emulate"]
closes: [1675]
---

`RuntimeDistribution` in `@effected/runtimes` no longer fails with `UnsupportedHostError` for an arm64 Windows or macOS host when the release has no native arm64 build but has an x64 one. It answers the x64 build, marked with a new optional field `emulated: true`, since Windows 11 on ARM and Rosetta 2 run it. That covers Windows on ARM before Node.js 19.9.0, Bun 1.3.10 and Deno 2.6.8, and Apple silicon before Deno 1.6.0. `emulated` is absent on every native answer, never `false`. Linux on ARM, and a host whose x64 build is missing too, still fail `UnsupportedHostError`.

Check each match:

- **A handler that caught `UnsupportedHostError` to retry with `arch: "x64"`** no longer runs for these hosts. Drop the retry, or keep it only for the cases that still fail.
- **A caller that must not run an emulated build** (Windows 10 on ARM cannot run x64, and a Mac needs Rosetta installed) checks `emulated` on the answer and refuses.
- **A test that expects `UnsupportedHostError`** for one of those hosts and versions now gets an answer: update it to expect `emulated: true`.

Check the shape against the installed `.d.ts`.
