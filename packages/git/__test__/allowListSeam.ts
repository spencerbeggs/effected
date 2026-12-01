// The test-only seam over untrusted mode's first layer. Production code has no switch for the allow-list:
// `refusedRepositoryKeys` always runs. A suite that shows the second layer (the overrides) on its own against real git
// replaces that module through vitest's module mock, in its own file:
//
//   vi.mock("../../src/internal/allowList.js", async (original) =>
//     (await import("../allowListSeam.js")).mockAllowList(await original()));
//
// and then runs a call inside `withoutAllowList`, or passes `{ always: true }` to bypass it for the whole file.

import { Effect } from "effect";
import type * as AllowList from "../src/internal/allowList.js";

const seam = { bypass: 0 };

/** The allow-list module with its check bypassed inside `withoutAllowList`, or always. */
export const mockAllowList = (
	actual: typeof AllowList,
	options: { readonly always?: boolean } = {},
): typeof AllowList => ({
	...actual,
	refusedRepositoryKeys: (config) =>
		options.always === true || seam.bypass > 0 ? [] : actual.refusedRepositoryKeys(config),
});

/** Runs `effect` with the first layer bypassed (needs the module mock above in the calling file). */
export const withoutAllowList = <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
	Effect.acquireUseRelease(
		Effect.sync(() => {
			seam.bypass += 1;
		}),
		() => effect,
		() =>
			Effect.sync(() => {
				seam.bypass -= 1;
			}),
	);
