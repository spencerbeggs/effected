import { Context } from "effect";

/**
 * Whether untrusted mode holds a repository's own config to its allow-list (the first layer). On by default and
 * reachable from no entry point of the package: only the package's own test suites import this module, to switch the
 * first layer off around a call and show the second layer (the overrides) on its own against real git. Nothing a
 * consumer can import turns it off.
 *
 * @internal
 */
export const CurrentAllowList = Context.Reference<boolean>("@effected/git/internal/AllowList", {
	defaultValue: () => true,
});
