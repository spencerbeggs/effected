import { serializeResult } from "@effected/schemastore/CanonicalJson";
import { rules } from "@effected/schemastore/DriftPolicy";
import { parse } from "@effected/schemastore/SchemaVersioning";

export const text = serializeResult({ name: "config" });

export const held = rules("strict");

export const version = parse("1.0");
