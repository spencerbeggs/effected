---
id: "0005"
title: "effect: 4.2.1 fixes that can change what a test sees"
kind: behaviour
shows: behavioural
applies:
  "effect": ">=4.2.1"
detect: ["Record\\.(filter|findFirst)", "(Array|Chunk)\\.sort(By|With)?", "Number\\.round", "DateTime\\.(endOf|format|make|makeUnsafe|zoneFromString)", "(^|[^A-Za-z_.])Cache\\.(get|refresh)\\(", "withTransaction", "Stream\\.throttle", "fromWritableStream", "Schedule\\.min", "Iterable\\.map", "effect/cluster"]
exclude: ["*.md"]
---

None of these changes a type. Each fixes a bug a test may have pinned:

- `Record.filter` and `Record.findFirst` return the values their predicate accepted (#11352). `Array.sort`, `Array.sortBy`, `Chunk.sort`, `Chunk.sortWith` and `TxPriorityQueue` honour the supplied ordering for `undefined` elements, and `Array.sortBy()` with no orders keeps `undefined` in place (#11529).
- `Number.round` to decimal places no longer changes large integers or returns `Infinity` (#11419).
- `DateTime`: `endOf` returns the last instant before a forward DST gap (#11345); `format` uses the value's zone when `timeZone` is `undefined` (#11524); `make`/`makeUnsafe` read zoneless 12-hour strings such as `"1/15/2024 10:00 PM"` as UTC instead of failing (#11611); `zoneFromString` rejects malformed and out-of-range numeric offsets (#11544).
- `Cache.get` and `Cache.refresh` no longer lose invalidations or run duplicate lookups when they start a lookup (#11550).
- SQLite: after a rollback inside `withTransaction`, later statements and nested transactions are rejected, even when the rollback error was caught, instead of autocommitting outside the transaction (#11423).
- `Stream.throttle` with `"enforce"` uses monotonic time (#11600); `Sink.fromWritableStream` and `Channel.fromWritableStream` no longer hang when the destination errors while waiting for input (#11421); `Schedule.min` keeps a completed child inactive (#11358); stopping early over `Iterable.map` closes the source iterator, so a generator's `finally` runs (#11420).
- `effect/cluster` entity RPC spans are named `Cart/get` instead of `Cart.client.get` and `Cart.get`, `rpc.method` carries `Cart/get`, and the `entity.type`/`entity.id` attributes are now `effect.cluster.entity.type`/`effect.cluster.entity.id` (#11375). Update dashboards, alerts and span assertions.

All issue numbers are Effect-TS/effect. Re-run the suite after the upgrade, and read any newly failing assertion against these before changing code.
