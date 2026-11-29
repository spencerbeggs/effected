---
id: "0032"
title: "PackageJsonFile, ConfigFile, ManagedSection and SchemaFile take confineTo"
kind: adopt
shows: none
applies:
  "@effected/package-json": ">=0.33.0"
  "@effected/config-file": ">=0.32.0"
  "@effected/templates": ">=0.21.0"
  "@effected/schemastore": ">=0.34.0"
detect: ["AtomicFile\\.write"]
closes: ["#1456"]
changesets: ["package-json-confine-to", "config-file-confine-to", "templates-confine-to-strict-read", "schemastore-confine-to"]
---

The forwarding writers now take `confineTo` with `AtomicFile.write`'s semantics: `PackageJsonFile` (write, writeManifest, modify), `ConfigFile` (write, save, update), `ManagedSection` and `SchemaFile`. Find code that drops to `AtomicFile.write` only to pass `confineTo`, and go back to the writer. A refusal arrives as the writer's existing write error with the `PlatformError` as its cause, so no error channel changes.

- Under `confineTo`, the writers that create a missing parent do it with `AtomicFile.makeParents`, so an absent root now fails `NotFound` instead of being created. Unconfined writes are unchanged.
- The reads before a write (`modify`'s read, `ManagedSection`'s load, `SchemaFile`'s compare) are not confined. `SchemaFile` reports an unchanged target without running the check.
- Check the option on each writer's installed `.d.ts`.
