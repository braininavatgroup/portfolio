# Portfolio insights operations

This runbook keeps the external visitor dataset useful without treating
Bradley's devices, preview reviews, campaign identities, or crawler requests
as visitor outcomes.

## Exclude a Bradley-controlled browser

Before using the public portfolio from a browser profile, open:

```text
https://bradleyberkman.com/?analytics=off
```

The page stores an analytics opt-out before Clarity can start and removes the
parameter from the address bar. Repeat this once for every browser profile and
device Bradley controls, and repeat it after clearing site storage. Private
browsing windows need their own enrollment each time because their storage is
temporary.

Verify the exclusion in browser developer tools:

1. The page URL no longer contains `analytics=off`.
2. The document contains no `script[data-portfolio-replay]` element.
3. The Network panel contains no request to `clarity.ms/tag` or a Clarity
   collection endpoint.
4. `/privacy` offers **Enable Clarity analytics**, which confirms the stored
   preference is denied.

Re-enabling analytics on `/privacy` changes the stored preference. It takes
effect on the next page load: the excluded page has no Clarity runtime to
notify, so the next eligible load forwards the saved `granted` to Clarity's
consent API itself. A document that is not eligible — the `preview` marker, a
missing marker, a non-public hostname — ignores the saved preference entirely
and stays dormant.

## Use assigned job-search links

The private job board's Portfolio tab reads only a narrow activity projection
through its production-only service binding. The separate
`PORTFOLIO_ACTIVITY_READ_TOKEN` permits the exact, uncached
`GET /internal/portfolio-activity` route, not assignments, transcripts, raw events,
the dashboard or writes. Missing or malformed credentials fail closed; queries
and non-GET methods are refused. Do not provision this capability into previews.

It uses the existing seven-day morning snapshot, with no new schedule or live
analytics query. Fresh requires a matching successful first-party source snapshot
less than 26 hours old. Failed reads are unavailable, old snapshots stale, and
source truncation or the 100-card cap is explicitly partial. Qualifying tabs have
a CV click, evidence/Guide navigation, or positive active reading in two distinct
non-About projects. Cumulative attention uses per-content maxima. Hashed tab IDs
deduplicate activity without sending raw session IDs or chat bodies to the board.
The board matches opaque campaigns to existing Actions and labels context, not
identity. An automated or forwarded link is not proof of employer interest.

After reviewed code deployment, provision a new random 32-byte credential to
the production board and portfolio via stdin and the existing Keychain writer
(`biv-portfolio-insights / activity-read-token`). It is **not** the existing
assignment reader token. Verify with `npm run live -- --activity` and the board's
GET-only live walk. Removing either credential immediately contains access;
no stored assignments or history should be deleted. The assignment cutover and
its scheduled observer are separate and remain unchanged.

Every assigned link belongs to one Supabase `public.actions` row. Supabase is
also authoritative for Actions and job stages. Four nullable fields hold its
random opaque code (`portfolio_campaign_code`), sent timestamp
(`portfolio_link_sent`), channel (`portfolio_link_channel`: Email, LinkedIn,
Application, Referral, Other), and exact URL (`portfolio_url`,
`https://bradleyberkman.com/?campaign=<code>`). A unique index rejects duplicate
codes. Code, channel and URL must be present together; Sent stays null until
Bradley actually sends the link. Creating an assignment is not an application.

Generate a code with `openssl rand -hex 8` only for a new assignment. Never use
a company/person name, email, job title or recognizable abbreviation. One
Action is one link; retries preserve its code, and separate recipients get
separate assignments. Create/update through the job-search owning tools with
explicit authorization; never put identity/code pairs in repository files,
logs, public assets or broad analytics.

The scheduled portfolio Worker reads a dedicated GET-only projection from the
existing job-board Worker through service binding `JOB_SEARCH_ASSIGNMENTS`
(`bradley-job-board`) and secret `PORTFOLIO_ASSIGNMENTS_READ_TOKEN`. It never
holds the Supabase service key or the board's broad Access credential. The
board joins current Supabase Person/Job/Company information and refuses all
other routes to this credential. The token and binding are production-only;
previews without them cannot read assignments. The former Airtable adapter is
retired, not a fallback. The exact additive migration, two-assignment dry run,
protected approval, activation order and rollback are in job-search's
`docs/portfolio-assignments.md`.

The identity-bearing dashboard and assignment source snapshot stay in the
existing private R2 bucket, served only after verified Cloudflare Access.
Public portfolio events and Clarity still receive only opaque codes. The
Supabase assignment is authoritative; private report snapshots are derived
copies, not another system of record.

