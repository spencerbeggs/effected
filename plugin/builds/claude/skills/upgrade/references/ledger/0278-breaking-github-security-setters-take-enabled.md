---
id: "0278"
title: "github: RepositorySecurity's three setters take { enabled }, not a bare boolean"
kind: breaking
shows: typed
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])set(VulnerabilityAlerts|AutomatedSecurityFixes|PrivateVulnerabilityReporting)[(]([[:space:]]*[A-Za-z0-9_$!]|$)", "(^|[^A-Za-z0-9_])set(VulnerabilityAlerts|AutomatedSecurityFixes|PrivateVulnerabilityReporting)[\"']?[[:space:]]*:[[:space:]]*[(]?[A-Za-z0-9_$]+(:[[:space:]]*boolean)?[)]?[[:space:]]*=>"]
---

- `setVulnerabilityAlerts(true)` is `setVulnerabilityAlerts({ enabled: true })`, and the same for `setAutomatedSecurityFixes` and `setPrivateVulnerabilityReporting`. Pass a variable as `{ enabled: value }`, or `{ enabled }` when it has that name.
- **Check every call the typecheck does not read.** In JavaScript or behind a cast, a bare `true` has no `enabled` field, so the setter turns the feature OFF and reports success.
- Check a test double by hand. One that stubs a setter as `(enabled) => ...` receives the object now, and a truth test of it is always true. The typecheck finds it only where the value is used as a boolean. Write `({ enabled }) => ...`.
- The requests, the errors, the span names and the three readers are unchanged.
- No pattern finds a call through a computed name, such as `security[name](true)`, or a setter taken out of the service first. The typecheck finds both. A call whose argument starts a new line matches in its new form too.
