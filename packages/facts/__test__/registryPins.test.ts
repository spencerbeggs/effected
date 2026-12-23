import { afterEach, assert, describe, it } from "@effect/vitest";
import { Equal } from "effect";
import { Atom, AtomRegistry } from "effect/reactivity";

/**
 * Pins on `effect/reactivity` itself, with no `FactGraph`: each one is a behaviour the fact graph's contract relies
 * on, so an Effect upgrade that changes it fails here and names it, rather than as a stray count in a graph test.
 */

/**
 * One turn of the registry's own scheduler. It queues removals with `setImmediate`, and this `setImmediate` is queued
 * after any the registry made, so by the time it resolves the registry's removals have run.
 */
const turn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** A writable atom the way `FactGraph.source` builds one: `Atom.make` would read a function value as a read function. */
const writableAtom = <A>(initial: A) =>
	Atom.writable<A, A>(
		() => initial,
		(ctx, value) => ctx.setSelf(value),
	);

/** An atom that recomputes the way a fact's does: kept, and not lazy, so that a batch rebuilds it with nothing observing it. */
const eager = <A>(atom: Atom.Atom<A>): Atom.Atom<A> => Atom.setLazy(Atom.keepAlive(atom), false);

/** The registries a pin made, disposed after it whether its assertions passed or not. */
const made: Array<AtomRegistry.AtomRegistry> = [];
const makeRegistry = (): AtomRegistry.AtomRegistry => {
	const registry = AtomRegistry.make();
	made.push(registry);
	return registry;
};

