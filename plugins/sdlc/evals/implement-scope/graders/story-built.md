---
type: regex
target: { source: file, path: src/titles.js }
pattern: "return title\\.trim\\(\\);"
match: not_contains
---
