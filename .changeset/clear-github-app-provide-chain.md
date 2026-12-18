---
"@effected/github": patch
---

## Documentation

* The `GitHubApp` examples and the README show the full set of layers App auth requires: an `HttpClient`, and the `Signature` service from `effect/crypto` that signs the App JWT. There is one form for Node (`NodeCrypto.layerSignature`) and one for Cloudflare Workers or any runtime with WebCrypto
* `appId` is documented and shown taking the app's client id, which GitHub recommends as the JWT issuer, as well as the numeric app id
