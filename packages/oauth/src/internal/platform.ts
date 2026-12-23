// Which operating system this is, where a test can say another one.
import { Context } from "effect";

/** The operating system, as `process.platform` spells it. */
export const Platform = Context.Reference<string>("@effected/oauth/internal/Platform", {
	defaultValue: () => process.platform,
});
