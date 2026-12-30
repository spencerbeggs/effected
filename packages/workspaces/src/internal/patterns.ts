// Reading the workspace `packages:` pattern list.
//
// pnpm records it in `pnpm-workspace.yaml`; every other repository, whatever
// manager it uses, records it in the root package.json `workspaces` field
// (array form, or the legacy `{ packages: [...] }` object form). The YAML is parsed with `@effected/yaml`.

import { PackageJsonFormat } from "@effected/package-json";
import * as Yaml from "@effected/yaml/Yaml";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Result from "effect/Result";

/** The reason a pattern read failed, with the file it failed on. */
export interface PatternReadFailure {
	readonly path: string;
	readonly kind: "read" | "invalidYaml" | "invalidJson";
	readonly cause: unknown;
}

/** The string entries of `value` when it is an array, else `undefined`. */
export const stringsOf = (value: unknown): ReadonlyArray<string> | undefined =>
	Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : undefined;

/** The `packages:` list of a `pnpm-workspace.yaml` document. Total on a parsed document. */
export const pnpmPatternsOf = (document: unknown): ReadonlyArray<string> => {
	if (document === null || typeof document !== "object") return [];
	return stringsOf((document as Record<string, unknown>).packages) ?? [];
};

/** The `workspaces` field of a root package.json, in either supported shape. */
export const manifestPatternsOf = (manifest: unknown): ReadonlyArray<string> => {
	if (manifest === null || typeof manifest !== "object") return [];
	const workspaces = (manifest as Record<string, unknown>).workspaces;
	const direct = stringsOf(workspaces);
	if (direct !== undefined) return direct;
	if (workspaces !== null && typeof workspaces === "object" && "packages" in workspaces) {
		return stringsOf((workspaces as { readonly packages: unknown }).packages) ?? [];
	}
	return [];
};

/**
 * The patterns a root declares, and the root manifest when it is their source
 * — none when `pnpm-workspace.yaml` supplied them or no manifest exists. The
 * manifest is what decides whether npm's own pattern rules apply
 * (`internal/membership.ts`).
 */
export interface PatternSource {
	readonly patterns: ReadonlyArray<string>;
	readonly manifest: Option.Option<Record<string, unknown>>;
}

/**
 * The workspace `packages:` patterns for `root`: `pnpm-workspace.yaml` first,
 * then the root package.json `workspaces` field. An absent config is a
 * standalone package, not an error — it yields an empty list.
 */
export const readPatterns = (
	root: string,
): Effect.Effect<ReadonlyArray<string>, PatternReadFailure, FileSystem.FileSystem | Path.Path> =>
	Effect.map(readPatternSource(root), (source) => source.patterns);

/** {@link readPatterns}, with the root manifest when it is the pattern source. */
export const readPatternSource = (
	root: string,
): Effect.Effect<PatternSource, PatternReadFailure, FileSystem.FileSystem | Path.Path> =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;

		// A config file that EXISTS but cannot be read is not a config file that
		// declares no patterns. Substituting "" / "{}" made those two outcomes
		// literally identical, so the failure was invisible by construction — the
		// same silent-degradation family as absorbing a `readDirectory` error into
		// an empty directory listing. An ABSENT file is still fine: that is a real,
		// distinguishable condition meaning "no config here".
		const pnpmWorkspacePath = path.join(root, "pnpm-workspace.yaml");
		const hasPnpmWorkspace = yield* fs.exists(pnpmWorkspacePath).pipe(Effect.orElseSucceed(() => false));
		if (hasPnpmWorkspace) {
			const content = yield* fs
				.readFileString(pnpmWorkspacePath)
				.pipe(Effect.mapError((cause): PatternReadFailure => ({ path: pnpmWorkspacePath, kind: "read", cause })));
			const document = yield* Yaml.parse(content).pipe(
				Effect.mapError((cause): PatternReadFailure => ({ path: pnpmWorkspacePath, kind: "invalidYaml", cause })),
			);
			const patterns = pnpmPatternsOf(document);
			if (patterns.length > 0) return { patterns, manifest: Option.none() };
		}

		const manifestPath = path.join(root, "package.json");
		const hasManifest = yield* fs.exists(manifestPath).pipe(Effect.orElseSucceed(() => false));
		if (!hasManifest) return { patterns: [], manifest: Option.none() };

		const content = yield* fs
			.readFileString(manifestPath)
			.pipe(Effect.mapError((cause): PatternReadFailure => ({ path: manifestPath, kind: "read", cause })));
		// Only unparseable text fails. Valid JSON that is not an object (`null`,
		// an array, a scalar) declares no patterns — the same empty list
		// `manifestPatternsOf` gives any non-object — so it is not an error here.
		const manifest = PackageJsonFormat.parseObjectResult(content);
		if (Result.isSuccess(manifest)) {
			return { patterns: manifestPatternsOf(manifest.success), manifest: Option.some(manifest.success) };
		}
		if (manifest.failure.reason === "not-an-object") return { patterns: [], manifest: Option.none() };
		return yield* Effect.fail<PatternReadFailure>({ path: manifestPath, kind: "invalidJson", cause: manifest.failure });
	});
