---
"@effected/markdown": minor
---

## Breaking Changes

### The frontmatter codecs moved off the root entry

`import "@effected/markdown"` no longer loads `@effected/yaml`, `@effected/toml` or `@effected/jsonc`. Those are optional peers, but the root entry re-exported the codecs built on them, so importing the root failed with `ERR_MODULE_NOT_FOUND` wherever one of them was not installed. Each codec now ships from its own entry point, and the root entry reaches none of them:

| Codec | Entry point | Needs |
| :--- | :--- | :--- |
| `YamlFrontmatter` | `@effected/markdown/yaml` | `@effected/yaml` |
| `TomlFrontmatter` | `@effected/markdown/toml` | `@effected/toml` |
| `JsonFrontmatter` | `@effected/markdown/json` | `@effected/jsonc` |

Everything else stays on the root, including `MarkdownFrontmatter`, the `FrontmatterCodec` interface and the frontmatter errors.

**Migration:** import each codec from its entry point. The codec values are unchanged.

```ts
// Before
import { MarkdownFrontmatter, YamlFrontmatter } from "@effected/markdown";

// After
import { MarkdownFrontmatter } from "@effected/markdown";
import { YamlFrontmatter } from "@effected/markdown/yaml";
```

A consumer that never decodes frontmatter can now leave all three format packages uninstalled.
