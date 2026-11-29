---
"@effected/git": minor
---

## Breaking Changes

`GitRemote.identity` takes an optional second argument, so passing it point-free to a callback that supplies an index, such as `remotes.map(GitRemote.identity)`, no longer type-checks. Wrap it: `remotes.map((remote) => GitRemote.identity(remote))`. `Option.flatMap(GitRemote.parse(text), GitRemote.identity)` still works.

## Features

### Repository keys from shorthand and scheme-less text

`GitRemote.parseIdentity` turns the text a repository is written as in a config file into its identity key. It accepts any git remote, plus `owner/name` (on a `defaultHost` you supply) and scheme-less `host/path`.

```ts
import { GitRemote } from "@effected/git";

GitRemote.parseIdentity("Owner/Name", { defaultHost: "github.com" });
// Option.some("github.com/owner/name")
GitRemote.parseIdentity("https://Example.com/Foo/Bar.git");
// Option.some("example.com/Foo/Bar")
```

A first segment with no `.`, `:` or bracket reads as a shorthand owner, so write a dotless host such as `localhost` as a URL.

### Fold path case on every host

`GitRemote.identity` and `parseIdentity` take `foldCase: "always"` to lowercase the path on every host. The default, `"known-hosts"`, folds only on `github.com`, `gitlab.com` and `bitbucket.org`, so existing identity results are unchanged.

## Bug Fixes

- `GitRemote.identity` gives `none` for a host with an empty dot label, such as `https://./x` or `https://a..b/o/n`, instead of a key that `parseIdentity` would refuse.
