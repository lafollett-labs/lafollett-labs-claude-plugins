# Publish to the Issue

Loaded by SKILL.md at Phase 7, after publish.md Step 3, when the reviewed ticket has a GitHub issue. `post_comment` is issue-progress-comment.md's, which SKILL.md loads with this file; `same_code` is SKILL.md § Shared routines.

## Step 3.5 — AC-conformance progress comment (once per reviewed code)

Writes the Phase 5.5 result (`session.ac_results`) as the `ac-conformance` section of the issue's progress comment — once per reviewed code, never once per round. Reuses Phase 5.5 output verbatim; runs no new analysis.

```text
# Bound before either step's guards: Step 3.6 dedupes on them even when Step 3.5 skips.
session.rounds_now = (stdout of `node "${CLAUDE_PLUGIN_ROOT}/skills/review/bin/review-file.js" parse {session.review_args if output_path is null else '--file "' + output_path + '"'}`).rounds if session.review_committed else []
prior_same = [r for r in session.rounds_now[:-1] if same_code(r.reviewed_sha, session.head_sha)]   # once-per-code dedupe: the on-disk review file is the only signal that survives fresh invocations

if session.ticket_key is null OR session.ac_results is empty OR not session.review_committed:
  skip Step 3.5                 # no ticket / no Phase 5.5 output / review not durably recorded → no comment, no error
if prior_same is non-empty:
  skip Step 3.5                 # this code was already handled in an earlier round (a declined preview included)

glyph(status): "satisfied" → ✅ | "not-satisfied" → ❌ | "not-verifiable" → ⚠️ | "deferred" → ⏭️
md_cell(x):    re.sub(r"[\r\n]+", " ", x).replace("|", "\|")   # AC text and evidence are untrusted free text

body = "### Acceptance-Criteria Conformance — `{session.head_sha}`\n"
       + a markdown table `| AC | Verdict | Evidence |`, one row per r in session.ac_results:
           | #{r.index} {md_cell(one-line r.ac)} | {glyph(r.status)} | {md_cell(r.evidence)} |

post_comment(session.ticket_key, body, "ac-conformance", session.auto, session.issue_number)
```

## Step 3.6 — Bug RCA progress comment (Bug tickets only; once per reviewed code)

Writes a root-cause analysis for **Bug** tickets as the `bug-rca` section, built from the consolidated in-scope `is_pattern` findings and Phase 4's bug-shape grep output (each finding's `locations[]`).

```text
if session.ticket_type != "Bug" OR session.ticket_key is null OR not session.review_committed:
  skip Step 3.6
bug_findings = [f for f in consolidated if f.in_scope and f.is_pattern]
if bug_findings is empty:
  skip Step 3.6
if prior_same is non-empty:
  skip Step 3.6

md_line(x): re.sub(r"[\r\n]+", " ", x)
body = "### Bug Root-Cause Analysis — `{session.head_sha}`\n"
for f in bug_findings:
  sites = dedupe([f.location] + (f.locations or []))       # primary + Phase-4 bug-shape grep sites
  body += "\n#### [{f.severity}] {f.title}\n"
  body += "- **Root cause:** {md_line(f.description)}\n"
  body += "- **Occurrence sites:** {', '.join(sites)}\n"
  body += "- **Fix:** {md_line(f.recommendation)}\n"

post_comment(session.ticket_key, body, "bug-rca", session.auto, session.issue_number)
```