The browser removes the parameter from the visible URL, keeps it for the
current tab, and adds it to later portfolio insight signals. Clarity and the
Analytics Engine row see only the code. The name is joined to it only in the
report (see [Assigned-link attribution](#assigned-link-attribution)).

## Read the signals

Use the dashboard for portfolio actions: entries, content opens and
their selection source, active Reader time, maximum Reader completion,
evidence opens, Guide evidence navigation, and contact-action kinds. It reads
them from the first-party sink as anonymous tab journeys and joins them to
assigned links, so until the sink is activated those sections say
unavailable. Use Clarity for what only Clarity records: masked recordings and
click, scroll, and attention heatmaps (see [Observe in
Clarity](#observe-in-clarity)). Treat Draw, Hold, and Advance as working
analysis lenses, not permanent product categories.

Use Cloudflare analytics for aggregate edge traffic, request geography,
status, bots, and crawler access. Cloudflare requests and Clarity sessions
have different eligibility and counting rules, so their totals are not
expected to match.

An AI crawler request proves only that a crawler accessed a URL. It does not
prove that an AI answer used or cited the portfolio. Citation evidence needs a
separate, reproducible answer check or citation monitor with its own approval,
data policy, and operating record. No such monitor is activated by this work.

## Ask an agent about traffic

The production Worker answers two read-only MCP tools at
`POST /internal/portfolio-mcp`, for the BiV MCP portal:

- `list_visits` (1 to 90 days, default 30): every recorded tab session, newest
  first, with network city, device, entry source, content opened, active reading
  time, and evidence, CV or contact clicks. Most visits are anonymous. A named
  assigned link says which link was used, not who used it.
- `get_site_traffic` (1 to 10 days, default 7): Cloudflare's site-wide totals,
  referrers, pages, countries, devices, and crawler and scanner requests.
  Cloudflare has no opt-out, so this includes Bradley's own devices.

Callers choose a number of days and cannot send a query. The route needs its
own random 32-byte hex secret, `PORTFOLIO_TRAFFIC_READ_TOKEN`, as a bearer
token. It is not the activity or assignment token. Without the secret the route
refuses everyone, so deploying the code opens nothing. The portal holds the
token and signs callers in through Cloudflare Access; answers can name the
person a link was assigned to, so never hand the token to a browser or a
preview. Its Keychain entry is `biv-portfolio-insights / traffic-read-token`.
Verify with `npm run live -- --traffic`; deleting the Worker secret ends access.

A failed Cloudflare read is an error, never an empty list. If only the link
names could not be read, visits still answer with
`"assignedLinkNames": "unavailable"`.

## Read them from the terminal

```sh
npm run setup:insights      # once, per machine: set up Cloudflare and Clarity tokens
npm run insights            # last 7 days of Cloudflare, last 3 of Clarity
npm run insights -- --history   # one row per past run, oldest first
npm run insights -- --no-assignments   # render without assigned-link identity
npm run insights:dashboard  # open the dashboard rebuilt from what is on disk
npm run test:insights       # every insights test, no network or token
```

The terminal report opens with the dashboard's own **What changed**: each
source's freshness, any assignment configuration error, the row-cap warning, and
the findings with their counts and windows. The traffic detail follows.

### The dashboard

Every run that records a snapshot also rewrites `dashboard.html` beside the
history: one self-contained page, no scripts or network, built to be read at a
glance before it is read in full.

It opens with two strips. The **freshness strip** names all four sources once,
with each one's window, its state, and why it is not fresh; a section below
then carries only a short badge per source (`Fresh 09-11 16:00`,
`Stale 09-10 07:10`, `Unavailable`) and repeats a reason only when that source is not fresh, so a
healthy run shows no grey text under its headings. The **decision strip**
leads with the counts worth acting on — assigned links active, link sessions,
content opens, evidence opens, contact actions — each with its change against
the previous run and a sparkline, wherever the aggregate history supports one.
Assigned-link measures carry no trend on purpose: history keeps no campaign
codes, so nothing about one link survives a run.

Below that, content rows carry their own trend mark of sessions per run, the
Clarity filter steps are printed once for the whole section rather than under
every row, and `not enough data for a pattern` is said at most once per
section. Crawler counts, infrastructure totals, and the per-run curve stay in
the collapsed Diagnostics section. Charts are inline SVG with no scripts, so
there is no hover or tooltip channel: every value is direct-labelled, carried
in the mark's accessible label, or reachable in a table view. Each chart has a
table view and works in light and dark.
`npm run insights -- --dashboard` opens it after a live run;
`npm run insights:dashboard` opens it without spending any API budget.

Bookmark **<https://insights.braininavat.dance>**, which the scheduled run
(below) rewrites every morning. The copy under
`~/Library/Application Support/biv/portfolio-insights/dashboard.html` is only
as current as the last manual run on that Mac: until BIV-527 a launchd job
refreshed it daily, and a bookmark to it kept opening the 2026-09-18 page
after that job was retired. "Fresh" on a badge describes the run that
rendered the page, not the moment it is read, so every badge carries its
capture date and every page's header links to the current run.

The report opens with **believable humans**: Clarity human sessions minus
localhost referrals, and Cloudflare visits minus the preview login page,
localhost referrals, and headless browsers. Those are the closest either
source gets to "people who are not Bradley, a reviewer, or a test run".
Cloudflare RUM has no opt-out, so its believable number still contains
Bradley's own devices; Clarity's does not, because those browsers are
enrolled with `?analytics=off`.

A **daily trend** table follows the Cloudflare headline with pageloads,
visits, and edge requests per day, and the web vitals are broken out per
device class so a slow p95 can be placed.

`npm run setup:insights` walks through minting a Cloudflare API token and a
Clarity Data Export token and stores each in the macOS login Keychain under
`biv-portfolio-insights`. Neither token can be minted by a script — Cloudflare
refuses to let an API token create another API token, and Clarity has no token
API — so both come from a dashboard. `CLOUDFLARE_API_TOKEN` and
`CLARITY_API_TOKEN` in the environment override the stored ones. The script
also reads the older hand-made entry `biv-cloudflare-analytics / api-token`,
so a Cloudflare token stored there before `setup:insights` existed keeps
working without being copied.

Every token reaches the Keychain on standard input, through
`scripts/store-keychain-secret.swift`, and never as a command-line argument:
an argument vector is readable by any process running as the same user, and
`ps` would have shown the token for as long as the call took. The same is true
of the verification requests, which build the `Authorization` header with
`printf` and hand it to `curl` on stdin with `-H @-`.

Storing is delete-then-create. Each item's access controls name exactly one
trusted program, `/usr/bin/security`, which is how the report and the
read-back check are able to read the value. That also makes `security` the
only thing that can remove the item without macOS asking for an
authorization, and macOS asks with a password dialog. So `setup:insights`
deletes any existing entry with `security delete-generic-password` — which
carries no secret on its command line and does nothing when the entry is
absent — and then the writer creates a fresh item with fresh access controls.
Re-running therefore replaces whichever token you paste, leaves the others
alone, and never prompts.

The consequence of deleting first is that a write which fails leaves nothing
stored for that one account. The setup says so and asks you to paste it again;
the other two tokens are untouched.

The writer can also update an existing item in place, and does when it is
called directly without a prior delete. That path depends on the item's
existing access controls permitting it, so the setup scripts do not rely on
it.

The toolchain is required, not optional: without `xcrun swift` the setup stops
with an explicit message rather than storing a token the exposed way.

Assignment access is provisioned during the reviewed cutover, not by asking
Bradley to mint another Airtable PAT. The same random 32-byte read token is
stored as `PORTFOLIO_ASSIGNMENTS_READ_TOKEN` in the board and production
portfolio Workers, and through `store-keychain-secret.swift` stdin as
`biv-portfolio-insights / assignment-read-token` locally. The CLI additionally
uses existing `biv-job-board / access-client-id` and `access-client-secret`
entries (or `BOARD_ACCESS_CLIENT_ID` / `BOARD_ACCESS_CLIENT_SECRET`) to pass
Cloudflare Access. None belongs in arguments, logs or content. The setup wizard
now covers only Cloudflare and Clarity.

`npm run live -- --assignments` reads the local adapter and the scheduled
Worker's service binding without recording a snapshot. It prints only counts;
set `PORTFOLIO_ASSIGNMENTS_EXPECTED_COUNT=2` for the reviewed initial cutover.
The Worker exposes only a count at a GET-only, assignment-token-gated health
route; on failure it adds only the upstream HTTP status, a transport class, and
whether the source answered wrongly or could not be reached, which the live
check reports as a failure (exit 1) or as unavailable (exit 3). The live check
also verifies that unsigned requests are refused. Confirm
the saved source itself is fresh after the next scheduled run; a working binding
or a fresh dashboard timestamp alone is not cutover proof.

The serialized history source key `airtable` and `--no-airtable` flag remain
compatibility aliases only. The preferred flag is `--no-assignments`. New
identity snapshots use `source-assignments.json`; old `source-airtable.json`
files are never read as Supabase data. Legacy private history is retained,
not rewritten. If the new source is unavailable before its first successful
read, attribution is unavailable, not silently restored from Airtable.

The Cloudflare token needs **two** permission rows, because they answer
different questions:

| Permission | Answers |
| --- | --- |
| Account · Account Analytics · Read | Web Analytics: what browsers did |
| Zone · Zone Analytics · Read | Edge requests: what every client asked for, including crawlers that run no JavaScript |

A token with only the first still produces a report; the edge and crawler
section says so instead of silently reading as zero.

### What the numbers mean

Cloudflare counts a **pageload beacon**. The portfolio is a single-page app, so
one person reading one page fires many: in a typical week over 90% of beacons
are `routing-apis` or `soft-navigation` in-app route changes. **Visits** — the
subset whose referrer is outside the site — is the honest Cloudflare number,
and `npm run insights` leads with it. Cloudflare RUM has no opt-out, so the
`?analytics=off` enrollment above excludes a browser from Clarity but not from
these counts.

Clarity counts a **session** of an eligible visitor and buckets bot sessions
separately. The two totals are not expected to match and are never added.
Clarity's count is the larger and the more honest one for humans: Cloudflare
visits drop every entry whose referrer is the site itself, and its adaptive
sampling drops small referrers entirely, so a LinkedIn share can show 15
Cloudflare visits and 130 Clarity sessions in the same window.

The report also breaks Clarity sessions down by source and channel, by page
with click and campaign parameters stripped, and by device, and shows average
engagement time and scroll depth. Frustration signals are shown as the
metric's own count and the share of sessions that had one; they are read from
the project-wide row only, never summed across the dimension rows, which
repeat the project total once per requested breakdown.

Cloudflare samples adaptively, and it samples harder over a wider window: at
`--days 10` the counts round to the nearest ten and a referrer worth nine
pageloads disappears entirely, while the same query at `--days 7` shows it. When
the question is *did anyone arrive from outside*, ask a narrow window.

### Crawlers, scanners, and status codes

With Zone Analytics Read the report adds a section that splits edge requests
by user agent into **browsers**, **named crawlers** (GPTBot, OAI-SearchBot,
ClaudeBot, Googlebot, link-preview fetchers and the rest), and **automation**
(headless Chrome, Go and Python HTTP clients, curl, and user agents that are
themselves a URL). It then counts **vulnerability probes** by path — requests
to WordPress, PHP, dotfile and admin-panel paths this site has never had — and
buckets response status, listing every path that returned a 5xx.

Read it with three caveats:

- Cloudflare's free plan answers the per-user-agent dataset one UTC day at a
  time and returns only the top rows of each day, so the script asks once per
  day and the long tail of rare agents is not counted in any bucket.
- The browser bucket still contains Bradley's own devices, reviewers, and the
  preview login page. It is an upper bound on humans, not a count.
- A 5xx here says only that the edge returned it. The cause is in the Workers
  Logs for `bradley-portfolio-main-preview` in the Cloudflare dashboard, which
  the deployed worker keeps because observability is enabled in
  `wrangler.main-preview.jsonc`.

### What the export API cannot answer

The Clarity Data Export API breaks down by Browser, Device, Country/Region, OS,
Source, Medium, Campaign, Channel and URL only. The portfolio's own signals —
Reader active time, Reader completion, evidence opens, Guide navigation,
contact-action kinds — are custom Clarity events (`portfolio_*`) with no export
dimension. The same events also go to the first-party sink below, and the
local report reads them from there.

`campaign=<code>` is stored as the custom tag `portfolio_campaign`, not as
`utm_campaign`, so it does not reach the export API's Campaign dimension
either. The report takes the code from the sink's `blob4` and joins it to
the Supabase projection in the private report. In Clarity it remains a filter value (see [Observe in
Clarity](#observe-in-clarity)).

### The scheduled run

The run is a cron trigger on the `bradley-portfolio-main-preview` Worker —
`triggers.crons` in `wrangler.main-preview.jsonc`, `10 11 * * *` UTC. It calls
the same `runInsights` the CLI calls, from the same modules, with its records
in the private R2 bucket `biv-portfolio-insights` under the `runs/` prefix and
its three read-only tokens as Worker secrets. Cron triggers are UTC only, so
the run drifts an hour against local clocks across daylight saving; nothing
downstream reads the hour.

At 12:07 UTC, infra's BIV scheduler dispatches the GitHub workflow `verify
scheduled insights` (`.github/workflows/verify-scheduled-insights.yml`), which runs
`scripts/verify-scheduled-insights.mjs`. It reads `runs/dashboard.html` from
the bucket through the Cloudflare API with the `portfolio-main-preview`
environment's `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` and fails
unless that morning's run wrote it, the assignment and event sources are
fresh, the assigned links show the 90-day lookback, and each displayed link's
activity state agrees with its session count. An empty or idle link is valid
when no sessions fall in the rolling window. It prints only
its own pass or fail line, never the page or the API's errors. If the Worker's
cron moves, update the verification hour in infra's `HOURLY_JOBS` table and the
11:10 the script checks against with it, keeping verification after the producer.

For a cutover that must prove particular assignments survived, dispatch
`verify-scheduled-insights.yml` after the 11:10 UTC cron with
`expected_action_ids` set to the preserved Supabase Action UUIDs. The check
reads private `runs/source-assignments.json` in memory and requires its
`capturedAt` to be from that scheduled run, both UUIDs in the assignment array,
and no configuration errors. It prints no source contents. After reviewing
that proof and the credential retirement, the same dispatch can set
`retire_legacy_credential` to delete only the unused
`PORTFOLIO_INSIGHTS_AIRTABLE_TOKEN` Worker secret. Keep the old Airtable records
recoverable; this step does not alter assignments or their state.

Read the result at **<https://insights.braininavat.dance>**, behind Cloudflare
Access. The Worker verifies the Access assertion itself — signature, audience,
expiry, and identity — rather than trusting that the edge applied the gate,
because the same Worker also answers on `workers.dev` and on the portfolio's
own hostnames, which no Access application covers. A hostname configured
without its team, audience or allowed identity serves nothing at all.

Nothing about the run is installed on a machine. The launchd job
`com.biv.portfolio-insights` and its installer were retired in BIV-527;
`npm run insights` is now a manual read, not the thing that keeps history
going. If that agent turns up still installed somewhere — it would spend 4 of
Clarity's 10 daily requests alongside the Worker's 4 — unload it by hand, since
the installer that knew how to is gone:

```sh
launchctl bootout "gui/$(id -u)/com.biv.portfolio-insights"
rm -f ~/Library/LaunchAgents/com.biv.portfolio-insights.plist
```

### What a deploy expects to already exist

`wrangler.main-preview.jsonc` names four things the deploy does not create. A
missing one fails the whole portfolio deploy, not just the dashboard, so
provision them before the first candidate that carries this config:

| Thing | Create it with |
| --- | --- |
| R2 bucket `biv-portfolio-insights` | `wrangler r2 bucket create biv-portfolio-insights`. Give it no public `r2.dev` URL and no custom domain — the Worker's Access gate would stop being the only way in |
| DNS record for `insights.braininavat.dance` | A proxied record on zone `braininavat.dance`, landing with its Access application so the hostname is never briefly public |
| Cloudflare Access application on that hostname | Self-hosted, allow `bradley@braininavat.dance`. Its audience tag becomes `PORTFOLIO_INSIGHTS_ACCESS_AUD` |
| The four Worker secrets | `wrangler secret put`, as above |

The deploy credential also needs `Workers Routes: Edit` on `braininavat.dance`,
not only on `bradleyberkman.com`: the Worker now has a route on both zones, and
a token scoped to one fails on the other.

Set or rotate the Worker's tokens with `wrangler secret put <NAME> --config
wrangler.main-preview.jsonc`: `CLOUDFLARE_API_TOKEN` (Account Analytics Read
plus Zone Analytics Read), `CLARITY_API_TOKEN`,
`PORTFOLIO_ASSIGNMENTS_READ_TOKEN` (dedicated assignment capability), and
`PORTFOLIO_INSIGHTS_ACCESS_AUD`, the Access application's audience tag.
`npm run setup:insights` sets up only Cloudflare and Clarity locally; the
assignment credential follows the reviewed cutover above. The Worker does not
read the Mac Keychain.

The first-party sink below exists to close exactly this gap. Until it is
activated, the report marks those sections unavailable rather than printing
zeros, and the signals can be read only in Clarity.

### The first-party sink (dormant)

The worker has a second sink for the same `portfolio_*` events: a Workers
Analytics Engine dataset it writes itself, which the SQL API can read from the
terminal. It ships **dormant** and nothing about it changes live behaviour
until the gate below is flipped in a deployed candidate.

**How it flows.** `trackPortfolioInsight` in `lib/portfolio-analytics.ts`
decides eligibility once — the `external` document marker, the public
hostname, and the stored analytics preference — and only then sends the
validated event to Clarity *and* posts the same `{ action, dimensions }` body, plus the tab's `session_id`,
to `POST /api/portfolio-insight` with `navigator.sendBeacon` (keepalive
`fetch` as the fallback). A visit Clarity would not hear from never reaches
the worker either; the `?analytics=off` enrollment excludes a browser from
both. The route (`app/api/portfolio-insight/route.ts`,
`lib/server/portfolio-insight-sink.ts`) re-validates the body with the same
rules, caps it at 2 KB and 8 dimensions, throttles by a hashed connecting
address through the `PORTFOLIO_INSIGHT_RATE_LIMITER` binding, and answers 204
whether it wrote, rejected, or is dormant, so the response never says which.

**The gate.** `PORTFOLIO_INSIGHT_EVENTS_SINK` in `wrangler.main-preview.jsonc`
is `"off"`. The worker writes only when it is exactly `"analytics-engine"` and
the `PORTFOLIO_INSIGHTS` dataset binding (`portfolio_insights`) is present.
Any other value, including a missing variable, is dormant;
`tests/main-preview-worker-config.test.mjs` fails if the committed value is
ever the live one. Dormant, the endpoint still answers 204 and reads nothing.

**What one row holds.** Fixed positions, empty string when a dimension is
absent:

| Column | Value |
| --- | --- |
| `blob1` | action (`entry`, `content_open`, `content_attention`, `evidence_open`, `guide_evidence`, `contact_action`) |
| `blob2` / `blob3` | `content_id` / `content_kind` |
| `blob4` | opaque `campaign` code, or empty for a direct visit |
| `blob5` | `contact_kind` on a contact action |
| `blob6` | source: `selection_source`, `entry_source` or `evidence_source` |
| `blob7` / `blob8` | target: `target_id` / `target_kind` on Guide navigation, `evidence_id` / `evidence_kind` on an evidence open |
| `blob9` | country, ISO 3166-1 alpha-2, from the edge's `cf.country` |
| `blob10` | device class derived from the user agent: `mobile`, `tablet`, `desktop`, `unknown` |
| `blob11` | schema version, `v2` (`v1` rows stop at this column) |
| `blob12` | `session_id`: a random id held in the tab's `sessionStorage`, one per tab |
| `blob13` | region code from `cf.regionCode` (at most 16 ASCII letters, digits, hyphens) |
| `blob14` | city from `cf.city` (letters, marks, digits, space, `.`, `'`, `-`; at most 96) |
| `blob15` | metro code from `cf.metroCode` when present (at most 16 ASCII letters and digits) |
| `double1` / `double2` | `active_seconds` / `completion_percent` on `content_attention` |
| `index1` | action |

No address, user agent string, cookie, referrer, URL, latitude, longitude,
postal code, colo or other `cf` property is written. City is the most specific
geography kept, and it is only where the network reports the request came
from; a VPN, mobile gateway or corporate network can move it. Region, city and
metro have no header fallback, and a value outside its shape is stored empty.
The session id is not a cookie and ends with the tab; a malformed one drops
the event. Content IDs, codes and session ids are the opaque values the client
already restricts to `[A-Za-z0-9._:-]`. Analytics Engine keeps rows for three months and samples
at high volume, which is why the report sums `_sample_interval` instead of
counting rows.

Because the session id ends with the tab, no source here identifies a person
across visits, and the report makes no new-versus-returning claim. It labels
country, region, city, and metro as the network location reported for this
request, never as where someone is or lives.

**Reading it.** `npm run insights` queries the dataset with the Cloudflare
token it already has. The Analytics Engine SQL API is documented as needing
**Account · Account Analytics · Read** — the same row Web Analytics uses, so a
token minted by `npm run setup:insights` needs no new permission (checked
against the Cloudflare docs for the SQL API and the Analytics Engine
get-started guide on 2026-09-11). If the query fails — no permission, or a
dataset that has never been written to, which the API reports as an error
rather than an empty table — the report prints a one-line "unavailable" note,
the same way the edge section does without Zone Analytics Read. An empty
window prints a one-line "no events" note. `--no-insights` skips the query.

The Reader attention rows need one caveat. Each snapshot is a running total
for one open of one item, published on a 15-second cadence and on blur, hide
and unload, so the report shows p50 and max active seconds and completion per
item and does not sum them.

**Activation** is a separate, approved change, in this order:

1. Confirm the deployed `/privacy` notice describes the sink. `privacy.p1`
   names the Cloudflare action records, the tab session ID, city-level
   network location, three-month and 180-day retention, and assigned-link
   codes. That copy landed in BIV-421 through the copy deck, separately from
   the code. Any later change to the row needs the notice changed first.
2. Set `PORTFOLIO_INSIGHT_EVENTS_SINK` to `"analytics-engine"` in
   `wrangler.main-preview.jsonc` and deploy that candidate through the usual
   approval. The config test that pins the dormant value is updated in the
   same change so the pin moves deliberately.
3. Run `npm run insights` the next day and confirm the "Portfolio signals
   (first-party)" section reads rows.

**Rollback.** Set `PORTFOLIO_INSIGHT_EVENTS_SINK` back to `"off"`, restore the
config test's dormant pin, and deploy. The endpoint keeps answering 204 and
writes nothing. Rows already written age out of Analytics Engine after three
months. Local raw copies follow the 180-day rule below.

### Quotas, retention, and why history.jsonl exists

- Clarity allows **10 API requests per project per day** and returns at most
  the last **3 days**. Each `npm run insights` spends 4, so two full runs a day
  is the sustainable rhythm; `--no-clarity` runs the Cloudflare half free.
- Cloudflare's free plan keeps roughly **10 days** of Web Analytics.
- Both sources therefore forget faster than a job search lasts. Every run
  appends an aggregate rollup to `history.jsonl` in the insight directory.
  That file is the only durable record of the launch curve, so run it on a
  rhythm rather than only when curious.

### Guide transcripts

Since BIV-544 the Worker keeps every Guide question and its answer, so the
dashboard can show what visitors ask. Bradley decided this on 2026-09-21.
Before that, nothing about a chat turn outlived the request except a sampled
`portfolio_chat_stream` log line. That line records no question text, and the
09-17 and 09-18 turns it should have covered were never kept.

**What one turn holds.** One JSON object per finished turn:

| Field | Value |
| --- | --- |
| `question` | What the visitor typed, trimmed, at most 600 characters |
| `answer` | The answer as it streamed, cut at 16,000 characters (`answerTruncated` says when) |
| `mode` | `portfolio`, `social`, `general`, or `none` when no answer was attempted |
| `outcome` | `answered`, `partial_answer`, `insufficient_evidence`, `provider_unavailable`, `aborted` |
| `citedEvidenceIds` | What the answer cited with `[E#]`: `node:<id>`, `thread:<id>`, `entity:…`. Not the grounding set, which is usually the whole portfolio |
| `sessionId` | The tab id the insight sink uses, so a conversation joins its journey |
| `country`, `regionCode`, `city`, `device` | The same coarse values the sink keeps |
| `capturedAt`, `requestId`, `durationMs` | When, which request, how long |

The record holds no address, user agent string, cookie, or chat identifier,
and not the earlier turns the Guide re-sends as context: each of those is
already its own record.

**Who is kept.** A turn is kept only when the Guide sends a tab id. It sends
one only for a visit the analytics consent allows, the same decision that
gates Clarity and the sink. So a browser enrolled with `?analytics=off`, one
that opted out on `/privacy`, a preview page, and a non-public hostname are
never kept. Bradley's own enrolled browsers therefore never show up here.

**Where and how long.** In the private bucket `biv-portfolio-insights` under
`chat/YYYY-MM-DD/`, beside the run records under `runs/`. The only reader is
the Access-gated insights dashboard. After writing the dashboard, the daily
run deletes whole days by prefix, without opening a record. It deletes each day
once that day is more than 88 days old, so no turn reaches 90 days whenever in
the day the run fires. `/privacy` says all of this.

**The gate.** `PORTFOLIO_CHAT_TRANSCRIPTS` in `wrangler.main-preview.jsonc` is
`"r2"`. Any other value, or no `PORTFOLIO_INSIGHTS_STORE` binding, turns
keeping off without touching the chat itself. The write is handed to the
Worker's `waitUntil` and never awaited by the stream, so a failed, slow, or
stalled write never affects the visitor's answer: the stream closes as soon
as the answer is done. To stop keeping transcripts, remove the value and deploy. To delete
what is already kept, delete the `chat/` prefix in the bucket.

**Reading them.** The dashboard's **Chat** section, between Journeys and
Audience, shows counts, modes, outcomes, the content answers cited, and
each conversation with its questions and folded answers. A local
`npm run insights` has no access to the bucket, so its Chat section says
transcripts are unavailable and points at the dashboard. `history.jsonl`
keeps only the count (`chatTurns`), never text.

### The Guide's log events

Each Guide request also writes one structured log line: `portfolio_chat_stream`
when it finishes, or `portfolio_chat_preflight` when it is refused before
answering. The line holds the outcome, the duration, the answer's length, and
`citedEvidenceIds`. It holds no question or answer text, so it is for
operations, not for reading what was asked; the transcripts above are for that.
Workers Logs keeps them for seven days, and nothing samples them on the way in
(the Worker's head sampling rate is 1).

Read them with:

```sh
npm run chat:logs              # last 7 days, one line per event
npm run chat:logs -- --days 2 --json
```

Don't read them with one wide query. The Workers Logs query API samples its
*answer* when a window holds many rows, and reports how hard in
`statistics.abr_level`: 1 means every row, 10 means one in ten, 100 means one
in a hundred. A seven-day query on 2026-09-21 came back at 100 and returned 3
of about 100 chat requests, which read as though the chat was never logging.
`chat:logs` asks in six-hour slices and splits any slice that still comes back
sampled. It warns about any slice it could not get unsampled rather than
dropping it silently. The dashboard's query builder samples the same way, so
narrow the time range there before concluding something is missing.

It reads a read-only Workers Observability token from
`CLOUDFLARE_OBSERVABILITY_TOKEN` or the Keychain entry
`biv-cloudflare-observability` / `read-token`.

### Where records are kept, and for how long

A run keeps the same set of records wherever it runs; only the place differs.
The scheduled Worker keeps them as objects in the private R2 bucket
`biv-portfolio-insights` under `runs/`, readable only through that Worker's
binding — the bucket has no public and no custom domain. A local
`npm run insights` keeps them in
`~/Library/Application Support/biv/portfolio-insights/` unless
`PORTFOLIO_INSIGHTS_DIR` is set, so every local run shares one history and one
prune. That directory is mode `0700`, and every file in it is mode `0600`,
written to a temporary name and renamed into place.

The two sets are separate. A local run does not append to the Worker's history
and cannot see it; the Worker's history is the durable one.

What the records are, what each one holds, and when it is deleted lives in
`scripts/portfolio-insights-records.mjs`, which both backends share, so the
180-day raw-event boundary has one owner rather than a copy per runtime.

Manual runs used to write to `<checkout>/.context/insights/`. Nothing writes
there now, and nothing prunes it. Earlier runs left only aggregate history,
`dashboard.html`, and `snapshot-*.json` there. If any `raw-events-*.json`
exist in a checkout's `.context/insights/`, delete them once:

```sh
rm -f <checkout>/.context/insights/raw-events-*.json
```

The rest of that directory can be deleted by hand once any history you want
has been copied.

| File | Holds | Kept |
| --- | --- | --- |
| `source-clarity.json`, `source-cloudflare.json`, `source-insights.json`, `source-assignments.json` | `{ capturedAt, value }`: the last response from that source that parsed. After a Supabase configuration error, `source-assignments.json` holds `{ capturedAt, value: null, configurationErrors }` instead | Until a later run parses a new one |
| `raw-events-<timestamp>.json` | One run's event-level Analytics Engine rows, the window they cover, and whether the read hit its row cap | Until the window it covers began 180 days ago (files without a recorded window: the file-name timestamp) |
| `history.jsonl` | One aggregate rollup per run, with no names or event sequences | Indefinitely |
| `dashboard.html` | The latest dashboard | Replaced by each run |

`source-assignments.json` and `dashboard.html` contain recipient names and
companies. Do not commit, copy, or upload them, and do not give the R2 bucket
a public or custom domain: the Worker's Access gate would no longer be the
only way in.

Each dashboard section shows its source's state:

- **fresh**: this run fetched and parsed it.
- **stale**: this run failed, so the section shows the last-known-good
  snapshot with its `capturedAt` time. A failed or unparsable fetch never
  touches the snapshot file.
- **unavailable**: no run has ever succeeded. The section says so and never
  shows zero.

A run is partial rather than failed when some sources answer and others do
not:

- Each source resolves on its own. Clarity's `429`, a Cloudflare error, or an
  Supabase outage shows that source's saved value as stale.
- `--no-clarity`, `--no-cloudflare`, and `--no-insights` skip the request and
  show the saved value. `--no-assignments` is different: it renders with no
  identity at all and ignores the saved Supabase copy.
- A Supabase configuration error (a duplicate or malformed code, or an invalid
  assignment projection) replaces the saved copy
  with the errors, so neither a rebuild nor a later Supabase outage can bring
  cached names back. Every link stays unattributed until a run reads Supabase
  cleanly, and the anonymous analytics still render.
- The aggregate Analytics Engine counts and the event-level read are
  separate. If only the event read fails, the counts survive and the journeys
  come from the newest `raw-events-*.json` within 180 days, marked stale with their capture time. Stale journeys produce
  no findings; only this run's Clarity and Cloudflare findings appear. If
  the sink is unreachable or not activated, the dashboard names the missing
  capability and still shows Clarity and Cloudflare.
- The history row records only what this run measured. A stale or missing
  source is `null`, and journeys are recorded as `unavailable`, never as zero
  sessions.
- The run exits non-zero only when no source, current or saved, can fill a
  dashboard.

`npm run insights:dashboard` (`--dashboard --no-cloudflare --no-clarity`)
calls no source. It rebuilds the page from the saved snapshots and the newest
raw events, and records no history row. Runs from before the
source-wise files wrote `snapshot-*.json` beside the history. Nothing reads
those files now, and they can be deleted by hand.

Pruning runs last, after the history row and the dashboard are both written,
so an aborted run never loses raw events it has not yet summarised. It deletes
only `raw-events-*.json` files whose window began more than 180 days ago, and
the stale fallback never reads such a file or any event older than 180 days.
Source snapshots and aggregate history are never pruned.

The scheduled run holds the three read-only source tokens, the board service
binding, and write access to its own R2 prefix. Source requests are read-only.
A local run uses the same source tokens plus the existing board Access
credentials described above, and writes only inside its own directory.

### Assigned-link attribution

The report matches each event's campaign code to the Action whose
`portfolio_campaign_code` equals it. A matched row reads
"Activity from <name>'s assigned link" and never "<name> visited" or
"<name> read". A link can be forwarded, opened by a mail scanner, or used on
a shared device, so a code identifies the assignment, not the person holding
the browser.

Assigned links read further back than the report's window: a second query
reads every campaign-coded event from the last 90 days, as far back as
Analytics Engine keeps rows, so a link opened weeks ago still shows until
Bradley follows up. The rest of the report stays on its window, and the
section says which span its links cover. When that read fails or fills its
row cap, the links fall back to the window's sessions.

- A code no Action carries stays anonymous and is not an error. Analytics
  Engine keeps events for three months, so a deleted test Action or an old
  link leaves its code behind that long. What changed says so in one line, for
  example "3 tab sessions came from a link that is not in Supabase, kept
  anonymous: smoke-7de62efc", and the terminal lead says the same sentence.
  Nothing needs fixing; delete nothing to make it go away.
- An Action with a code but no Person shows as unassigned outreach.
- Duplicate or malformed codes in Supabase turn the whole Supabase source into
  a configuration error. The report never guesses which Action a shared code
  belongs to, and no activity is attributed until the codes are fixed.

To recover from a configuration error (a malformed or duplicate code, or an
invalid assignment projection; an unmapped event code needs no recovery):

1. Inspect the job-search assignment projection and its schema. Supabase
   constrains `portfolio_campaign_code` to be unique and match
   `[a-z0-9][a-z0-9_-]{5,63}`; each Action has at most one Person, Job and
   Company foreign key. Repair the source of the invalid projection in
   job-search rather than editing cached identities or reminting codes.
2. In the job-search repository, run `npm run live -- portfolio-assignments`
   with the dedicated read credential and existing local Access credentials.
3. Run `npm run insights` again and confirm the Supabase source reads fresh.

### Observe in Clarity

Clarity documents no URL that carries filters. Share links exist only on the
Recordings and Heatmaps pages, are created by hand, and have no documented
format ([Share Clarity](https://learn.microsoft.com/en-us/clarity/setup-and-installation/share-clarity)).
Segments have no documented URL either
([Segments](https://learn.microsoft.com/en-us/clarity/filters/clarity-segments)).
The dashboard's Clarity controls therefore open the project at
`https://clarity.microsoft.com/projects/view/yatoiqtrjm/` and print the
values to enter. The report builds no Clarity query parameters.

In the project
([Filters](https://learn.microsoft.com/en-us/clarity/filters/clarity-filters),
[Custom tags](https://learn.microsoft.com/en-us/clarity/filters/custom-tags)):

1. For a link or a story, open Filters → Custom tags, choose
   `portfolio_campaign` or `portfolio_content_id`, pick the value the
   dashboard printed, and Apply.
2. For a city, open Filters → User info → Location, choose Country/Region,
   then State, then City, and Apply.
3. For a heatmap, set the device first. Then open Heatmaps, choose the page
   URL, select View Heatmap, and pick Click, Scroll, or Attention under
   Heatmaps types.
4. For recordings, open Recordings with the same filters applied.

For a campaign worth watching over weeks, save the step 1 filter as a
Segment so it is one click next time.

## Being found by search

`/sitemap.xml` is generated from the same page inventory as the share
metadata, so a new record or theme is listed the moment it is authored, and
`/robots.txt` points at it while disallowing the supporting surfaces the
worker already marks `noindex`. Cloudflare prepends its content-signal
comments to `robots.txt` at the edge; that block carries no directives and
does not change what crawlers may do.

Registering the site in Google Search Console and submitting the sitemap is a
dashboard step for Bradley. Until then Googlebot's crawl requests in the edge
report are the only evidence of search interest, and search referrals in the
Cloudflare and Clarity source tables are the only evidence of search traffic.

## Verify Clarity's own consent settings

The code controls two of the three settings that decide what Clarity stores.
The third lives in the Clarity dashboard and has to be read there before
launch, then recorded against the reviewed `/privacy` notice.

| Setting | Where it lives | Value |
| --- | --- | --- |
| `ad_Storage` | `setPrivacySafeReplayConsent` | Always `denied`. Never used for advertising. |
| `analytics_Storage` | The stored browser preference | `granted` or `denied` when one is saved; not sent when none is. |
| Clarity's own cookies | Clarity project `yatoiqtrjm`, Settings → Setup → Advanced settings | **Off** since 2026-09-08, so Consent Mode is on. |

The third row decides what a first visit does before any preference exists.
The toggle reads the other way round from the behaviour: **Cookies off** is
what turns Consent Mode on, so Clarity waits for a `granted` before setting
`_clck` or `_clsk`. That is the state this project is in, which is why the
reviewed `/privacy` notice — which describes the preference this site stores,
not identifiers Clarity sets for itself — is accurate as written. The cost is
that recordings are not linked into multi-page sessions until a visitor opts
in. If anyone turns that toggle back on, the notice needs a sentence about
Clarity's cookies, and that copy change goes to Bradley through the copy deck.

Leave Clarity's Google Analytics, Google Ads and Microsoft Ads integrations
unconnected. Each adds a processor and cookies the reviewed notice does not
describe, and none of them answers a question Cloudflare's edge analytics and
Clarity do not already answer.

## Activation boundary

Analytics fails closed. Clarity starts only when an eligible public document
has `data-portfolio-analytics-context="external"` on its root element. A
missing marker keeps it dormant.

`worker/public-portfolio.ts` writes the `external` marker, and only when the
request host is `bradleyberkman.com` or `www.bradleyberkman.com`. Local
development, `workers.dev` previews, and supporting routes are all excluded by
that rule, so no build carries the marker by itself. (Before PER-16 this was
also conditioned on `PORTFOLIO_MAIN_PREVIEW_PASSWORD_REQUIRED`; that gate no
longer exists.)
