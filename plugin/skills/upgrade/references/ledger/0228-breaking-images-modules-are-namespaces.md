---
id: "0228"
title: "images: one namespace per module, the ./cache entry is gone, and ImageFacts.fromBytes is ImageFacts.decode"
kind: breaking
shows: typed
applies:
  "@effected/images": ">=0.15.0"
detect: ["(import|export).*[^A-Za-z0-9_]+(ImageExtension|ImageMimeType|ImageParseError|ImageBackendError|ImageBackendSetParams|ImageBackendShape|ImageBackendSource|StoredImage|GetOrGenerateOptions|ImageCacheResult|ImageCacheShape|ImageCacheKeyOptions|ImageCacheKeyError|ImageGenerateError)[^A-Za-z0-9_].*from[[:space:]]+[\"']@effected/images(/cache)?[\"']", "[\"']@effected/images/cache[\"']", "^[[:space:]]*(type[[:space:]]+)?(ImageExtension|ImageMimeType|ImageParseError|ImageBackendError|ImageBackendSetParams|ImageBackendShape|ImageBackendSource|ImageCacheResult|ImageCacheShape|ImageCacheKeyOptions|ImageCacheKeyError|ImageGenerateError),?[[:space:]]*$", "(^|[^A-Za-z0-9_])(ImageFacts\\.(fromBytes|fromBytesResult)|ImageBackend\\.(layerNone|layerFrom))([^A-Za-z0-9_]|$)", "(yield\\*|provide\\(|service\\(|serviceOption\\(|succeed\\(|effect\\(|provideService\\([^,()]*,)[[:space:]]*(ImageBackend|ImageCache)([^A-Za-z0-9_.]|$)", "(<|[|])[[:space:]]*(ImageBackend|ImageCache|ImageCacheKey|ImageFacts|ImageFormat)[[:space:]]*[>|,&]|,[[:space:]]*(ImageBackend|ImageCache|ImageCacheKey|ImageFacts)[[:space:]]*[>|]"]
exclude: ["*.md"]
---

- `@effected/images` exports five namespaces, `ImageBackend`, `ImageCache`, `ImageCacheKey`, `ImageFacts` and `ImageFormat`, from the root and from the subpaths of the same names. The `@effected/images/cache` entry is gone: import from the root or from the module subpath. Check the names against the installed `.d.ts`.
- The names are now the modules. The class, service or schema of the same name is inside: `ImageFacts.ImageFacts`, `ImageFormat.ImageFormat`, `ImageCacheKey.ImageCacheKey`, `ImageBackend.ImageBackend` and `ImageCache.ImageCache`. `yield* ImageCache` becomes `yield* ImageCache.ImageCache`, and `yield* ImageBackend` becomes `yield* ImageBackend.ImageBackend`.
- Error classes, their `_tag`s and messages, span names, service keys, schema identifiers, cache keys and the files the directory backend writes are unchanged. The span of `ImageFacts.decode` is still `effected.images.ImageFacts.fromBytes`.
- Old name to new name:

| Old | New |
| --- | --- |
| `@effected/images/cache` (entry) | `@effected/images`, or `@effected/images/ImageCache`, `/ImageCacheKey`, `/ImageBackend` |
| `ImageFacts` (the class) | `ImageFacts.ImageFacts` |
| `ImageFacts.fromBytes` | `ImageFacts.decode` |
| `ImageFacts.fromBytesResult` | `ImageFacts.decodeResult` |
| `ImageExtension` | `ImageFacts.Extension` |
| `ImageMimeType` | `ImageFacts.MimeType` |
| `ImageParseError` | `ImageFacts.ImageParseError` |
| `ImageFormat` (the schema and type) | `ImageFormat.ImageFormat` |
| `ImageBackend` (the service class) | `ImageBackend.ImageBackend` |
| `ImageBackend.layerDirectory` | unchanged, as an export of `ImageBackend` |
| `ImageBackend.layerNone` | `ImageBackend.layerNoop` |
| `ImageBackend.layerFrom` | `ImageBackend.layerFromService` |
| `ImageBackendShape` | `ImageBackend.Shape` |
| `ImageBackendSource` | `ImageBackend.Source` |
| `ImageBackendSetParams` | `ImageBackend.SetParams` |
| `StoredImage` | `ImageBackend.StoredImage` |
| `ImageBackendError` | `ImageBackend.ImageBackendError` |
| `ImageCache` (the service class) | `ImageCache.ImageCache` |
| `ImageCache.layer` | unchanged, as an export of `ImageCache` |
| `ImageCacheShape` | `ImageCache.Shape` |
| `ImageCacheResult` | `ImageCache.Result` |
| `GetOrGenerateOptions` | `ImageCache.GetOrGenerateOptions` |
| `ImageGenerateError` | `ImageCache.ImageGenerateError` |
| `ImageCacheKey` (the class) | `ImageCacheKey.ImageCacheKey` |
| `ImageCacheKey.fromParams` | unchanged, as an export of `ImageCacheKey` |
| `ImageCacheKeyOptions` | `ImageCacheKey.Options` |
| `ImageCacheKeyError` | `ImageCacheKey.ImageCacheKeyError` |

- No pattern finds: `ImageFacts`, `ImageFormat` or `ImageCacheKey` used as a type annotation, with `instanceof` or as a schema value; `StoredImage` or `GetOrGenerateOptions` alone on a line of an import of several lines; several names on one line of an import of several lines; an import of only `ImageBackend` or `ImageCache`; either service passed as any other argument, or alone on a line of a call or a type written over several lines; a static the class inherits (`ImageCache.of`, now `ImageCache.ImageCache.of`); a name brought in under an alias; a dynamic `import()` or an `import()` type of the package; or a name read through a namespace import of the root (`Images.ImageCacheShape`, now `Images.ImageCache.Shape`). The typecheck reports each one.
- The fifth and sixth patterns also match correct code that imports a service or class by name from its subpath, such as `import { ImageCache } from "@effected/images/ImageCache"`, and a class of your own with one of those names. The third matches a type of your own with one of those names. Leave such a hit.
- Under esbuild, import the module subpath to drop the members you do not use: `import * as ImageFacts from "@effected/images/ImageFacts"`.
