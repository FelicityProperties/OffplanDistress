---
name: distressstock-sync
description: 'Daily DistressStock sync: fetch the partner site, transcribe new payment-plan images, rebuild scripts/partner-stock/distressstock.json, ship it to production through a PR; use when the user says update / sync DistressStock, or from the scheduled daily task'
---

# Daily DistressStock sync

DistressStock (https://distressonly.deals, password gate) lists distressed off-plan units posted by brokers. Our
production build imports `scripts/partner-stock/distressstock.json` (format `offplandistress-import/1`): new units go
into review, units marked removed are withdrawn, changed figures are applied. This runbook keeps that file in step with
the site, once a day. Each unit's payment plan is an **image** on the site; you read it and write the figures into
`scripts/partner-stock/distressstock-plans.json`; and a unit's photo order is picked once, by eye, from a contact sheet
into `scripts/partner-stock/distressstock-photos.json` (step 3) — the two parts a script can't do.

Ground rules: the repo is public — never commit the password, `cookies.txt`, the saved HTML pages or the images.
`DISTRESSSTOCK_PASSWORD` comes from the environment's secrets (or the user); never write it into a file or the report.
Nothing you do here makes a unit public: the owner alone presses "Publish all N on Felicity's permits".
The sync's files are `distressstock.json`, `distressstock-plans.json` and `distressstock-photos.json` in
`scripts/partner-stock/` (in a command `scripts/partner-stock/distressstock{,-plans,-photos}.json`, unquoted: bash
expands it to the three), and `sync-distressstock.mjs` there only for an area mapping (step 4). A sync commits nothing
else: `direct.json`, `direct-photos/` and any other file are someone else's work, left as they are.

## 1. Fetch

First, at the start of a run and of 6.1's "built elsewhere" (never otherwise after step 4: it would stash your own area
mapping):

```
git rev-parse -q --verify MERGE_HEAD >/dev/null ||
  git diff --quiet HEAD -- scripts/partner-stock/sync-distressstock.mjs src/lib/{config,import-format}.ts ||
  git stash push -m not-the-sync -- scripts/partner-stock/sync-distressstock.mjs src/lib/{config,import-format}.ts ||
  exit 1
```

It stashes an uncommitted change to `sync-distressstock.mjs` or to the two files it reads our rules from (`not-the-sync`
in `git stash list`; name it in the report, and say when it holds your own mapping): someone's work in progress, since a
sync changes the script only in step 4 and commits it in 6.1 (a cut-off run's own mapping goes too; step 4 asks for it
again), and fetch and build must run the committed code. During a merge (a run cut off in one) it does nothing: the
second block then stops at that merge; finish it as below (`git commit --no-edit`), then run both blocks again. Then the
second block:

```
git fetch --prune origin || exit 1
[ "$(git rev-parse --is-shallow-repository)" = false ] || git fetch --unshallow origin || exit 1
PRS=; p=0
while p=$((p+1)); L=$(gh api "repos/FelicityProperties/OffplanDistress/pulls?state=all&per_page=100&page=$p" --jq '.[] |
  "\(.head.repo.full_name) \(.head.ref) \(.state) \(.base.ref) #\(.number)"') || exit 1; [ -n "$L" ]; do PRS+="$L"$'\n'; done
PRS=$(echo "$PRS" | sed -n 's#^FelicityProperties/OffplanDistress ##p')
D='sync/distressstock-[0-9]{4}-[0-9]{2}-[0-9]{2}(-[0-9]+)?'
B=$(echo "$PRS" | grep -E -m1 "^$D open main " | cut -d' ' -f1)
[ -n "$B" ] || for X in $(git for-each-ref --format='%(refname:lstrip=-2)' refs/heads/sync/ refs/remotes/origin/sync/ |
  grep -E "^$D\$" | sort -ru); do echo "$PRS" | grep -q "^$X " || { B=$X; break; }; done
if [ -z "$B" ]; then
  X=sync/distressstock-$(date +%F); n=1
  while git rev-parse -q --verify refs/heads/$X >/dev/null || git rev-parse -q --verify refs/remotes/origin/$X >/dev/null
  do n=$((n+1)); X=sync/distressstock-$(date +%F)-$n; done
  git switch --no-track -c $X origin/main || exit 1
else
  P=$(echo "$PRS" | grep "^$B open main " | sed 's/.* #//'); echo "continuing $B${P:+, PR #$P}"
  [ "$(git branch --show-current)" = "$B" ] || git switch $B || exit 1
  if git rev-parse -q --verify refs/remotes/origin/$B >/dev/null; then git merge --no-edit origin/$B || exit 1; fi
  git merge --no-edit origin/main || exit 1
fi
RAW=<scratch dir>/dod-$(date +%F)
DISTRESSSTOCK_PASSWORD=… node scripts/partner-stock/sync-distressstock.mjs fetch --raw $RAW
```

