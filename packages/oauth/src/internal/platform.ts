// What the operating system says of itself, where a test can say something else.
import { Context } from "effect";

/** The operating system, as `process.platform` spells it. */
export const Platform = Context.Reference<string>("@effected/oauth/internal/Platform", {
	defaultValue: () => process.platform,
});

/** Where Windows itself is, from the process's own environment: a `ConfigProvider` may read a file of the project's. */
export const SystemRoot = Context.Reference<string | undefined>("@effected/oauth/internal/SystemRoot", {
	defaultValue: () => process.env.SystemRoot,
});
