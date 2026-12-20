---
"@effected/ai-plugins": patch
---

## Documentation

### The `pnpm-plugin-effected` reference no longer describes a peer rule

The `effected-packages` skill's `pnpm-plugin-effected` reference said the plugin admits a TypeScript 7.1 prerelease under `tsdown` through a `peerDependencyRules.allowedVersions` rule. The plugin serves no peer rules now, because `tsdown`'s own `typescript` peer admits the stable TypeScript the catalog holds, and the reference says so.
