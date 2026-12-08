---
"@effected/npm": minor
---

## Breaking Changes

### Publish spans no longer record a filesystem location

The `PackagePublish` spans no longer carry the paths they publish from. A filesystem location names the user and the project, and an exporter ships every attribute off the machine. These attributes are gone:

* `effected.npm.npmrc_path`
* `effected.npm.package_dir`
* `effected.npm.tarball_path`

**Migration:** a dashboard, alert or trace query that filters or groups on one of these attributes must use another dimension, such as the span name. Nothing in your code changes.
