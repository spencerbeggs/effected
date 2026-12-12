---
"@effected/bundler": patch
"@effected/changesets": patch
"@effected/cli-kit": patch
"@effected/env": patch
"@effected/git": patch
"@effected/github-actions": patch
"@effected/images": patch
"@effected/npm": patch
"@effected/store": patch
"@effected/templates": patch
"@effected/workspaces": patch
"@effected/yaml": patch
---

## Bug Fixes

### No control character reaches a consumer's bundle as a raw byte

A control character that the source spells as an escape can come out of a bundler as the raw byte. rolldown writes most C0 controls and DEL in a string literal raw, and from 1.5.0 its minifier writes every control in a template raw, `\0` included. A NUL byte makes git treat a committed bundle, such as a GitHub Action's `dist`, as binary, and a text lint refuses any of them.

Every control character these packages need is now built at run time with `String.fromCodePoint`: the NUL separators of internal keys and of `git`'s `-z` input, the ESC of SGR colours and OSC 8 links, the record and unit separators of `git log` and `git stash list` output, and DEL and ETX in key handling. The strings they make are the same as before, so every key, cache key, hash input and colour sequence is unchanged.
