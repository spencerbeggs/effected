---
"@effected/facts": patch
---

## Documentation

- `FactGraph.nodeId` says the revision counter is graph-wide: a family member that is removed and built again has a revision larger than any the removed one had, so a caller that keys results by id and judges staleness by revision is safe.
