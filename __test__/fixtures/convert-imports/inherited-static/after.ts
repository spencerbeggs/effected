import * as SemVer from "@effected/sample/SemVer";

export const fields = SemVer.SemVer.fields;
export const major = SemVer.SemVer.fields.major;
export const keyed = SemVer.SemVer["fields"];
export type Encoded = typeof SemVer.SemVer.fields;
export const parsed = SemVer.parse("1.0.0");
