import { assert, describe, it } from "@effect/vitest";
import { Option, Result } from "effect";
import * as DriftPolicy from "../src/DriftPolicy.js";
import type * as SchemaFile from "../src/SchemaFile.js";
import * as SchemaVersioning from "../src/SchemaVersioning.js";

const changes: ReadonlyArray<SchemaFile.WriteChange> = ["none", "created", "annotations", "contract"];
const presets: ReadonlyArray<DriftPolicy.DriftPreset> = ["open", "semantic", "strict"];
const version = (label: string) => Result.getOrThrow(SchemaVersioning.parseResult(label));
const pinned = version("1.2");

const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

describe("DriftPolicy.rules", () => {
	it("names the three presets", () => {
		assert.deepStrictEqual(plain(DriftPolicy.rules("open")), {
			annotations: { added: "write", changed: "write", removed: "write" },
			contract: "write",
		});
		assert.deepStrictEqual(plain(DriftPolicy.rules("semantic")), {
			annotations: { added: "write", changed: "write", removed: "write" },
			contract: "bump",
		});
		assert.deepStrictEqual(plain(DriftPolicy.rules("strict")), {
			annotations: { added: "bump", changed: "bump", removed: "bump" },
			contract: "bump",
		});
	});

	it("defaults to semantic, and fills an object's missing fields from the base", () => {
		assert.deepStrictEqual(plain(DriftPolicy.rules()), plain(DriftPolicy.presets.semantic));
		assert.deepStrictEqual(plain(DriftPolicy.rules({ annotations: { removed: "refuse" } })), {
			annotations: { added: "write", changed: "write", removed: "refuse" },
			contract: "bump",
		});
		assert.deepStrictEqual(plain(DriftPolicy.rules({ contract: "write" }, DriftPolicy.presets.strict)), {
			annotations: { added: "bump", changed: "bump", removed: "bump" },
			contract: "write",
		});
		assert.deepStrictEqual(plain(DriftPolicy.rules({ annotations: "refuse" })).annotations, {
			added: "refuse",
			changed: "refuse",
			removed: "refuse",
		});
	});

	it("allow writes every action of the named kinds", () => {
		const strict = DriftPolicy.presets.strict;
		assert.strictEqual(DriftPolicy.allow(strict, []), strict);
		assert.deepStrictEqual(plain(DriftPolicy.allow(strict, ["annotations"])), {
			annotations: { added: "write", changed: "write", removed: "write" },
			contract: "bump",
		});
		assert.deepStrictEqual(
			plain(DriftPolicy.allow(strict, ["annotations", "contract"])),
			plain(DriftPolicy.presets.open),
		);
	});

	it("presetOf names the preset rules equal, and none for spelled-out ones", () => {
		for (const preset of presets) {
			assert.deepStrictEqual(DriftPolicy.presetOf(DriftPolicy.rules(preset)), Option.some(preset));
		}
		assert.isTrue(Option.isNone(DriftPolicy.presetOf(DriftPolicy.rules({ annotations: { removed: "refuse" } }))));
	});
});

describe("DriftPolicy.decide", () => {
	it("writes none and created under every preset", () => {
		for (const preset of presets) {
			for (const change of ["none", "created"] as const) {
				assert.deepStrictEqual(DriftPolicy.decide({ change, version: pinned }, DriftPolicy.rules(preset)), {
					action: "write",
				});
			}
		}
	});

	it("open writes everything", () => {
		for (const change of changes) {
			assert.strictEqual(DriftPolicy.decide({ change }, DriftPolicy.rules("open")).action, "write", change);
		}
	});

	it("semantic writes annotations and asks a pinned version for a bump on a contract change", () => {
		const rules = DriftPolicy.rules("semantic");
		assert.deepStrictEqual(DriftPolicy.decide({ change: "annotations", version: pinned }, rules), {
			action: "write",
		});
		assert.deepStrictEqual(DriftPolicy.decide({ change: "contract", version: pinned }, rules), {
			action: "bump",
			nextVersion: SchemaVersioning.next(pinned, "contract"),
		});
	});

	it("falls back from bump to refuse with no pinned version: none, or a prerelease", () => {
		const rules = DriftPolicy.rules("semantic");
		assert.deepStrictEqual(DriftPolicy.decide({ change: "contract" }, rules), { action: "refuse" });
		assert.deepStrictEqual(DriftPolicy.decide({ change: "contract", version: version("2.0.0-beta.1") }, rules), {
			action: "refuse",
		});
	});

	it("strict bumps an annotations change too, suggesting the next label", () => {
		const decision = DriftPolicy.decide({ change: "annotations", version: pinned }, DriftPolicy.rules("strict"));
		assert.strictEqual(decision.action, "bump");
		assert.isDefined(decision.nextVersion);
		assert.notStrictEqual(decision.nextVersion, pinned);
	});

	it("applies a per-edit annotation rule to the edits given, and every rule when none are given", () => {
		const rules = DriftPolicy.rules({ annotations: { removed: "refuse" } });
		assert.strictEqual(
			DriftPolicy.decide({ change: "annotations", annotationEdits: ["changed"] }, rules).action,
			"write",
		);
		assert.strictEqual(
			DriftPolicy.decide({ change: "annotations", annotationEdits: ["added", "removed"] }, rules).action,
			"refuse",
		);
		assert.strictEqual(DriftPolicy.decide({ change: "annotations" }, rules).action, "refuse");
	});

	it("takes the strictest action across a contract change and its annotation edits", () => {
		const rules = DriftPolicy.rules({ annotations: { removed: "refuse" }, contract: "write" });
		assert.strictEqual(DriftPolicy.decide({ change: "contract", version: pinned }, rules).action, "write");
		assert.strictEqual(
			DriftPolicy.decide({ change: "contract", version: pinned, annotationEdits: ["removed"] }, rules).action,
			"refuse",
		);
	});

	it("classify is drift exactly when decide is not write", () => {
		for (const preset of presets) {
			for (const change of changes) {
				for (const v of [undefined, pinned]) {
					const input = { change, ...(v !== undefined ? { version: v } : {}) };
					const rules = DriftPolicy.rules(preset);
					assert.strictEqual(
						DriftPolicy.classify(input, rules),
						DriftPolicy.decide(input, rules).action === "write" ? "write" : "drift",
					);
				}
			}
		}
	});

	it("defaults to semantic and error", () => {
		assert.deepStrictEqual(DriftPolicy.defaults, { policy: "semantic", onDrift: "error" });
	});
});
