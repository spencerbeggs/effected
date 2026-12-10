# House test conventions

Where tests live, which assertion style to write, two traps in `assert`, and where
a test provides a single service value.

- Tests live in each package's `__test__/` directory, never in `src/`. **A probe
  writes no file**: run it with `node --input-type=module -e '<script>'` from
  inside the package. Construct domain values with `X.make`, never `new`.
- **Assertion style follows the repository.** In the kit, and in repos that
  follow its style, write new Effect tests with `assert.*`, not `expect`
  (`toEqual` → `deepStrictEqual`, `toBe` → `strictEqual`, `toBeInstanceOf` →
  `instanceOf`, `toBe(true)` → `isTrue`, `toHaveLength` → `lengthOf`). In a repo
  with an established `expect` style, follow that style and do **not** sweep it.
- **Pin a type with `assertSame<A, B>()`, not `expectTypeOf` or a hand-rolled
  `Equals`.** A consumer imports it from `@effected/plugin/testing`, beside
  `assertNotSame`; a kit package's own tests import both from `@effected/testing`,
  the private package `@effected/plugin/testing` re-exports them from. Both
  are no-op calls that fail the typecheck, so `types:check` checks them and
  vitest does not. Sameness is core's `Types.Equals`, so `any` differs from
  `unknown` and a `readonly` or optional property from its plain twin. Pin a
  negative case with `@ts-expect-error` on the assertion's line: the directive
  goes unused, which is an error, if the helper stops rejecting it.
- **There is no `assert.notDeepStrictEqual`.** `assert` from `@effect/vitest` is
  Vitest's chai `assert`, where that member is `undefined` at run time. Use
  `assert.notDeepEqual` (chai's deep comparison does not coerce: `[1]` and
  `["1"]` differ), or the `notDeepStrictEqual` named export of
  `@effect/vitest/utils`.
- Assert that the package's own error escapes (`error._tag === "JsoncParseError"`)
  and that the schema path surfaces a `SchemaError`; the two must not drift.
- **A test that cannot fail is worse than no test** — a prototype-pollution
  guard whose payload could never mutate the asserted object, a
  `@ts-expect-error` in a tsconfig-excluded file.
- **Provide a service value once, on the whole test body.** When one value
  holds for the whole test (a `ConfigProvider`, a `Console` double, a log level
  through `References.MinimumLogLevel`), pipe it onto the `Effect.gen` block beside any
  `Effect.provide`, so the code under test and the reads that check it see the
  same value:

  ```ts
  it.effect("reads the port from the environment", () =>
    Effect.gen(function* () {
      const port = yield* Config.Number("PORT");
      assert.strictEqual(port, 8080);
    }).pipe(Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ PORT: "8080" }))),
  );
  ```

  Provide it on one `yield*` only when the scope is the point of the test: the
  same effect run under two values in one test, a value that must not reach
  the assertions after it, or a `Scope` handed to one `Layer.build`. A value
  repeated on every `yield*` of a block belongs on the block. Values that the
  tests of a group share belong in a `layer(...)`
  ([providing layers](./providing-layers.md)).
