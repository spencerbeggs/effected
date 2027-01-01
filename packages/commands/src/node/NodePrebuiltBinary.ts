/**
 * The Node.js host for `PrebuiltBinary.resolveSync`: the running process's platform facts, and module resolution from
 * inside the package that declares the optional dependencies.
 *
 * @example
 * ```ts
 * import { PrebuiltBinary } from "@effected/commands";
 * import { NodePrebuiltBinary } from "@effected/commands/node";
 *
 * const binary = PrebuiltBinary.resolveSync(
 *   { packages: { "darwin-arm64": "@acme/cli-darwin-arm64" }, binary: "bin/acme" },
 *   NodePrebuiltBinary.makeHost(import.meta.url),
 * );
 * ```
 *
 * @packageDocumentation
 */

import process from "node:process";
import type * as PrebuiltBinary from "../PrebuiltBinary.js";
import { requireFrom } from "./internal/anchor.js";

/**
 * The running Node's libc on Linux, read from the process report header;
 * absent elsewhere or when unknown.
 *
 * The rule: Node writes `header.glibcVersionRuntime` only in a glibc build
 * (as the `gnu_get_libc_version()` string), so a string there means glibc and
 * its absence means musl. `@effected/github-actions`' pnpm detection also
 * reads an empty string as musl; Node never writes one, so the two agree on
 * every real report. `getReport()` builds a whole diagnostic report, so the
 * answer is computed once per process, with the report's network section
 * (which can stall on slow DNS) excluded for the call.
 */
const detectLibc = (): PrebuiltBinary.PrebuiltTarget["libc"] => {
	if (process.platform !== "linux") return undefined;
	// `excludeNetwork` is missing from `@types/node`'s `ProcessReport`.
	const report = process.report as (NodeJS.ProcessReport & { excludeNetwork?: boolean }) | undefined;
	if (report === undefined) return undefined;
	const excluded = report.excludeNetwork;
	try {
		report.excludeNetwork = true;
		const header = (report.getReport() as { readonly header?: { readonly glibcVersionRuntime?: unknown } })?.header;
		if (header === undefined) return undefined;
		return typeof header.glibcVersionRuntime === "string" ? "glibc" : "musl";
	} catch {
		return undefined;
	} finally {
		if (excluded !== undefined) report.excludeNetwork = excluded;
	}
};

let libcOnce: { readonly libc: PrebuiltBinary.PrebuiltTarget["libc"] } | undefined;

/** {@link detectLibc}, run at most once per process. */
const nodeLibc = (): PrebuiltBinary.PrebuiltTarget["libc"] => {
	if (libcOnce === undefined) libcOnce = { libc: detectLibc() };
	return libcOnce.libc;
};

/**
 * `PrebuiltBinary.PrebuiltHost` for the running Node process, resolving from `anchor`.
 *
 * @remarks
 * `anchor` must be a module of the package that DECLARES the optional
 * dependencies — pass that module's `import.meta.url`. `require.resolve` finds
 * an optional dependency only from inside its declaring package (a transitive
 * optional dependency is never hoisted where another package could see it), so
 * the kit cannot supply the anchor itself. The target is `process.platform` and
 * `process.arch`, plus the libc on Linux: glibc when the process report names a
 * glibc runtime, musl otherwise.
 *
 * @public
 */
export const makeHost = (anchor: string | URL): PrebuiltBinary.PrebuiltHost => {
	const libc = nodeLibc();
	// One `createRequire` for the host: a failing resolution probes several specifiers from the same anchor.
	const anchored = requireFrom(anchor);
	return {
		target: { platform: process.platform, arch: process.arch, ...(libc === undefined ? {} : { libc }) },
		resolve: (specifier) => anchored.resolve(specifier),
	};
};