describe("effect/reactivity pins", () => {
	afterEach(() => {
		for (const registry of made.splice(0)) registry.dispose();
	});

	it("pin: Equal.equals is structural for plain objects and arrays", () => {
		assert.isTrue(Equal.equals({ a: 1, b: [1, { c: 2 }] }, { a: 1, b: [1, { c: 2 }] }));
		// The control: a structural comparison that says yes to everything proves nothing.
		assert.isFalse(Equal.equals({ a: 1, b: [1, { c: 2 }] }, { a: 1, b: [1, { c: 3 }] }));
		assert.isFalse(Equal.equals({ a: 1, b: [1, 2] }, { a: 1, b: [1, 2, 3] }));
	});

	it("pin: an atom's default equality is Object.is", () => {
		const registry = makeRegistry();
		const input = Atom.keepAlive(writableAtom(1));
		// The derived atom returns a fresh, structurally equal object each time it runs.
		let dependent = 0;
		const derived = Atom.keepAlive(Atom.readable((get) => ({ parity: get(input) % 2 })));
		const reader = Atom.keepAlive(
			Atom.readable((get) => {
				dependent++;
				return get(derived).parity;
			}),
		);
		assert.strictEqual(registry.get(reader), 1);
		assert.strictEqual(dependent, 1);
		// 1 -> 3 leaves the parity as it was: the derived value is a new object, equal in structure and not in identity.
		Atom.batch(() => registry.set(input, 3));
		assert.strictEqual(registry.get(reader), 1);
		assert.strictEqual(dependent, 2);
	});

	it("pin: inside Atom.batch a chain that is not lazy is rebuilt with cutoff", () => {
		const registry = makeRegistry();
		const input = Atom.keepAlive(writableAtom(1));
		let derivedRuns = 0;
		let dependent = 0;
		const derived = eager(
			Atom.withEquality(Equal.equals)(
				Atom.readable((get) => {
					derivedRuns++;
					return { parity: get(input) % 2 };
				}),
			),
		);
		const reader = eager(
			Atom.readable((get) => {
				dependent++;
				return get(derived).parity;
			}),
		);
		assert.strictEqual(registry.get(reader), 1);
		assert.deepStrictEqual([derivedRuns, dependent], [1, 1]);
		// 1 -> 3: the derived atom reruns and says "equal", so its dependent does not.
		Atom.batch(() => registry.set(input, 3));
		assert.deepStrictEqual([derivedRuns, dependent], [2, 1]);
		assert.strictEqual(registry.get(reader), 1);
		assert.deepStrictEqual([derivedRuns, dependent], [2, 1]);
		// 3 -> 4 changes the parity: the cutoff is not a stuck value.
		Atom.batch(() => registry.set(input, 4));
		assert.strictEqual(registry.get(reader), 0);
		assert.deepStrictEqual([derivedRuns, dependent], [3, 2]);
	});

	it("pin: a keepAlive atom keeps its value across a scheduler turn", async () => {
		const registry = makeRegistry();
		let runs = 0;
		const kept = Atom.keepAlive(
			Atom.readable(() => {
				runs++;
				return runs;
			}),
		);
		assert.strictEqual(registry.get(kept), 1);
		await turn();
		assert.strictEqual(registry.get(kept), 1);
		assert.strictEqual(runs, 1);
	});

	it("pin: an atom nothing holds is dropped on a scheduler turn, so the keepAlive pins can fail", async () => {
		const registry = makeRegistry();
		let runs = 0;
		const loose = Atom.readable(() => {
			runs++;
			return runs;
		});
		assert.strictEqual(registry.get(loose), 1);
		await turn();
		assert.isFalse(registry.getNodes().has(loose));
		assert.strictEqual(registry.get(loose), 2);
	});

	it("pin: releasing a mount drops the node from getNodes() after a scheduler turn", async () => {
		const registry = makeRegistry();
		const member = Atom.readable(() => "value");
		const release = registry.mount(member);
		await turn();
		// Held: a turn with the mount still in place drops nothing.
		assert.isTrue(registry.getNodes().has(member));
		release();
		await turn();
		assert.isFalse(registry.getNodes().has(member));
	});

	it("pin: a mounted writable holds a written value across a turn, and leaves with the child that read it", async () => {
		const registry = makeRegistry();
		const input = writableAtom(1);
		const child = Atom.readable((get) => get(input) + 1);
		const releaseInput = registry.mount(input);
		const releaseChild = registry.mount(child);
		registry.set(input, 5);
		await turn();
		// Held by mounts, not kept alive: the written value and the edge survive a turn.
		assert.strictEqual(registry.get(input), 5);
		assert.strictEqual(registry.get(child), 6);
		// The input's own hold ends first, and the child still reads it: the node stays.
		releaseInput();
		await turn();
		assert.isTrue(registry.getNodes().has(input));
		// The child's hold ends too: both leave on the same turn, the parent after the child.
		releaseChild();
		await turn();
		assert.isFalse(registry.getNodes().has(child));
		assert.isFalse(registry.getNodes().has(input));
	});

	it("pin: atoms that read each other are never dropped, until a batched refresh in which they read nothing", async () => {
		const registry = makeRegistry();
		const alone = Atom.readable(() => 0);
		// One edge at a time, outside each other's build: that is how the graph's second look at a loop records them.
		const closing = new Map<Atom.Atom<number>, Atom.Atom<number>>();
		const linked = (self: () => Atom.Atom<number>): Atom.Atom<number> =>
			Atom.readable((get) => {
				const target = closing.get(self());
				if (target !== undefined) get(target);
				return 0;
			});
		const left: Atom.Atom<number> = linked(() => left);
		const right: Atom.Atom<number> = linked(() => right);
		const releases = [registry.mount(alone), registry.mount(left), registry.mount(right)];
		closing.set(left, right);
		Atom.batch(() => registry.refresh(left));
		closing.set(right, left);
		Atom.batch(() => registry.refresh(right));
		for (const release of releases) release();
		await turn();
		await turn();
		// The control: the atom with no edges has gone, and the loop holds itself.
		assert.isFalse(registry.getNodes().has(alone));
		assert.isTrue(registry.getNodes().has(left));
		assert.isTrue(registry.getNodes().has(right));
		closing.clear();
		Atom.batch(() => {
			registry.refresh(left);
			registry.refresh(right);
		});
		await turn();
		assert.isFalse(registry.getNodes().has(left));
		assert.isFalse(registry.getNodes().has(right));
	});

	it("pin: mounting an atom computes it at once", () => {
		const registry = makeRegistry();
		let runs = 0;
		const member = Atom.readable(() => {
			runs++;
			return runs;
		});
		// The control: an atom that is only declared computes nothing.
		assert.strictEqual(runs, 0);
		registry.mount(member);
		assert.strictEqual(runs, 1);
	});

	it("pin: refresh inside Atom.batch rebuilds an atom that is not lazy, and an equal result leaves its dependents alone", () => {
		const registry = makeRegistry();
		let runs = 0;
		let dependent = 0;
		const refreshed = eager(
			Atom.withEquality(Equal.equals)(
				Atom.readable(() => {
					runs++;
					return { constant: true };
				}),
			),
		);
		const reader = eager(
			Atom.readable((get) => {
				dependent++;
				return get(refreshed).constant;
			}),
		);
		assert.isTrue(registry.get(reader));
		assert.deepStrictEqual([runs, dependent], [1, 1]);
		Atom.batch(() => registry.refresh(refreshed));
		assert.deepStrictEqual([runs, dependent], [2, 1]);
		assert.isTrue(registry.get(reader));
		assert.deepStrictEqual([runs, dependent], [2, 1]);
	});

	it("pin: refresh outside Atom.batch also invalidates the dependents of the refreshed atom", () => {
		const registry = makeRegistry();
		let runs = 0;
		let dependent = 0;
		const refreshed = Atom.keepAlive(
			Atom.withEquality(Equal.equals)(
				Atom.readable(() => {
					runs++;
					return { constant: true };
				}),
			),
		);
		const reader = Atom.keepAlive(
			Atom.readable((get) => {
				dependent++;
				return get(refreshed).constant;
			}),
		);
		registry.get(reader);
		registry.refresh(refreshed);
		// The dependent is stale whether or not the refreshed value will turn out equal: that is why the fact graph
		// refreshes a cycle's closing fact only inside a batch.
		registry.get(reader);
		assert.deepStrictEqual([runs, dependent], [2, 2]);
	});

	it("pin: an atom that reads a parent for the first time on a refresh is rebuilt when that parent changes", () => {
		const registry = makeRegistry();
		const parent = Atom.keepAlive(writableAtom(1));
		let readsParent = false;
		let runs = 0;
		const late = Atom.keepAlive(
			Atom.readable((get) => {
				runs++;
				return readsParent ? get(parent) : 0;
			}),
		);
		assert.strictEqual(registry.get(late), 0);
		// Control: before the refresh the atom reads nothing, so a change of the parent does not reach it.
		Atom.batch(() => registry.set(parent, 2));
		assert.deepStrictEqual([registry.get(late), runs], [0, 1]);
		readsParent = true;
		Atom.batch(() => registry.refresh(late));
		assert.deepStrictEqual([registry.get(late), runs], [2, 2]);
		Atom.batch(() => registry.set(parent, 3));
		assert.deepStrictEqual([registry.get(late), runs], [3, 3]);
	});

	it("pin: a stale node keeps the parents of its last build, and a node's parents and children are public", () => {
		const registry = makeRegistry();
		const input = Atom.keepAlive(writableAtom(1));
		const derived = Atom.keepAlive(Atom.readable((get) => get(input) + 1));
		registry.get(derived);
		const nodes = registry.getNodes();
		const inputNode = nodes.get(input);
		const derivedNode = nodes.get(derived);
		assert.isDefined(inputNode);
		assert.isDefined(derivedNode);
		assert.isTrue(derivedNode?.parents.has(inputNode as never));
		assert.isTrue(inputNode?.children.has(derivedNode as never));
		assert.strictEqual(derivedNode?.currentState(), "valid");
		// Invalidated and not yet rebuilt: stale, and still holding the parent it last read.
		registry.refresh(derived);
		assert.strictEqual(derivedNode?.currentState(), "stale");
		assert.isTrue(derivedNode?.parents.has(inputNode as never));
		// The control: a node that never read the input holds no such edge.
		const other = Atom.keepAlive(Atom.readable(() => 0));
		registry.get(other);
		assert.isFalse(nodes.get(other)?.parents.has(inputNode as never));
	});

	it("pin: the edge to a parent is recorded before the parent computes", () => {
		const registry = makeRegistry();
		let edgeDuringParentBuild: boolean | undefined;
		const parent: Atom.Atom<number> = Atom.keepAlive(
			Atom.readable(() => {
				const nodes = registry.getNodes();
				edgeDuringParentBuild = nodes.get(child)?.parents.has(nodes.get(parent) as never);
				return 1;
			}),
		);
		const child = Atom.keepAlive(Atom.readable((get) => get(parent)));
		registry.get(child);
		assert.isTrue(edgeDuringParentBuild);
	});

	it("pin: a node that was never computed has no entry, and its entry reads uninitialized during its first build", () => {
		const registry = makeRegistry();
		let stateDuringBuild: string | undefined;
		const fresh: Atom.Atom<number> = Atom.keepAlive(
			Atom.readable(() => {
				stateDuringBuild = registry.getNodes().get(fresh)?.currentState();
				return 1;
			}),
		);
		assert.isFalse(registry.getNodes().has(fresh));
		registry.get(fresh);
		assert.strictEqual(stateDuringBuild, "uninitialized");
		assert.strictEqual(registry.getNodes().get(fresh)?.currentState(), "valid");
	});

	it("pin: a keepAlive writable holds a written value across a scheduler turn", async () => {
		const registry = makeRegistry();
		const held = Atom.keepAlive(writableAtom(1));
		registry.get(held);
		registry.set(held, 5);
		await turn();
		assert.strictEqual(registry.get(held), 5);
	});

	it("pin: a writable that is not keepAlive loses a written value on a scheduler turn", async () => {
		const registry = makeRegistry();
		const loose = writableAtom(1);
		registry.get(loose);
		registry.set(loose, 5);
		await turn();
		assert.strictEqual(registry.get(loose), 1);
	});

	it("pin: Atom.batch state is shared by every registry", () => {
		const one = makeRegistry();
		const other = makeRegistry();
		const input = Atom.keepAlive(writableAtom(1));
		let runs = 0;
		const doubled = Atom.keepAlive(
			Atom.readable((get) => {
				runs++;
				return get(input) * 2;
			}),
		);
		// Observed, so a write outside any batch rebuilds it at once: that is what the batch below must defer.
		const seen: Array<number> = [];
		other.subscribe(doubled, (value) => seen.push(value), { immediate: true });
		assert.deepStrictEqual([runs, seen], [1, [2]]);
		other.set(input, 2);
		assert.deepStrictEqual([runs, seen], [2, [2, 4]]);

		let during: ReadonlyArray<number> = [];
		let runsDuring = 0;
		Atom.batch(() => {
			// `Atom.batch` is process-wide, not per registry: the write to `other` is deferred to the end of the batch
			// although `other` did not open it. `one` is a second, unobserved registry written in the same batch.
			one.set(input, 10);
			other.set(input, 3);
			during = [...seen];
			runsDuring = runs;
		});
		assert.deepStrictEqual(during, [2, 4]);
		assert.strictEqual(runsDuring, 2);
		assert.deepStrictEqual([runs, seen], [3, [2, 4, 6]]);
	});
});
