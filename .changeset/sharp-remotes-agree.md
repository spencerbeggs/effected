---
"@effected/git": minor
---

## Features

### A canonical identity for a remote

* `GitRemote.identity` derives the key of the repository a network remote names, `<host>/<path>`, as an `Option` of the new branded `GitRemoteIdentity`. The https, ssh-URL, scp and transport forms of one repository give one key: `https://github.com/O/N.git/` and `git@github.com:o/n.git` both give `github.com/o/n`.
* The path is lowercased only on `github.com`, `gitlab.com` and `bitbucket.org`, which route paths case-insensitively; any other host keeps its case. Ports, userinfo and tokens never reach the key.
* `GitRemote.equals` compares two remotes by identity, and a remote with no identity equals nothing.
