# Dispatch Playbook — Lenses & Depth Tiers

Lens augmentations and depth-tier contracts for PE dispatch in `sdlc:review`. A lens is an attention augmentation inside a dispatch prompt.

## Contents

- Lens Definitions
- Depth Tier Contracts
- Judgment Pass

## Lens Definitions

### 1. semantic-consistency

```text
focus:        write/read symmetry, cross-file contract drift, conventions-vs-emission mismatch
catches:      schemas that get written but never read; assumptions about field shape that
              contradict the producer; documentation that disagrees with the code; convention
              files that lie about runtime behavior
key probes:
  - "for every write to {x}, is there a read that matches its shape?"
  - "does the convention file describe what the code actually emits?"
  - "if two files claim the same thing, do they agree byte-for-byte on the contract?"
prompt augmentation:
  "Apply a semantic-consistency lens. For every claim made in one file, locate the
   corresponding consumer or producer in another file and verify the shapes agree.
   Treat write-existence as half of a contract — the contract is only satisfied if
   the read agrees. Flag any field, schema, or invariant that is asserted in one
   place and contradicted (or silently ignored) in another."
```

### 2. delivery-pipeline + integration

```text
focus:        versioning, gate escape hatches, CI/CD wiring, cross-skill coupling, git-CLI correctness
catches:      version bumps that fail cache invalidation; CI steps that skip the gate they claim
              to enforce; merge strategies that don't match the branch policy; skills that
              quietly depend on other skills; git invocations that work locally but fail in CI
key probes:
  - "what version key does the consumer cache on, and does this change bump it?"
  - "is the gate in this CI step actually gating, or just logging?"
  - "if I run this command in a fresh clone, does it succeed?"
  - "does skill A silently rely on skill B's outputs?"
prompt augmentation:
  "Apply a delivery-pipeline + integration lens. Trace the artifact from author → CI →
   registry → consumer cache. Identify where caching, versioning, or gate semantics
   could let a broken change reach users. Verify git/gh commands work in headless/
   no-config contexts (no global git config, no interactive prompts, no stale local
   refs). Flag any cross-skill dependency that isn't explicit in the contract."
```

### 3. adversarial-security

```text
focus:        least privilege
catches:      IAM or RBAC grants wider than the API calls the code makes; supply-chain risk
key probes:
  - "does IAM grant the minimum required for the actual API calls?"
prompt augmentation:
  "Apply an adversarial-security lens. Compare granted IAM and RBAC actions against the
   API calls the code actually makes, and flag a grant wider than its use."
```

### 4. pseudocode-hygiene + AC-coverage

```text
focus:        governance file authoring against the repo's skill-authoring standard: the least
              instruction that works; AC traceability against the story spec
catches:      commands, data contracts or required ordering left loose; judgment over-specified as
              imperative triggers or costume pseudocode; no-exceptions rules with no guard;
              stale references; structural limits the diff introduces; behaviour changes with
              no eval or suite coverage; ACs not implemented or not testable; text that adds no behaviour
key probes:
  - "is each block the least instruction that works — plain intent for judgment, exact form for
     commands, contracts and required order, a script for deterministic logic?"
  - "what enforces each no-exceptions rule the diff adds or changes, and does everything the
     changed text names still exist?"
  - "for each AC in the story spec, what code/section implements it?"
  - "for each section of the skill, what AC justifies its existence?"
prompt augmentation:
  "Apply an authoring-standard + AC-coverage lens. Read each governance file as a model
   parsing it on every invocation, and ask what least instruction would produce the behaviour.
   Plain intent is enough wherever a capable model can judge the case, branches included.
   Report both directions with equal weight. Left loose: a command that is not a verbatim command line,
   a data contract without its fields, ordering that must hold but could be read another way,
   or deterministic logic the model must execute by hand.
   Over-specified: judgment written as an imperative trigger ('if X: flag <severity>') or as
   costume pseudocode with no real branch, variable, or ordering, stacked MUST/NEVER emphasis,
   or restated general knowledge; the fix is a prose heuristic. Report a
   no-exceptions rule the diff adds or changes with no mechanical guard behind it (a hook, a
   permission rule, a CI check, a script that refuses, or branch protection), saying so when none
   could enforce it, and a stale reference in changed text, or one the diff causes, to a skill,
   command, agent, script, flag or file; placeholders, examples and run-time paths are not stale. Permission, authority and secret-handling rules stay exact. Report a structural limit
   the diff introduces: a SKILL.md or agent body past 500 lines, a reference that routes to
   another reference, a reference over 100 lines without a table of contents, or ticket
   history in an instruction body. Report a behaviour change that ships without an eval
   update. Text that explains instead of instructs is dead weight if removing it does not
   change what the model does. Cross-reference every AC in the story spec against the
   implementation; list any AC without a corresponding code/section, and any code/section
   without a corresponding AC."
```

---

## Depth Tier Contracts

The tier scopes WHICH files enter the review, the search boundary, and the tool budget — never the number of passes, never the YAML contract, never Pass 4/5 obligations. Every opened file is read IN FULL; the tier limits the file set, not the read depth of an opened file. TRIVIAL and STANDARD dispatch with § Search Boundary appended; DEEP does not.

### TRIVIAL

```text
prompt contract:
  "Scope every pass to the changed lines plus their direct blast radius: the
   immediate producers and consumers of exactly what changed (direct callers of
   a changed symbol; the reader of a changed config key; the template consuming
   a changed value). Read full files for changed files and direct blast-radius
   files ONLY. Do NOT explore the wider codebase or enumerate module trees.
   Grep only to confirm direct producers/consumers. Pass 2: run the narrowest
   discoverable test/build command covering the changed files — not the full
   suite. Budget: at most 10 search commands (find, grep, rg, ls -R, Glob,
   Grep) in total, each under SEARCH_ROOTS. Cost must be proportionate to the
   diff. If the tier underscopes the change, emit tier_escalation — never
   silently widen scope."
```

