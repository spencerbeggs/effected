// `ConfigResolver.upwardWalk` bounded at a marker: `stopAtMarker`, with
// `acceptMarker` and `requireMarker`. The case that matters is a config file
// planted ABOVE the project, so every fixture puts one there.

import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Cause, Effect, Exit, Layer, Option, Path } from "effect";
import type { UpwardWalkOptions } from "../src/ConfigResolver.js";
import { ConfigResolver } from "../src/ConfigResolver.js";

const tree = Layer.mergeAll(
	MemoryFileSystem.layerWith({
		"/tmp/app.toml": "planted = true",
		"/tmp/repo/.git/HEAD": "ref",
		"/tmp/repo/pkg/.keep": "",
		// A second repository with its own config, and one inside it whose marker is refused.
		"/tmp/configured/.git": "gitdir: x",
		"/tmp/configured/app.toml": "mine = true",
		"/tmp/configured/inner/.git": "gitdir: planted",
		"/tmp/configured/inner/pkg/.keep": "",
		// A config and a marker planted together.
		"/tmp/shared/.git": "gitdir: planted",
		"/tmp/shared/app.toml": "planted = true",
		"/tmp/shared/job/.keep": "",
		// No marker at all between here and the root.
		"/tmp/loose/app.toml": "loose = true",
		"/tmp/bare/pkg/.keep": "",
	}),
	Path.layer,
);

const base = { filename: "app.toml" } as const;

describe("ConfigResolver.upwardWalk stopAtMarker", () => {
	it.effect("control: unbounded, the walk picks up the planted config above the repository", () =>
		Effect.gen(function* () {
			const found = yield* ConfigResolver.upwardWalk({ ...base, cwd: "/tmp/repo/pkg" }).resolve;
			assert.deepStrictEqual(found, Option.some("/tmp/app.toml"));
		}).pipe(Effect.provide(tree)),
	);

	it.effect("looks no higher than the nearest directory holding a marker", () =>
		Effect.gen(function* () {
			const resolver = ConfigResolver.upwardWalk({ ...base, cwd: "/tmp/repo/pkg", stopAtMarker: [".git"] });
			assert.deepStrictEqual(yield* resolver.resolve, Option.none());
			const probe = yield* resolver.resolveProbe ?? Effect.die("no resolveProbe");
			assert.deepStrictEqual(probe.probed, ["/tmp/repo/pkg/app.toml", "/tmp/repo/app.toml"]);
		}).pipe(Effect.provide(tree)),
	);

	it.effect("probes the marker's own directory, whichever marker it holds", () =>
		Effect.gen(function* () {
			const found = yield* ConfigResolver.upwardWalk({
				...base,
				cwd: "/tmp/configured",
				stopAtMarker: [".hg", ".git"],
				requireMarker: true,
			}).resolve;
			assert.deepStrictEqual(found, Option.some("/tmp/configured/app.toml"));
		}).pipe(Effect.provide(tree)),
	);

	it.effect("walks on to the filesystem root when no directory holds a marker", () =>
		Effect.gen(function* () {
			const found = yield* ConfigResolver.upwardWalk({ ...base, cwd: "/tmp/bare/pkg", stopAtMarker: [".git"] }).resolve;
			assert.deepStrictEqual(found, Option.some("/tmp/app.toml"));
		}).pipe(Effect.provide(tree)),
	);

	it.effect(
		"under requireMarker finds and probes nothing when no directory holds a marker, the start's own included",
		() =>
			Effect.gen(function* () {
				const resolver = ConfigResolver.upwardWalk({
					...base,
					cwd: "/tmp/loose",
					stopAtMarker: [".git"],
					requireMarker: true,
				});
				const probe = yield* resolver.resolveProbe ?? Effect.die("no resolveProbe");
				assert.deepStrictEqual(probe, { match: Option.none(), probed: [] });
			}).pipe(Effect.provide(tree)),
	);

	it.effect("climbs past a marker acceptMarker refuses to the next accepted one", () =>
		Effect.gen(function* () {
			const asked: Array<string> = [];
			const resolver = ConfigResolver.upwardWalk({
				...base,
				cwd: "/tmp/configured/inner/pkg",
				stopAtMarker: [".git"],
				requireMarker: true,
				acceptMarker: (dir, marker) =>
					Effect.sync(() => {
						asked.push(`${dir}/${marker}`);
						return dir === "/tmp/configured";
					}),
			});
			assert.deepStrictEqual(yield* resolver.resolve, Option.some("/tmp/configured/app.toml"));
			assert.deepStrictEqual(asked, ["/tmp/configured/inner/.git", "/tmp/configured/.git"]);
		}).pipe(Effect.provide(tree)),
	);

	it.effect("counts a refused marker as none: to the root by default, nothing under requireMarker", () =>
		Effect.gen(function* () {
			const refusing = {
				...base,
				cwd: "/tmp/repo/pkg",
				stopAtMarker: [".git"],
				acceptMarker: () => Effect.succeed(false),
			};
			assert.deepStrictEqual(yield* ConfigResolver.upwardWalk(refusing).resolve, Option.some("/tmp/app.toml"));
			assert.deepStrictEqual(
				yield* ConfigResolver.upwardWalk({ ...refusing, requireMarker: true }).resolve,
				Option.none(),
			);
		}).pipe(Effect.provide(tree)),
	);

	// Whoever can plant a config file can plant a marker beside it, so requireMarker alone does not refuse the pair.
	it.effect("a marker planted beside the config is met unless acceptMarker refuses it", () =>
		Effect.gen(function* () {
			const bounded = { ...base, cwd: "/tmp/shared/job", stopAtMarker: [".git"], requireMarker: true };
			assert.deepStrictEqual(yield* ConfigResolver.upwardWalk(bounded).resolve, Option.some("/tmp/shared/app.toml"));
			assert.deepStrictEqual(
				yield* ConfigResolver.upwardWalk({ ...bounded, acceptMarker: () => Effect.succeed(false) }).resolve,
				Option.none(),
			);
		}).pipe(Effect.provide(tree)),
	);

	it.effect("an empty marker list is a defect, never an unbounded walk", () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(
				ConfigResolver.upwardWalk({ ...base, cwd: "/tmp/repo/pkg", stopAtMarker: [] }).resolve,
			);
			assert.isTrue(Exit.isFailure(exit) && Cause.hasDies(exit.cause));
		}).pipe(Effect.provide(tree)),
	);

	it("is exclusive by type with the other bounds, and its companions need it", () => {
		const accepted: UpwardWalkOptions = { filename: "x", stopAtMarker: [".git"], requireMarker: true };
		// @ts-expect-error a marker and a lexical ceiling
		const lexical: UpwardWalkOptions = { filename: "x", stopAtMarker: [".git"], stopAt: "/repo" };
		// @ts-expect-error a marker and a physical ceiling
		const physical: UpwardWalkOptions = { filename: "x", stopAtMarker: [".git"], ceiling: "/repo" };
		// @ts-expect-error requireMarker names no marker to require
		const required: UpwardWalkOptions = { filename: "x", requireMarker: true };
		// @ts-expect-error acceptMarker has no marker to judge
		const judged: UpwardWalkOptions = { filename: "x", stopAt: "/repo", acceptMarker: () => Effect.succeed(true) };
		assert.lengthOf([accepted, lexical, physical, required, judged], 5);
	});
});
