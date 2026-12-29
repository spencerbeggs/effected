import { SemVer } from "@effected/sample";
import * as Schema from "effect/Schema";

export const decode = Schema.decode(SemVer);
export const List = Schema.Array(SemVer);
export const is = (value: unknown): value is SemVer => value instanceof SemVer;
export const next = (x: SemVer): SemVer => SemVer.parse(`${x.major + 1}.0.0`);
export const made = new SemVer({ major: 1 });
export const all: ReadonlyArray<SemVer> = ["1.0.0"].map(SemVer.parse);
export const keyed = SemVer["parse"];
export const bag = { SemVer };
export type Options = SemVer.Options;
export type Parse = typeof SemVer.parse;
export type Class = typeof SemVer;
export class Tagged extends SemVer {}
export class Checked implements Pick<SemVer, "major"> {
	readonly major = 1;
}
