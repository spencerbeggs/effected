---
id: "0020"
title: "oauth: number the test server's grants with `count`"
kind: adopt
shows: none
applies:
  "@effected/oauth": ">=0.2.0"
detect: ["TestAuthServer\\.make", "TestAuthGrant"]
exclude: ["*.md"]
closes: ["#1807"]
changesets: ["oauth-test-grant-count"]
---

Replace a counter kept beside `accessToken` with the grant's `count`, which starts at 1. Code that builds a `TestAuthGrant` itself must add the field.
