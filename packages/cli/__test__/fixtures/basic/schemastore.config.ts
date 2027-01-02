import * as SchemastoreConfig from "@effected/schemastore/SchemastoreConfig";
import { Schema } from "effect";

export default SchemastoreConfig.defineConfig({
	name: "basic",
	outputDir: "schemas",
	baseUrl: "https://example.com/schemas",
	schemas: {
		basic: {
			schema: Schema.Struct({ name: Schema.String }).annotate({ description: "A basic fixture config" }),
			versions: ["1.0"],
			layout: "flat",
			catalog: { description: "basic fixture", fileMatch: ["basic.json"] },
		},
	},
});
