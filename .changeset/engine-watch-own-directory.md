---
"@effected/engine": patch
---

## Bug Fixes

* `effected action build --watch` no longer sometimes builds a second time on macOS right after its first build. The event for the `.github` directory the build had just created was read as a changed file inside it, reported as `rebuilding: .github/.github`.
* A change to the package directory itself, such as its permissions, no longer starts a rebuild in `--watch`.
* `effected schema validate`, the `schema_validate` MCP tool and `AjvInstanceValidator` name the key in a finding about a property the document does not allow. The finding points at the object that holds the key, so the key itself was missing.