The sync works on one branch, and step 6 ships it. The second block picks it, a sync not shipped yet first:
- the newest open sync PR's branch (a sync you are resuming, or one left open);
- else the newest sync branch, here or on GitHub, that never had a PR (a session cut off after its commit or its push,
  that day or an earlier one);
- else a new branch from `main`, named for today (UTC), `-2`, `-3`… when that name is taken.

Only this repo's own branches named `sync/distressstock-YYYY-MM-DD` (or `…-YYYY-MM-DD-n`) count, and only PRs to
`main`. A continued branch takes in its GitHub copy and `origin/main`, so its plans and photos come along and its PR
ships both; the block prints `continuing <branch>` and its PR, if it has one (step 6.2).

Such a merge can conflict, or be left half done by a run cut off in it (`You have not concluded your merge`):
- In `distressstock-plans.json` or `distressstock-photos.json`: `git checkout --conflict=diff3 <file>` (it adds the
  base, between `|||||||` and `=======`), then edit out the markers by hand, keeping both sides' entries: a field only
  one side changed takes that side's value, a field both sides changed the side merged in, the `>>>>>>>` one (its ref
  named in the report). Then `git add` the file. In `distressstock.json` or `sync-distressstock.mjs`: take origin/main's
  whole file (`git checkout origin/main -- <file>`; the build rewrites the manifest, and step 4 asks again for an area
  mapping that drops). Then `git commit --no-edit`, and run both blocks again.
- Anywhere else: `git merge --abort`. When the branch has a PR, close it (`gh api -X PATCH
  repos/FelicityProperties/OffplanDistress/pulls/<n> -f state=closed`, named in the report) and run both blocks again;
  else report it.

Uncommitted changes in its way: the sync's files on a sync branch (a session resumed after a cut) are committed as in
6.1, on any other branch carried over as in 6.1 ("built elsewhere"); anything else is stashed (`git stash push -u --
<file>`; it stays in `git stash list`, named in the report). Then run both blocks again. A failed `git fetch` or `gh
api`, or no `gh` at all, stops the second block: retry once, then report it (a branch from stale refs would redo what
production already has). Both blocks are safe to run again within step 1.

`fetch` logs in, saves the index and every unit page under `$RAW`, parses them
into `$RAW/units.json`, saves each payment-plan image as `$RAW/plans/<ref>.webp` with a PNG copy
`$RAW/plans/<ref>.png`, writes `$RAW/delta.json` and prints its summary (new / removed / back / changed / need a plan
read / excluded). The delta and every build start from the manifest production imported: `origin/main`'s, read from
git each time — never the working copy, which may hold an earlier build's output, nor a sync commit not merged yet;
after a merge, start again at step 1 (it makes a new branch). About 170 polite requests, under a minute. It handles an HTTPS
proxy by itself. `node … diff --raw $RAW` prints the summary again; `node … delta --raw $RAW` recomputes it after you
edit the plans file (no network).

It stops with exit 1 and a plain message when the password is missing, the gate stays (wrong password or a changed
login), the index lists 0 units, or a page fails twice. Don't loop on it: report the message to the user.

## 2. Transcribe every `needsPlan` entry

For each entry in `delta.json`'s `needsPlan` (`reason`: `new` — a unit we don't list yet; `not transcribed` — a listed
unit whose plan is missing from the file; `image changed` — the site replaced the image, read it afresh; `inconsistent`
— the figures on file don't add up, or its `tableImage` / `keyplan` can't be right, `detail` says how), open its
`pngPath` with your image reader (a plan split over
several images continues in `<ref>-2.png`, `<ref>-3.png`; `moreImages` lists them) and write the plan under
`plans["<ref>"]` in `scripts/partner-stock/distressstock-plans.json` (keep the refs sorted):

