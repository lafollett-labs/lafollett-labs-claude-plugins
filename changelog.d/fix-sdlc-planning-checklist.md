### Fixed
- **sdlc** review no longer treats a code PR as a planning PR because it ticked its story's checklist: a planning doc whose diff only ticks items or adds evidence notes gets no planning checklist, and the native engine raises effort to xhigh only when nothing but planning docs changed (`sdlc`).

### Changed
- **sdlc** review's planning rubric is a closed checklist for the changed hunks of planning docs: contradictions with an epic rule, sibling story or accepted ADR; references to stories, files or decisions that do not exist; acceptance criteria that cannot be tested as written; and, for an ADR, a decision that does not follow from its problem or lacks alternatives or consequences (`sdlc`).
