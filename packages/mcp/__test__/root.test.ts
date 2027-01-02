// `findRoot`: the workspace root the tools hold a caller's paths to.

import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, Layer, Path, PlatformError } from "effect";
import { findRoot } from "../src/root.js";

const dir = MemoryFileSystem.directory();

const denied = (path: string) =>
	PlatformError.systemError({
		_tag: "PermissionDenied",
		module: "FileSystem",
		method: "exists",
		pathOrDescriptor: path,
	});

describe("findRoot", () => {
	it.effect("answers the nearest pnpm workspace, past a nearer git checkout", () =>
		Effect.gen(function* () {
			assert.strictEqual(yield* findRoot("/ws/nested/src"), "/ws");
		}).pipe(
			Effect.provide(
				Layer.mergeAll(
					MemoryFileSystem.layerWith({
						"/pnpm-workspace.yaml": "",
						"/ws/pnpm-workspace.yaml": "",
						"/ws/nested/.git": dir,
						"/ws/nested/src": dir,
					}),
					Path.layer,
				),
			),
		),
	);

	it.effect("answers the nearest git checkout when no workspace encloses it, else the start", () =>
		Effect.gen(function* () {
			assert.strictEqual(yield* findRoot("/repo/inner/src"), "/repo/inner");
			assert.strictEqual(yield* findRoot("/plain/src"), "/plain/src");
		}).pipe(
			Effect.provide(
				Layer.mergeAll(
					MemoryFileSystem.layerWith({
						"/repo/.git": dir,
						"/repo/inner/.git": dir,
						"/repo/inner/src": dir,
						"/plain/src": dir,
					}),
					Path.layer,
				),
			),
		),
	);

	it.effect("looks past a directory whose marker cannot be read", () =>
		Effect.gen(function* () {
			assert.strictEqual(yield* findRoot("/ws/locked/src"), "/ws");
		}).pipe(
			Effect.provide(
				Layer.mergeAll(
					MemoryFileSystem.layerWith(
						{ "/ws/pnpm-workspace.yaml": "", "/ws/locked/pnpm-workspace.yaml": "", "/ws/locked/src": dir },
						{ faults: { exists: (path) => (path.startsWith("/ws/locked/") ? Effect.fail(denied(path)) : undefined) } },
					),
					Path.layer,
				),
			),
		),
	);
});
