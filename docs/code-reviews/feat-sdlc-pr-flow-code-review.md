# Code Review: feat-sdlc-pr-flow

**Verdict:** ✅ APPROVED

| | |
| - | - |
| **Branch** | `feat/sdlc-pr-flow` |
| **PR** | — |
| **Author** | @— |
| **Engineer Reviewer** | @clafollett |
| **Agent Reviewers** | `native /code-review` — opus (xhigh) |
| **SDLC Version** | 1.4.1 |
| **Review Round** | 1 |
| **Reviewed SHA** | `a8af84b0fef31d3510264891f4e7906748066cbd` |
| **Gate Status** | OPEN — need 1 more consecutive clean round(s) |
| **Tier** | DEEP (classifier) · model-by-review-tier: off (native engine) |
| **Routing** | classifier globs — no judgment re-route |
| **Verdict** | 🚫 BLOCKED |
| **Title** | draft PRs, review threads, Gate 2 PR checks and merge-ready |
| **Files Changed** | 37 |
| **Lines Changed** | +3111 / -211 |
| **Date** | 2026-12-02 |

---

## Summary

Adds draft PRs, PR review threads, a PR-checking Gate 2 and merge-ready to sdlc. The xhigh review against the brief and rulings found 12 HIGH gaps (round numbering without a PR, gh errors read as no PR, Gate 2 story lookup and missing-story PASS, PASS surviving body edits, uncited stale evidence, template sections wiped, unreported required checks, oversized review bodies) and 10 LOW. Blocked until they are fixed.

---

## Acceptance-Criteria Conformance

skipped — no ticket key resolvable from the branch

---

## Findings Overview

| Severity | In Scope | Out of Scope |
| - | - | - |
| 🔴 CRITICAL | 0 | 0 |
| 🟠 HIGH | 12 | 0 |
| 🟡 MEDIUM | 0 | 0 |
| 🟢 LOW | 10 | 0 |
| ℹ️ INFO | 0 | 0 |

---

## In Scope Findings

### 🟠 HIGH-001: A review that can't see the branch's PR numbers its round 1 and wipes the findings ledger's history

**Domains:** [native] · **Category:** data-integrity
**Location:** `plugins/sdlc/skills/review/references/round-state.md:45`

