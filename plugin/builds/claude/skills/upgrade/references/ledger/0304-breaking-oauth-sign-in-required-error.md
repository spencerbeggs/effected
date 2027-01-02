---
id: "0304"
title: "oauth: SignInRequired is Session.SignInRequiredError, _tag and schema identifier included"
kind: breaking
shows: behavioural
applies:
  "@effected/oauth": ">=0.4.0"
detect: ["(^|[^A-Za-z0-9_])SignInRequired([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- This is the error of a `Session` that has no usable sign-in. Its class name, `name`, `_tag` and schema identifier were `SignInRequired` and are `SignInRequiredError`. Its message text is unchanged, and no old name remains as an alias.
- Import the `Session` module from `@effected/oauth/node`, and write `Session.SignInRequiredError` for the class.
- The compiler finds an import, a class reference, and a `catchTag` or `_tag` comparison on a value typed as the error. It does not find a string that reaches a parameter typed `string`, such as `Predicate.isTagged(error, "SignInRequired")`, nor one compared with an untyped value: a `_tag` read from a log, an encoded error or a JavaScript file. Change those, then check tests, snapshots, saved log and trace queries and alerts. A check that the old name is absent passes for the wrong reason until it names the new one.
- Other libraries may use this name. Leave a hit that is not about `@effected/oauth`.
- **Move all installed copies of `@effected/oauth` together**, and check with `pnpm why -r @effected/oauth` that one version is left. A handler written for one version's `_tag` does not run for the other's error, so the program fails where it should ask the person to sign in. What a client of another version does to a `Session` is in entries 0301 and 0302.
- No pattern finds the name put together at run time, or a search that lives outside the repository.
