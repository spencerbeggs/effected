import * as SemVer from "@effected/sample/SemVer";
import * as Schema from "effect/Schema";

export const decode = Schema.decode(SemVer.SemVer);
export const List = Schema.Array(SemVer.SemVer);
export const is = (value: unknown): value is SemVer.SemVer => value instanceof SemVer.SemVer;
export const next = (x: SemVer.SemVer): SemVer.SemVer => SemVer.parse(`${x.major + 1}.0.0`);
export const made = new SemVer.SemVer({ major: 1 });
export const all: ReadonlyArray<SemVer.SemVer> = ["1.0.0"].map(SemVer.parse);
export const keyed = SemVer["parse"];
export const bag = { SemVer: SemVer.SemVer };
export type Options = SemVer.Options;
export type Parse = typeof SemVer.parse;
export type Class = typeof SemVer.SemVer;
export class Tagged extends SemVer.SemVer {}
export class Checked implements Pick<SemVer.SemVer, "major"> {
	readonly major = 1;
}
