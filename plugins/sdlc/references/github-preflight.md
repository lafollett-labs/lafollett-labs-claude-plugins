# GitHub Preflight

Binds the GitHub state every sdlc skill reads. Each skill runs it before its first step that reads these bindings; that skill's later steps read them instead of probing again. Input: `labels` (default true).

```text
session.gh_ok            = (`gh api user --jq .login` exits 0 and prints a login)
                           or `gh api rate_limit --jq .resources.core.limit` exits 0   # an app or Actions token has no user, but can call GitHub
session.repo             = null                                 # "octo-org/octo-repo"
session.status_labels_ok = false
if not session.gh_ok:
  ⚠️ Warning — gh cannot call GitHub (check `gh auth status`); GitHub steps are skipped for this skill
  return

r = `gh repo view --json nameWithOwner --jq .nameWithOwner`
if r exits non-zero or prints nothing:
  ⚠️ Warning — this checkout has no GitHub remote gh can resolve; GitHub steps are skipped for this skill
  return
session.repo = r
if not labels: return

existing = `gh label list --limit 1000 --json name --jq '.[].name'`
if that exits non-zero:
  ⚠️ Warning — cannot list labels; status labels are skipped for this skill
  return
session.status_labels_ok = true
for (label, color) in STATUS_LABELS:
  if label in existing: continue
  `gh label create '{label}' --color '{color}' --description 'sdlc issue status' --force`
  if it exits non-zero:
    ⚠️ Warning — cannot create {label} ({first stderr line}); status labels are skipped for this skill
    session.status_labels_ok = false
    break
```

| `STATUS_LABELS` label | color |
| - | - |
| `status:todo` | `ededed` |
| `status:in-progress` | `fbca04` |
| `status:in-review` | `1d76db` |
| `status:done` | `0e8a16` |
