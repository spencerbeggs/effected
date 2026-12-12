/**
 * Where a Node.js, Bun or Deno release is downloaded from, and what its archive
 * looks like inside.
 *
 * @remarks
 * Pure: no IO, no clock, no release data. Each runtime's function maps a
 * version and a host to the archive's URL, its format, the directory inside the
 * extracted tree that holds the executable, and the executable's file name.
 * The answer is exactly what a tool installer needs to fetch, extract and put a
 * runtime on `PATH`.
 *
 * Deliberately a separate subpath (`@effected/runtimes/distribution`): this
 * module imports neither the resolvers, their HTTP client nor their bundled
 * snapshots, so a GitHub Action bundle that only needs download URLs carries
 * none of them.
 *
 * The host vocabulary is Node's own `process.platform` and `process.arch`
 * spelling. {@link RuntimeHost.fromProcess} narrows those two strings to it, and
 * {@link RuntimeHost.fromRunner} maps the runner's `RUNNER_OS` and `RUNNER_ARCH`
 * onto it.
 *
 * A host a runtime does not publish for, at the version asked, is a typed
 * {@link UnsupportedHostError}, never a guessed URL. The tables are the
 * publishers' layouts as released: Node.js from `https://nodejs.org/dist`, Bun
 * and Deno from their GitHub releases.
 *
 * @example
 * ```ts
 * import { RuntimeDistribution, RuntimeHost } from "@effected/runtimes/distribution";
 * import { Option, Result } from "effect";
 *
 * const host = Option.getOrThrow(RuntimeHost.fromRunner("Linux", "X64"));
 * const node = RuntimeDistribution.nodeResult({ version: "24.11.0", ...host });
 * if (Result.isSuccess(node)) {
 *   // https://nodejs.org/dist/v24.11.0/node-v24.11.0-linux-x64.tar.gz
 *   console.log(node.success.url, node.success.subdirectory);
 * }
 * ```
 *
 * @packageDocumentation
 */

export { Runtime } from "./Runtime.js";
export {
	type DistributionError,
	type DistributionRequest,
	RuntimeArch,
	RuntimeChecksumSource,
	RuntimeDistribution,
	RuntimeHost,
	RuntimeOs,
	UnsupportedHostError,
	UnsupportedVersionError,
} from "./RuntimeDistribution.js";
