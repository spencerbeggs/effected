---
id: "0071"
title: "@effected/git: GitRemote.credentials finds a token in a remote before you commit it, GitRemote.sameRepository compares addresses held as text, and SparseCheckoutState.canonicalCone canonicalises a cone list"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.36.0"
detect: ["GitRemote\\.format", "GitRemote\\.parseIdentity", "GitRemote\\.equals", "sparseCheckoutSet", "x-access-token"]
changesets: ["plain-remotes-parse"]
---

`GitRemote` and `SparseCheckoutState` gained three statics. Find code that does their work by hand and replace it.

- `GitRemote.credentials(text)` answers a `GitRemoteCredentials { user?, userIsSecret, hasPassword, query?, fragment?, strayUserinfo, hasCredential }`, read from the text before `parse` drops the password. `userIsSecret` is false only on the ssh family and the scp form, where the user is a login name; on `https` a user is how a token is written. Replace a check that compared `GitRemote.format(GitRemote.parse(text))` with the text, or matched `:` and `@` with a regex, before writing a remote to a file: that misses a token used as the user, a query token and userinfo git does not parse. Refuse when `hasCredential` is true.
- `GitRemote.sameRepository(self, that, options?)` (dual) answers whether two addresses held as text have equal `parseIdentity` keys under the same options, so shorthand `o/n` with `defaultHost: "github.com"` matches `git@github.com:o/n.git`. Replace code that parsed both sides and compared identities by hand for a rule such as "origin must be the configured repository". A local path matches nothing, itself included; use `sameLocal` for those.
- `SparseCheckoutState.canonicalCone(dirs)` canonicalises a cone-mode directory list the way `sparseCheckoutList` reports it: trailing `/` stripped, empties and duplicates dropped, a directory inside another listed one dropped, sorted. Canonicalise the list you are about to pass to `sparseCheckoutSet` and compare it element by element with the current `patterns` to skip a reapply that changes nothing. Replace your own trim, dedupe and sort, which misses the nested-directory reduction git applies, so it reported a change where there was none.

Check the statics against the installed `.d.ts`.
