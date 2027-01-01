import { compile } from "@effected/glob/GlobPattern";
import { real } from "@effected/walker/Confine";
import { descendEntries } from "@effected/walker/Descend";
import { Effect } from "effect";

export const confined = (candidate: string) => real("/srv/app", candidate);

export const entries = compile("src/**/*.ts").pipe(
	Effect.flatMap((pattern) => descendEntries(pattern, { cwd: "/srv/app" })),
);
