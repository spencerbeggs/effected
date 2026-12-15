---
"@effected/markdown": minor
---

## Breaking Changes

### `FrontmatterCodec` gains required `decodeResult` and `encodeResult`

The frontmatter codecs now come in two forms. `decodeResult` and `encodeResult` are the synchronous primitives, returning a `Result`, for a caller with no Effect runtime. `decode` and `encode` are derived from them and add only a tracing span, so the two forms cannot disagree. The `FrontmatterCodec` interface gains both primitives as required members, so a codec written outside the kit stops compiling until it implements all four.

**Migration:** a custom codec writes its logic once as `Result` functions and derives the `Effect` forms from them. `JsonFrontmatter`, `YamlFrontmatter` and `TomlFrontmatter` already do; a caller of those only gains the new members.

```ts
const decodeResult: FrontmatterCodec["decodeResult"] = (node) => /* a Result */;
const encodeResult: FrontmatterCodec["encodeResult"] = (data) => /* a Result */;

const codec: FrontmatterCodec = {
  decodeResult,
  encodeResult,
  decode: (node) => Effect.fromResult(decodeResult(node)),
  encode: (data) => Effect.fromResult(encodeResult(data)),
};
```

## Features

* `JsonFrontmatter`, `YamlFrontmatter` and `TomlFrontmatter` decode and encode through the engines' own `Result` forms, with no Effect runtime needed for `decodeResult` and `encodeResult`
* New spans `effected.markdown.<Codec>.decode` and `effected.markdown.<Codec>.encode` on each shipped codec's `Effect` forms; the `Result` forms carry none
