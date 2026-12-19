---
"@effected/schemastore": minor
---

## Features

### `StructWithAdditional`

`StructWithAdditional(struct, additional)` is a struct whose undeclared keys have a schema of their own: "these keys, plus any other key that holds a table".

```ts
const Level = Schema.Literals(["off", "warn"]);
const Lint = StructWithAdditional(
  Schema.Struct({ broken_links: Schema.optionalKey(Level) }),
  Schema.Record(Schema.String, Level),
);
// { broken_links: "off", recipes: { missing_photo: "warn" } } decodes
// { brokn_links: "off" } fails at ["brokn_links"]
```

* A declared key is judged by its own schema only, and any other key by `additional` only. With `Schema.StructWithRest` and a `Record(String, …)`, the record judges the declared keys too.
* The published document has `properties` and `additionalProperties: <additional>`, so it needs no `allOf` and no pattern that lists every declared key.
* In the TypeScript type, an undeclared key reads as the union of `additional` and every declared key's type, because an index signature covers the declared keys as well.
