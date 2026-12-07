---
"@effected/cli-kit": minor
---

## Features

* `CliRuntime.main` exports its failure report rebuilt from the redacted cause when its `telemetry` option is a `TelemetryRedaction.layer` from `@effected/kit`. The report is one line with no span trail, and the loggers the layer added get it instead of the error's own message. The CLI's own output keeps the full report, and every other logger gets it whole
