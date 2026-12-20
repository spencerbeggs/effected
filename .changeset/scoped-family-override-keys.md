---
"@effected/pnpm-plugin-effected": minor
---

## Features

### Family overrides are scoped to regular dependencies

The overrides the plugin serves for the Effect family are now written `"@effected/*><member>:prod"`, where they were `"@effected/*><member>"`. Each pins a kit package's regular dependency on the family member and nothing else: a kit package's declared peer range is not rewritten, and a member it lists under `optionalDependencies` or `devDependencies` is not pinned.

An override of your own for the same owner and member still wins over the generated one, written with or without `:prod`:

```yaml
overrides:
  "@effected/*>effect": 4.2.1
```

The change comes from `rolldown-pnpm-config` 4.3.0, which builds the plugin.
