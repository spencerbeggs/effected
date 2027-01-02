import { assert, describe, it } from "@effect/vitest";
import { assertSame } from "@effected/testing";
import { Effect, Option } from "effect";
import type * as Rest from "../src/Rest.js";
import type * as Ruleset from "../src/Ruleset.js";

declare const rulesets: Ruleset.Shape;

/** One bypass actor, as GitHub's own description types it. */
type RouteActor = NonNullable<Rest.Params<"POST /repos/{owner}/{repo}/rulesets">["bypass_actors"]>[number];

const payload = { name: "main", target: "branch", enforcement: "active" } as const;

// The checks are compile-time; these bindings exist so the typecheck sees each call.
const upsertWith = (actor: Ruleset.BypassActor) => rulesets.upsert({ ...payload, bypass_actors: [actor] });
const unwrapped = (id: number) => upsertWith({ actor_id: id, actor_type: "Team", bypass_mode: "always" });
const roleById = Effect.fnUntraced(function* () {
	const id = yield* rulesets.roleId("security_manager");
	// @ts-expect-error the Option of `roleId` is not an id
	const wrapped: Ruleset.BypassActor = { actor_id: id, actor_type: "RepositoryRole" };
	return wrapped;
});

describe("Ruleset.BypassActor", () => {
	it("takes an id, and refuses the Option that roleId answers", () => {
		// @ts-expect-error an Option is not an id
		const wrapped: Ruleset.BypassActor = { actor_id: Option.some(5), actor_type: "Team" };
		assert.lengthOf([wrapped, unwrapped, roleById], 3);
	});

	it("takes null, or no id, for an actor GitHub identifies by type alone", () => {
		const actors: ReadonlyArray<Ruleset.BypassActor> = [
			{ actor_id: null, actor_type: "DeployKey" },
			{ actor_type: "OrganizationAdmin" },
		];
		assert.lengthOf(actors, 2);
	});

	it("has the literals GitHub's description has, and refuses any other", () => {
		assertSame<keyof Ruleset.BypassActor, keyof RouteActor>();
		assertSame<Ruleset.BypassActor["actor_type"], RouteActor["actor_type"]>();
		assertSame<Ruleset.BypassActor["bypass_mode"], RouteActor["bypass_mode"] | undefined>();
		// @ts-expect-error GitHub spells it "Team"
		const type: Ruleset.BypassActor = { actor_id: 1, actor_type: "team" };
		// @ts-expect-error there is no such mode
		const mode: Ruleset.BypassActor = { actor_id: 1, actor_type: "Team", bypass_mode: "never" };
		assert.lengthOf([type, mode], 2);
	});
});
