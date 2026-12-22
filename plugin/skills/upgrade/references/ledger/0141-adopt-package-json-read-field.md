---
id: "0141"
title: "package-json: PackageJsonFile.readField reads one field of an untrusted package.json"
kind: adopt
shows: none
applies:
  "@effected/package-json": ">=0.36.0"
detect: ["JSON\\.parse\\(.*package\\.json", "package\\.json.*JSON\\.parse\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["package-json-read-field"]
closes: [1777]
---

- **Where you parse a whole `package.json` you did not write to read one field of it**, use `PackageJsonFile.readField(path, ["name", "nested"], schema, options)`. It caps the read (`maxBytes`, 1 MiB by default), and a problem in another field does not make it fail.
- **Where the path comes from a repository you do not trust**, pass `confineTo` with that repository's root.
- **Where you print the failure**, print it as it is: no message quotes the file's text. An absent field is `Option.none()`, not an error.

Check each shape against the installed `.d.ts`.
