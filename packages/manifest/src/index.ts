/**
 * The `bundle.json` manifest of a documentation bundle as pure schemas, with no IO.
 *
 * {@link BundleManifest.decode} reads a parsed manifest and {@link BundleManifest.encode} produces the value a writer
 * serializes. {@link ManifestSource.decode} reads the file an author checks in, which carries no `spec` and no
 * `project`.
 *
 * @packageDocumentation
 */

/** The emitted `bundle.json` manifest: its schemas, its decode and encode boundaries, its constants and its error. */
export * as BundleManifest from "./BundleManifest.js";
/** The `bundle.json` source file an author checks in: the manifest without its `spec` and `project` fields. */
export * as ManifestSource from "./ManifestSource.js";
