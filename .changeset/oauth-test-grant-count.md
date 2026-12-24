---
"@effected/oauth": minor
---

## Features

- The grant that `TestAuthServer` gives to `accessToken` has a `count`, from 1 and over every sign-in, for a different token per grant

## Documentation

- `Session.make` trusts the client and the store it is given: a getter or proxy of theirs that throws is a defect
