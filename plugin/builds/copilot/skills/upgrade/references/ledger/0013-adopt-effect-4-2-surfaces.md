---
id: "0013"
title: "effect: new 4.2 surfaces that can replace hand-rolled code"
kind: adopt
shows: none
applies:
  "effect": ">=4.2.0"
---

Consider these where the project hand-rolls the same thing. Check each against the installed `effect` `.d.ts` before porting; several are `@stability unstable`.

- `Context.isServiceNotFoundError` recognises a missing-service defect and reads its `key`, instead of parsing the message.
- `PathFilter` and `IgnoreFile` decide which paths to keep from ordered include and exclude rules, or from `.gitignore` and `.dockerignore` text, without touching the filesystem.
- `TestTerminal` in `effect/testing` scripts terminal input and captures output; `Prompt.run` fails with `Terminal.QuitError` when the script runs out.
- `Effect.fn` takes `captureStackTrace: false` to skip call-site capture on a hot path.
- `Filter.map`, `Match.whenFilter` and `String.hasNonWhitespace`.
- `SqlClient.batch` runs several statements as one round trip where the driver supports it.
- `HttpClient.retryAfterAtMost`, `HttpMiddleware.rateLimit`, `HttpMiddleware.baggage` with `HttpClient.withBaggage`, `HttpApiClient.fromGroup`, and `ready()` on `HttpEffect.toWebHandlerLayer`.
- `Semaphore.withPermitsTraced`, `Tar.encode({ omitEndOfArchive: true })`, `EventLog.replay`, and the experimental `Supervisor` module.
- ML-DSA signing in `effect/crypto` (`Signature.mlDsa44`, `mlDsa65`, `mlDsa87`), and `TranscriptionModel` in `effect/ai`.
- `effect/ui`, a UI library on Effect, unstable.
