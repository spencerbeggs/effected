// @module-tag property
// Random trees, links, regions and spellings, judged by a second resolver that
// shares nothing with the walk: it holds the tree as nodes with parents, so a
// directory is an object and never a path.

import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemSeedEntry } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Depth } from "@effected/testing";
import { Effect, Result } from "effect";
import type { ConfineRegion, RegionEscapeError, RegionPath } from "../src/ConfineByRegion.js";
import {
	confineByRegion,
	confineByRegionSync,
	makeRegionConfiner,
	makeRegionConfinerSync,
} from "../src/ConfineByRegion.js";
import type { Identify } from "./regionPorts.js";
import { distinct, portsOver } from "./regionPorts.js";

type Kind = "directory" | "file" | "link" | "missing";
interface Node {
	readonly kind: Kind;
	readonly name: string;
	readonly parent: Node | undefined;
	readonly text: string;
	readonly children: Map<string, Node>;
}
interface Region {
	readonly name: string;
	readonly node: Node;
}

const lower = (text: string) => text.toLowerCase();
const node = (kind: Kind, name: string, parent: Node | undefined, text = ""): Node => {
	const made: Node = { kind, name, parent, text, children: new Map() };
	if (kind !== "missing") parent?.children.set(name, made);
	return made;
};
const pathOf = (at: Node): string => {
	const above = at.parent === undefined ? "" : pathOf(at.parent);
	return at.parent === undefined ? "/" : `${above === "/" ? "" : above}/${at.name}`;
};
const chainOf = (at: Node): ReadonlyArray<Node> => [at, ...(at.parent === undefined ? [] : chainOf(at.parent))];

/** A refusal, whose region is settled by the first region's link it passes on its way out. */
class Refused extends Error {
	constructor(
		readonly reason: string,
		readonly region: string | undefined,
		readonly link: string,
	) {
		super(reason);
	}
}

/** The second resolver, by plain recursion: a link is a call, and its end is what the call returns. */
const judge = (root: Node, target: string, regions: ReadonlyArray<Region>) => {
	let links = 0;
	const holder = (at: Node): Region | undefined => {
		for (const above of chainOf(at)) {
			const region = regions.findLast((candidate) => candidate.node === above);
			if (region !== undefined) return region;
		}
		return undefined;
	};
	const walk = (from: Node, text: string): Node => {
		let at = text.startsWith("/") ? root : from;
		for (const segment of text.split("/")) {
			// What the operating system answers ENOTDIR to: `file/`, `file/.` and `file/..`.
			if (inside > 0 && at.kind === "file") throw new Refused("unresolvable", undefined, "");
			if (segment === "" || segment === ".") continue;
			if (segment === "..") {
				at = at.parent ?? at;
				continue;
			}
			const next = at.kind === "directory" ? at.children.get(lower(segment)) : undefined;
			if (next === undefined) {
				const missing = node("missing", lower(segment), at);
				if (inside > 0) throw new Refused("unresolvable", undefined, "");
				at = missing;
				continue;
			}
			if (next.kind !== "link") {
				at = next;
				continue;
			}
			links += 1;
			const region = holder(at);
			if (links > 40) throw new Refused("unresolvable", region?.name, pathOf(next));
			if (region === undefined) {
				at = walk(at, next.text);
				continue;
			}
			inside += 1;
			try {
				at = walk(at, next.text);
			} catch (error) {
				if (error instanceof Refused && error.region === undefined) {
					throw new Refused(error.reason, region.name, pathOf(next));
				}
				throw error;
			}
			inside -= 1;
			if (!chainOf(at).includes(region.node)) throw new Refused("leaves", region.name, pathOf(next));
		}
		return at;
	};
	let inside = 0;
	try {
		const end = walk(root, target);
		const around = chainOf(end).toReversed();
		return {
			real: pathOf(end),
			exists: end.kind !== "missing",
			within: around.flatMap((at) => regions.filter((region) => region.node === at).map((region) => region.name)),
		};
	} catch (error) {
		if (!(error instanceof Refused)) throw error;
		return { reason: error.reason, region: error.region, link: error.link };
	}
};

