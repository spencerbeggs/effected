---
id: "0061"
title: "@effected/git: clone, the fetch members, lsRemote, remoteHead, submoduleAdd, submoduleUpdate and remoteAdd refuse ext:: and fd:: by default, even where your config allows them"
kind: breaking
shows: behavioural
applies:
  "@effected/git": ">=0.36.0"
detect: ["ext::", "fd::", "protocol\\.ext\\.allow", "protocol\\.fd\\.allow", "GIT_ALLOW_PROTOCOL"]
changesets: ["plain-remotes-parse"]
---

The `Git` members that take a remote address from their caller (`clone`, `fetch`, `fetchAny`, `fetchRefspecs`, `fetchUnshallow`, `lsRemote`, `remoteHead`, `submoduleAdd`, `submoduleUpdate`, `remoteAdd`, and the deepen rounds of `commitsThatAdd`) now pin `protocol.ext.allow=never` and `protocol.fd.allow=never` on every spawn, untrusted mode or not. git's own default for both is already `never`, so nothing changes unless a config the process reads (yours, a CI runner's, a repository's) sets either to `always` or `user`. Then an `ext::` URL, whose text git runs as a command, or an `fd::` URL now fails a `GitCommandError` with `transport 'ext' not allowed` where it used to connect. The compiler sees nothing; only a run that uses one of these transports does.

- Find every `ext::` or `fd::` address you hand to those members, and any config you write to allow either transport. Most code has none: leave it alone.
- Where you rely on one, opt back in around that one call through run-option `config`, whose entries land after the kit's pins and so win: `Git.withRunOptions({ config: { "protocol.ext.allow": "always" } })`. Keep the scope to the one call, never `Git.layerRunOptions`.
- Under `GitRunOptions.untrusted` the opt-in does not work: the mode's own `-c` pins beat `config`. That is deliberate; an untrusted checkout never gets `ext::`.
- `push`, `pull` and `lfsFetch` carry no pin and behave as before.

Check the member list against the installed `GitRunOptions` TSDoc.
