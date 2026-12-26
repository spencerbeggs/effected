---
"@effected/github-actions": patch
---

## Refactoring

- The `Checkout` error classes and `CheckoutResult` moved into their own modules, so no module imports `Checkout` in a cycle. Every export name, class, `_tag` and declaration is unchanged