### STANDARD

```text
prompt contract:
  "Read full files for every changed file and trace each changed symbol to its
   callers/consumers across the affected project(s). Run the discoverable
   build/test/lint commands for the affected projects. Trace within the
   affected project directories of the reviewed tree; search a declared sibling
   SEARCH_ROOT only to verify a claim the diff or a reviewed document makes
   about that sibling. Budget: at most 30 search
   commands (find, grep, rg, ls -R, Glob, Grep) in total. Verifying a finding
   never widens scope or budget: past either, emit tier_escalation or an
   indeterminate receipt."
```

### Search Boundary

Appended to the TRIVIAL and STANDARD contracts at dispatch; never to DEEP.

```text
prompt contract:
  "SEARCH_ROOTS is a hard boundary. Every find, grep, ls, Read, and build/test
   command in every pass — including cross-*-verification and blind_spot_scan —
   targets a path inside SEARCH_ROOTS. Never run find or grep -r over a parent
   of a SEARCH_ROOT (a repos root, $HOME, a drive root, /).
   The PRIOR REVIEW and PRIOR LEDGER files named in the dispatch are inputs:
   read them wherever they are; the boundary applies to searches and every other read.
   A claim about a system whose source is not inside SEARCH_ROOTS: emit one
   verification_receipts[] entry with claim: indeterminate and missing_source:
   naming that system, then stop — do not search for it."
```

### DEEP

```text
prompt contract:
  "Full protocol at full depth: read full files, trace cross-project impact,
   run the complete discoverable build/test/lint suites, and chase every
   suspicious thread to ground truth. No exploration cap."
```

---

## Judgment Pass

PE engine only; run by SKILL.md § Pre-dispatch judgment, which owns the tier and `CONTENT_RISK_SIGNALS`. The mechanical glob/path classifier is the deterministic floor; this pass reads the diff CONTENT and refines routing: does a file's content reveal a stack the glob missed? These are signal *guidance* for genuine reasoning — not an exhaustive deterministic match. Judgment generalizes beyond the listed rows.

`CONTENT_STACK_SIGNALS` — stack identity the filename glob can miss; re-route the file to the target PE:

| Stack | Content signals (in the diff hunks) | Target PE |
| - | - | - |
| CloudFormation | `AWSTemplateFormatVersion`, top-level `Resources:` with `Type: AWS::*`, `!Sub`/`!Ref`/`!GetAtt`, `{{resolve:ssm:…}}` | `pe-aws-infra` |
| Terraform (non-`.tf` embed) | `resource "aws_*"`, `provider "…"`, HCL block syntax | `pe-aws-infra` |
| Docker (non-`Dockerfile` name) | `FROM …`, `RUN …`, `ENTRYPOINT`/`CMD` directives | `pe-aws-infra` |
| GitHub Actions (outside `.github/workflows/`) | top-level `on:` + `jobs:`, jobs with `runs-on:`/`steps:`/`uses:` | `pe-github-actions` |
| SQL embedded (non-`.sql`) | `CREATE TABLE`/`ALTER`/`CREATE PROC` or other DDL | `pe-sql-server` |
| Audio / DSP (outside `audio/`, `dsp/`, `pitch/`, `*worklet*`) | `AudioWorkletProcessor`, `registerProcessor`, `getUserMedia({ audio`, `build_input_stream`/`build_output_stream` | `pe-audio` — a domain PE: add the file to `domain_pes`, keep its stack PE |
| Server code routed to `pe-vue` by a Stack Map row (not `*.config.*`, `*.spec.*`, `*.test.*`, or Nitro `server/` beside `nuxt.config.*`) | imports `http`, `https`, `net`, `child_process` or `fs` (bare or `node:`), `express`, `fastify`, `koa`, `hono`, `@nestjs/*`, `pg`, `mysql2`, `prisma`, `mongoose`, `knex`, `drizzle-orm`, `typeorm`, `sequelize`, `ioredis`, `ws`, or another HTTP server, database or cache driver, or ORM | `pe-general-purpose` — the only move out of a Stack Map row |

```text
routing_baseline = copy(session.routing); domain_baseline = copy(session.domain_pes)

# ROUTING — additive only
for file whose content reveals a specialist the glob missed (a file in stack_map_routed only per the CONTENT_STACK_SIGNALS server-code row): session.routing[file] = that specialist; a domain: add it to session.domain_pes[pe].files (kind: domain), routing unchanged
session.matched_pes = unique((session.routing.values() if session.routing else session.matched_pes) + keys(session.domain_pes))   # Ad-hoc: keep scope.js's pe-general-purpose
assert every changed_file maps to exactly one stack PE; every glob-matched specialist is still matched; every file in stack_map_routed keeps routing_baseline[file] unless the server-code row moved it; every domain_baseline key and file is still in session.domain_pes; matched_pes non-empty
```

Rules:

- **Routing is additive / coverage-preserving** — re-route or ADD a specialist; never drop a glob-matched PE, never remove a file from review. Every changed file stays mapped to exactly one PE.
- **Tier floor is one-directional** — content risk can only raise the tier (or hold it at STANDARD); judgment never lowers a tier below the `security_path`/`content_risk`/`deps_or_schema` floor.
- **Determinism + rationale** — the mechanical baseline is the recorded reference; any judgment deviation records a one-line rationale (`tier_source`, `routing_rationale`). Given identical inputs, the rationale must explain the deviation.
