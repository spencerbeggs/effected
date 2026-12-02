---
"@effected/ai-plugins": patch
---

## Documentation

* Upgrade-ledger entries 0087 to 0091 cover the `@effected/git` and `@effected/github` changes: the new required shape members, `SigningFailedError` from `Git.commit`, and how to adopt patch replay, signing, branch rules, merge state and custom properties
* The git and github construct index is regenerated for the new exports
* The `effect` skill's module index routes collecting a byte stream to `Stream.mkUint8Array`, and says why decoded text loses bytes that are not UTF-8
* The `effect-testing` skill says a failing setup build reads as a `0/0` run that names no test file, where to read the cause, and when the kit's `EFFECTED_TEST_NO_BUILD` switch is sanctioned
