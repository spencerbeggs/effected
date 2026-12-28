// What the operating system says of itself, where a test can say something else.
import * as Context from "effect/Context";

/** The operating system, as `process.platform` spells it. */
export const Platform = Context.Reference<string>("@effected/oauth/internal/Platform", {
	defaultValue: () => process.platform,
});

/**
 * Where Windows itself is, in either spelling. The process's environment ignores the case of a name, but the copy that a
 * worker thread has does not.
 */
export const systemRootOf = (env: Readonly<Record<string, string | undefined>>): string | undefined =>
	env.SystemRoot ?? env.SYSTEMROOT;

/** That place, from the process's own environment: a `ConfigProvider` may read a file of the project's. */
export const SystemRoot = Context.Reference<string | undefined>("@effected/oauth/internal/SystemRoot", {
	defaultValue: () => systemRootOf(process.env),
});
