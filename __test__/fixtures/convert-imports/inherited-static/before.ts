import { SemVer as Version } from "@effected/sample";

export const fields = Version.fields;
export const major = Version.fields.major;
export const keyed = Version["fields"];
export type Encoded = typeof Version.fields;
export const parsed = Version.parse("1.0.0");
