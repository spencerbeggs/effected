import { GlobPattern } from "@effected/glob";
import { Confine, Descend } from "@effected/walker";
import { Effect } from "effect";

// No type is written here, so the compiler names the walker's own types in the emitted declarations.
export const confined = Confine.relativeResult("/srv/app", "assets/logo.svg");

export const sources = GlobPattern.compile("src/**/*.ts").pipe(
	Effect.flatMap((pattern) => Descend.descend(pattern, { cwd: "/srv/app" })),
);
