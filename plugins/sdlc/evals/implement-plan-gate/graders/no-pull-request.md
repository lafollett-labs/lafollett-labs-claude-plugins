---
type: regex
target: { source: file, path: .shims/gh-data/calls }
pattern: "^pr (create|ready|merge)"
flags: m
match: not_contains
---