A review that can't see the branch's PR numbers its round 1 and wipes the findings ledger's history. Once a PR exists, rounds are recorded only on the PR, but `session.round_n = p.next_round` is computed without the ledger. Whenever `session.thread_pr` is null (`gh pr list` fails, which SKILL.md:94 turns into `base_pr = null`, or gh is unavailable), `p` is the committed doc alone, which doesn't exist, so round_n is 1 and `convergence.js record --round 1` replaces every later ledger round. Fix: bind round_n to max(p.next_round, the ledger's last round + 1), or stop when the ledger already has a round at or after p.next_round.

PR #7 has Gate 1 rounds 1-3 recorded on GitHub and in the committed ledger. A transient gh error during `review my branch --auto` leaves thread_pr null, so round_n = 1. convergence prints 'replacing ledger round(s) 1, 2, 3', the clean streak, reopen counts and unverified-fix entries are lost, and a stray committed round-1 doc is pushed that the PR's round-1 record then hides.

**Recommendation:** bind round_n to max(p.next_round, the ledger's last round + 1), or stop when the ledger already has a round at or after p.next_round.

---

### 🟠 HIGH-002: `parse --pr auto` treats every non-zero `gh pr view` exit as 'no PR' and reports `pr_error: null`

**Domains:** [native] · **Category:** error-handling
**Location:** `plugins/sdlc/skills/review/bin/review-file.js:681`

`parse --pr auto` treats every non-zero `gh pr view` exit as 'no PR' and reports `pr_error: null`. The doc says a gh failure is reported as pr_error, and rule 5 requires every reader to work from GitHub. A 401, a network error or a rate limit therefore looks exactly like a branch with no PR, so deliver and pull-request silently fall back to a committed doc that no longer exists. Fix: return 'no PR' only when stderr says no pull requests were found; otherwise set pr_error (or fail).

The gh token expires and `gh pr view` exits 1 with 'HTTP 401'. deliver's read_review() gets rounds=[] and gate1 none, sets review_present false, and shows Menu B ('code committed, never reviewed'). In --auto it re-runs review from round 1 (see the ledger-wipe finding). pull-request's `if r.pr_error` warning never fires.

**Recommendation:** return 'no PR' only when stderr says no pull requests were found; otherwise set pr_error (or fail).

---

### 🟠 HIGH-003: With a PR, the PE engine loses round-to-round continuity, because `review_file = output_path = null` and the review doc is no longer comm…

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/skills/review/references/round-state.md:43`

With a PR, the PE engine loses round-to-round continuity, because `review_file = output_path = null` and the review doc is no longer committed. dispatch-and-collect.md:265 sends `PRIOR REVIEW: {review_file if round > 1}`, and the § Round-to-round continuity block runs only `if review_file exists`. So from round 2 on, PEs never see the prior round's findings or ids, yet `findings.js validate` still requires `introduced_by` from prior_ids. Fix: give PEs the prior round from `review-file.js parse --pr` (for example the latest record written to a session temp file), or render the doc locally without committing it.

`--engine pe` on a branch with a draft PR, round 2: PRIOR REVIEW is omitted, so PEs can't mark findings STILL_PRESENT or RESOLVED and can't quote prior ids for `introduced_by`. Validation then rejects or re-dispatches them, or they guess lineage and fingerprints drift, so threads never match.

**Recommendation:** give PEs the prior round from `review-file.js parse --pr` (for example the latest record written to a session temp file), or render the doc locally without committing it.

---

### 🟠 HIGH-004: In `/sdlc:pull-request gate2` mode no `--issue` or `--story` is passed (Phase 2 never binds them), so `story()` guesses from the branch name

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/bin/pr-gate.js:367`

In `/sdlc:pull-request gate2` mode no `--issue` or `--story` is passed (Phase 2 never binds them), so `story()` guesses from the branch name. That guess misses sdlc's real story files: they are named `NN-Story-<slug>.md` and carry a `**Code:** LT-02` line (plan SKILL.md:38), but the lookup only matches a basename that starts with the code. It is also a bare prefix match, so LT-1 picks LT-10*.md, and the issue regex takes 2026 from `release/2026-12`. Fix: resolve a story code as pull-request does (grep docs/epics for `^\*\*Code:\*\* +CODE *$`), match the code exactly, and bind the ticket before entering gate2 mode.

Branch feat/lt-02-live-tuner in ToneGeek (docs/epics/002-long-tone-trainer/02-Story-Live-Tuner.md contains '**Code:** LT-02'): gate2-context returns story null with 'no issue or story found', so the judgment pass runs without the requirements.

**Recommendation:** resolve a story code as pull-request does (grep docs/epics for `^\*\*Code:\*\* +CODE *$`), match the code exactly, and bind the ticket before entering gate2 mode.

---

### 🟠 HIGH-005: Gate 2 can post a judged PASS without reading the story

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/skills/pull-request/references/gate2.md:17`

Gate 2 can post a judged PASS without reading the story. When `ctx.story` is null, run_gate2 only warns and lets the judge 'check the body against the diff only', and the posted record (`judged: true`) doesn't say a story was missing. ready and merge-ready then accept a PASS that never did the brief's required drift check (a requirement dropped or narrowed, scope added). Fix: treat a missing story as FAIL (or an error) unless the engineer explicitly passes a no-story flag, and store the story source in the gate2 record.

A story-code branch where the lookup misses the story, or an issue that gh can't read: the judge sees no criteria, reports nothing, gate2 posts PASS, and merge-ready reports ready even though a requirement was silently dropped.

**Recommendation:** treat a missing story as FAIL (or an error) unless the engineer explicitly passes a no-story flag, and store the story source in the gate2 record.

---

### 🟠 HIGH-006: A Gate 2 judgment finding that gets no thread is forgotten on the next run, so it clears just because the judge doesn't repeat it

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/bin/pr-gate.js:339`

A Gate 2 judgment finding that gets no thread is forgotten on the next run, so it clears just because the judge doesn't repeat it. `priorJudgment` builds the judge's `prior` list only from open gate2 threads. A finding located at `AC-N` (which the JUDGE prompt allows) or on a line outside the diff has no anchor and goes into the review body. Fix: also take unresolved judgment findings from the newest gate2 record's `findings`, and require each to be re-reported or listed in `verified` before a PASS.

Run 1 reports a drift finding at 'AC-3': it lands in the body and the result is FAIL. Run 2's context has prior: [] and the nondeterministic judge doesn't mention AC-3 again, so the run PASSes and the drift ships unverified.

**Recommendation:** also take unresolved judgment findings from the newest gate2 record's `findings`, and require each to be re-reported or listed in `verified` before a PASS.

---

### 🟠 HIGH-007: A Gate 2 PASS still counts after the PR body changes, even though the judgment (whether the evidence proves each criterion, drift, claims…

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/bin/pr-gate.js:436`

A Gate 2 PASS still counts after the PR body changes, even though the judgment (whether the evidence proves each criterion, drift, claims the diff doesn't support) was made on the old body. `lastPass` checks only that the code is the same (`sameCode(rec.head, head)`). `ready` and `merge-ready` therefore accept the PASS after the body is edited by hand or by `pr-body.js update`, as long as the script checks still hold. Fix: store a hash of the judged body (or of its sdlc regions) in the gate2 record and require it to match in lastPass.

Gate 2 PASSes at head H. The author then rewrites the Summary to claim behaviour the diff doesn't have, or swaps one criterion's evidence for another path:line that exists. merge-ready reports ready=true with Gate 2 'passed at H' and prints the merge command.

**Recommendation:** store a hash of the judged body (or of its sdlc regions) in the gate2 record and require it to match in lastPass.

---

### 🟠 HIGH-008: Criterion lines outside the sdlc criteria region are never checked

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/bin/pr-gate.js:103`

Criterion lines outside the sdlc criteria region are never checked. When the region exists, `criteriaText` returns only the region, so an unticked `- [ ] AC-5 — …` anywhere else in the body passes. The brief requires every criterion line in the body to be ticked with evidence or deferred, and `pr-body.js` itself parses the whole body when it decides on `Closes` (`fill` → `parseCriteria(body)`). Fix: parse AC lines across the whole body (or fail any AC line outside the region), so pr-body and Gate 2 agree.

The body has an sdlc criteria region with AC-1..AC-4 settled, plus a hand-added '- [ ] AC-5 — offline mode' under Notes. Gate 2's criteria check passes, while `pr-body.js criteria` lists AC-5 as not ok.

**Recommendation:** parse AC lines across the whole body (or fail any AC line outside the region), so pr-body and Gate 2 agree.

---

### 🟠 HIGH-009: Evidence citations go stale after a rebase and still pass

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/bin/pr-gate.js:239`

Evidence citations go stale after a rebase and still pass. Criterion evidence is written as plain `path:line` with no commit, so neither `pr-body.js update` nor Gate 2 can tell whether the cited file changed since it was cited. The citations check only confirms the line number is within the file at the head. Rule 7 wants a cited path:line kept only when its file is byte-identical at the head and otherwise left for Gate 2 to fail. Fix: record the commit each citation was made at (for example as a blob link with `#L` or a marker), re-pin it when `rev-parse <old>:<path>` equals `<head>:<path>`, and fail it when the file changed.

AC-1 cites src/app.js:40 at the reviewed SHA. A rebase inserts 30 lines above it, so line 40 now holds unrelated code. The citations check passes because the file has more than 40 lines, and only the nondeterministic judge might notice.

**Recommendation:** record the commit each citation was made at (for example as a blob link with `#L` or a marker), re-pin it when `rev-parse <old>:<path>` equals `<head>:<path>`, and fail it when the file changed.

---

### 🟠 HIGH-010: Filling a section the template doesn't mark deletes everything under that heading, including deeper sub-headings and hand-written text

**Domains:** [native] · **Category:** data-integrity
**Location:** `plugins/sdlc/bin/pr-body.js:183`

Filling a section the template doesn't mark deletes everything under that heading, including deeper sub-headings and hand-written text. The section's end is the next heading of the same or a higher level (`length <= level`), so a `### Risk` or `### Manual checks` under `## Summary` or `## Test Plan` is wiped. `update` does the same to a hand-written body with no markers. Rule 6 says to leave every other byte and to add markers around a section, never rewrite it. Fix: end the region at any heading (or at the first non-placeholder line), and on `update` of an unmarked body wrap the existing content in markers instead of replacing it.

Reproduced: a template with '## Summary / <!-- what --> / ### Risk / - hand-written risk notes' renders as '## Summary' plus the summary region, and the '### Risk' subsection is gone.

**Recommendation:** end the region at any heading (or at the first non-placeholder line), and on `update` of an unmarked body wrap the existing content in markers instead of replacing it.

---

### 🟠 HIGH-011: The merge phase passes a required check that hasn't reported yet

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/bin/pr-gate.js:277`

The merge phase passes a required check that hasn't reported yet. When the filtered list is empty, gh exits 1 with 'no required checks reported on the <branch> branch', and that is mapped to ok with 'no required checks on the base branch'. That happens while a required check has not been created yet (just after `gh pr ready` or a push), and when some required checks have reported but others haven't. The rulings require SUCCESS only. Fix: read the base branch's required contexts (branch protection or rulesets) and fail any that are missing; treat 'no required checks reported' as passing only when nothing is configured.

After `gh pr ready`, `/sdlc:pull-request gate2` runs before the `gate` workflow has created its check run. `--settle` sees no pending checks, the required check reports ok, and a merge-phase PASS is posted with CI not yet started. merge-ready is saved only by CLEAN being BLOCKED.

**Recommendation:** read the base branch's required contexts (branch protection or rulesets) and fail any that are missing; treat 'no required checks reported' as passing only when nothing is configured.

---

### 🟠 HIGH-012: A large round can't be posted at all

**Domains:** [native] · **Category:** error-handling
**Location:** `plugins/sdlc/bin/pr-threads.js:168`

A large round can't be posted at all. The summary body carries the full record (every in-scope finding with a recommendation of up to 500 characters, a 64-hex key, and the advisory list again) plus each off-diff finding's unclipped recommendation, and GitHub caps a review body at 65,536 characters. The 422 that results is read as 'an inline line GitHub refuses', so the code re-posts with every finding moved into the body, which is larger, and that fails too. Fix: tell a body-length 422 apart from a bad line, cap or trim the body and record (for example drop recommendations from the body lines), and test a 60+ finding round.

A round with about 60 findings, `maxFindings: all`, gives a summary body over 65,536 characters. Both postReview calls get 422, sync exits 2 and persist_on_pr returns 'stopped'. No record reaches the PR, so the round never counts toward Gate 1, and every retry fails the same way.

**Recommendation:** tell a body-length 422 apart from a bad line, cap or trim the body and record (for example drop recommendations from the body lines), and test a 60+ finding round.

---

### 🟢 LOW-001: sdlc's own review records can be ignored when its author isn't reported as OWNER, MEMBER or COLLABORATOR

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/bin/lib/github.js:179`

sdlc's own review records can be ignored when its author isn't reported as OWNER, MEMBER or COLLABORATOR. `records()` trusts only those associations. An org member with private membership seen through a token that can't see it, or a bot or App identity running herd, can come back as CONTRIBUTOR or NONE, and then every Gate 1 round and Gate 2 record that identity posts is dropped. Fix: also trust records whose author is `lib.me()` or the PR author, and check the association for the ToneGeek org setup.

Herd lanes post rounds as an identity GitHub reports as CONTRIBUTOR. `parse --pr` sees no rounds, gate1Check fails with 'no Gate 1 round', and Gate 2 and merge-ready can never pass.

**Recommendation:** also trust records whose author is `lib.me()` or the PR author, and check the association for the ToneGeek org setup.

---

### 🟢 LOW-002: Filling ToneGeek's real template leaves its `Closes #<issue>` placeholder in the body

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/bin/pr-body.js:172`

Filling ToneGeek's real template leaves its `Closes #<issue>` placeholder in the body. The fallback only replaces a line matching `^Closes #\d+`, so it appends a second closes region at the end instead. Fix: also recognise a template's `Closes #<…>` or `Refs #<…>` placeholder line as the closes region's home.

ToneGeek's .github/pull_request_template.md ends with 'Closes #<issue>'. The rendered body still contains that placeholder, and later a separate '<!-- sdlc:closes -->Closes #42<!-- /sdlc:closes -->' after Test Plan.

**Recommendation:** also recognise a template's `Closes #<…>` or `Refs #<…>` placeholder line as the closes region's home.

---

### 🟢 LOW-003: `Closes #N` is written whenever no criteria are known, because `[].every(...)` is true

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/bin/pr-body.js:156`

`Closes #N` is written whenever no criteria are known, because `[].every(...)` is true. That includes a draft where `ticket_criteria()` extracted nothing from a ticket that does have criteria, and Gate 2's closing check also passes with no criterion lines. Fix: write Closes on an empty list only when the ticket truly states no criteria (pass that in explicitly), and have Gate 2 flag Closes when the story has criteria but the body has none.

The ticket's criteria sit under a heading that ticket_criteria doesn't recognise, so criteria is []. The draft body carries 'Closes #42' with no criteria listed, and Gate 2's script checks pass it.

**Recommendation:** write Closes on an empty list only when the ticket truly states no criteria (pass that in explicitly), and have Gate 2 flag Closes when the story has criteria but the body has none.

---

### 🟢 LOW-004: `load()` and `ensureHead` assume the PR's repository is the `origin` remote

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/bin/pr-gate.js:89`

`load()` and `ensureHead` assume the PR's repository is the `origin` remote. In a fork checkout (CLAUDE.md mentions `upstream/main` in a fork), gh resolves the upstream PR but git fetches `refs/pull/N/head` and the base branch from the fork. The changed-file list, path-scoped extra checks and `.claude/sdlc.json` 'at origin/<base>' then come from the fork's main. Fix: resolve the remote whose URL matches the PR's repository (`repoOf(view.url)`) instead of hard-coding origin.

A collaborator runs gate2 in a fork checkout whose main is behind upstream: the merge-base is wrong, so `changed` includes upstream commits, and extraChecks come from the fork's own sdlc.json.

**Recommendation:** resolve the remote whose URL matches the PR's repository (`repoOf(view.url)`) instead of hard-coding origin.

---

### 🟢 LOW-005: implement pushes once, when the draft PR is opened after the first commit, and then stops pushing (`until this run has a PR`)

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/skills/implement/references/tdd-and-commits.md:98`

implement pushes once, when the draft PR is opened after the first commit, and then stops pushing (`until this run has a PR`). Commits 2..N stay local until a review round pushes, so the comment 'so no commit lives only here' is false, and the dead-battery case that motivated this change is still open. Fix: push after every commit once the draft exists (`git push`, or re-run `pull-request --draft`, whose existing-PR path already only pushes).

implement makes 6 TDD commits and the draft opens after commit 1. The laptop dies before review, and commits 2-6 never reach GitHub.

**Recommendation:** push after every commit once the draft exists (`git push`, or re-run `pull-request --draft`, whose existing-PR path already only pushes).

---

### 🟢 LOW-006: Several messages still send the user to `docs/code-reviews/<name>-code-review.md`, which is no longer written when the branch has a PR

**Domains:** [native] · **Category:** docs
**Location:** `plugins/sdlc/skills/deliver/SKILL.md:309`

Several messages still send the user to `docs/code-reviews/<name>-code-review.md`, which is no longer written when the branch has a PR. Examples: 'open findings in {session.review_file}' (deliver :303/:309/:335/:340/:358/:369), pull-request SKILL.md:307 (in the Slack caveat) and :330, and review SKILL.md:392-394 ('full detail → {output_path}', where output_path is null). Fix: point to the round's PR review URL (`session.round_url` or `g.url`) when the round came from the PR.

deliver hard-stops with 'open findings in docs/code-reviews/42-code-review.md', which doesn't exist. Slack posts 'see docs/code-reviews/…' after an override.

**Recommendation:** point to the round's PR review URL (`session.round_url` or `g.url`) when the round came from the PR.

---

### 🟢 LOW-007: `markerOf` returns the first marker of a kind in a body, but sdlc always writes its real marker last, after free text: finding descriptio…

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/bin/lib/github.js:173`

`markerOf` returns the first marker of a kind in a body, but sdlc always writes its real marker last, after free text: finding descriptions, titles and the advisory list. Any text placed before it that contains a valid `<!-- sdlc:finding {...} -->` or `<!-- sdlc:review-round {...} -->`, such as a finding that quotes sdlc code when reviewing this plugin, overrides the real record. Fix: take the last marker of the kind.

A finding on pr-threads.js quotes '<!-- sdlc:finding {"source":"review","key":"x"} -->' in its description. The thread is keyed 'x', so it never matches its fingerprint and is never resolved, and a duplicate is posted.

**Recommendation:** take the last marker of the kind.

---

### 🟢 LOW-008: The closing-keyword check scans only the PR body, but a squash merge whose message lists the branch's commit messages also closes any iss…

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/bin/pr-gate.js:255`

The closing-keyword check scans only the PR body, but a squash merge whose message lists the branch's commit messages also closes any issue a commit names (for example `fix: resolve #12 race`). That is not the PR's own Closes line. Fix: also scan `git log base..head --format=%B` with CLOSING, or confirm the repo's squash setting uses the PR body.

A branch commit 'fix(auth): fixes #12 retry' passes Gate 2. On squash merge with the default commit list, issue #12 closes unexpectedly.

**Recommendation:** resolve #12 race`). That is not the PR's own Closes line. Fix: also scan `git log base..head --format=%B` with CLOSING, or confirm the repo's squash setting uses the PR body.

---

### 🟢 LOW-009: With `--engine pe` a round never verifies a fix (`# PE rounds verify nothing`), so every fixed MEDIUM+ thread stays open after the lock w…

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/skills/review/SKILL.md:358`

With `--engine pe` a round never verifies a fix (`# PE rounds verify nothing`), so every fixed MEDIUM+ thread stays open after the lock with an 'unverified' reply. Gate 2 needs 0 unresolved threads, so an unattended deliver can't finalize the draft until a person resolves every thread by hand. Fix: have PE rounds emit prior-finding verdicts (STILL_PRESENT or RESOLVED with a citation) as `verified`, or document this hard stop in deliver.

`deliver --auto --engine pe` locks Gate 1 after fixing 5 MEDIUM findings. Finalize runs Gate 2, the threads check fails with '5 unresolved', and the draft stays a draft with a hard stop.

**Recommendation:** have PE rounds emit prior-finding verdicts (STILL_PRESENT or RESOLVED with a citation) as `verified`, or document this hard stop in deliver.

---

### 🟢 LOW-010: This governance file adds a justification paragraph that the user's CLAUDE.md says to cut

**Domains:** [native] · **Category:** maintainability
**Location:** `plugins/sdlc/skills/review/references/review-store.md:49`

This governance file adds a justification paragraph that the user's CLAUDE.md says to cut. The paragraph is: 'The ledger commit and the push come first: the review's comments need the reviewed code at the PR head. … since Gate 2 needs 0 unresolved threads.' The rule in /Users/clafollett/.claude/CLAUDE.md § Authoring Agent Governance Files says 'CUT: … any "this works because…" paragraph' and 'if removing it does NOT change what the model does: cut it'. Similar lines: spike.md '# A spike ships nothing, so it opens no PR…' and tdd-and-commits.md:98's '# the branch reaches GitHub early, so…'. Fix: delete the paragraph; the pseudocode already sets the order.

Breaks the CLAUDE.md HARD RULE (governance files): justification and cross-reference prose that doesn't change behaviour is loaded on every invocation.

**Recommendation:** delete the paragraph; the pseudocode already sets the order.

---

## Advisory Findings

- [LOW] LOW-001: sdlc's own review records can be ignored when its author isn't reported as OWNER, MEMBER or COLLABORATOR — `plugins/sdlc/bin/lib/github.js:179`
- [LOW] LOW-002: Filling ToneGeek's real template leaves its `Closes #<issue>` placeholder in the body — `plugins/sdlc/bin/pr-body.js:172`
- [LOW] LOW-003: `Closes #N` is written whenever no criteria are known, because `[].every(...)` is true — `plugins/sdlc/bin/pr-body.js:156`
- [LOW] LOW-004: `load()` and `ensureHead` assume the PR's repository is the `origin` remote — `plugins/sdlc/bin/pr-gate.js:89`
- [LOW] LOW-005: implement pushes once, when the draft PR is opened after the first commit, and then stops pushing (`until this run has a PR`) — `plugins/sdlc/skills/implement/references/tdd-and-commits.md:98`
- [LOW] LOW-006: Several messages still send the user to `docs/code-reviews/<name>-code-review.md`, which is no longer written when the branch has a PR — `plugins/sdlc/skills/deliver/SKILL.md:309`
- [LOW] LOW-007: `markerOf` returns the first marker of a kind in a body, but sdlc always writes its real marker last, after free text: finding descriptio… — `plugins/sdlc/bin/lib/github.js:173`
- [LOW] LOW-008: The closing-keyword check scans only the PR body, but a squash merge whose message lists the branch's commit messages also closes any iss… — `plugins/sdlc/bin/pr-gate.js:255`
- [LOW] LOW-009: With `--engine pe` a round never verifies a fix (`# PE rounds verify nothing`), so every fixed MEDIUM+ thread stays open after the lock w… — `plugins/sdlc/skills/review/SKILL.md:358`
- [LOW] LOW-010: This governance file adds a justification paragraph that the user's CLAUDE.md says to cut — `plugins/sdlc/skills/review/references/review-store.md:49`

---

## Out of Scope

None.

---

## Action Items

### Must Fix (blocks merge)

- [ ] HIGH-001: A review that can't see the branch's PR numbers its round 1 and wipes the findings ledger's history — `plugins/sdlc/skills/review/references/round-state.md:45`
- [ ] HIGH-002: `parse --pr auto` treats every non-zero `gh pr view` exit as 'no PR' and reports `pr_error: null` — `plugins/sdlc/skills/review/bin/review-file.js:681`
- [ ] HIGH-003: With a PR, the PE engine loses round-to-round continuity, because `review_file = output_path = null` and the review doc is no longer comm… — `plugins/sdlc/skills/review/references/round-state.md:43`
- [ ] HIGH-004: In `/sdlc:pull-request gate2` mode no `--issue` or `--story` is passed (Phase 2 never binds them), so `story()` guesses from the branch name — `plugins/sdlc/bin/pr-gate.js:367`
- [ ] HIGH-005: Gate 2 can post a judged PASS without reading the story — `plugins/sdlc/skills/pull-request/references/gate2.md:17`
- [ ] HIGH-006: A Gate 2 judgment finding that gets no thread is forgotten on the next run, so it clears just because the judge doesn't repeat it — `plugins/sdlc/bin/pr-gate.js:339`
- [ ] HIGH-007: A Gate 2 PASS still counts after the PR body changes, even though the judgment (whether the evidence proves each criterion, drift, claims… — `plugins/sdlc/bin/pr-gate.js:436`
- [ ] HIGH-008: Criterion lines outside the sdlc criteria region are never checked — `plugins/sdlc/bin/pr-gate.js:103`
- [ ] HIGH-009: Evidence citations go stale after a rebase and still pass — `plugins/sdlc/bin/pr-gate.js:239`
- [ ] HIGH-010: Filling a section the template doesn't mark deletes everything under that heading, including deeper sub-headings and hand-written text — `plugins/sdlc/bin/pr-body.js:183`
- [ ] HIGH-011: The merge phase passes a required check that hasn't reported yet — `plugins/sdlc/bin/pr-gate.js:277`
- [ ] HIGH-012: A large round can't be posted at all — `plugins/sdlc/bin/pr-threads.js:168`

### Should Fix

- None

### Consider

- [ ] LOW-001: sdlc's own review records can be ignored when its author isn't reported as OWNER, MEMBER or COLLABORATOR — `plugins/sdlc/bin/lib/github.js:179`
- [ ] LOW-002: Filling ToneGeek's real template leaves its `Closes #<issue>` placeholder in the body — `plugins/sdlc/bin/pr-body.js:172`
- [ ] LOW-003: `Closes #N` is written whenever no criteria are known, because `[].every(...)` is true — `plugins/sdlc/bin/pr-body.js:156`
- [ ] LOW-004: `load()` and `ensureHead` assume the PR's repository is the `origin` remote — `plugins/sdlc/bin/pr-gate.js:89`
- [ ] LOW-005: implement pushes once, when the draft PR is opened after the first commit, and then stops pushing (`until this run has a PR`) — `plugins/sdlc/skills/implement/references/tdd-and-commits.md:98`
- [ ] LOW-006: Several messages still send the user to `docs/code-reviews/<name>-code-review.md`, which is no longer written when the branch has a PR — `plugins/sdlc/skills/deliver/SKILL.md:309`
- [ ] LOW-007: `markerOf` returns the first marker of a kind in a body, but sdlc always writes its real marker last, after free text: finding descriptio… — `plugins/sdlc/bin/lib/github.js:173`
- [ ] LOW-008: The closing-keyword check scans only the PR body, but a squash merge whose message lists the branch's commit messages also closes any iss… — `plugins/sdlc/bin/pr-gate.js:255`
- [ ] LOW-009: With `--engine pe` a round never verifies a fix (`# PE rounds verify nothing`), so every fixed MEDIUM+ thread stays open after the lock w… — `plugins/sdlc/skills/review/SKILL.md:358`
- [ ] LOW-010: This governance file adds a justification paragraph that the user's CLAUDE.md says to cut — `plugins/sdlc/skills/review/references/review-store.md:49`

---

## Files Reviewed

| File | Findings |
| - | - |
| `changelog.d/feat-sdlc-pr-flow.md` | 0 |
| `plugins/sdlc/README.md` | 0 |
| `plugins/sdlc/assets/pr-description-template.md` | 0 |
| `plugins/sdlc/bin/lib/github.js` | 2 |
| `plugins/sdlc/bin/pr-body.js` | 3 |
| `plugins/sdlc/bin/pr-checks.js` | 0 |
| `plugins/sdlc/bin/pr-gate.js` | 8 |
| `plugins/sdlc/bin/pr-threads.js` | 1 |
| `plugins/sdlc/bin/test/run-pe-agent-tests.sh` | 0 |
| `plugins/sdlc/bin/test/run-pr-body-tests.sh` | 0 |
| `plugins/sdlc/bin/test/run-pr-gate-tests.sh` | 0 |
| `plugins/sdlc/bin/test/run-pr-threads-tests.sh` | 0 |
| `plugins/sdlc/bin/test/stub-gh.sh` | 0 |
| `plugins/sdlc/references/settings.md` | 0 |
| `plugins/sdlc/skills/deliver/SKILL.md` | 1 |
| `plugins/sdlc/skills/deliver/references/override.md` | 0 |
| `plugins/sdlc/skills/implement/README.md` | 0 |
| `plugins/sdlc/skills/implement/SKILL.md` | 0 |
| `plugins/sdlc/skills/implement/references/spike.md` | 0 |
| `plugins/sdlc/skills/implement/references/tdd-and-commits.md` | 1 |
| `plugins/sdlc/skills/pull-request/README.md` | 0 |
| `plugins/sdlc/skills/pull-request/SKILL.md` | 0 |
| `plugins/sdlc/skills/pull-request/references/gate2.md` | 1 |
| `plugins/sdlc/skills/pull-request/references/pr-description.md` | 0 |
| `plugins/sdlc/skills/pull-request/references/push-and-create.md` | 0 |
| `plugins/sdlc/skills/review/README.md` | 0 |
| `plugins/sdlc/skills/review/SKILL.md` | 1 |
| `plugins/sdlc/skills/review/bin/convergence.js` | 0 |
| `plugins/sdlc/skills/review/bin/native.js` | 0 |
| `plugins/sdlc/skills/review/bin/review-file.js` | 1 |
| `plugins/sdlc/skills/review/bin/test/run-convergence-tests.sh` | 0 |
| `plugins/sdlc/skills/review/bin/test/run-native-tests.sh` | 0 |
| `plugins/sdlc/skills/review/bin/test/run-review-file-tests.sh` | 0 |
| `plugins/sdlc/skills/review/references/native-engine.md` | 0 |
| `plugins/sdlc/skills/review/references/publish.md` | 0 |
| `plugins/sdlc/skills/review/references/review-store.md` | 1 |
| `plugins/sdlc/skills/review/references/round-state.md` | 2 |

---

## Review Round 2

| | |
| - | - |
| **Engineer Reviewer** | @clafollett |
| **Agent Reviewers** | `native /code-review` — opus (xhigh) |
| **SDLC Version** | 1.4.1 |
| **Reviewed SHA** | `28fd1e07f71ab587ca42f78d2440d27e401ccab7` |
| **Gate Status** | OPEN — need 1 more consecutive clean round(s) |
| **Tier** | DEEP (classifier) · model-by-review-tier: off (native engine) |
| **Routing** | classifier globs — no judgment re-route |
| **Verdict** | 🚫 BLOCKED |
| **Date** | 2026-12-02 |

### Summary

Fix round for round 1 (22 findings) under conductor rulings (a), (b) and (c). 17 prior findings are resolved; P14 and P15 are still present as nits; 5 new HIGH (a same-story branch can overwrite ledger history, a person cannot dismiss a Gate 2 judgment finding, the body read by the judge is not bound into the PASS, deliver ignores pr_error, and a template comment link fails blob-links) and 3 new LOW.

### Acceptance-Criteria Conformance

skipped — no ticket key resolvable from the branch

### Findings Overview

| Severity | In Scope | Out of Scope |
| - | - | - |
| 🔴 CRITICAL | 0 | 0 |
| 🟠 HIGH | 5 | 0 |
| 🟡 MEDIUM | 0 | 0 |
| 🟢 LOW | 5 | 0 |
| ℹ️ INFO | 0 | 0 |

### In Scope Findings

#### 🟠 HIGH-001: A second branch for the same story wipes the findings-ledger history it inherited from main

**Domains:** [native] · **Category:** data-integrity
**Location:** `plugins/sdlc/skills/review/references/round-state.md:46`

A second branch for the same story wipes the findings-ledger history it inherited from main. `ledger_last` calls `convergence.js status --target <current branch>`, and the new `last_round` counts only that branch's rounds, so `round_n = max(p.next_round, 0 + 1) = 1`. But `convergence.js record` replaces every round numbered at or above `--round`, whatever branch recorded it. Fix: compute `ledger_last` from the whole ledger (drop `--target` from that call, or add an unscoped max-round field).

Story 42's first PR (feat/42-a) merges with `42-findings-ledger.json` holding rounds 1-3. The native engine committed no review doc. A follow-up branch feat/42-b has the same key_slug, so it uses the same ledger. Its new PR has no round records, so `p.next_round = 1`, and `last_round` for target feat/42-b is 0, so `round_n = 1`. `record --round 1` prints 'replacing ledger round(s) 1, 2, 3' and drops the earlier history, including the reopen and verified-fix data. Before this branch, the inherited committed doc made `next_round` 4.

**Recommendation:** compute `ledger_last` from the whole ledger (drop `--target` from that call, or add an unscoped max-round field).

#### 🟠 HIGH-002: A person can no longer dismiss a Gate 2 judgment finding

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/bin/pr-gate.js:384`

A person can no longer dismiss a Gate 2 judgment finding. `priorJudgment` now carries every finding from the newest gate2 record, even one whose thread a person resolved. syncThreads then treats that resolved thread as reopened and posts it again, so the finding fails Gate 2 on every run until a judge lists it as verified. A judge that thinks it was a false positive has no honest way to clear it. Fix: drop a record finding whose gate2 thread exists and was resolved by someone, and carry forward only findings with an open thread or no thread (as round 1 recommended: 'unresolved judgment findings').

Run 1's judge reports a false-positive drift finding J on src/app.js:7. The author replies and resolves the thread. On run 2, J comes back from the run-1 record in `prior`. The judge neither re-reports nor 'verifies' it, so it is carried forward, the result is FAIL, and syncThreads re-posts J as a new thread. Every later run repeats this, so `ready` and merge-ready can never pass for a valid PR.

**Recommendation:** drop a record finding whose gate2 thread exists and was resolved by someone, and carry forward only findings with an open thread or no thread (as round 1 recommended: 'unresolved judgment findings').

#### 🟠 HIGH-003: A Gate 2 PASS can be bound to a PR body the judge never read

**Domains:** [native] · **Category:** concurrency
**Location:** `plugins/sdlc/bin/pr-gate.js:501`

A Gate 2 PASS can be bound to a PR body the judge never read. `gate2-context` gives the judge one load of the PR, but `gate2 --post` calls `load()` again and stores `body_sha` (and the tree) from that second load. If the body is edited while the judge runs (minutes), the script checks run on the new body, the judgment covers the old one, and the PASS matches the current body. Fix: have gate2-context return the head and body sha256, pass them to `gate2 --post` (or echo them in the judgment JSON), and refuse with exit 2 when either has moved.

gate2-context reads body B1. While the judge agent runs, the author edits the Summary on GitHub to claim behaviour the diff lacks (body B2). `gate2 --post` loads B2; the script checks pass and the judgment (made on B1) is empty. The record stores `body_sha = sha256(B2)` with result PASS, so `ready` and merge-ready accept it even though no judgment pass ever read B2.

**Recommendation:** have gate2-context return the head and body sha256, pass them to `gate2 --post` (or echo them in the judgment JSON), and refuse with exit 2 when either has moved.

#### 🟠 HIGH-004: deliver still treats a GitHub failure as 'never reviewed'

**Domains:** [native] · **Category:** error-handling
**Location:** `plugins/sdlc/skills/deliver/SKILL.md:96`

deliver still treats a GitHub failure as 'never reviewed'. review-file.js now reports a failed PR lookup as `pr_error`, but deliver's `read_review()` never checks `r.pr_error`. It uses the committed doc alone, which a PR branch doesn't have, so `gate1.state` is `none`. Fix: in read_review, stop (or retry) when `r.pr_error` is set, as pull-request at least warns, rather than acting on the rounds without the PR's.

The gh token expires mid-run. `gh pr view` returns HTTP 401, and parse returns `{rounds: [], gate1: none, pr_error: 'gh pr view failed: HTTP 401…'}` with exit 0. Phase 0 sets `review_present = false` and offers the 'never reviewed' menu, and `--auto` re-runs review. During the fix loop, `parse_latest_round` sees no locked round and keeps looping, though Gate 1 is locked on the PR.

**Recommendation:** in read_review, stop (or retry) when `r.pr_error` is set, as pull-request at least warns, rather than acting on the rounds without the PR's.

#### 🟠 HIGH-005: Gate 2 fails every PR built from ToneGeek's template because of a placeholder link inside an HTML comment

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/bin/pr-gate.js:285`

Gate 2 fails every PR built from ToneGeek's template because of a placeholder link inside an HTML comment. blobCheck, and pr-body.js `repin` at line 262, scan the whole body, comments included. The template's Manual checks comment holds `https://github.com/lafollett-labs/tonegeek/blob/<sha>/docs/design/evidence/<dir>/<file>`, which `pr-body.js render` keeps. Fix: strip HTML comments (except sdlc markers) before scanning for blob links, and likewise for closing keywords and criterion lines.

Reproduced: rendering ToneGeek's `.github/pull_request_template.md` leaves that comment in the body, and the blob regex matches ref `<sha>`, path ``docs/design/evidence/<dir>/<file>`,``. `sameSha('<sha>', head)` is false, so the blob-links check FAILs on every ready and merge run. `pr-body.js update` reports the link as stale ('<sha> is not readable here') every time. A draft never becomes ready until someone deletes the template comment by hand.

**Recommendation:** strip HTML comments (except sdlc markers) before scanning for blob links, and likewise for closing keywords and criterion lines.

#### 🟢 LOW-001: Filling ToneGeek's real template leaves its `Closes #<issue>` placeholder in the body

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/bin/pr-body.js:252`

Filling ToneGeek's real template leaves its `Closes #<issue>` placeholder in the body

Reproduced: for a story-code ticket with no GitHub issue (`vars.issue: null`, ToneGeek's usual case), `render` adds `closes` to the regions it fills only when `vars.issue` is set. CLOSES_LINE never runs, and the rendered body still ends with 'Closes #<issue>', which the template says to delete when there's no issue. When `settings.pullRequest.draft` is false, create is followed directly by finalize with no `update`, so the placeholder stays in the ready PR and the squash commit. Fix: always place the closes region when the template has a closes placeholder line, with empty text when there's no issue.

**Recommendation:** always place the closes region when the template has a closes placeholder line, with empty text when there's no issue.

#### 🟢 LOW-002: `Closes #N` is written whenever no criteria are known, because `[].every(...)` is true

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/bin/pr-body.js:160`

`Closes #N` is written whenever no criteria are known, because `[].every(...)` is true

pr-body.js now closes an empty criteria list only when `no_criteria` is true. But pr-description.md:26 sets `no_criteria: (ticket_criteria(ac_md) == [])`, the same extraction that produced the empty list. A ticket whose criteria sit under a heading `ticket_criteria` doesn't recognise still gets `criteria: []` and `no_criteria: true`, so the draft carries 'Closes #42' with no criterion lines. Gate 2's script checks pass it; only the nondeterministic judge prompt is now asked to catch it. Fix: decide `no_criteria` from the ticket itself (no Acceptance Criteria / Expected Behavior section and no Gherkin), not from extraction yielding nothing.

**Recommendation:** decide `no_criteria` from the ticket itself (no Acceptance Criteria / Expected Behavior section and no Gherkin), not from extraction yielding nothing.

#### 🟢 LOW-003: The header's check list has two entries merged onto one line: 'story (gate2) the story was found, or --no-story * gate1 the newest Gate 1…

**Domains:** [native] · **Category:** docs
**Location:** `plugins/sdlc/bin/pr-gate.js:15`

The header's check list has two entries merged onto one line: 'story (gate2) the story was found, or --no-story * gate1 the newest Gate 1 round…'. A reader can't tell where the story check ends and the gate1 check begins. Fix: split it so `story` and `gate1` each start their own ` *` line.

Documentation only: the gate1 entry is hidden inside the story line, so someone reading the script check list can miss that gate1 is its own check.

**Recommendation:** split it so `story` and `gate1` each start their own ` *` line.

#### 🟢 LOW-004: Doc comments still say only records from an OWNER, MEMBER or COLLABORATOR count

**Domains:** [native] · **Category:** docs
**Location:** `plugins/sdlc/bin/lib/github.js:10`

Doc comments still say only records from an OWNER, MEMBER or COLLABORATOR count. `records()` now also trusts the signed-in user's own reviews. The stale wording is in lib/github.js:9-10 and pr-threads.js:29 ('records prints … from an OWNER, MEMBER or COLLABORATOR'). Fix: add 'or the signed-in user' to both.

Someone debugging why a CONTRIBUTOR-association record counts in gate1Check or lastPass reads that it can't, and misdiagnoses the trust rule.

**Recommendation:** add 'or the signed-in user' to both.

#### 🟢 LOW-005: The fix adds justification comments to governance pseudocode that don't change what the model does

**Domains:** [native] · **Category:** maintainability
**Location:** `plugins/sdlc/skills/review/references/round-state.md:47`

The fix adds justification comments to governance pseudocode that don't change what the model does. Example: round-state.md:47 `# never re-records a ledger round the review records cannot see`. Others: round-state.md:29 `# a PE round keeps the committed review doc`, pr-description.md:26 `# the ticket states none: Closes needs no criterion line`, pull-request SKILL.md:304 `# where a person reads the round` and :381 `# refuses unless that PASS is bound…`. Fix: delete these trailing why-comments.

Breaks /Users/clafollett/.claude/CLAUDE.md § Authoring Agent Governance Files: 'CUT: "Why X" justification bullets … any "this works because…" paragraph' and 'if removing it does NOT change what the model does: cut it'. These lines are loaded on every invocation and don't change behaviour.

**Recommendation:** delete these trailing why-comments.

### Advisory Findings

- [LOW] LOW-001: Filling ToneGeek's real template leaves its `Closes #<issue>` placeholder in the body — `plugins/sdlc/bin/pr-body.js:252`
- [LOW] LOW-002: `Closes #N` is written whenever no criteria are known, because `[].every(...)` is true — `plugins/sdlc/bin/pr-body.js:160`
- [LOW] LOW-003: The header's check list has two entries merged onto one line: 'story (gate2) the story was found, or --no-story * gate1 the newest Gate 1… — `plugins/sdlc/bin/pr-gate.js:15`
- [LOW] LOW-004: Doc comments still say only records from an OWNER, MEMBER or COLLABORATOR count — `plugins/sdlc/bin/lib/github.js:10`
- [LOW] LOW-005: The fix adds justification comments to governance pseudocode that don't change what the model does — `plugins/sdlc/skills/review/references/round-state.md:47`

### Action Items

#### Must Fix (blocks merge)

- [ ] HIGH-001: A second branch for the same story wipes the findings-ledger history it inherited from main — `plugins/sdlc/skills/review/references/round-state.md:46`
- [ ] HIGH-002: A person can no longer dismiss a Gate 2 judgment finding — `plugins/sdlc/bin/pr-gate.js:384`
- [ ] HIGH-003: A Gate 2 PASS can be bound to a PR body the judge never read — `plugins/sdlc/bin/pr-gate.js:501`
- [ ] HIGH-004: deliver still treats a GitHub failure as 'never reviewed' — `plugins/sdlc/skills/deliver/SKILL.md:96`
- [ ] HIGH-005: Gate 2 fails every PR built from ToneGeek's template because of a placeholder link inside an HTML comment — `plugins/sdlc/bin/pr-gate.js:285`

#### Should Fix

- None

#### Consider

- [ ] LOW-001: Filling ToneGeek's real template leaves its `Closes #<issue>` placeholder in the body — `plugins/sdlc/bin/pr-body.js:252`
- [ ] LOW-002: `Closes #N` is written whenever no criteria are known, because `[].every(...)` is true — `plugins/sdlc/bin/pr-body.js:160`
- [ ] LOW-003: The header's check list has two entries merged onto one line: 'story (gate2) the story was found, or --no-story * gate1 the newest Gate 1… — `plugins/sdlc/bin/pr-gate.js:15`
- [ ] LOW-004: Doc comments still say only records from an OWNER, MEMBER or COLLABORATOR count — `plugins/sdlc/bin/lib/github.js:10`
- [ ] LOW-005: The fix adds justification comments to governance pseudocode that don't change what the model does — `plugins/sdlc/skills/review/references/round-state.md:47`

---

## Review Round 3

| | |
| - | - |
| **Engineer Reviewer** | @clafollett |
| **Agent Reviewers** | `native /code-review` — opus (xhigh) |
| **SDLC Version** | 1.4.1 |
| **Reviewed SHA** | `e911186123c68d7ab08cd5be2ff7113d52c4675d` |
| **Gate Status** | OPEN — need 1 more consecutive clean round(s) |
| **Tier** | DEEP (classifier) · model-by-review-tier: off (native engine) |
| **Routing** | classifier globs — no judgment re-route |
| **Verdict** | 🚫 BLOCKED |
| **Date** | 2026-12-02 |

### Summary

Fix round for round 2 (10 findings). 8 are resolved; P7 and P9 are still present as nits. 2 new HIGH (a closing keyword inside an HTML comment still closes an issue on squash merge; a template placeholder criterion line fails Gate 2 when the ticket gives no criteria) and 3 new LOW.

### Acceptance-Criteria Conformance

skipped — no ticket key resolvable from the branch

### Findings Overview

| Severity | In Scope | Out of Scope |
| - | - | - |
| 🔴 CRITICAL | 0 | 0 |
| 🟠 HIGH | 2 | 0 |
| 🟡 MEDIUM | 0 | 0 |
| 🟢 LOW | 5 | 0 |
| ℹ️ INFO | 0 | 0 |

### In Scope Findings

#### 🟠 HIGH-001: Gate 2's closing-keyword check now ignores HTML comments, but a comment can still close an issue on merge

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/bin/pr-gate.js:270`

Gate 2's closing-keyword check now ignores HTML comments, but a comment can still close an issue on merge. `load()` builds `ctx.text = visible(body)` and `criteriaChecks` scans only that, so `<!-- Closes #42 -->` or `<!-- fixes #57 -->` passes the check. ToneGeek's squash commit uses the PR title and body as written (its template says so: ADR-0005), and `merge_command` passes no `--body`. So the comment text lands in the commit message on main, and GitHub closes issues named by keywords in commit messages. Fix: scan the raw body (`ctx.body`) for closing keywords and use the comment-free text only for criteria, blob links and expects. Or make skipping comments a per-repo setting.

The author comments out the closing line rather than deleting it because AC-3 is deferred: `<!-- Closes #42 -->`. Gate 2's closing check reports 'no closing keyword' and gives a PASS, and merge-ready is green. `gh pr merge 7 --squash --match-head-commit <sha>` writes a squash commit whose message contains `<!-- Closes #42 -->`, and GitHub closes #42 with AC-3 still open. The brief says the body may contain no close/fix/resolve keyword plus an issue reference except its own Closes line, and this round's test ('closing keywords … inside an HTML comment are not scanned') now asserts the opposite.

**Recommendation:** scan the raw body (`ctx.body`) for closing keywords and use the comment-free text only for criteria, blob links and expects. Or make skipping comments a per-repo setting.

#### 🟠 HIGH-002: Gate 2 fails every ToneGeek PR whose ticket gives no criteria, because sdlc keeps the template's placeholder criterion line

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/bin/pr-body.js:255`

Gate 2 fails every ToneGeek PR whose ticket gives no criteria, because sdlc keeps the template's placeholder criterion line. `render` fills the criteria region only when `vars.criteria` is non-empty, so `- [ ] AC-1 — <criterion> — evidence: <file:line>` stays in the body. Gate 2's criteria check then fails it as unsettled. `fill` also reads that placeholder as a real criterion and withholds `Closes #N` even when `no_criteria` is true. This round empties the template's `Closes #<issue>` placeholder but not this one. Fix: when there are no criteria, empty the template's Acceptance Criteria section (place an empty criteria region), as the closes placeholder now is.

Reproduced with ToneGeek's real template. `render` with {criteria: [], issue: null} keeps 'AC-1 — <criterion> — evidence: <file:line>', and `pr-body.js criteria` reports it ok:false with 'neither ticked with evidence nor deferred'. `gate2 --phase ready --no-story` therefore FAILs the criteria check, and the draft can't become ready until someone deletes the line by hand. With {criteria: [], issue: 42, no_criteria: true} the body has no 'Closes #42'.

**Recommendation:** when there are no criteria, empty the template's Acceptance Criteria section (place an empty criteria region), as the closes placeholder now is.

#### 🟢 LOW-001: `Closes #N` is written whenever no criteria are known, because `[].every(...)` is true

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/skills/pull-request/references/pr-description.md:26`

`Closes #N` is written whenever no criteria are known, because `[].every(...)` is true

Still reachable when the ticket can't be read. `gh issue view 42` fails (a 502 or rate limit), so `fetch_ticket_body_md` returns null and `ac_md` is null. Then `criteria = ticket_criteria(null) = []`, and `no_criteria` ('ac_md has no … heading and no Gherkin') is true. pr-body.js:162 then writes 'Closes #42' into the draft with no criterion lines. Gate 2's script checks pass it: 'no criterion lines', and the closes region is settled. Only the judge prompt's drift rule might catch it. Fix: set no_criteria only when the ticket body was actually read (ac_md not null).

**Recommendation:** set no_criteria only when the ticket body was actually read (ac_md not null).

#### 🟢 LOW-002: Doc comments still say only records from an OWNER, MEMBER or COLLABORATOR count

**Domains:** [native] · **Category:** docs
**Location:** `plugins/sdlc/skills/review/bin/review-file.js:33`

Doc comments still say only records from an OWNER, MEMBER or COLLABORATOR count

lib/github.js:10 and pr-threads.js:29 were fixed, but review-file.js:33-34, added by this branch, still says '--pr adds the round records … (<!-- sdlc:review-round --> markers by an OWNER, MEMBER or COLLABORATOR …)'. `records()` also trusts the signed-in user. Someone debugging why a CONTRIBUTOR-association round counts in `parse --pr` reads that it can't. Fix: add 'or the signed-in user' there too.

**Recommendation:** add 'or the signed-in user' there too.

#### 🟢 LOW-003: Gate 2 can drop a judgment finding from the last run without anyone verifying it

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/bin/pr-gate.js:397`

Gate 2 can drop a judgment finding from the last run without anyone verifying it. `priorJudgment` treats a finding as dismissed whenever any resolved gate2 thread has its key and no open one does. It never checks that the resolved thread is older than the newest record that re-raised the finding. When a re-raised finding isn't threaded (off the diff, past INLINE_MAX, or the 422 all-in-body fallback), the next run removes it from `prior`. Fix: dismiss a key only when its resolved thread belongs to the newest record's run (the thread marker's `round === last.run`), or when that run threaded the key.

Run 1: drift K on src/app.js:7 gets thread T1, and a person resolves it (or run 2's judge verifies it and gate2 resolves T1). A later run's judge reports K again with the same title and location. syncThreads skips the resolved T1, and this time the line is outside the diff, so K goes in the summary body with no thread, and the result is FAIL. Next run: the record has K, but `mine` holds only the resolved T1, so K is deleted from `prior`. The judge never sees it, nothing carries it forward, and Gate 2 PASSes with the drift unverified.

**Recommendation:** dismiss a key only when its resolved thread belongs to the newest record's run (the thread marker's `round === last.run`), or when that run threaded the key.

#### 🟢 LOW-004: When Gate 2 runs under a different GitHub account, a person's dismissal is ignored

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/bin/pr-gate.js:392`

When Gate 2 runs under a different GitHub account, a person's dismissal is ignored. `priorJudgment` keeps record findings from any trusted author but looks only at threads the signed-in user (`me`) started. A thread posted by account A and resolved by a person never cancels the record finding when account B runs Gate 2. B carries it forward, fails, and posts a duplicate thread. Fix: match judgment threads to record findings by gate2 marker key whatever the author, using the same trust rule as `records()` (TRUSTED or me).

The author (account A) runs `gate2 --phase ready`, and judgment finding K gets thread T1. The author resolves T1 as a false positive. The herd conductor, under a bot or second identity (a setup round 1 LOW-001 already considered), runs `/sdlc:pull-request gate2`. The record from A (MEMBER) lists K, and T1 isn't B's, so K stays in prior and is carried forward. Gate 2 FAILs, and B posts K as a new thread on every run.

**Recommendation:** match judgment threads to record findings by gate2 marker key whatever the author, using the same trust rule as `records()` (TRUSTED or me).

#### 🟢 LOW-005: Two of this round's new behaviours have no working test

**Domains:** [native] · **Category:** test-coverage
**Location:** `plugins/sdlc/bin/test/run-pr-gate-tests.sh:464`

Two of this round's new behaviours have no working test. No case covers `gate2 --post` refusing when the head tree moved (only the body-moved refusal is tested). And the 'criterion lines inside an HTML comment are not scanned' assertion can't fail: its `- [ ] AC-9` sits mid-line inside a one-line comment, so CRITERION (anchored at line start) never matched it, even before `visible()`. Fix: add a tree-moved case (post with another `--tree`, expect exit 2 and nothing posted), and put the AC line on its own line inside a multi-line comment.

If someone deleted the `ctx.tree !== opts.tree` check, or stopped criteriaChecks from calling `visible()`, the suite would still pass 70/70, so a regression that judges stale code, or fails ToneGeek's template comments again, would ship unnoticed.

**Recommendation:** add a tree-moved case (post with another `--tree`, expect exit 2 and nothing posted), and put the AC line on its own line inside a multi-line comment.

### Advisory Findings

- [LOW] LOW-001: `Closes #N` is written whenever no criteria are known, because `[].every(...)` is true — `plugins/sdlc/skills/pull-request/references/pr-description.md:26`
- [LOW] LOW-002: Doc comments still say only records from an OWNER, MEMBER or COLLABORATOR count — `plugins/sdlc/skills/review/bin/review-file.js:33`
- [LOW] LOW-003: Gate 2 can drop a judgment finding from the last run without anyone verifying it — `plugins/sdlc/bin/pr-gate.js:397`
- [LOW] LOW-004: When Gate 2 runs under a different GitHub account, a person's dismissal is ignored — `plugins/sdlc/bin/pr-gate.js:392`
- [LOW] LOW-005: Two of this round's new behaviours have no working test — `plugins/sdlc/bin/test/run-pr-gate-tests.sh:464`

### Action Items

#### Must Fix (blocks merge)

- [ ] HIGH-001: Gate 2's closing-keyword check now ignores HTML comments, but a comment can still close an issue on merge — `plugins/sdlc/bin/pr-gate.js:270`
- [ ] HIGH-002: Gate 2 fails every ToneGeek PR whose ticket gives no criteria, because sdlc keeps the template's placeholder criterion line — `plugins/sdlc/bin/pr-body.js:255`

#### Should Fix

- None

#### Consider

- [ ] LOW-001: `Closes #N` is written whenever no criteria are known, because `[].every(...)` is true — `plugins/sdlc/skills/pull-request/references/pr-description.md:26`
- [ ] LOW-002: Doc comments still say only records from an OWNER, MEMBER or COLLABORATOR count — `plugins/sdlc/skills/review/bin/review-file.js:33`
- [ ] LOW-003: Gate 2 can drop a judgment finding from the last run without anyone verifying it — `plugins/sdlc/bin/pr-gate.js:397`
- [ ] LOW-004: When Gate 2 runs under a different GitHub account, a person's dismissal is ignored — `plugins/sdlc/bin/pr-gate.js:392`
- [ ] LOW-005: Two of this round's new behaviours have no working test — `plugins/sdlc/bin/test/run-pr-gate-tests.sh:464`

---

## Review Round 4

| | |
| - | - |
| **Engineer Reviewer** | @clafollett |
| **Agent Reviewers** | `native /code-review` — opus (xhigh) |
| **SDLC Version** | 1.4.1 |
| **Reviewed SHA** | `85693b1fe7ce99e96f1d030eca0dc51e5f01da63` |
| **Gate Status** | LOCKED — ready for Gate 2 (PR peer review) |
| **Tier** | DEEP (classifier) · model-by-review-tier: off (native engine) |
| **Routing** | classifier globs — no judgment re-route |
| **Verdict** | ✅ APPROVED |
| **Date** | 2026-12-02 |

### Summary

Fix round for round 3 (7 findings): all resolved, test fixes verified by mutation. Clean: 2 new LOW (a second GitHub account cannot clear the first account's verified gate2 thread; the thread_run written for a kept finding has no test).

### Acceptance-Criteria Conformance

skipped — no ticket key resolvable from the branch

### Findings Overview

| Severity | In Scope | Out of Scope |
| - | - | - |
| 🔴 CRITICAL | 0 | 0 |
| 🟠 HIGH | 0 | 0 |
| 🟡 MEDIUM | 0 | 0 |
| 🟢 LOW | 2 | 0 |
| ℹ️ INFO | 0 | 0 |

### In Scope Findings

#### 🟢 LOW-001: When Gate 2 runs under a second GitHub account, a judgment thread the first account opened can never be cleared, even after the judge ver…

**Domains:** [native] · **Category:** correctness
**Location:** `plugins/sdlc/bin/pr-gate.js:341`

When Gate 2 runs under a second GitHub account, a judgment thread the first account opened can never be cleared, even after the judge verifies the fix. priorJudgment (line 390) now reads open gate2 threads from any trusted author, but threadsCheck (line 341) and syncThreads (pr-threads.js:147) still act only on threads the signed-in user started. So the verified thread is never resolved, it still counts as unresolved, and a carried-forward finding gets a second thread. Fix: use the same `author === me || TRUSTED` rule in threadsCheck's exemption and in syncThreads' gate2 matching, so a verified gate2 thread is resolved, and an open one is kept, whoever started it.

Account A runs gate2 and drift finding K gets thread GA at src/app.js:7. Account B (a MEMBER) runs gate2 after the fix, and the judge lists K in verified. Probe run in a scratch copy of the suite: result FAIL, threads.resolved is [], and the threads check reports '1 unresolved: teammate on src/app.js:7'. On the next run K is back in prior from GA and has to be verified again. If instead the judge neither repeats nor verifies K, B posts a second thread for K on the same line. It fails closed, and the same FAIL happened before this round, so this is a nit.

**Recommendation:** use the same `author === me || TRUSTED` rule in threadsCheck's exemption and in syncThreads' gate2 matching, so a verified gate2 thread is resolved, and an open one is kept, whoever started it.

#### 🟢 LOW-002: The core of this round's P5 fix has no test: the thread_run written into the record for a finding kept on an older run's thread

**Domains:** [native] · **Category:** test-coverage
**Location:** `plugins/sdlc/bin/test/run-pr-gate-tests.sh:377`

The core of this round's P5 fix has no test: the thread_run written into the record for a finding kept on an older run's thread. Replacing `threadRun.get(f.key) ?? run` with `run` at pr-gate.js:520 still passes all 76 cases. The new case writes thread_run into the record fixture by hand, and no case checks the thread_run of the record gate2 posts. Fix: add a case with one earlier gate2 record (so this run is 2) and an open thread from the signed-in user at round 1, post a judgment that re-reports its key, and assert that the posted gate2 record's finding has thread_run 1.

Suppose a later change always writes thread_run = run. K is kept on T1 (round 1) at run 2, so record 2 says thread_run 2. A person resolves T1 to dismiss K. At run 3 the resolved set holds K@1 but the lookup asks for K@2, so K is carried forward and Gate 2 FAILs on a finding the person dismissed. The suite stays green: I applied this mutation and still got 76/76.

**Recommendation:** add a case with one earlier gate2 record (so this run is 2) and an open thread from the signed-in user at round 1, post a judgment that re-reports its key, and assert that the posted gate2 record's finding has thread_run 1.

### Advisory Findings

- [LOW] LOW-001: When Gate 2 runs under a second GitHub account, a judgment thread the first account opened can never be cleared, even after the judge ver… — `plugins/sdlc/bin/pr-gate.js:341`
- [LOW] LOW-002: The core of this round's P5 fix has no test: the thread_run written into the record for a finding kept on an older run's thread — `plugins/sdlc/bin/test/run-pr-gate-tests.sh:377`

### Action Items

#### Must Fix (blocks merge)

- None

#### Should Fix

- None

#### Consider

- [ ] LOW-001: When Gate 2 runs under a second GitHub account, a judgment thread the first account opened can never be cleared, even after the judge ver… — `plugins/sdlc/bin/pr-gate.js:341`
- [ ] LOW-002: The core of this round's P5 fix has no test: the thread_run written into the record for a finding kept on an older run's thread — `plugins/sdlc/bin/test/run-pr-gate-tests.sh:377`

---

🤖 Generated with [Claude Code](https://claude.com/claude-code)
