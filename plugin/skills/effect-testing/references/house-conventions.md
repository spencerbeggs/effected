# House test conventions

Where tests live, which assertion style to write, and two traps in `assert`.

- Tests live in each package's `__test__/` directory, never in `src/`. **A probe
  writes no file**: run it with `node --input-type=module -e '<script>'` from
  inside the package. Construct domain values with `X.make`, never `new`.
- **Assertion style follows the repository.** In the kit, and in repos that
  follow its style, write new Effect tests with `assert.*`, not `expect`
  (`toEqual` → `deepStrictEqual`, `toBe` → `strictEqual`, `toBeInstanceOf` →
  `instanceOf`, `toBe(true)` → `isTrue`, `toHaveLength` → `lengthOf`). In a repo
  with an established `expect` style, follow that style and do **not** sweep it.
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
