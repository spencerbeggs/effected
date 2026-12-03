---
"@effected/kit": minor
---

## Features

`@effected/kit/node` ships `StdoutDivert`: `install(process, { to })` sends every stdout write, `console.log` included, to another sink for the life of the process and hands back the original writer for the protocol payload; `scoped` restores when its scope closes and logs what it caught; `buffer()` collects the diverted bytes (#1509). A diverted write always reports success, so a pipe into the diverted stdout never waits for a `drain` the sink would raise on another stream.
