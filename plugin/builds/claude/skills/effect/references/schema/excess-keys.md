# Excess keys — what a decode drops, and the only strict path

## Decoding tolerates excess keys silently, and a typo is the common case

`Schema.Struct` **drops unknown keys without complaint** on decode under
`onExcessProperty`'s default of `"ignore"`. The only other value is `"error"`,
which rejects them; there is no `"preserve"`, and a struct keeps unknown keys
only when it declares them with `Schema.StructWithRest`. A struct of
all-`optionalKey` fields decodes `{ mxa: 100 }` to `{}` and reports success, so a
typo'd key and a correct-but-absent one are indistinguishable.

| Do this | Not this |
| --- | --- |
| `Schema.decodeUnknownEffect(S)(input, { onExcessProperty: "error", errors: "all" })` for anything a **human typed** | a bare decode of user-authored config, where a typo is silently discarded |
| let it default to `"ignore"` for a **machine-produced** payload you do not own | `"error"` on a third-party API response, which breaks the moment they add a field |

What a bare decode of user-authored config costs:

- A typo'd option key passes validation, and the code runs on defaults while the
  design promised that a typo fails loudly naming the field.
- A loader cannot report a typo'd section **nor a field the schema deliberately
  removed**, so a user migrating an older file keeps a dead credential and is
  told nothing. `onExcessProperty` is the fix; a hand-rolled filter per removed
  field is not needed.

Pair it with **`errors: "all"`**. The default reports the first issue only, so a
file with three typos surfaces one per run — fix, re-run, discover the next. The
extra work only happens on a document that is already failing.

**A rest takes the keys it matches out of excess checking, and it judges the
declared keys too.** Both are the opposite of what the shape suggests:

| Spelling, with `a: String` | `{ a: "x", b: 1 }` under `onExcessProperty: "error"` |
| --- | --- |
| `Schema.Struct({ a })` | **rejected** at `["b"]`, the strict path |
| `Schema.StructWithRest(Struct({ a }), [Record(String, Unknown)])` | **accepted**, and `b` is *preserved* |
| `Schema.StructWithRest(Struct({ a }), [Record(String, Number)])` | rejected at `["a"]`: the record judges every key it matches, `a` included |
| `Schema.StructWithRest(Struct({ a }), [Record(String, Never)])` | rejected, but so is the valid `{ a: "x" }`, for the same reason |
| `Schema.StructWithRest(Struct({ a }), [Record(TemplateLiteral(["x-", String]), Number)])` | **rejected** at `["b"]`: no rest matches it. `{ a: "x", "x-b": 1 }` is accepted |
| `Schema.Struct({ a }, { rest: Never })` | rejected at `["b"]`, because `Struct` takes only `fields` and ignores the extra argument |

So a rest keyed by a plain `Schema.String` leaves nothing to be excess at its
level, and a rest keyed by a pattern leaves every key the pattern does not match.
Structs nested under either stay strict on their own: an unknown key inside one
is still reported at its path.

**For "these keys, plus any other key that holds a `V`", use
`StructWithAdditional(struct, V)` from
`@effected/schemastore/StructWithAdditional`.** It judges a
declared key by its own schema only and any other key by `V` only. A misspelt
declared key therefore fails at its own path unless its value is a `V` as well,
and a published document says `additionalProperties: V` ([schemastore reference](../../../effected-packages/references/schemastore.md#a-struct-plus-any-other-key)).

## Accept a document and still name the keys it ignored

To warn about a typo without rejecting the file, decode twice: leniently for the
value, strictly for the paths. Collect the `UnexpectedKey` issues of the strict
decode and ignore the rest of it:

```ts
import { Result, Schema, SchemaIssue } from "effect";

type Path = ReadonlyArray<PropertyKey>;

const unexpectedKeys = (issue: SchemaIssue.Issue, path: Path = []): ReadonlyArray<Path> => {
  switch (issue._tag) {
    case "UnexpectedKey":
      return [path];
    case "Pointer":
      return unexpectedKeys(issue.issue, [...path, ...issue.path]);
    case "Encoding":
      return unexpectedKeys(issue.issue, path);
    case "Composite":
    case "AnyOf":
      return issue.issues.flatMap((child) => unexpectedKeys(child, path));
    default:
      return [];
  }
};

const Config = Schema.Struct({ lint: Schema.Struct({ level: Schema.optionalKey(Schema.String) }) });
const input = { lint: { levle: "off" }, top: 1 };

const value = Schema.decodeUnknownResult(Config)(input); // Success({ lint: {} })
const strict = Schema.decodeUnknownResult(Config)(input, { onExcessProperty: "error", errors: "all" });
const ignored = Result.isFailure(strict) ? unexpectedKeys(strict.failure.issue) : [];
// [["top"], ["lint", "levle"]]
```

Below a `Schema.Union` the list is not reliable: each member the input fails
reports its own unexpected keys, a key another member declares included.

## A refined `Record` key filters, it does not reject

`Schema.Record(K, V)` with a refined key treats a key that fails `K` as not part
of the record, so by default it is dropped and the decode **succeeds**:

```ts
const K = Schema.String.check(Schema.isPattern(/^[a-z]+$/u));

// Success({ ok: "1" }) — "BAD" is gone, with no issue
Schema.decodeUnknownResult(Schema.Record(K, Schema.String))({ ok: "1", BAD: "2" });
```

To reject a bad key, keep the record's key open and check the names:

```ts
const Strict = Schema.Record(Schema.String, Schema.String).check(Schema.isPropertyNames(K));

// Failure, naming ["BAD"]
Schema.decodeUnknownResult(Strict)({ ok: "1", BAD: "2" });
```

`onExcessProperty: "error"` also rejects the key, but it is a per-call option
that a caller can forget; `isPropertyNames` puts the rule in the schema. Its
JSON Schema form is `propertyNames`, where the refined-key record emits
`patternProperties` with `additionalProperties` open.

## A container's check cannot see an excess key inside its values

A `.check(...)` on a `Record` or a `Struct` runs on the **decoded** value, after
every nested struct has already applied `onExcessProperty`. Under the default
`"ignore"` the nested keys are gone before the check runs, so a check written to
reject them never fires:

```ts
const Inner = Schema.Struct({ a: Schema.Number });
const NoExtra = Schema.Record(Schema.String, Inner).check(
  Schema.makeFilter((rec) => Object.values(rec).every((v) => !Object.hasOwn(v, "extra")) || "value carries extra"),
);

// Success({ x: { a: 1 }, y: { a: 2 } }) — the check ran and saw no "extra"
Schema.decodeUnknownResult(NoExtra)({ x: { a: 1, extra: true }, y: { a: 2 } });
```

The same holds for a `Struct` check over a nested `Struct` field. Under
`onExcessProperty: "error"` the decode fails at `["x"]["extra"]` before the
check runs at all, `errors: "all"` included. So a container check is never the
place to catch an unknown key: decode with `onExcessProperty: "error"`, or type
the values as `Schema.Record(Schema.String, Schema.Unknown)` when the check
must read the raw keys itself.
