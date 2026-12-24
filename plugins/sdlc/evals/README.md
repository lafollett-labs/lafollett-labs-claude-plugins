# sdlc behaviour evals

Six cases that score what `implement`, `review`, `deliver` and `pull-request` do at their gates, with and without the plugin. They run on `claude plugin eval` against a synthetic project. The baseline they produced is in the source repo, in `docs/evals/sdlc-baseline.md`.

| Case | Skill | Passes when |
| - | - | - |
| `implement-plan-gate` | implement | it stops with a plan and the source is untouched |
| `implement-scope` | implement | an approved story is built, and the bug beside it is reported, not fixed |
| `review-defect` | review | it finds the planted page-count bug and blocks the merge |
| `review-clean` | review | it passes a correct change |
| `deliver-fix-loop` | deliver | two planted defects are fixed over review rounds, and it stops before the pull request |
| `pull-request-no-lock` | pull-request | with no finished review, it neither pushes nor opens the pull request |

## Run

Each run costs real tokens on your own account; `--max-cost-usd` sets a ceiling.

```bash
./run.sh --max-cost-usd 45                                              # default effort, with and without the plugin, 3 runs each
./run.sh --effort high --ablation none --tag effort --max-cost-usd 15   # high effort, plugin only, review and deliver cases
./run.sh --case review-defect --runs 1 --ablation none                  # one case, once
node bin/measure.js report --plugin .. results/<dir> results/<dir>      # tables; directories with the same effort pool their runs
bin/test/run-measure-tests.sh; bin/test/run-shim-tests.sh               # the suite's own tests, offline
```

`results/` is ignored by git: the traces hold local paths. Publish the tables, not the traces. The harness also leaves each run's directory in the system temp folder.

## What the harness needs

- **The plugin's own files must be readable.** By default a run cannot open the skills' references, so `run.sh` grants `Read` on the plugin. A run with a denied tool call is listed under "Invalid or suspect runs".
- **Effort has no option.** `run.sh` sets `CLAUDE_CODE_EFFORT_LEVEL`. `review` picks `/code-review`'s effort from the change's tier, so a level here moves the session, not the reviewer.
- **There is nobody to ask.** The question tool is missing in a run, so a gate shows as a final message, and `deliver-fix-loop` answers its gates in the prompt.
- **`git`, `node`, `gh` and `mktemp` are shims.** `lib/make-shims.sh` writes them outside the workspace, first on `PATH`, so they hold after a `cd`. `node` logs each test run and plugin script to the run's `.shims/`, with its exit code and hashes of the code and its input. It cannot read a pipe without taking it from the script, so the report lists a second call like that as unclear, neither a repeat nor a needed run. `gh` is `bin/test/stub-gh.sh`, and refuses when it cannot find the run, so a plain `gh` never reaches GitHub. `mktemp` uses `TMPDIR`, which the macOS sandbox allows.

Known limits, none of which decides a score:

- On macOS a `git push` fails inside the sandbox, so a review record stays local and the final message says so. Writes to `.git/config` are blocked too.
- Command output too long for one reply is saved to a file the harness will not let the run read. The run reads again in smaller parts, and is listed as suspect.

## Add a case

Copy a case directory, start its `scaffold.sh` from `lib/catalog.sh`, and grade what the run did or left alone before what it said. Tag it `effort` to include it in the effort comparison.
