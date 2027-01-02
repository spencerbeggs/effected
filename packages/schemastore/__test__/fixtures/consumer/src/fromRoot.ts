import { CanonicalJson, HostedSchema, SchemaFile, StoreDocument } from "@effected/schemastore";
import { Effect, Schema } from "effect";

// No type is written here, so the compiler names schemastore's own types in the emitted declarations.
export const hosted = HostedSchema.github({ repo: "owner/repo", name: "config", versions: ["1.0"] });

export const text = CanonicalJson.serializeResult({ name: "config" });

export const written = Effect.gen(function* () {
	const files = yield* SchemaFile.SchemaFile;
	const document = yield* StoreDocument.fromSchema(Schema.Struct({ name: Schema.String }), { $id: hosted.$id });
	return yield* files.write("config.json", document);
});