/** A small deterministic generator (mulberry32), so a failure names a seed that repeats it. */
const random = (seed: number) => {
	let state = seed;
	const next = () => {
		state = (state + 0x6d2b79f5) | 0;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	const below = (count: number) => Math.floor(next() * count);
	return {
		below,
		chance: (share: number) => next() < share,
		pick: <A>(items: ReadonlyArray<A>) => items[below(items.length)] as A,
	};
};
type Random = ReturnType<typeof random>;

const NAMES = ["a", "b", "c", "d"];
const respell = (r: Random, text: string) =>
	Array.from(text, (character) => (r.chance(0.3) ? character.toUpperCase() : character)).join("");

const world = (r: Random) => {
	const root = node("directory", "", undefined);
	const directories = [root];
	const all: Array<Node> = [];
	for (let count = 0; count < 22; count += 1) {
		const parent = r.pick(directories);
		const name = r.pick(NAMES);
		if (parent.children.has(name) || chainOf(parent).length > 4) continue;
		const kind: Kind = r.chance(0.45) ? "directory" : r.chance(0.75) ? "link" : "file";
		const steps = Array.from({ length: 1 + r.below(4) }, () => (r.chance(0.35) ? ".." : respell(r, r.pick(NAMES))));
		if (r.chance(0.05)) steps.push(r.pick(["", "."]));
		const text = r.chance(0.3)
			? `/${steps.join("/")}`
			: r.chance(0.4)
				? respell(r, pathOf(r.pick(directories)))
				: steps.join("/");
		const made = node(kind, name, parent, text);
		all.push(made);
		if (kind === "directory") directories.push(made);
	}
	const seed: Record<string, MemoryFileSystemSeedEntry> = {};
	for (const made of all) {
		seed[pathOf(made)] =
			made.kind === "directory"
				? MemoryFileSystem.directory()
				: made.kind === "link"
					? MemoryFileSystem.symlink(lower(made.text))
					: "";
	}
	const volume = MemoryFileSystem.makeSync(seed);
	/** Whether the volume itself, which knows no `..` out of a missing directory, finds `at` through `link`. */
	const leadsTo = (link: Node, at: Node) => {
		try {
			return volume.sync.realPath(pathOf(link)) === pathOf(at);
		} catch {
			return false;
		}
	};
	const regions: Array<Region> = [];
	const declared: Array<ConfineRegion> = [];
	for (let count = 0; count < 1 + r.below(4); count += 1) {
		const name = `r${count}`;
		if (r.chance(0.1)) {
			declared.push({ name, real: "/gone/gone" });
			continue;
		}
		const at = r.pick(directories);
		regions.push({ name, node: at });
		// Now and then through a link to its parent, as `/tmp` is on macOS.
		const above = at.parent;
		const door = above === undefined ? undefined : all.find((made) => made.kind === "link" && leadsTo(made, above));
		const real = door !== undefined && r.chance(0.7) ? `${pathOf(door)}/${at.name}` : pathOf(at);
		declared.push({ name, real: respell(r, real) });
	}
	const targets = Array.from({ length: 12 }, () => {
		const start = all.length > 0 && r.chance(0.7) ? pathOf(r.pick(all)) : "";
		const tail = Array.from({ length: r.below(4) }, () => (r.chance(0.25) ? ".." : r.pick(NAMES)));
		return respell(r, [start, ...tail].join("/") || "/");
	});
	const texts = new Map(all.filter((made) => made.kind === "link").map((made) => [pathOf(made), made.text]));
	const portsAs = (identify: Identify) => portsOver(volume, lower, identify, texts);
	return { root, regions, declared, targets, portsAs };
};

/** An answer in the volume's own spelling, so the walked one does not count. */
const plain = (result: Result.Result<RegionPath, RegionEscapeError>) =>
	Result.isSuccess(result)
		? { ...result.success, real: lower(result.success.real) }
		: { reason: result.failure.reason, region: result.failure.region, link: lower(result.failure.link) };

const WORLDS = Depth.pick({ sample: 600, full: 20_000 });
const TIMEOUT = { timeout: 120_000 };

describe("confineByRegion against a second resolver", () => {
	it.effect(
		`agrees on every answer and every refusal, over ${WORLDS} trees`,
		() =>
			Effect.gen(function* () {
				const seen = { answered: 0, leaves: 0, unresolvable: 0 };
				for (let seed = 1; seed <= WORLDS; seed += 1) {
					const r = random(seed);
					const { root, regions, declared, targets, portsAs } = world(r);
					const ports = portsAs(distinct());
					for (const target of targets) {
						const expected = judge(root, target, regions);
						const label = `seed ${seed}: ${target} with ${JSON.stringify(declared)}`;
						assert.deepStrictEqual(
							plain(confineByRegionSync(target, { regions: declared }, ports.ops)) as unknown,
							expected,
							label,
						);
						if (seed % 10 === 0) {
							const effect = yield* Effect.result(confineByRegion(target, { regions: declared })).pipe(
								Effect.provide(ports.layer),
							);
							assert.deepStrictEqual(plain(effect) as unknown, expected, label);
						}
						if (!("reason" in expected)) seen.answered += 1;
						else if (expected.reason === "leaves") seen.leaves += 1;
						else seen.unresolvable += 1;
					}
				}
				// A generator that stopped reaching one of these would agree about nothing.
				for (const [kind, count] of Object.entries(seen)) assert.isAbove(count, WORLDS / 2, kind);
			}),
		TIMEOUT,
	);

	const identities: Readonly<Record<string, () => Identify>> = {
		"true identity": distinct,
		"no identity": () => () => undefined,
		"one number for everything": () => () => ({ dev: 1, ino: 9 }),
	};
	for (const [name, identify] of Object.entries(identities)) {
		it.effect(
			`gives the prepared form's answer from any starting directories: ${name}`,
			() =>
				Effect.gen(function* () {
					const seen = { saved: 0, answered: 0, refused: 0 };
					for (let seed = 1; seed <= WORLDS; seed += 1) {
						const r = random(seed);
						const { declared: regions, targets, portsAs } = world(r);
						const { ops, layer } = portsAs(identify());
						let asked = 0;
						const counted = {
							...ops,
							fileSystem: {
								...ops.fileSystem,
								lstat: (path: string) => {
									asked += 1;
									return ops.fileSystem.lstat(path);
								},
							},
						};
						// Starts that are targets, their parents, links, files and nothing at all.
						const from = Array.from({ length: r.below(4) }, () => {
							const target = r.pick(targets);
							return r.chance(0.5) ? target : target.slice(0, target.lastIndexOf("/")) || "/";
						});
						const label = (target: string) => `seed ${seed}: ${target} from ${from} with ${JSON.stringify(regions)}`;
						const confine = makeRegionConfinerSync({ regions, from }, counted);
						const effectful =
							seed % 10 === 0 ? yield* makeRegionConfiner({ regions, from }).pipe(Effect.provide(layer)) : undefined;
						for (const target of targets) {
							asked = 0;
							const expected = confineByRegionSync(target, { regions }, counted);
							const alone = asked;
							asked = 0;
							const prepared = confine(target);
							assert.isAtMost(asked, alone, label(target));
							if (asked < alone) seen.saved += 1;
							seen[Result.isSuccess(expected) ? "answered" : "refused"] += 1;
							assert.deepStrictEqual(prepared, expected, label(target));
							if (effectful === undefined) continue;
							assert.deepStrictEqual(plain(yield* Effect.result(effectful(target))), plain(expected), label(target));
						}
					}
					for (const [kind, count] of Object.entries(seen)) assert.isAbove(count, WORLDS / 2, kind);
				}),
			TIMEOUT,
		);
	}

	const wrong: Readonly<Record<string, (r: Random) => Identify>> = {
		"no identity": () => () => undefined,
		"one number for everything": () => () => ({ dev: 1, ino: 9 }),
		"one number below the root": () => (entry) => ({ dev: entry === "/" ? 1 : 2, ino: 9 }),
		"a rounded inode": () => {
			const number = distinct();
			return (entry) => ({ dev: 1, ino: 2 ** 60 + Number(number(entry)?.ino) });
		},
		"two directories with one number": (r) => {
			const number = distinct();
			const pair = [0, 0].map(() => `/${Array.from({ length: 1 + r.below(3) }, () => r.pick(NAMES)).join("/")}`);
			return (entry) => number(entry === pair[0] ? String(pair[1]) : entry);
		},
	};
	for (const [name, identify] of Object.entries(wrong)) {
		it(`never answers a path the second resolver refuses, or loses a region: ${name}`, TIMEOUT, () => {
			let answered = 0;
			for (let seed = 1; seed <= WORLDS; seed += 1) {
				const r = random(seed);
				const { root, regions, declared, targets, portsAs } = world(r);
				const ports = portsAs(identify(r));
				for (const target of targets) {
					const result = plain(confineByRegionSync(target, { regions: declared }, ports.ops));
					if ("reason" in result) continue;
					answered += 1;
					const expected = judge(root, target, regions);
					const label = `seed ${seed}: ${target} with ${JSON.stringify(declared)}`;
					assert.isFalse("reason" in expected, label);
					if ("reason" in expected) continue;
					assert.deepStrictEqual([result.real, result.exists], [expected.real, expected.exists], label);
					for (const region of expected.within) assert.include(result.within, region, label);
				}
			}
			assert.isAbove(answered, WORLDS);
		});
	}
});
