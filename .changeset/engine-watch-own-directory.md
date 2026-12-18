---
"@effected/engine": patch
---

## Bug Fixes

* `effected action build --watch` no longer sometimes builds a second time on macOS right after its first build. The event for the `.github` directory the build had just created was read as a changed file inside it, reported as `rebuilding: .github/.github`.
* A change to the package directory itself, such as its permissions, no longer starts a rebuild in `--watch`.
