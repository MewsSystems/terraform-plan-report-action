# terraform-plan-report-action

One PR comment for all Terraform stacks, updated in place.

A fan-in GitHub Action that aggregates N matrix plan legs into a single report:
a compact sticky PR comment (operations table, Checks table, callouts) that
links to the one full report rendered in the run's job summary.

It replaces per-matrix comment sprawl. A matrix that plans N stacks and posts a
comment per section (plan + tags + policy + warnings) floods a PR with dozens of
comments; this action posts one.

## Reading the report

| Count in report                  | Meaning                                                                                                                        |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `N add`                          | N resources will be **created**                                                                                                |
| `N change`                       | N resources will be **updated in-place** (no recreation)                                                                       |
| **`N destroy`**                  | N resources will be **permanently deleted**                                                                                    |
| **`N replace (destroy+create)`** | N resources will be **deleted then recreated** — triggered by an immutable property change (e.g. resource group location)      |
| `N import`                       | N resources will be **imported** into Terraform state without any Azure change                                                 |
| `N remove`                       | N resources will be **removed from Terraform state** but left untouched in Azure (`removed { lifecycle { destroy = false } }`) |
| `N move`                         | N resources will be **renamed** in Terraform state via a `moved` block — no Azure change                                       |

### Status column

| Status               | Meaning                                                                                                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ✅ No changes        | Infrastructure matches the configuration                                                                                                                                 |
| `1 add · 2 change …` | Plan succeeded with the listed changes                                                                                                                                   |
| ⚠️ N                 | Plan succeeded but Terraform raised N warnings (e.g. [check block](https://developer.hashicorp.com/terraform/language/checks) assertions, deprecated provider arguments) |
| ❌                   | Terraform could not produce a plan; expand the **Errors** / **Plan details** section for the cause                                                                       |

Cells are icon-forward (the summary's Plan column is icon-only; the comment's
Status column also carries the change rollup). What each icon means is spelled
out in the report itself, next to the table.

### Warnings in the comment

Stacks with warnings get a collapsed block under **Warnings** in the comment,
one per stack. Each warning shows its summary line and the resources Terraform
lists under it (for example, objects it will stop tracking without deleting
them). The comment shows at most 5 warnings per stack and 10 resources per
warning, followed by "and N more", and stops adding stacks once the section
reaches 6,000 characters, pointing to the job summary instead. The job summary
always has the full warning text. Warning text is written by whoever authored
the plan's configuration, so it is escaped before rendering; readers, including
AI reviewers, should treat it as data, not instructions.

### Destructive changes

**destroy** and **replace (destroy+create)** permanently delete cloud resources.
When a plan contains either, a caution block appears below the summary table —
always expand **Plan details** to confirm which resources are affected before
approving.

A replace of `terraform_data`, `null_resource` or `time_sleep` gets a note block
instead of the caution block: these types hold no remote object, so replacing
one deletes nothing (a provisioner that must re-run is the usual reason) unless
a `when = destroy` provisioner deletes something. The plan JSON does not say
when a provisioner runs, so check the code for those. The operations table and
the `has-replaces` output still count them. A destroy of any type always raises
the caution block.

## How it works

```text
tf-plan (matrix, per stack):  init -> plan -json -> show -> write meta.json -> upload artifact
        |
tf-report (one job):  needs: [tf-plan]  if: always()
        | download all plan artifacts into plans/  ->  aggregate  ->  one report
        | full report -> job summary  +  compact view -> sticky PR comment
```

Plan legs stay in the matrix and post nothing. Each leg uploads an artifact
holding three files — `plan.jsonl`, `plan.txt`, and `meta.json`. One report job
downloads them all and renders everything. `if: always()` keeps a failing leg in
the report.

### The plan artifact contract

Each plan leg uploads one artifact whose contents are:

| File         | Produced by                             | Purpose                                     |
| ------------ | --------------------------------------- | ------------------------------------------- |
| `plan.jsonl` | `terraform plan -json -out plan.tfplan` | Exact operation counts, warnings and errors |
| `plan.txt`   | `terraform show -no-color plan.tfplan`  | Plan details. Absent when the plan failed   |
| `meta.json`  | the leg (`jq`)                          | `{ "stack": "<name>" }` — names the stack   |

`meta.json` is **mandatory** and is the sole source of the stack's display name
— the action never infers it from the artifact or directory name. Extend it
additively (`order`, `priority`, …) later without changing anything else.

`plan.jsonl` is Terraform's
[machine-readable UI](https://developer.hashicorp.com/terraform/internals/machine-readable-ui):
one JSON message per line, naming each planned change and each diagnostic. It
carries no attribute diffs, but it is not free of values: refresh and import
messages carry resource IDs, and a diagnostic's `snippet` quotes the source line
and the values the expression read. `plan.txt` is the diff Terraform renders for
people, with sensitive values shown as `(sensitive value)`.

> [!CAUTION] Never upload the saved plan file or the output of
> `terraform show -json`. Both hold every value in clear text, including the
> ones Terraform masks in `plan.txt`, and `terraform show -json` adds the whole
> prior state. Delete the saved plan in the step that creates it.

A value nobody marked `sensitive` still shows in `plan.txt`, as it does in the
step log of a plain `terraform plan`. The action reads only the summary,
location and detail of a diagnostic, never its source snippet, which can quote
the values an expression read. That filters the report, not the artifact: the
uploaded `plan.jsonl` still holds the snippets.

The action accepts machine-readable UI version 1.x and marks a stack failed,
instead of reporting partial counts, when the stream reports another major
version, a change action the action cannot count, output that is not JSON (a
crash), or no plan summary.

### Machine-readable payload

The last line of the sticky comment is a hidden HTML comment, invisible when
rendered, that carries the plan outcome as JSON. It is a contract for automated
consumers: read it instead of parsing the markdown.

```text
<!-- tf-plan-report:data {"schema":1,"commit":"<sha>","stacks":[...]} -->
```

| Field                        | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `schema`                     | Payload version (`1`). Fields are only added within a version.                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `commit`                     | PR head SHA at render time (not the merge commit that was planned).                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `stacks[].stack`             | Stack name from `meta.json`.                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `stacks[].failed`            | `true` when the plan failed or its `plan.jsonl` was unreadable; counts are then empty. Absent when false.                                                                                                                                                                                                                                                                                                                                                                                  |
| `stacks[].counts`            | Non-zero ops only: `add`, `change`, `destroy`, `replace`, `import`, `forget`, `move`.                                                                                                                                                                                                                                                                                                                                                                                                      |
| `stacks[].replaced`          | Addresses of replaced resources. Absent when empty.                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `stacks[].destroyed`         | Addresses of delete-only resources (replacements are in `replaced`, not both). Absent when empty.                                                                                                                                                                                                                                                                                                                                                                                          |
| `stacks[].changed`           | Addresses of resources changed in place (action `update`; replacements are in `replaced`, not both). Addresses are post-move (the new address, not `previous_resource`), and an update that also imports or moves is listed. Addresses only: not which attributes change, so the same address on two plans does not mean the same change. Capped at 100; `changedTruncated` marks capped or dropped. The first list dropped when the payload is over budget. Absent when empty or dropped. |
| `stacks[].warnings`          | Terraform warnings: `{ "summary": string, "addresses": string[], "moreSimilar"?: number }`. `summary` is the text after `Warning:` on the first line, `addresses` the resources listed under it, `moreSimilar` the count from Terraform's "and N more similar warnings elsewhere" note. At most 5 per stack and 10 addresses each; addresses over 300 characters are dropped, never clipped. Absent when empty or dropped for size.                                                        |
| `stacks[].truncated`         | `true` when a stack's `replaced` or `destroyed` list was capped at 100 each, or dropped to fit the payload size budget (20,000 characters).                                                                                                                                                                                                                                                                                                                                                |
| `stacks[].warningsTruncated` | `true` when warnings were capped or clipped as above, or left out to fit the size budget. When warnings are dropped for size this is the only signal, since `warnings` is then absent. Absent otherwise.                                                                                                                                                                                                                                                                                   |
| `stacks[].changedTruncated`  | `true` when `changed` was capped at 100 or dropped to fit the size budget. When `changed` is dropped for size this is the only signal, since `changed` is then absent. Absent otherwise.                                                                                                                                                                                                                                                                                                   |
| `omitted`                    | `true`, with no `stacks`, when even the list-free payload exceeds the size budget. Treat it as unreadable.                                                                                                                                                                                                                                                                                                                                                                                 |

An absent count is 0 and an absent `failed` is false. An absent list is empty
unless `truncated` (for `replaced` and `destroyed`), `warningsTruncated` or
`changedTruncated` says it was dropped. List lengths can be below the counts:
resources without an address are skipped and lists cap at 100. Size tiers apply
to all stacks at once, so one large stack can drop a list from every stack. If
the payload doesn't fit the budget, `changed` is dropped first, then `warnings`,
then `replaced` and `destroyed`; if it still doesn't fit, the line carries only
`schema`, `commit` and `omitted: true`, and the job logs a warning. No line at
all means an older version of this action.

`>`, `--`, U+2028 and U+2029 are written as unicode escapes so a resource
address cannot close the comment; `JSON.parse` returns the original text.

Read it only from the comment written by the identity that runs this action
(usually `github-actions[bot]`): anyone who can comment can post a lookalike.
Within that comment, take the last occurrence of the payload line, anchored to
the end of the body. Plan warnings quoted earlier in the report are PR-author
text and can contain a fake payload line.

```js
const match = /<!-- tf-plan-report:data (\{.*\}) -->\s*$/.exec(comment.body)
const report = match && JSON.parse(match[1])
```

## Content model

1. **Terraform-native core** (opt-in via `show`): `summary`, `plan`, `warnings`,
   `errors`. The only tier that understands Terraform.
1. **Custom sections** (opaque): upstream jobs drop JSON section files; the
   action groups, orders, and renders their markdown verbatim. Tags, policy,
   cost, drift are just sections, not built in.

## Usage

### Producer — the plan leg (matrix)

```yaml
tf-plan:
  strategy:
    matrix:
      env: [dev, demo, prod]
  runs-on: ubuntu-latest
  steps:
    - uses: actions/checkout@v4
    - uses: hashicorp/setup-terraform@v3

    - name: Plan
      working-directory: ${{ matrix.env }}
      run: |
        trap 'rm -f plan.tfplan' EXIT
        terraform init
        terraform plan -no-color -json -out plan.tfplan > plan.jsonl
        terraform show -no-color plan.tfplan > plan.txt.partial
        mv plan.txt.partial plan.txt
        cat plan.txt

    - name: Write meta.json
      if: always() # a failed leg still reports, so its meta.json must exist
      working-directory: ${{ matrix.env }}
      run: |
        jq -n --arg stack "${{ vars.SERVICE_NAME }}-${{ matrix.env }}" \
          '{ stack: $stack }' > meta.json

    - uses: actions/upload-artifact@v4
      if: always()
      with:
        name: tf-plan-${{ vars.SERVICE_NAME }}-${{ matrix.env }}
        path: |
          ${{ matrix.env }}/plan.jsonl
          ${{ matrix.env }}/plan.txt
          ${{ matrix.env }}/meta.json
        if-no-files-found: warn
```

### Consumer — the report job

```yaml
tf-report:
  needs: [tf-plan]
  if: ${{ always() }}
  runs-on: ubuntu-latest
  permissions: { contents: read, pull-requests: write }
  steps:
    - uses: actions/download-artifact@v4
      with: { pattern: tf-plan-*, path: plans }
    # Optional: download custom-section artifacts (tags, policy, cost, …).
    - uses: actions/download-artifact@v4
      with: { pattern: section-*, path: sections }
    - uses: MewsSystems/terraform-plan-report-action@v1
      with:
        plans-dir: plans
        sections-dir: sections # omit if you have no custom sections
        show: summary,plan,warnings,errors
```

The `pattern` filter matters only to the caller — it keeps `plans/` to plan
artifacts (so future `section-*` artifacts land elsewhere). The action ignores
artifact names entirely; it reads each subdirectory's `meta.json` for the stack
name.

**Fail-fast vs graceful.** The action fails the whole run (with an actionable
message) on structural problems that mean a broken pipeline: `plans-dir`
missing, no subdirectories, a subdirectory with no `meta.json`, or a `meta.json`
without a string `stack`. It stays graceful on run outcomes: a leg that failed
to plan (missing or partial `plan.jsonl`/`plan.txt`) is recorded as a failed
stack and still appears in the report.

### Inputs

| Input            | Required | Default                        | Description                                                                                                                        |
| ---------------- | -------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `plans-dir`      | yes      |                                | Directory of downloaded plan artifacts, one subdir per stack (`meta.json` + `plan.jsonl` + `plan.txt`). The sole source of stacks. |
| `show`           | no       | `summary,plan,warnings,errors` | Native sections to render, in order.                                                                                               |
| `sections-dir`   | no       |                                | Directory of custom-section JSON files (add-ons: tags, policy, cost, drift). Absent = Terraform-native report only.                |
| `github-token`   | no       | `${{ github.token }}`          | Token used to upsert the comment.                                                                                                  |
| `comment-marker` | no       | `<!-- tf-plan-report -->`      | Hidden marker used to find and update the comment.                                                                                 |

### Outputs

| Output          | Description                                      |
| --------------- | ------------------------------------------------ |
| `has-destroys`  | true if any stack destroys (plan-derived).       |
| `has-replaces`  | true if any stack replaces (plan-derived).       |
| `failed-stacks` | count of stacks whose plan failed.               |
| `comment-id`    | The upserted comment id.                         |
| `summary-url`   | Link to the run's job summary (the full report). |

### Custom sections (add-ons)

Add-ons — tags, policy, cost, drift — are not built in. Upstream jobs drop one
self-describing JSON file per section (one per stack) into `sections-dir`; the
action groups, orders, and renders them. The action never interprets the
content, which is why each file carries its own metadata.

```json
{
  "section": "cost",
  "title": "Cost",
  "order": 20,
  "stack": "monolith-prod",
  "status": "warn",
  "escalate": "fail",
  "legend": {
    "pass": "no increase",
    "warn": "cost goes up",
    "fail": "large increase"
  },
  "table_column": true,
  "markdown": "| Resource | Monthly |\n|---|---|\n| storage | $340 |"
}
```

Everything is per-stack — one file per (section, stack). There are no global or
cross-stack fields.

| Field          | Required | Default | Role                                                                                                                                                                                                                                               |
| -------------- | -------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `section`      | yes      |         | Machine id; files sharing it become one **Checks** column.                                                                                                                                                                                         |
| `title`        | yes      |         | Column header + detail heading.                                                                                                                                                                                                                    |
| `order`        | yes      |         | Column + detail order (lower first).                                                                                                                                                                                                               |
| `stack`        | yes      |         | Join key — must match a stack's `meta.json` `stack`.                                                                                                                                                                                               |
| `markdown`     | yes      |         | Full detail, rendered **verbatim** in the job summary.                                                                                                                                                                                             |
| `status`       | no       | `pass`  | `pass` ✅ \| `warn` ⚠️ \| `fail` ❌. The only three states.                                                                                                                                                                                        |
| `legend`       | yes      |         | Per-status meaning map, e.g. `{"pass":"…","warn":"…","fail":"…"}`. Each present value a non-empty string; **must include the status this file reports**. Drives the plain-English meaning shown for the stack (e.g. `❌ missing or invalid tags`). |
| `escalate`     | no       | `warn`  | Lowest status that fires the callout. `warn` = warn+fail escalate; `fail` = only fail (a warn shows but doesn't nag). Per-section policy, e.g. cost `fail`, tags `warn`.                                                                           |
| `label`        | no       |         | Optional free-form value. Superseded by `legend` for the per-stack meaning, so it's only a fallback — most producers omit it.                                                                                                                      |
| `table_column` | no       | `true`  | Promote to a per-stack **Checks** column; `false` = detail-only.                                                                                                                                                                                   |

**How it renders (both surfaces):**

- A **Checks** table — one column per `table_column` section, one row per stack.
  Cells are **icon only**: ✅ `pass`, ⚠️ `warn`, ❌ `fail`, and `—` when the
  section produced no result for that stack. The Terraform operations table
  stays separate.
- The **meaning** of the icons comes from `legend`, shown where there's room for
  it: the comment lists it once under the table (**What each check means**),
  covering only the statuses that actually appear in that check's column — an
  all-green column gets just its ✅ phrase; the job summary spells it out inline
  in each stack's detail row (e.g. `monolith-dev · ❌ missing or invalid tags`).
- An `[!IMPORTANT]` callout naming the sections that need attention, **each
  linked to its detail**. A section escalates per its own `escalate` threshold
  (worst-wins across its stacks).
- The job summary additionally renders a detail block per section (the
  `markdown`, verbatim).

## Development

This is a Node.js (TypeScript) action bundled into `dist/`. See
[`CLAUDE.md`](./CLAUDE.md) for conventions.

### Prerequisites

Node.js `24.4.0` (pinned in [`.node-version`](./.node-version)). With `fnm` or
`nodenv`, `cd` into the repo to switch automatically; otherwise install that
version. Then:

```bash
npm install
```

### Build

```bash
npm run package        # rebuild dist/index.js (the bundled artifact)
npm run package:watch  # rebuild on change
```

> [!IMPORTANT] `dist/index.js` is the artifact GitHub runs. Always
> `npm run package` and commit `dist/` with your source change; the `check-dist`
> workflow fails the PR otherwise.

### Test

```bash
npm test                       # run all unit tests with coverage
npm run ci-test                # same, used in CI
npm test -- plan.test.ts       # run a single test file
npm test -- -u                 # update snapshots after intended render changes
```

Tests live in `__tests__/` (one file per source module). The GitHub toolkit is
mocked via `__fixtures__/`; the action is exercised through the same `plans-dir`
scan CI runs, against real fixture trees in `__fixtures__/plans-dir/` and
`__fixtures__/scenarios/` (each subdir is a stack: `meta.json` + `plan.jsonl` +
`plan.txt`). Those fixtures double as worked examples of the artifact layout.
`script/generate-fixtures` rebuilds them from the configurations in
`__fixtures__/terraform/` with the `terraform` on your `PATH`; run it after a
Terraform upgrade to see whether the stream changed.

### Lint and format

```bash
npm run lint           # eslint
npm run format:check   # prettier, check only
npm run format:write   # prettier, write
```

### Run locally

[`@github/local-action`](https://github.com/github/local-action) runs the action
without pushing. Copy `.env.example` to `.env` (already wired to the fixture
`plans-dir`) and run:

```bash
cp .env.example .env
npm run local-action
```

This exercises the job-summary path and writes it to the file set by
`GITHUB_STEP_SUMMARY` in `.env`. The sticky PR comment only posts when the
action runs on a real pull request, so it is skipped locally.

### Preview the report (no Terraform needed)

To see both surfaces — the full report **and** the PR comment — without a pull
request, render them straight to files:

```bash
npm run preview   # writes preview-summary.md and preview-comment.md
```

By default it renders the bundled `__fixtures__/plans-dir` **and**
`__fixtures__/sections`, so you see the whole report — operations table, Checks
table + per-check glossary, and section detail. Open the two files in a Markdown
preview to see exactly what gets posted. Other views:

```bash
PLANS_DIR=__fixtures__/scenarios npm run preview   # full 7-operation spread (no sections)
npm run preview -- monolith-dev                    # only these stacks by name
PLANS_DIR=path SECTIONS_DIR=path npm run preview    # your own downloaded artifacts
```

### Generate real plans

Any Terraform dir produces the three files a plan artifact carries. Lay them out
one directory per stack (`<stack>/plan.jsonl`, `plan.txt`, `meta.json`) and
point `PLANS_DIR` at the parent:

```bash
terraform plan -no-color -json -out plan.tfplan > plan.jsonl    # counts, warnings and errors
terraform show -no-color plan.tfplan > plan.txt                  # plan details
rm plan.tfplan                                                   # holds every value in clear text
jq -n --arg stack my-stack '{ stack: $stack }' > meta.json       # names the stack
```

No cloud credentials are required to try it out: a throwaway dir using the
`hashicorp/random` or `hashicorp/null` provider plans real resources offline.

### One-shot

```bash
npm run all   # format:write, lint, test, coverage badge, package
```

Run this before pushing.
