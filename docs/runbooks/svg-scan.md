# Runbook: scan stored SVG saved under the old check

## Purpose

Inline SVG is stored in `choice.image_svg` and `stimulus.image_svg` and rendered
straight into the page. Before the fail-closed check (`isSafeInlineSvg` /
`isSafeChoiceSvg`) a crafted value could pass validation, for example
`<svg><text x="</text><svg onload=alert(1)>"</text></svg>`. Deploying the fixed
check stops new bad values; it does not look at rows already stored. This scan
does.

No other column holds SVG markup: `label_blocks`, `prompt_blocks`,
`ai_generation_candidate.choices` carry no SVG, and `question.figure` is a closed
shape descriptor (rect, triangle, circle, angle) capped at 500 characters.
Drafts and published versions share the same tables, so one scan covers both.

## When to run

After the fixed check is deployed to production. Run it once, then again after
any remediation to confirm zero offenders.

## Safety properties

- Runs in `BEGIN READ ONLY` and checks `transaction_read_only = on` before it
  reads anything. It always ends with `ROLLBACK`. It issues only `SELECT`.
- Reads `DATABASE_URL` from the environment only and never prints it.
- Pages by primary key, 500 rows per query, 60 s statement timeout.
- Prints counts, row ids and owning quiz/version. It never prints SVG content.

## Running it against production

Prefer a read replica, or a Postgres role that has only `SELECT` on `choice`,
`question`, `stimulus`, `test_version` and `test`. Do not use the application's
owner credentials. Do not paste the URL on the command line or into a file that
is committed. Export it in your shell from your secret store, then:

```bash
export DATABASE_URL=...   # read-only role or replica; from the secret store
pnpm scan:svg --out svg-offenders.tsv
unset DATABASE_URL
```

`pnpm scan:svg` builds `@pp/common` and `@pp/db`, then runs
`scripts/scan-stored-svg.ts`. Options: `--out <file>` writes the id list (tab
separated), `--batch <n>` changes the page size. Treat the `--out` file as
sensitive-adjacent (it names quizzes) and keep it out of git.

## Reading the output

```
choice.image_svg: scanned 412, flagged 0
stimulus.image_svg: scanned 37, flagged 0

OK: every stored SVG passes the current check
```

- Exit 0: nothing flagged. Done.
- Exit 1: at least one value fails the current check. A table follows with
  `table, column, id, question_id, test_slug, version, state (draft|published),
  version_id`. "Flagged" means the value is outside the allowlist; it may be a
  harmless but unusual picture or a payload. Do not render flagged values in a
  browser to find out.
- Exit 2: usage or connection error (no data was written; the message never
  includes the connection string).

## What to do with flagged rows

The owner decides per row:

1. **Re-author**: create a new draft of the quiz, replace the picture with one
   that passes the allowlist, and publish. Preferred for published versions you
   want to keep intact.
2. **Blank the SVG** through the admin UI by clearing the picture on the choice
   or stimulus in a draft, then publishing.

Published versions are immutable (a trigger blocks edits), so fixing a published
row means a new version, or the SQL below applied by a person with the right
access.

Suggested remediation SQL, **not run by the scan and not to be run without owner
sign-off** (take a backup first; a published row needs the immutability trigger
handled, which is a deliberate, reviewed step):

```sql
-- Blank one flagged choice picture (id from the scan output)
UPDATE choice SET image_svg = NULL WHERE id = '<choice id>';
-- Blank one flagged stimulus picture; an image stimulus must keep media_asset_id
-- or image_svg (stimulus_media_has_asset), so re-author instead if it has no asset.
UPDATE stimulus SET image_svg = NULL WHERE id = '<stimulus id>' AND media_asset_id IS NOT NULL;
```

Afterwards rerun the scan and expect exit 0.

## Exposure while rows are outstanding

The learner app now guards stored SVG at render time (`SafeInlineSvg`), so a
flagged row does not execute in the updated app. Older cached clients and any
consumer that renders the API's `imageSvg` itself are not covered, which is why
the stored rows are still remediated.
