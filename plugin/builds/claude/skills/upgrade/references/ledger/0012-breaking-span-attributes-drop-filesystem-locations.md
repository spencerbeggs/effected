---
id: "0012"
title: "git, npm, templates, config-file: spans and logs no longer record a filesystem location"
kind: breaking
shows: behavioural
applies:
  "@effected/git": ">=0.44.0"
  "@effected/npm": ">=0.38.0"
  "@effected/templates": ">=0.24.0"
  "@effected/config-file": ">=0.40.0"
detect: ["effected\\.(git\\.(cwd|clone_directory|worktree_path|config_file)|npm\\.(npmrc_path|package_dir|tarball_path)|templates\\.path)"]
exclude: ["*.md", "**/CHANGELOG.md"]
changesets: ["git-no-filesystem-location-spans", "npm-no-filesystem-location-spans", "templates-no-filesystem-location-spans", "config-file-no-filesystem-location-spans", "breaking-floor-effected-changesets", "breaking-floor-effected-lockfiles", "breaking-floor-effected-pnpm", "breaking-floor-effected-app", "breaking-floor-effected-xdg"]
closes: [1612]
---

The kit's spans and log annotations no longer carry any attribute that names a place on the machine. An exporter ships every attribute off the machine, and an absolute path names the user and the project. These attributes are gone:

- `git`: `effected.git.cwd` (every `Git` span and the subprocess log line), `effected.git.clone_directory`, `effected.git.worktree_path` and `effected.git.config_file`.
- `npm`: `effected.npm.npmrc_path`, `effected.npm.package_dir` and `effected.npm.tarball_path` on the `PackagePublish` spans.
- `templates`: `effected.templates.path` on the `ManagedSection` spans.
- `config-file`: `file.path` on `effected.config_file.ConfigFile.read`.

Repository-relative values stay: refs, config keys, remote names, pathspecs, and section keys and counts.

Nothing in your code fails to compile. Search your dashboards, alerts, trace queries and any test that asserts a span's attributes for these names, and move each one to another dimension, such as the span name, a ref or a remote name. If your own spans copy a kit attribute's name, check that they do not record an absolute path either.

`changesets`, `lockfiles` and `pnpm` raise their peer floor to `@effected/npm` 0.38.0. `app` and `xdg` raise theirs to `@effected/config-file` 0.40.0, and `app` also to `@effected/memfs` 0.33.0. Move those packages together in one install.
