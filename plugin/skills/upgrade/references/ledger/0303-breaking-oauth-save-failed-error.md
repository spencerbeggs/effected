---
id: "0303"
title: "oauth: OAuthSaveFailed is OAuthClient.OAuthSaveFailedError, _tag and schema identifier included"
kind: breaking
shows: behavioural
applies:
  "@effected/oauth": ">=0.4.0"
detect: ["(^|[^A-Za-z0-9_])OAuthSaveFailed([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- This is the error of `refresh` when your `save` failed, and it holds the new tokens. Its class name, `name`, `_tag` and schema identifier were `OAuthSaveFailed` and are `OAuthSaveFailedError`. Its message text is unchanged, and no old name remains as an alias.
- Import the `OAuthClient` module from `@effected/oauth`, and write `OAuthClient.OAuthSaveFailedError` for the class.
- The compiler finds an import, a class reference, and a `catchTag` or `_tag` comparison on a value typed as the error. It does not find a string that reaches a parameter typed `string`, such as `Predicate.isTagged(error, "OAuthSaveFailed")`, nor one compared with an untyped value: a `_tag` read from a log, an encoded error or a JavaScript file. Change those, then check tests, snapshots, saved log and trace queries and alerts. A check that the old name is absent passes for the wrong reason until it names the new one.
- Look at this handler first. One that no longer matches loses the sign-in the first time a `save` fails, and no run where `save` works shows it.
- **Move all installed copies of `@effected/oauth` together**, and check with `pnpm why -r @effected/oauth` that one version is left. A handler written for one version's `_tag` does not run for the other's error. The new tokens that the error holds are then not saved, and the old refresh token may be spent, so the sign-in is lost.
- No pattern finds the name put together at run time, or a search that lives outside the repository.