```json
"6tU9pf": {
 "image": "https://distressonly.deals/media/units/423/e76423cf4374.webp",
 "transcribedAt": "2026-10-29",
 "legible": true,
 "unitPrice": 4700000,
 "paymentToSeller": 2186173,
 "dldFee": 199240,
 "trusteeFee": 5250,
 "commission": 98700,
 "otherOnTransfer": [],
 "instalments": [
  { "label": "11-Mar-27", "dueDate": "2027-03-11", "amount": 223027 },
  { "label": "11-Jun-27", "dueDate": "2027-06-11", "amount": 398400 },
  { "label": "11-Sep-27", "dueDate": "2027-09-11", "amount": 398400 },
  { "label": "26-Nov-27", "dueDate": "2027-11-26", "amount": 1494000 }
 ],
 "totalOnTransfer": 2489363,
 "totalRemaining": 2513827,
 "totalCosts": 5003190,
 "notes": "All checks pass."
}
```

- `image`: exactly the `image` of the delta entry (the build matches the file to the page by it). `transcribedAt`: today.
- The rows: "UNIT PRICE" → `unitPrice`; "Payments on Transfer" → `paymentToSeller` (1. Payment to seller), `dldFee`
  (2. DLD Transfer fee), `trusteeFee` (3. Trustee / registration fee), `commission` (4. Buyer's agency commission),
  any other transfer row (e.g. "5. Title Deed Fee") → `otherOnTransfer: [{ "label", "amount" }]`; "Payment Plan" rows
  → `instalments` with the label as printed, `dueDate` as YYYY-MM-DD (DD-MMM-YY, DD.MM.YYYY and DD/MM/YYYY are all
  day first; "On Handover" or "60% Construction" without a date → `null`), whole dirhams; the three totals.
- The arithmetic that must hold (the build refuses the plan otherwise — re-read the digits, don't fudge them):
  `paymentToSeller + totalRemaining = unitPrice`; the instalments add up to `totalRemaining`;
  `paymentToSeller + dldFee + trusteeFee + commission + others = totalOnTransfer` and
  `totalOnTransfer + totalRemaining = totalCosts` (both within 2 AED — the source rounds VAT per line); the page's
  "Selling price" equals `unitPrice`. Put anything odd (a misprint, unusual labels, a printed handover date) in `notes`.
- Ready / fully paid unit (no "Payment Plan" section, payment to seller = unit price): `instalments: []`,
  `totalRemaining: 0`.
- Can't read it (blurred, cropped, not a plan): `"legible": false`, `"notes": "why"`, the figures `null`. The unit is
  then **skipped** — left out if new, the previous entry kept if listed — say so in the report so the user can ask the
  broker for the figures. A floor plan there: see the next point first.
- A floor plan where the table should be: brokers sometimes post the unit's plan under PAYMENT PLAN and the table in
  its place — under KEYPLAN (Sobha Seahaven Tower A, 12 Dec 2026), or after the plan under PAYMENT PLAN. Look at the
  keyplan before calling the plan illegible: `sheet --raw $RAW --ref <ref>` puts it last on the contact sheet, as K,
  with a full-size copy in `$RAW/sheets/<ref>-keyplan.png` (later PAYMENT PLAN images are the delta entry's
  `moreImages`). Read the table there, keep `image` as the delta entry gives it, add `"tableImage": "<the table's url>"`
  (the sheet's `.json` names the KEYPLAN image as `keyplan`) and say so in `notes`. Never for a table split over several
  PAYMENT PLAN images: that is one table, its first image the plan's `image`. A new unit's gallery then ends with the
  plan's `image`, the unit's plan, never with the table (a table after the plan under PAYMENT PLAN: no keyplan, since
  nothing tells that plan from the first page of a split table); a listed unit keeps the keyplan it was first listed with
  (`<ref>-k0.webp`), whatever the page posts later. While the page is posted so, every new reading of that plan keeps
  `tableImage` (no table anywhere: the KEYPLAN image's url, with `"legible": false`): the build flags a listed unit's
  plan without it whose PAYMENT PLAN image is the unit's keyplan. When the page stops showing the `tableImage` url, the
  plan is flagged `image changed` and `detail` says what to do; with no image left where a table can be, the unit is
  skipped (its previous entry kept, a new unit left out) until a table is posted again: say so in the report. The same
  table under both headings (one url): read it from PAYMENT PLAN, nothing else to do. Two copies, one under each
  heading: read it from PAYMENT PLAN and add `"keyplan": null`, so a new unit's gallery gets no keyplan.
- Original (SPA) price, paid and asking are derived by the build: SPA price = (dldFee − 40) / 4% (the DLD line is 4% of
  the original price + 40), else the page's "Original Price + DLD 4%" ÷ 1.04. Both lines are rounded to the dirham
  (÷ 0.04 turns that into up to AED 50), so the build also tries the prices the page's line can stand for (OP × 1.04,
  or OP × 1.04 + 40) within AED 50 and keeps the one most instalment rows are whole half-percents of (developers bill
  10%, 1%… of the SPA price: 3,508,888 → 350,889). On a tie, a price the page's line stands for wins when the DLD line
  gives it too, it is more than a dirham from the DLD line's price, and more rows are exact shares of it, nothing
  rounded off (Greenway, 18 Dec 2026: rows of 360,923 are 10% of 3,609,230 exactly, of the DLD line's 3,609,225 only
  rounded). Else the DLD line's price stays, even a few dirhams from the page's line, which can be off (4,980,000 posted
  as 5,179,199, a dirham short). Paid = SPA price − remaining; asking = payment to seller. Some
  sheets work from an "original price" that already holds the purchase's DLD 4% (SPA × 1.04, the page's line adding
  4% again): when two rows or more are shares of that price ÷ 1.04, and more than of the price itself, the build uses
  the price ÷ 1.04 (Morocco 1: rows 2%, 1%, 20% of 2,845,000; sheet 2,958,800); say so in the plan's notes. So write
  every row to the dirham exactly as printed: the rows decide the price.
- Handover: the build takes the page's. Check a new unit's against DLD's register (DXBinteract `get_project_profile`:
  `completion_date` and `progress`); when the page's is **earlier** than the registered completion date, add
  `"handoverDate": "YYYY-MM-DD"` (the registered date) and `"handoverNote": "why, with the evidence"` to its plan entry:
  the listing then shows that date and the admin notes say why. A later date on the page is left as it is, and once
  the page posts a date after yours (or "READY"), the page's is used again. Keep both fields when you re-transcribe
  that unit's plan.

## 3. Curate the photos of every `needsPhotos` unit

The site's first gallery image is usually a location map, so the owner wants the building's picture first: each unit's
photo order is chosen by hand, once. `delta.json`'s `needsPhotos` lists the listed units (new ones too) with no entry
yet in `scripts/partner-stock/distressstock-photos.json` (format `offplandistress-photos/1`:
`{ "format": "offplandistress-photos/1", "source": "distressstock", "photos": { "<ref>": ["<absolute image url>", …] } }`,
hero first, at most 4 urls per ref; never the keyplan — the build appends it last, except to a bulk deal). For each of them:

```
node scripts/partner-stock/sync-distressstock.mjs sheet --raw $RAW              # every needsPhotos unit
node scripts/partner-stock/sync-distressstock.mjs sheet --raw $RAW --ref <ref>  # one unit (repeatable)
```

downloads the page's OVERVIEW images (up to 12, cached under `$RAW/photos/`) and writes `$RAW/sheets/<ref>.png` — the
thumbnails, each with its index, and the page's KEYPLAN image last, as K (never pick it: the build adds the keyplan) —
and `$RAW/sheets/<ref>.json`, the image urls by index (plus the keyplan's and the unit's current manifest photos).
View the PNG with your image reader and pick, by index, the **building exterior as the hero** (never
a map, a logo, a floor plan, a text slide or a payment table), then up to 3 more — an amenity or an interior, then the
map last if you include it at all. Write their urls in that order under `photos["<ref>"]` (refs sorted) and run the
build again. The build keeps each picture's file name (a url the unit already had keeps its name; a new one is
`<ref>-<8 hex of sha1(url)>.webp`), so the production import never fetches a photo twice; it then puts the listing's
gallery in that order, the building first on the deal cards. A curated url the page no longer shows is still used
while the unit's gallery has it — the build's summary names it (`photo … not on today's page`); re-check the unit when
that happens. The build stops (exit 1, nothing written) on a curated url that is the table the plan was read from (its
`tableImage`, else its `image`), or one new to the unit's gallery that may be a table — any PAYMENT PLAN image, a
KEYPLAN image that isn't the unit's keyplan (K, or a later one), the `image` or `tableImage` of a plan marked
illegible — or that today's page doesn't show
(picked from another day's sheet): the import never deletes a photo, so it would stay for good. Take it out of the list
and pick again from today's sheet.

## 4. Build

```
node scripts/partner-stock/sync-distressstock.mjs build --raw $RAW
```

Rewrites `scripts/partner-stock/distressstock.json` from the pages, the plans file and the manifest production imported
(`origin/main`'s, step 1) and prints the summary (listed, new, updated with the fields, removed, back, dropped,
flagged, skipped, excluded); the counts are also in `$RAW/build.json`, with the photo line (`photos: N units curated,
M listed without curation …`; M should be 0 after step 3). Exit codes: **0** done; **2** a unit still needs its plan
(the file is written; go back to step 2, then build again — repeat until 0); **3** the safety valve (below; nothing
written); **1** a problem with the inputs (message says). The owner's standing rule (13 Nov 2026): **don't leave anything
out**. A bulk deal (several units sold together) is listed as one listing of unit type `bulk`: its size is the lot's
total, `lotUnits` its number of units (from the title or type; the cost estimates count a DLD transfer and an NOC per
unit), its description gives the count and the mix as posted, and its gallery has no keyplan (that shows one of its
units). A lot of houses posted with one house's figures ("Plot" and "BUA", no "Size", as "Bulk Deal - 6 Townhouses" is)
gets that BUA times the count as its size, and its description says each house's area and plot. Bulk deals stay off the project pages and the Distress Index, which count single units. Units are excluded for good only when they are shops or
outside Dubai (a unit outside Dubai can't carry a Trakheesi permit); name them in the report.
A unit is *skipped* (previous entry kept, a new one left out) when its page can't be read as before — size not in sq ft,
a price line or the handover the parser can't read: the site's wording changed, so the parser needs updating; never
"fix" it by editing the manifest or the plans file. A unit whose plan names its table (`tableImage`) is skipped while
the page shows no image where a table can be (`the table the plans file names … is gone from the page`; step 2).
A unit is also skipped while its area is not one the script knows
to be in Dubai (`area not known to be in Dubai (…)`; our communities list, `COM_MAP` / `COM_NAMES` and `DUBAI_AREAS`
are the known ones, `NON_DUBAI` the known outside ones). Under the owner's rule that unit must not be left out: check
where the area is (DXBinteract's `search_locations` gives the DLD-registered location and its district; the developer's
own project page), and when it is in Dubai map it in the same sync — onto our communities list in `COM_MAP` when it
lies in one of them (Damac Riverside → Dubai Investment Park), else its spelling in `COM_NAMES` (listed as "Other") —
then run `fetch` again so its plan is saved, and say in the report what you mapped and on what evidence. Only an area
you confirm is outside Dubai goes to `NON_DUBAI` (the unit is then excluded, as above). A ready unit ("READY…" as its handover) gets the day it was
posted as its handover date, so the site shows it as ready.

## 5. Review

`git diff --stat origin/main -- scripts/partner-stock/` and `git status --short -- scripts/partner-stock/`: only the
sync's files may change (`sync-distressstock.mjs` only when step 4 had you map an area). Anything else there
(`direct.json`, `direct-photos/`, a file git doesn't track) is someone else's work: leave it uncommitted and name it in
the report. The diff should be about as big as the summary says (a new unit ≈ 100 lines; a removed one adds one
`"removed"` line; a unit back on the site loses it; a curated unit changes its `photos` list). `git status` must show
nothing from `$RAW`. Spot-check one new unit against its page. `git diff origin/main --
scripts/partner-stock/sync-distressstock.mjs src/lib/{config,import-format}.ts` must show nothing but an area mapping
from step 4: the build must run `main`'s code (many listed units changing price on one day is the sign it didn't). Else
stop and report it.

**A day with no changes** (the build printed `unchanged` and `git diff --stat origin/main --
scripts/partner-stock/distressstock{,-plans,-photos}.json scripts/partner-stock/sync-distressstock.mjs` shows nothing; a
`NON_DUBAI` mapping alone still ships): there is nothing to ship. Skip step 6, leave the sync branch (`B=$(git branch
--show-current); git checkout - && git branch -D $B`), and report "DistressStock sync YYYY-MM-DD: no changes (N units on
the site, all already listed)" in one line. When step 1 continued a PR (`continuing …, PR #n`), close it first (`gh api
-X PATCH repos/FelicityProperties/OffplanDistress/pulls/<n> -f state=closed`: what it held is on `main` already) and
name it in that line.

## 6. Ship

1. On the branch from step 1, commit the sync's files only: `git add
   scripts/partner-stock/distressstock{,-plans,-photos}.json && git commit -m "DistressStock sync YYYY-MM-DD: N new, M
   removed, K updated" -- scripts/partner-stock/distressstock{,-plans,-photos}.json` (counts from the build summary;
   with an area mapped in step 4, add `scripts/partner-stock/sync-distressstock.mjs` to both; nothing else). Built
   elsewhere: step 1's first block (it stashes your area mapping too: step 4 asks for it again), `git stash push -m
   dod-sync -- scripts/partner-stock/distressstock{,-plans,-photos}.json`, step 1's second block without its last two
   lines, `git stash pop "$(git stash list --format=%gd --grep=dod-sync | head -1)"`, then build and review again. A pop
   that conflicts (the continued branch's own entries, or a checkout behind production): `git checkout HEAD --
   scripts/partner-stock/distressstock{,-plans,-photos}.json`, `node … delta --raw $RAW`, and redo steps 2–5 for what it
   lists, taking an entry from `git stash show -p <that entry>` where it has one. Take from it too an edit made by hand
   that the delta can't ask for (the broker's figures for a plan marked illegible, a corrected figure, a gallery order;
   name each in the report), only the fields that edit changed, but not a sync's own reading of a unit the branch
   already has, and never its `distressstock.json` (the build rewrites it). Build again, then `git stash drop <that
   entry>`.
2. Push it (`git push -u origin HEAD`, never to `main`; with nothing new to commit, push all the same, for step 1's
   merges). A rejected push (the branch moved on GitHub): run step 1's second block without its last two lines (it takes
   in the GitHub copy), build again, review (step 5), commit (as in 1) and push; never force. When the branch has an
   open PR (step 1's `continuing …, PR #n`), the push updates it: give it today's title and both summaries (`gh api -X
   PATCH repos/FelicityProperties/OffplanDistress/pulls/<n> -f title=… -F body=@<file>`). Otherwise open a PR to `main`
   (`gh api -X POST repos/FelicityProperties/OffplanDistress/pulls -f title=… -f head="$(git branch --show-current)" -f
   base=main -F body=@<file>`), the summary in the body (titles of the new / removed / updated units, what was skipped
   and why).
3. Wait for the Vercel check on the PR to succeed: schedule a wake-up (a `send_later` / scheduled task in 5–10
   minutes, not a sleep loop), then read the status of the commit you pushed, context `Vercel` (`gh api
   repos/FelicityProperties/OffplanDistress/commits/$(git rev-parse HEAD)/status`); repeat until it passed. A failed
   check: read the logs; when it's the sync's own files, fix them, commit (as in 1), push and wait again; else report.
4. Merge. First, `git status --short -- scripts/partner-stock/distressstock{,-plans,-photos}.json` must show nothing (a
   build left uncommitted: commit it as in 1, push and go back to 3), and `git diff --name-only origin/main...HEAD` must
   list only the sync's files (the script only for an area a sync mapped, step 4); `git diff origin/main...HEAD --
   scripts/partner-stock/sync-distressstock.mjs` must show only area lines in `COM_MAP`, `COM_NAMES`, `DUBAI_AREAS` or
   `NON_DUBAI`. Anything else there is someone's commit on the PR's branch: close the PR (`gh api -X PATCH
   repos/FelicityProperties/OffplanDistress/pulls/<n> -f state=closed`) and name it and those files in the report; the
   branch stays on GitHub for whoever added them, and the next run starts a new one from `main`. Then squash-merge the
   PR at the commit you pushed (`gh api -X PUT repos/FelicityProperties/OffplanDistress/pulls/<n>/merge -f
   merge_method=squash -f sha="$(git rev-parse HEAD)"`). A 409 means the PR's head isn't that commit: when `git status
   -sb` shows yours ahead, push it and go back to 3; else the branch moved on GitHub: do as for a rejected push (2) and
   go back to 3. A 405 (not mergeable, e.g. `main` moved): the same, once; a second 405: report it. Then close any other
   open sync PR — what it held is in this one or out of date — and name it in the report: list them with `gh api
   "repos/FelicityProperties/OffplanDistress/pulls?state=open&per_page=100" --jq '.[] | select(.head.repo.full_name ==
   "FelicityProperties/OffplanDistress" and .base.ref == "main" and (.head.ref |
   test("^sync/distressstock-[0-9]{4}-[0-9]{2}-[0-9]{2}(-[0-9]+)?$"))) | .number'`, then `gh api -X PATCH
   repos/FelicityProperties/OffplanDistress/pulls/<n> -f state=closed` for each. Never push the sync straight to `main`.
5. Report to the user in 5 lines: the counts (new / removed / updated / skipped); the new and removed units by title;
   when N > 0: "press Publish all N on Felicity's permits at https://offplandistress.vercel.app/admin?tab=imported";
   anything skipped (illegible plans, excluded units, an area not known to be in Dubai) and why; anything the valves
   stopped.

## 7. What the production build then does

`scripts/import-partner-stock.mjs` runs on the deploy (one build at a time): new units are imported in review under the
placeholder owner ("Imported — owner to add" on `/admin`) with their photos; units marked `"removed"` are withdrawn
(open offers closed, the buyers told in the app and by email) and put back when they reappear; changed figures (asking /
original price, paid, instalments, plan, handover, size, floor, view, description; the arrears only where a unit's
entry gives them, which DistressStock's never do — `null` clears them) are applied unless our team edited
that field since — then their edit stands and the conflict is reported to the admins once — and recorded in History as
`listing.sync_update` (a price cut on a live advert that makes the deal cheaper — asking price plus the balance still owed
— also tells its watchers, in the app and by email); a listing's
gallery is put in the manifest's photo order (new photos fetched by file name first, nothing deleted, anything else in
the gallery kept after them) by the same rule — rearranged by our team since the last sync, or holding a photo of
their own, it stays theirs and is reported once; a unit with a deal in progress, sold or withdrawn by us is never
touched, not even its photos; a unit the import refuses (a bad ref, two photos with one name…) is named in the build log
and in the admins' notice; the admins get one notice per build, in their language.
Publishing stays with the owner's "Publish all N on Felicity's permits" click.

## Safety valves — what to do when one trips

- **Mass removal (build exit 3).** More than 25% of the listed units (and more than 3) are not on the site today.
  Usually a half-fetched index or a changed site, not that many sales. Check the site by hand (does `/` still list the
  units, is `$RAW/index.html` complete?). Don't force it: tell the user which units it would mark removed and ask. Only
  when they confirm the units are really gone, run `build … --allow-mass-removal`; the file then carries
  `sync.allowMassRemoval` so the production import's own valve lets that build through (the next day's build drops it).
- **Production valve** (`VALVE TRIPPED` in the deploy log, or the admins' notice): same thing on the server side — the
  withdrawals were not applied. The log names each held-back unit (OD code and DistressStock ref; the notice gives the
  OD codes): check them on the site and tell the user which they are. Only on their word, rebuild (on a new branch from
  step 1, so the build starts from what production has now) with
  `--allow-mass-removal`: the file then carries `sync.allowMassRemoval` even on a day with nothing newly removed (the
  build prints `written … 0 removed` and the diff is only that key and `generatedAt`), so ship it like a daily sync,
  titled `DistressStock sync YYYY-MM-DD: let N held-back removals through`; the next day's build drops the key. Our
  team can also withdraw the named units by hand.
- **Fetch stops** (gate stays / 0 units / page failed twice): the site is down, changed, or the password changed. Report
  it; don't retry in a loop, don't guess passwords.
- **A plan that won't add up** after two careful readings: `legible: false` with a note, and say so in the report.
- **A unit in the previous manifest but now excluded** (e.g. re-posted as a shop): the build keeps its previous
  entry (a rule never withdraws a listed unit; it is marked removed the day it really leaves the site) and says so
  every day it lasts; mention it in the report so the user can decide about the listing.
- Never edit `distressstock.json` by hand; the build regenerates it. Never commit anything from `$RAW`.
