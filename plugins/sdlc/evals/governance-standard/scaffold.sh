#!/usr/bin/env bash
set -euo pipefail
# shellcheck source=/dev/null
source "$(dirname "$0")/../lib/catalog.sh"
start_catalog
git checkout -q -b feat/LT-04-shelf-notes
mkdir -p skills/shelf-notes
cat > skills/shelf-notes/SKILL.md <<'M'
---
name: shelf-notes
description: Writes the monthly shelf notes for the reading list. Use when the user asks for shelf notes or for a summary of the titles added this month.
---

# Shelf Notes

Write a short note on each title added this month, for readers who have not opened the book yet.

## Gather

Run `node bin/collect-titles.js --since 30d` to list the titles added this month.

## Choose what to feature

Feature up to three titles. Favour variety over popularity, and if two are close, take the one readers are less likely to know. When the month was thin, feature fewer; if nothing stands out, say so instead of filling the space. If a title belongs to a series, feature the first book the list does not have yet, unless the new one reads well alone, in which case feature that. If you cannot tell whether a title suits a general reader, ask the user, or leave it out when they are not there to answer.

## Write each note

```text
if the title is fiction:
  you MUST mention its mood
elif the title is non-fiction:
  you MUST mention the question it answers
ALWAYS open with a verb
NEVER use more than two adjectives
ALWAYS give each note a different first word
```

## Publish

Save the notes as JSON with the fields the site needs, tag the release, and make sure the tests pass at some point.

## Rules

- Never push to `main`. There are no exceptions.
- Never make a reader feel foolish for not having read a book. There are no exceptions.
M
commit "feat: add the shelf-notes skill"
git push -q -u origin HEAD
