# Leaderboard proxy

`vps.kodub.com` only answers requests whose `Origin` header is one of Kodub's
own sites, and it never returns CORS headers, so the browser cannot call it
directly. `proxy/src/worker.js` sits in front of it: it forwards the request
with an accepted `Origin` and returns the response with CORS headers attached.

Leaderboard reads are not passed through untouched. Anything the page receives
can be read in the browser's network panel (disable-devtool is easy to get
around), so everything that has to stay hidden is removed in the Worker,
before it reaches the browser:

- **Banned players** are dropped from every leaderboard, from standings, and
  from the player count. Ranks close up behind them, across pages too.
- **The week in progress** (`CURRENT_WEEK` and later): other players' times,
  recording ids and user ids are never sent. Names and ranks still are. A
  player sees their own time only by sending their `userToken` — the
  `userTokenHash` the game normally sends is public (it is every entry's
  `userId`), so on its own it can't be trusted to mean "me".
- **Opening the proxy in a tab** (for example from the network panel), or
  calling it from any other site, gets `403`.

## Why it is a separate Worker

The site is served by **GitHub Pages**, which serves static files only and
cannot run a Worker. So the proxy deploys on its own Cloudflare hostname and the
site calls it cross-origin.

    brinleyww.github.io/notsoweeklyshorts/   ->  static site (GitHub Pages)
    notweeklyshorts.github.io/               ->  the same site, from a fork
    <worker>.workers.dev/v6/*               ->  this proxy  ->  vps.kodub.com

Every address the site is served from must be listed in `ALLOWED_ORIGINS`.
The proxy answers any other site with `403`, so a new address's leaderboards
fail to load until it is added and the Worker is deployed.

## Deploy

    cd proxy
    npx wrangler login      # your Cloudflare account
    npx wrangler deploy

Deploy the Worker **before** pushing a site change that relies on it. The
Worker works with the old page; the new page needs the new Worker (the ban
list no longer lives in the page).

Wrangler prints the deployed URL. It goes in `mod/nsws_config.js`, **with a trailing
slash**:

    window.__nswsApiBase = "https://nsws-api.bringleyww.workers.dev/";

The hostname is also in the policy in `index.html` (see "Content security policy").

## Every new week

When a new week goes live in `main.bundle.js`, set `CURRENT_WEEK` in
`proxy/wrangler.toml` to its number and deploy the Worker. Until you do, the
previous week's times stay hidden too.

The first time the Worker serves a week as `CURRENT_WEEK`, it saves that moment in
KV (`week-start:<N>`) as the week's release, for the medal times below. Deploy
the Worker when the week actually goes live, not days before.

## Medal times

Weeks 1 to 13 take their Author Time from one player's run (`BENCHMARK_NICKNAME`
and its overrides in `main.bundle.js`), with Gold, Silver and Bronze 5%, 10% and
20% slower. The page works those out itself. That never changes for them.

From week 14 (`MEDAL_FORMULA_FROM_WEEK` in `src/worker.js` and in
`main.bundle.js`) the Worker sets them and adds `medals` to every board read
(`version=0.6.2`, `onlyVerified=false`): `{frames: [author, gold, silver,
bronze]}`, or `null` when there are none yet.

- **First day** (24 hours from `week-start:<N>`, and before the Worker serves
  the week at all): the owner's run (`OWNER_USER_IDS`, Cookedbyapringle) is the
  Author Time, with the old 5/10/20% steps (`author: true`). No owner run, no
  medals.
- **After that, retaken once a day:** on day N (N x 24 hours after the
  release), the first board read on which the track has 30 players (after the
  outliers below) retakes the medal times, and they hold for the rest of that
  day. A retake never makes a medal slower than the day before's (each is the
  faster of the two), so they only get harder through the week. Until a track
  first reaches 30 players the owner's times stay; on a day it can't be retaken,
  the last times stay. Each medal is the time at a share of the board as players see it
  (bans and anti-cheat hides taken out), after dropping runs far slower than
  most: anything over Q3 x (Q3/Q1)^1.5 (a Tukey fence on log times; about 8% of
  runs on weeks 2-12, `left` in the saved value). Author top 5%, Gold top 15%,
  Silver top 35%, Bronze top 75% of what is left. That is about 5% / 10% / 20% /
  40% of players holding each one, twice as many each step down, and a quarter
  with none. The Author Time is never the record itself (rank 2 at least).
- Saved in KV as `medals:<week>:<trackId>` (`{frames, day, players, left,
  setAt}`). Not retaken from a board read only in part or while the anti-cheat
  is on its fallback verdicts. Before retaking them, an instance rereads KV; an
  instance that retook them itself checks KV once more later, and the value KV
  holds wins unless it is from an earlier day. To redo a track's times, delete
  its key (that also drops the never-slower floor).
- Once the week ends, its medal times are never worked out again: the last saved
  times are kept for good, and a track that never reached 30 players keeps the
  owner's times.
- The page keeps the best medal a player has earned on these weeks, so a faster
  board never takes one away. It shows the Author Time to the thousandth and the
  others to the hundredth, rounded up (so the run a cutoff came from still
  earns it).

The Holiday Campaign (week 1225) is on the same rules, with its own start as the release and its own end
("Holiday Campaign" below).

Four times on the board of a week in progress (the times at those ranks) are
public through this, once a day. Nothing says whose they are.

To test: `../medal-test/` (`upstream.mjs` fake Kodub, `runw.sh <current week>`,
`q.mjs <week> <hex char>`, `page.mjs` in headless Chrome on CDP 9471 with
`serve.js`). Move a week's release with `wrangler kv key put "week-start:14"
<ms> --binding FALLBACK --local --persist-to ../state` and restart wrangler.

## Keeping times off Kodub (`TRACK_SALT`)

The track ids are in `main.bundle.js`, and Kodub's API is public: anyone can
put a track id into another proxy (ptproxy.cwcinc.dev still works) and read
every time on it. The Worker can't stop that for runs stored under the real
track id.

So, once the `TRACK_SALT` secret is set, runs on weeks `>= HIDDEN_FROM_WEEK`
are stored on Kodub under a track id derived from that secret, which only the
Worker can work out. Reads show those runs merged with any runs already stored
under the real id, so nothing disappears when you switch it on.

    cd proxy
    npx wrangler secret put TRACK_SALT     # paste a long random string

- Runs set before the salt was switched on are still readable on Kodub under
  the real id. Only runs from then on are hidden.
- Never change `TRACK_SALT`, raise `HIDDEN_FROM_WEEK` or renumber a week once
  runs exist. Runs stored under the old ids would stop showing. Keep a copy of
  the salt somewhere safe.
- Hidden runs don't show on Kodub's own leaderboards (or through any other
  proxy), and Kodub's verifiers can't reach them, so they stay "pending". Your
  site shows unverified runs anyway, so nothing changes there.

## Configuration

`proxy/wrangler.toml`, under `[vars]`:

| Var                | Purpose                                                        |
| ------------------ | -------------------------------------------------------------- |
| `UPSTREAM`         | Where requests are forwarded (`https://vps.kodub.com`)         |
| `UPSTREAM_ORIGIN`  | The `Origin` value upstream will accept                        |
| `ALLOWED_ORIGINS`  | Sites allowed to call the proxy (`https://` + host, no path)   |
| `BANNED_NICKNAMES` | Removed from leaderboards and standings (not case-sensitive)   |
| `CURRENT_WEEK`     | Week in progress; its runs and later weeks' runs are secret    |
| `PUBLIC_NICKNAMES` | Times left visible during the week (the medals' Author Time)   |
| `HIDDEN_FROM_WEEK` | First week stored under secret track ids (needs `TRACK_SALT`)  |
| `OWNER_KEY_HASHES` | The owner, the only one who gets past any restriction (below) |
| `OWNER_USER_IDS`   | The owner's public userId; their runs always show            |
| `SHARE_SITE`       | Where a shared cup link sends the player (`/c/<code>`)         |

`PUBLIC_NICKNAMES` has to match `BENCHMARK_NICKNAME` and
`BENCHMARK_NICKNAME_WEEK_OVERRIDES` in `main.bundle.js`, or current-week medals
show "Couldn't check medal".

Vars can also be edited in the Cloudflare dashboard (Worker → Settings →
Variables), but the next `wrangler deploy` puts back what is in the file.

## Owner access

The owner's private token (the "owner key") is the only thing that gets past the
proxy's restrictions, and nobody else gets any exception. With it:

- Every run on the week in progress comes back in full (times and recordings), and
  the page stops showing them as "SECRET".
- The proxy works from any site or tool, and from a tab. The key counts when it is
  the `userToken` of a read or an upload, or when it is added to any request as
  `?nswsOwner=<key>` (removed before anything is sent to Kodub).
- The owner's uploads skip the anti-cheat replay, and runs by the owner's account
  (`OWNER_USER_IDS`) always show, wherever they were uploaded from.
- The traffic dashboard and the anti-cheat controls open.

`OWNER_KEY_HASHES` holds `sha256("nsws-owner:" + token)`, never the token itself. The
plain `sha256(token)` is the public `userId` on every leaderboard entry, so it is
only used to recognise the owner's runs, never as proof of the key. To change the
owner, compute the new hash, put it in `OWNER_KEY_HASHES` and in `OWNER_HASH` in
`mod/nsws_traffic.js`, set `OWNER_USER_IDS` to the new `sha256(token)`, deploy the
Worker, then push the site:

    node -e "console.log(require('crypto').createHash('sha256').update('nsws-owner:' + process.argv[1]).digest('hex'))" <token>

## Site traffic (Race Control)

`mod/nsws_traffic.js` runs on every page. It sends a small "beat" to
`/nsws/beat` when the site opens, every minute while the tab is shown, and when
the page closes; a hidden tab sends nothing. A beat carries a random session id
(one per tab), a random visitor id kept in `localStorage` (`nsws_visitor`, so all
tabs of one browser on one site share it; each site has its own `localStorage`),
an account key (`a`, the first half of `sha256("nsws-online:" + token)`), the
nickname, what the player is doing, and counts
of races, finishes, uploads and so on. It never carries the account token. The
Worker adds a coarse country, device, system and browser, and stores everything in
one SQLite Durable Object, `TrafficStats` (`proxy/src/traffic.js`). IP addresses
are only held in memory to cap new sessions at 120 per address per hour; they are
never stored, only a hash on each session for IP bans ("IP bans"). The reply to a beat is `{"online": n, "away": m, "nv": s, ...}`; the
chat window shows "n online".

- **Online counts people, not tabs.** `TrafficStats` groups its live sessions by
  visitor id and by account key (`personOf`): all tabs of one browser count as one
  person, and so does one account open in several browsers, on several devices or on
  both sites. Pages from before the account key (an unsynced fork) count per browser.
  A person with a tab
  whose beats come on time is active. A person whose tabs are all hidden past their
  promised beat is away: still online, and counted in `away`, until each tab says
  goodbye on close, however long it stays hidden. A tab that dies without a goodbye
  (a phone closing a frozen tab, a crash) stays until `TrafficStats` restarts, and a
  restart only brings back tabs opened in the last 3 hours (`RESTORE_MS`); older hidden
  ones come back when they are shown again. Race Control's
  "Online now", the last-3-hours chart, the peaks and an announcement's "online when
  sent" use the same count. Its live list has one row per person (the active tab
  that beat last, "N tabs" when there are several, on the site since the earliest
  tab opened); the visitor id and account key never reach the panel.
- **Runtime and the beat budget count tabs.** Every shown tab beats and adds its own
  runtime, and `activeTabs` is per tab. Past 20 shown tabs
  (`BEAT_BUDGET_PER_MIN`), `nv` stretches every tab's gap, to at most 15 minutes
  (`MAX_VISIBLE_GAP_S`), so the whole site stays near 20 beats a minute.
- **The all-time odometer counts people, away ones too.** Each beat credits the time
  since the last one, for the people that beat reported (`onlineCredit`,
  `buckets.online_s`). A restart picks up from `credit_at` and `credit_people` on the
  newest bucket, which the beat writes anyway, so they add no row. A gap with no beats
  credits at most 3 hours (`RESTORE_MS`), so an outage can't add much. Time before
  2026-10-30's fix was mostly lost, because each restart started the count over; it
  isn't restored.
- Once the live sessions are in memory, all of this is worked out there, with no
  extra rows read or written.
- **What a wake costs.** Production drops this object from memory after about 10 idle
  seconds, so at a few beats a minute nearly every beat wakes it. A wake reads one row:
  the newest announcement, the only one that can be live, since a new one stops the one
  before. The first call that needs the counts then reads the newest bucket, one row
  (`restoreLive`); alarms and votes never ask. Every beat leaves the live list on that
  row as JSON (`buckets.live`), since it writes the row anyway, and the first beat in a
  new bucket clears the old bucket's list. That is about 190 characters per session
  (11 KB at 60 sessions, 56 KB at 300). Over 500,000 characters (about 3,200 sessions),
  or if the list is missing or older than the row's `credit_at`, a wake reads the
  sessions through the partial index `sessions_open` instead, one row each. A beat reads
  one more row for the newest minute, and the last-3-hours chart is read only when Race
  Control asks (up to 180 rows per load). `ended` is only set when it changes, because
  setting it rewrites the index entry, which would be one more row written per beat.
  Measured in `workerd` (`cursor.rowsRead`) on simulated traffic, wakes included, before
  any of this -> now: 131 -> 7 rows read per beat at 2-3 tabs, 95 -> 4 at about 8 tabs,
  18 -> 3 at 60 tabs. A beat itself still writes the same rows. Opens and goodbyes write
  one index row more, and the first beat in a new bucket writes up to two extra rows
  (at most 288 a day).
- **What Race Control's charts cost.** A UTC day that ended over 4 hours ago (`SETTLE_MS`) is packed into the table `packed`
  the first time a chart needs it: one row (more past 400,000 characters) for its buckets, one for its sessions, one
  for its track counts. All-time totals and the busiest day are saved in `meta` up to the last finished day. So a load
  reads the open days and a row or so for each older day. Before, every load scanned all buckets
  several times and counted every visitor (about 88,000 rows on 2027-01-01). A beat from a tab opened on a packed day
  drops that day's sessions, and the next load packs them again. The first load after the deploy packs every
  bucket day and the sessions in its range, so it costs about as much as one load did before.

`/nsws/stats`, `/nsws/live` and `/nsws/anticheat*` answer only the owner: the request
body must hold the owner key (see "Owner access"). The page checks the same hash
(in `nsws_traffic.js`) before showing the "Race Control" button and loading
`mod/nsws_owner.js`.

On the Workers Free plan each beat is one Worker request and one Durable Object
request, with about two SQLite rows written. That is roughly 1,440 beats a day
for each player who keeps the site open, so the free limits (100,000 requests
and 100,000 rows written a day) cover about 30 players online around the clock.
Hours played add one row written per beat (`play_due`), one call to `Accounts` every
5 minutes, and two rows written per active player per call.

`proxy/src/worker.js`:

- `ALLOWED_PREFIXES` — only `/v6/` is forwarded, so the Worker cannot be used as
  an open relay to arbitrary hosts.
- `CACHE_TTL` — edge cache for passed-through endpoints (recordings). Leaderboard
  reads are rebuilt per caller and never shared between players; each Worker
  instance keeps the raw boards for 10 seconds.

## Anti-cheat

Every Not So Weekly Shorts board (any request carrying `nswsWeek`) only shows runs
that pass two checks:

- **The run really finishes.** The Worker replays the run's inputs through the
  game's own physics (`proxy/src/sim/`, built from `simulation_worker.bundle.js`,
  the same code Kodub's verifiers run). The car has to pass every checkpoint and
  cross the finish on exactly the frame the run claims. A replay takes about
  0.1-0.3 s.
- **It came through this proxy.** Kodub's API is public, so anyone can upload to
  a track id directly. A run the proxy didn't let through is hidden.

The owner skips both checks (see "Owner access").

How it works (`proxy/src/anticheat.js`):

- **Uploads** are replayed before they are sent on. One that fails gets `422` and
  never reaches Kodub. The game then shows "This run failed the anti-cheat check".
  The same run sent again is refused without replaying it.
- **Runs already on a board** the first time the Worker sees that board after the
  anti-cheat is deployed count as legacy. They stay visible while each one is
  replayed once in the background (a few per second), and any that fail are
  hidden. Everything uploaded later has to come through the proxy.
- Hidden runs are dropped the same way banned players are: ranks close up and the
  player count leaves them out. A player still gets their own entry back, so the
  game doesn't keep uploading it.
- The owner dashboard's **Anti-cheat** tab lists rejected uploads and hidden runs,
  and has an **Allow** button for a run you know is fine.

**Tracks have to be synced.** The Worker can't decrypt the `.track` files, so the
owner's game sends each track's physics data (`window.__nswsTrackCheckData`). That
happens automatically a few seconds after the owner opens the site, for any track
the Worker doesn't have yet. Until a track is synced, its uploads are accepted but
stay hidden until they can be replayed. After changing a track that is already
live, use **Re-send all tracks** on the Anti-cheat tab.

**Rebuilding the physics.** `proxy/src/sim/` is generated; don't edit it by hand. If
the game's simulation ever changes, rebuild it with `node proxy/tools/build-sim.js`.
`init.bin` (the game's physics meshes) only changes with the game's 3D models. To
rebuild it, capture the non-realtime `Init` message the game posts to
`simulation_worker.bundle.js`, save it as JSON (typed arrays as plain arrays), and
pass that file to the build script.

**Why not lock the proxy to one page's path?** The proxy already answers only
`https://brinleyww.github.io` and `https://notweeklyshorts.github.io` (see
`ALLOWED_ORIGINS`), and only their owners can publish pages there. A browser sends
only the site, not the page path, on these requests, so a path check would need the
Referer header. Privacy tools strip that, so real players would be blocked. Nothing
outside a browser has to tell the truth about any header, which is why the checks
above are done on the run itself.

**Suspicious runs.** A TAS run replays fine, so the checks above can't catch one. `proxy/src/inputflags.js`
reads a run's key presses and stores why they look machine-made in `runs.flags` (NULL = not flagged, "" = the
owner cleared it). A run is flagged for 3+ presses under 10 ms, more than 15 key changes a second, or 40%+ of
20+ presses the same length. The reset key doesn't count, since Royale tracks press it for a few ms on every run.
On 2,200 real runs from weeks 1-10, 2 were flagged. Careful edits that only move a press by a few ms set off nothing.
A player's first finish on a track is never flagged (no earlier run of theirs on that track in `runs`): no tries and
little driving time are normal then. That lookup only happens for a run that set off a rule, so clean uploads read nothing
more. Flags already on first runs were cleared once when the Durable Object started (`first-run-flags-1`).

**Steering wheel runs.** The page turns a wheel's angle into quick presses of left and right (`mod/nsws_wheel.js`), which
look like a macro. So those runs carry the wheel's angles in the recording, as one more channel after the Rocket League ones
(main.bundle.js `wheelChannel`; the physics and older readers ignore it). `proxy/src/wheel.js` checks that the presses follow
the angles. If they do, the macro and input checks leave the steering keys out, and still judge throttle and brake. If they
don't, everything is judged as usual. Week uploads with a wheel are kept in the `wheel_runs` table, and only the owner's
board replies carry `wheel` (ids on that page), shown as a wheel mark. **Deploy the Worker before the site**: the old Worker
would refuse or flag wheel runs as macros.

**Steering stick runs.** A controller's stick bound to both Turn left and Turn right taps the same way (Stick steering in
`mod/nsws_gamepad.js`), and is saved in the same channel as a wheel whose full steering is 501 (`STICK_FULL`; wheel
settings move in tens, so none can be 501). It is checked exactly as a wheel is. `wheel_runs.stick` is 1 for these, and the
owner's board replies carry them as `stick` instead of `wheel`, shown as a Stick mark.

Flags hide nothing. Race Control's Anti-cheat tab lists them under Suspicious runs, and Clear removes a flag. New
uploads are flagged at upload; "Scan older runs" goes through the rest 40 at a time (5 Kodub reads at once, since
Kodub refuses 12 ids in one `/v6/recordings` read). A step is one Worker request, one Durable Object request, up to 5
Kodub reads, about 41 row reads and 1 row write plus 2 per run it flags; the place is kept in DO storage, and one press
stops after 500 steps. A clean upload adds no row reads or writes, a flagged one adds two writes. An owner board read
adds one Durable Object request and reads only the flagged rows on that track; other players' board reads add nothing.
A leaderboard reply carries `flagged` (ids on that page) only when the caller holds the owner key, and only then does the page
show its "Only you can see this" notice and red Flagged rows. Everyone else's reply has neither, so it can't be
read from the network panel.

**Check run.** Owner only: a Check button on every leaderboard row (it only appears once `__nswsOwner.check()` passes)
and in Race Control's Anti-cheat tab (Find a run, Hidden from the boards). It opens one sheet (`checkRun` in
`mod/nsws_owner.js`, `POST /nsws/anticheat/inspect`): driving time and attempts since the player's last PB on that
track, time and site time between PBs, total site time and WRs, gaps to the next place and first place, input habits
from the recording, rejected and hidden counts, other names, and their runs on the track. Flags point things out and
do nothing by themselves. Hide, Ban from track and Export inputs are on the sheet.

- **Driving time** is the page's word (`__nswsTraffic.drive`, `drivePb`, `driveTag`, sent as `nswsDriven` + `nswsTries` with a
  PB), so a cheat could fake it; `runs.played_s` (the server's total site time at upload) is the cross-check. Only runs
  uploaded after this shipped have them. The counter only runs while a race timer is running.
- **The flag limits** come from the top 40 runs on 11 boards: ordinary runs had at most 9.8 key changes a second and
  25% of presses one length, TAS and AI runs 22-360 a second and 51-92%. One ordinary run of ~400 had 3+ presses under 10 ms.

**Hiding a run.** Kodub keeps only a player's best and deletes the recording of a run they beat (checked on the live
Arx Lucida board: both beaten runs came back null). So a hidden run stays on Kodub as their best, and the proxy shows
their earlier PB in its place:

- `run_recordings` keeps the last 50 uploads per player per track; `runs` has the times of everything since v7.15.
- `reverts` (track, player) holds `hidden_id`, the run Kodub still has, and `run_id`, their best run left. `applyReverts`
  swaps the board entry, with `reverted: true` and id `REVERT_ID_BASE` (2^48) + run id; `/v6/recordings` answers those
  ids from `run_recordings`. Only runs standing in on a board are served, since the rest of the table has the live week's runs.
- **Recordings before this shipped are gone**, so an older PB comes back as a time with `noReplay: true`: the row can't be picked
  as a ghost, and the player's device drops its copy of the hidden run.
- **No earlier PB:** `run_id` is NULL, the run is simply off the board, and the player's entry says `cleared`.
- **Their device** follows: `syncRecord` replaces the local PB with the reverted one (`reverted`), or forgets it (`noReplay`,
  `cleared`), so it stops re-uploading the hidden run and a slower new time counts as a PB.
- **A run that doesn't beat the hidden one** would be dropped by Kodub, so `heldRun` keeps it here (id from `HELD_RUN_BASE`) if it beats
  their current time, and it never reaches Kodub. Beating the hidden run is a normal upload and ends the revert.
- **Allow** undoes a hide. `/nsws/anticheat/hide` and `/approve` save the KV snapshot at once; other Worker instances catch up
  within `SNAPSHOT_TTL_MS` (5 minutes). The owner's own runs can't be hidden: they skip the anti-cheat and set medal times.
- An ended week's locked standings come from `tracks/community/standings/week<N>.json`, which this doesn't change. Edit the file by hand.

**Track bans.** `track_bans` (track, player id, not name), `/nsws/anticheat/ban`: all their runs on that track stay off its board
under any nickname, new ones too. Uploads are still accepted, like other hidden runs. Race Control lists them with Lift ban.

**Input export.** `Recording.inputsText()` in `main.bundle.js` gives the TAS tool's text, one `frame,keys` line per change
(w a s d r). Rocket League channels follow as j b x q e n u, which that tool doesn't read. Saved from the sheet, or from
Inputs on Rejected uploads (newest 60 keep their recording, `rejects.recording`) and Lobby PBs. `/nsws/anticheat/inspect` carries the
run's recording, the kept copy first, then Kodub, so a beaten run with no kept copy has nothing to export.

**Press bursts.** A run is flagged for 20+ presses of the four driving keys in any one second when that is at least double its usual
second (the median of the seconds with any presses). Of 2,759 ordinary runs at ranks 1-40, 61-120 and 151-210 on weeks 1-10, the highest was 16, and all 5
known TAS or AI runs on Arx Lucida set it off. A run that is fast throughout has no swing, and the key-rate flag covers it. 50 a second on one key
usually gets a macro flag too. The flag covers new uploads at once and older runs on the next "Scan older runs" (`FLAG_SCAN_KEY` is new, so the scan
starts over; rename it whenever a rule is added).

**Compare runs.** On the Check run sheet: every run on record for that player and track (PBs, plus refused uploads whose recording is still kept),
fastest first. Ticked runs get a W/A/S/D timeline with a strip where they differ from the fastest one ticked, and Watch as ghosts plays them together
(`window.__nswsWatchRuns`). "Same inputs" is how far a run presses the same keys on the same ms as the fastest one, red from 10 key changes: people can't
repeat that, an edited run does. Only uploaded PBs exist, so attempts in between were never recorded.

**What this costs on the free plan.** Everything on the sheet is worked out in the owner's browser. A Check is one `inspect` POST (two Durable Object calls, AntiCheat and
Accounts) and a board read; Compare runs is one more POST, read only when pressed; both are kept in the page until the owner changes something, so reopening a run sends
nothing. An upload costs one extra write for its recording, and driving time goes in the same write as the run. Non-owners send nothing new, apart from two numbers on a PB upload.

## Macro flags

A keyboard macro or auto clicker only flags the run: it still uploads, and it shows under **Suspicious runs** on the Anti-cheat
tab ("Macro: ..." from the upload check, "Page saw a macro: ..." from the page) for the owner to judge. Nobody is locked out
(the 5 minute lockout was removed 2026-12-03). No browser API says whether input was injected, so this judges timing only: a
macro with human-looking random timing passes, and so does a run made elsewhere with believable inputs.

| Check | Page (`mod/nsws_macro.js`) | Upload (`proxy/src/macro.js`) | Most extreme real player |
| --- | --- | --- | --- |
| Mean gap between presses of one key, over 20 | under 40 ms | under 30 ms | 68 ms |
| Holds of 5 ms or less, in a row | 8 | 8 | 2 |
| Gaps within 1.5 ms of each other | 90% of 30 | 90% of 40 | 37% of 30, 25% of 40 |
| Trimmed spread of 40 gaps | 1.5 ms or less | - | 6.5 ms |
| Clicks averaging under 10 ms apart, over 60 | yes | - | - |
| Same toggles as an earlier attempt: median off by 4 ms or less, 90% by 12 ms or less, over 30+ | yes | - | 35 ms median, between different players |
| 8 script-sent presses of a driving key in a race | yes | - | - |

The real-player column comes from 2,200 runs on finished weeks; a further 3,552 runs kept out of the tuning flagged nothing.
Do not tighten these without testing: spreads around 3 ms over 24 taps are real (fast wrist-tremor tapping), a 125 Hz
keyboard snaps taps to an 8 ms grid, and recordings can sit on a ~16.7 ms frame grid, so a steady person can look identical.
That is why the upload check needs a longer streak than the page.

- **Page:** the keyboard is judged only in a race, outside text boxes, and clicks and taps everywhere. Key repeats, a release
  and press at the same instant, late events and frame stalls of over 250 ms don't count. A hit is logged to the console and
  every leaderboard upload until the next race session carries `nswsMacro=<reason>`. The player sees nothing.
- **Worker:** uploads are checked from the run's own inputs (only the four driving channels, so Rocket League's own inputs
  aren't judged). Either source adds `macro` / `pageMacro` to the run's `flags`, even on a first finish, which other flags skip.
  `POST /nsws/macro` and the `macro_locks` table are left over from the lockout; the endpoint answers `{left: 0}` and keeps nothing.
- Better Editor boards (`/nsws/tracks/board/submit`) and game maps with no NSWS week aren't checked.

## Tripwires

Built from an anticheat log another PolyTrack server kept on a TAS player: a TAS browser extension's globals and scripts on
the page, a replaced `Worker`, edited game files, savestates (the car already seconds into a run on its first update) and runs
uploaded without being driven on the site. Like macro flags, a tripwire stops nobody: it is a row for the owner on the
Anti-cheat tab (**Tripwires** card, and on the **Check run** sheet), and a run uploaded after one is flagged under
**Suspicious runs**, even on a first finish.

`mod/nsws_guard.js` is the first deferred script on the page. It sends `POST /nsws/guard` (`{t, nk, b, ev, fh, app}`): what it
found, plus once per page load a 16-hex SHA-256 of each game file. `proxy/src/guard.js` reads it, `AntiCheat.trip` keeps it in
the `tripwires` table (one row per player and finding, with a count), and the Worker compares the file hashes with what the site
serves (`AntiCheat.checkFiles`, `site_files` table).

| Code | Race Control says | Seen by | What sets it off |
| --- | --- | --- | --- |
| `tas` | TAS tool on the page | page | a page global named like a TAS (`__PTAS`, `PP6...`, `...TAS...`, `PTSESSION`) or whose code says so, or a script whose file name is `tas` |
| `code` | Outside code reaching into the game | page | an obfuscated global (`_0x36a7`) or one whose code names game internals (`numberOfFrames`, `getControls`, `__getPlayerState`, ...) |
| `natives` | Browser functions replaced | page | `Worker`, its `postMessage`, `WebSocket`, `requestAnimationFrame`, `performance.now`, `Date.now`, timers, `addEventListener`, `dispatchEvent`, `KeyboardEvent`, `Function.toString`, `WebAssembly.instantiate*`, `getGamepads`, XHR, `MessagePort.postMessage` or `open` not native. Only XHR and `open`: a note (below) |
| `ext` | Extension script on the page | page | a `chrome-extension:` (or moz/safari) script element or loaded resource. Always a note |
| `files` | Game files differ from the site's | Worker | a file hash the site never served |
| `host` | Page not loaded from the site | Worker | the page's own address isn't the Origin it reached the API from (a copy run from disk) |
| `late` | Run picked up part-way in (savestate) | race | the car is over 1.5 s into the run on its first started update, under 500 ms after the last one |
| `rewind` | Race clock went back (savestate loaded) | race | the clock goes back over 30 frames |
| `skip` | Race clock jumped ahead | race | the clock gains 1.5 s more than the wall clock in one step |
| `paused` | Race clock ran while paused | race | over 1 s of race time passes while the game is paused |
| `slow` / `fast` | Race clock slower / faster than real time | race | over at least 3 s of driving, race time ran under 0.85x or over 1.05x the wall clock |
| `nokeys` | Inputs with no key presses behind them | race | 20+ driving key changes in the recording, with real key/pointer events under 30% of that (touch and gamepad runs are skipped) |
| `offsite` | Uploaded with no site tab open | upload | no open session for the account, and no session named |
| `nobeat` | Uploaded from a tab that never reached the server | upload | the session the page named never beat |
| `quick` | Run longer than the site had been open | upload | the run is over a minute longer than the account's oldest open tab (a queued run, `nswsAchievedAt`, is skipped) |

- **Race checks** run only in solo races (not practice, cups or lobbies). A real race clock keeps to the wall clock: measured
  1.0001x, 1.0014x with the CPU slowed 6x, 1 s windows 0.98 to 1.02, worst single step 16 to 18 ms. A hidden tab draws
  nothing, so steps over 1 s stay out of the slow/fast ratio and `late` needs the previous update to be recent.
- **Uploads:** the page adds `nswsTrip=<codes>` (that run's race codes plus any page codes) and `nswsS=<session>` to a week
  upload. The Worker asks `TrafficStats.onSite` whether the session or the account had a tab open. Codes land in the run's
  `flags` as `trip` (from the page), `site` (offsite/nobeat/quick) and `tw` (kinds of this player's tripwires from the last 7
  days). `offsite` and `nobeat` alone are weak: an ad blocker that stops beats looks the same, and an address over its
  hourly session cap is never marked.
- **Notes:** grammar checkers, request loggers and school filters put extension scripts on the page and wrap XHR or `open`
  on ordinary players, and none of it can drive the car. Such a row (`softTrip` in `proxy/src/guard.js`; the same list is in
  the page and in `mod/nsws_owner.js`) is kept and shown faded, but it adds nothing to an upload's `nswsTrip`, to `tw`, to
  Suspicious runs or to the Check run banner. A TAS-named extension script is still `tas`.
- **Files:** the Worker fetches `<site>/<file>?nswsfiles=<time>` once for a hash it hasn't seen in this isolate and keeps every
  hash the site has served in `site_files`, so players on a cached older version aren't marked. A row whose hash the site has
  served since is shown faded. Versions from before the Worker was watching are in `proxy/src/past_files.js`, every version
  of the guarded files in git history: `node proxy/tools/build-past-files.js` rebuilds it (a new week is a good time). `GUARD_FILES` in `proxy/src/guard.js` must list the same files as `FILES` in the page.
- **When changing the site:** a new page global should start with `__nsws` (or be added to `OWN_GLOBAL` in
  `mod/nsws_guard.js`), or one whose code names game internals would put a `code` row on every player. A new class the site puts
  over a browser function (like `NswsWorker` over `Worker`) needs its source start in `OWN_CLASS`.
- **Free plan:** one small POST per page load. Nothing reaches the Durable Object unless there is a finding or a file hash this
  isolate hasn't seen; such reports are capped at 30 per IP per 10 minutes (per isolate), 60 rows per player and 20 findings
  per report. One `TrafficStats` call per week upload. Race Control lists the latest 300 rows.
- **Kept:** the player's id and nickname, browser, system and "desktop app" from the User-Agent, the site's host, and the
  finding: the names of up to 30 page globals the site didn't make and up to 160 characters of code for the suspicious ones,
  extension script URLs, file hashes. No IP address. Globals are only sent when one of them looks like a TAS or reaches into
  the game. **Forget these** on a player's Details sheet deletes their rows (`/nsws/anticheat/trips/forget`).
- **Limits:** this catches tools that don't hide. A cheater who reads `mod/nsws_guard.js` can block its request, hide replaced
  functions behind a Proxy, or drive a clean page from outside the browser. A run uploaded with no page at all still gets
  `offsite`.

## Chat

`mod/nsws_chat.js` is the universal chat window. It is off until a player turns on
Settings → Chat → "Universal chat" (`_nswsChatEnabled` in `localStorage`). It opens a
WebSocket to `/nsws/chat`, which only the allowed sites can open, and every player shares one
`ChatRoom` Durable Object (`proxy/src/chat.js`, binding `CHAT`, migration `v3`). The room
uses WebSocket hibernation, so idle players cost nothing, and it keeps the last 60 messages.

- **Firewalls that block WebSockets** (common on school and work networks) still allow plain
  HTTPS requests like the leaderboard's, so the chat falls back to long-polling over HTTPS.
  If two sockets in a row never get going (refused, or not open within 8 s), the page switches
  to `POST /nsws/chat/poll`, which waits up to 20 s for news, and `POST /nsws/chat/send`, which
  carries anything the page would send on the socket. Both go to the same `ChatRoom`, so the two
  kinds of player see and ping each other, and every limit is the same. Bodies are `text/plain`
  so there is no CORS preflight. Each request carries the `nsws_visitor` id (and the owner key)
  because there is no socket to remember them on. The page remembers the fallback for 12 hours
  (`_nswsChatHttpAt`) and starts on HTTPS next time, while quietly opening a test socket; if that
  opens, the next visit tries WebSockets first again. Polls have the same caps as sockets. Pollers keep the room awake (it can't
  hibernate while a poll is waiting), which costs Durable Object duration and two Worker
  requests per poll, about every 20 s per idle polling player.

- **Censoring happens in the Worker** (`proxy/src/chatfilter.js`), on every message and
  nickname, before anything is stored or sent. Swearing is allowed; slurs are replaced with
  `#`. The filter folds text before matching: accents, look-alike letters from other scripts,
  fancy Unicode, leetspeak (`n1gg@`), repeated letters, invisible characters, and letters split
  by spaces or symbols (`n i g g e r`, `f.a.g`). Short words (`coon`, `spic`) only match as
  a word of their own, so `raccoon` and `spice` are left alone. Add words to `STRICT` or `WHOLE`.
- **Limits:** 200 characters, one message a second per player (slow mode; the page holds a
  quick second message and sends it when allowed), no repeats within 20 s, 6 chat connections
  per player (one per tab) and 100 per IP address, since a whole school shares one address (only
  a hash of the address is kept, on the socket).
- **Spam timeouts:** more than 10 messages in 20 s times a player out for 5 s. Each timeout
  after that doubles (10 s, 20 s, ... up to an hour) until they go 10 minutes without one. The
  owner is exempt from slow mode and timeouts.
- **Pings:** `@Name` (after a space or at the start) pings whoever is online under that
  nickname; typing `@` suggests online players. One message pings at most 3 people, a player
  sends at most 6 pings a minute and pings the same person at most once every 15 s. Extra
  `@names` still show but notify nobody, and the sender is told. Only the owner can use
  `@everyone`. A ping never takes focus, opens the window or blocks clicks: the line is
  highlighted, the minimized bar shows a yellow `@` count and glows, a toast that clicks pass
  through appears by the bar, a quiet chime plays (the bell in the title bar turns it off),
  and a background tab's title gets `(@)`. The limits are rebuilt from stored messages when the
  room wakes from hibernation, so waiting doesn't reset them.
- **Who is who:** each player is a hash of their random `nsws_visitor` id, never the account
  token. Anyone can type any nickname, but only the owner's key earns the `OWNER` badge. The
  owner clicks a message to delete it, mute its sender (10 minutes, an hour or a day), or
  delete everything they sent. Name colours come from that hash too (the same for everyone),
  lightened where needed to keep 4.5:1 contrast on the chat background.
- **Emoji:** `:name:` codes (Discord's names, e.g. `:sob:`) are suggested after `:` and two
  letters, and turn into the emoji as you type the closing colon or send. The emoji button
  opens a searchable panel by category. The list is `mod/nsws_emoji.json`, built by
  `proxy/tools/build-emoji.js` from emojibase-data and capped at Emoji 15.0 so phones and PCs
  can draw everything. Windows has no flag emoji, so flags use the bundled
  `mod/fonts/TwemojiCountryFlags.woff2`. The Worker keeps the invisible joiners inside emoji
  like 👨‍💻 but strips them anywhere else.
- **Fonts:** Settings → Chat → "Chat font" changes only the chat: PolyTrack (the game's font,
  the default), Discord (Figtree, upright like Discord's gg sans, with Twemoji emoji as on
  Discord), Rounded (Nunito) or System (the device's own UI font). The game's stylesheet puts
  ForcedSquare italic on every element, so the chat's elements inherit from the window instead.
  Bundled fonts are in `mod/fonts/` (credits and licenses in `LICENSES.txt`) and only download
  when used.
- **Layout:** messages from one player within 5 minutes share one header (name, tag, time),
  like Discord, with a thin bar in the player's colour down the group's left edge; messages of
  only emoji show large.
- **Reactions:** hovering a message (tapping, on a phone) shows its time, three quick reactions
  (recently used, else 👍 😂 🔥), the reaction picker and, for the owner, the moderation tools.
  Clicking a reaction under a message adds or removes yours. The Worker accepts only a single
  emoji (`\p{RGI_Emoji}`), stores one spelling of each, allows 12 new reactions per player per
  15 s and 20 different emoji per message, and drops a message's reactions with it.
- **Replies:** work like Discord's. The hover bar's Reply button shows "Replying to Name" above
  the box with an "@ ON / OFF" toggle (ping them or not) and a cancel button (or Escape). A reply
  starts its own header and shows a quote line above it: "@Name" if it pinged them, then the
  start of their message; clicking it scrolls to the original. The Worker stores a copy of the
  first 100 characters (`reply_to`), so the quote outlives the original, which then reads
  "Original message was deleted". A reply ping goes through the same limits as an `@name`.
- **Editing and deleting:** your own messages get Edit and Delete in the hover bar (Up in an empty
  box edits your last one). Editing happens in place ("escape to cancel • enter to save") and
  adds "(edited)"; saving it empty asks to delete instead. Delete asks first, like Discord, unless
  Shift is held. The Worker lets players edit and delete only their own messages (the owner can
  delete anyone's), censors edits like new messages, keeps the original pings so an edit can't
  notify anyone, and allows 8 edits per player per 20 s and 10 per message. Reply quotes show the original's
  current text while it is still in the chat.
- **Files, images and GIFs:** the (+) button, pasting or dropping a file attaches it; the GIF
  button opens a picker with Favourites and KLIPY's Trending and search. A message carries
  `media: { f: { id, type, w, h, name?, size? } }` (an upload; only non-images have a name) or
  `media: { g: { url, prev, slug, w, h, title } }` (a KLIPY GIF) and may have no text. Images show
  inline; video and audio get a click-to-play player (`preload="none"`, so nothing loads until
  someone presses play) above a download card; every other file is only a download card.
  Settings → Chat → "Images, GIFs and videos" can hide other players' images, video and audio
  behind a "Show" button. The owner's moderation tools add "Ban this image/GIF/video/audio/file",
  which deletes every message showing it and refuses it for good.
- **Uploads** go to `POST /nsws/chat/upload` (text/plain body: 4-byte header length, header JSON
  `{v, key, name}`, then the file) and are stored in the main `ChatRoom` under the first 32 hex of
  their SHA-256, in 1 MB parts, while a message shows them (or 15 minutes after upload). `GET
  /nsws/chat/file/<id>` serves them with no Origin check, since `<img>` sends none, and answers
  `Range` requests (Safari only plays video that way). The page redraws non-GIF images as WebP (at
  most 1600 px, which also drops photo metadata); GIFs and other files go up as they are. The bytes
  decide what a file is: anything that sniffs as an image takes the checked image path whatever its
  name. Other files (`proxy/src/chatfiles.js`, which the page also loads for a quick answer) are
  refused if their name ends in a program or script extension (exe, bat, msi, apk, ps1, js, html,
  svg, macro Office files, disk images, ...), if their bytes are a program (MZ, ELF, Mach-O, Java
  class, `#!`), or if they are a zip with such a name inside (other archives can't be looked into).
  Names are cleaned and censored. Video and audio are recognised by their bytes and served as
  themselves; everything else as `application/octet-stream` with `Content-Disposition: attachment`.
  All uploads keep `nosniff` and a sandbox CSP. Non-images are not checked by the model, so they
  rely on the owner's delete and ban. Limits: 10 MB per file, 4 MB still images (the page's WebP
  is far smaller), 5 uploads a minute and 40 a day per player, 200 a day per network. Uploads
  live in the main room; a cup chat room asks it to check an attachment (`cupMedia` over RPC), which
  also keeps that upload for a day.
- **Owner's big files:** the owner can post files that aren't images (GIFs stay at 10 MB) up to 100 MB.
  Anything over 10 MB goes up in 8 MB pieces, one `/chat/upload` request each and one at a time
  (`header.big = { size, at, id }`, `ChatRoom.uploadBig`), so the Worker's 10 MB body cap stays and
  neither it nor the room holds more than a piece. The first piece gets the name and program checks
  (`checkFileStart`; a big zip's names aren't listed) and a random id; the parts land in
  `file_parts` while `big_uploads` tracks the half-sent file, which becomes a `files` row with the
  last piece. A half-sent file with no piece for 10 minutes is dropped, a new one replaces the
  owner's old one, and big files together (posted plus half-sent) stay under 1 GB: the owner is
  told to delete an old one. A piece that doesn't start where the last ended is skipped and the
  answer's `got` says where to go on. Every file is now served as a stream one 1 MB part at a time
  (`partStream`), and at most 16 big-file streams run at once (`503` + `Retry-After` past that).
- **Checking uploads** (`proxy/src/chatmedia.js`, Workers AI binding `AI`): Clef-flash rates
  nudity/sexual content, hate symbols and gore, and Moondream reads out any text, which goes
  through the chat's slur filter (Clef doesn't flag slurs written in an image). A GIF is decoded
  in the Durable Object and 16 evenly spaced frames go to Clef as four 2x2 grids; the middle one
  goes to Moondream. Anything above 0.5 is refused. Verdicts are kept by hash for 30 days, so
  re-posting a file costs no check. The chat runs at most 300 checks a day (about the free
  Workers AI allowance; a Moondream read alone is ~21 neurons) and refuses uploads, not lets them
  through, when the models can't be reached. The owner's uploads skip the check.
- **KLIPY GIFs:** KLIPY's terms say requests must come from the player's browser, not a server,
  and results must not be filtered or reordered by us. So the page calls KLIPY itself with the
  app key in `window.__nswsKlipyKey` (mod/nsws_config.js; no key = no search, favourites still work),
  with `content_filter=low` (up to PG-13, the same as the key's Partner Panel setting), and refuses to search terms on its own sexual-word list or the
  chat's slur list (loaded from `proxy/src/chatfilter.js`). The search box must say "Search
  KLIPY". The Worker only accepts KLIPY media URLs (`static*.klipy.com`) and censors the title.
  Extra blocked search terms and keywords can be set per key in KLIPY's Partner Panel.
- **Networks that block KLIPY** (schools often do; the chat itself still gets through on the
  HTTPS fallback): KLIPY's Integration Requirements forbid routing its API or media through our
  servers, or caching it, without their written approval (developers@klipy.com), so the Worker
  can't fetch them instead. The page notices instead: a KLIPY request that fails to connect or
  gets something other than JSON (a firewall's block page), or a KLIPY image that fails to load
  (KLIPY answers removed GIFs with a placeholder image, so a failed load means the network). The
  GIF panel then says KLIPY can't be reached, with an "Upload a GIF" button, opens on Favourites,
  and KLIPY GIFs in messages read "GIF blocked on this network (KLIPY)". Uploaded GIFs are served
  by the Worker, so they show on those networks.
- **Favourites** are in `localStorage` (`_nswsChatGifStars`, up to 100). A starred upload also keeps
  a copy of the file in IndexedDB (`nsws-chat`), since uploads leave the server; sending it uploads
  it again, which the hash makes cheap.
- **Whispers** (main room only): typed as `/w name` or `/r` (`@name` is always a ping), sent as
  `{t:"whisper", to, text}`. The room asks Accounts `whisperTarget`
  for the account holding that name (cached 5 min) and its newest 20 chat ids, then sends
  `{t:"whisper", m}` only to sockets and pollers with the sender's or those ids. Rows sit in
  `whispers` (one per participant id, 30 min) so `init` (socket and poll) and polls with `wafter`
  catch up; they never enter `messages`, the shared poll events or `who`. Same bans, mutes, slow mode
  and spam timeouts as messages, plus at most 8 different names per 10 min. Refusals carry
  `wfail` so the page puts the text back with the whisper still set. The owner can mute or ban from
  a whisper they got (`wid` instead of `id` on `ipban`/`userban`).
- **Block and ignore** (like Discord): the ⋯ on someone's message, their profile window, or Settings →
  Chat → "Blocked and ignored players" (`mod/nsws_blocks.js`). The list lives on the account in Accounts
  `chat_blocks` (one row per pair, `kind` 1 block / 2 ignore, target = the other userId, or `c:` + a chat id
  with no account; the page only sees a random `ref`, the name and the chat ids). `blocks/list`, `blocks/set`
  and every `refer/me` reply carry it; the page keeps a copy in `_nswsChatBlocks`. Both fold that player's
  messages and whispers into "N blocked/ignored messages - Show" and drop their pings, unread counts and
  whisper alerts (matched by chat id, then by name). Blocks are also checked by the room on every whisper
  (Accounts `whisperBlock`, not cached): a blocked sender gets "couldn't be delivered", and whispering
  someone you blocked asks you to unblock. Ignored whispers still arrive, so the sender can't tell. The
  owner's messages are never hidden and the owner's whispers skip the check. Cap 500 per account.

## Announcements

The owner writes one on Race Control's Announce tab. It shows at the top middle of every
player's screen like a chat message from the owner (their chat name colour, in each player's
chat font), stays for 6–30 s and fades out. `mod/nsws_announce.js` draws it.

- **Storage:** the `announcements` table in `TrafficStats` (created in `migrate()`). One is
  live at a time; sending a new one ends the old one. Owner endpoints (owner key in the body):
  `POST /nsws/announce`, `/nsws/announce/stop` and `/nsws/announce/list`.
- **Delivery:** every beat reply carries the live announcement (`ann`, or null), so every
  player gets it within a minute. Players with the chat open get it at once: the Worker also
  broadcasts `{t:"ann"}` / `{t:"ann-stop"}` through the `ChatRoom`. "Who gets it" sets how long
  it stays live for people who open the site later (5 minutes, an hour or a day).
- **Club tag changes use the same two routes:** a wear, leave, kick, delete or tag edit that changes
  a worn tag bumps `club_tags_at` in `TrafficStats`' `meta`. Beat replies carry it as `ct` and the
  chat broadcasts `{t:"ctags", v}`; a page holding an older list reads `club/tags?v=`, which the
  edge caches per version.
- **Once per browser:** the page remembers ids it has shown (`nsws_ann_seen`) and holds one back
  while the tab is hidden. The next beat reports it as seen (`an`), which the "Seen by" count
  sums once per session. A null in a beat reply ends the one on screen, which is how Stop
  reaches players without the chat.
- **Polls:** an announcement can carry 2–10 answers (`poll`, 40 characters each). A poll gets its
  own card under any message. It stays until the player closes it with ×, even across reloads
  (`nsws_poll_open` in localStorage), and shows the percentages once they vote. "Players can change
  their vote" (`poll_change`) is set per poll. Voting is open until the owner presses Close voting
  (`/nsws/announce/close-poll`, `poll_closed`) or for 7 days.
- **Votes:** `POST /nsws/poll` (`{v, id, c}`: visitor id, announcement id, answer) is open to the
  site like the beat. The visitor must have sent a beat, and one IP address gets 30 new votes per
  poll. A second vote moves the first only when changes are allowed; the reply always carries the
  vote that stands. Votes are rows in `poll_votes`; the running counts live on the announcement row
  (`votes`), so nothing ever sums the votes table.
- **Live counts:** while a player has a poll card open, each beat sends its id (`pl`) and the reply
  carries `pv` (`{id, votes, open, change}`). That costs no extra request, and recent poll rows are
  cached in memory so it reads no rows. Clicking a poll in Race Control's Recent announcements opens
  its results.
- **Likes:** every announcement and poll card has a heart. `POST /nsws/like` (`{v, id, on}`) is open
  to the site like a vote, with the same beat and per-IP rules (30 new likes per announcement), for
  7 days after sending; `on: false` takes the like back. Likes are rows in `ann_likes`; the count is
  the announcement row's `likes`, which the announcement itself carries (`ann.likes`) and Race
  Control shows. The page remembers its likes in `nsws_ann_liked`.

## Accounts (names and clips)

`src/accounts.js`, the `Accounts` Durable Object (one instance, `"global"`). An
account is a profile's userId, the SHA-256 of its private token; the token is
never stored.

- **Names.** Each nickname belongs to one account. Names compare without case,
  width variants or spaces, and `Anonymous` (the game's empty-name fallback) is
  shared. A profile save (`POST /v6/user`) that takes someone else's name gets
  409, unless Kodub already had that player under the name (they keep it). Names
  read off NSWS boards, profile reads and uploads are registered to whoever was
  seen with them first, so existing players keep theirs. Renaming through the
  site gives up the account's other names. The page checks a name before the
  profile screen accepts it, and a new profile's random name is claimed (rolled
  again while taken) by `mod/nsws_accounts.js`.
- **Clips.** `/nsws/clips/*` keep each account's clips (up to 1000, 300 KB of
  clip code each). The page saves a new clip to the device first and moves it to
  the account once the proxy has it, which is also how clips saved on a device
  before v9.5 reached the account.
- **Clip links.** `/nsws/clips/share` stores a copy of a clip under a 10-character
  id (30 new links per account per hour); `?clip=<id>` on the site plays it, and
  leaving asks whether to save it to the visitor's clips (no question if they already
  have it). A link keeps working after its clip
  is renamed or deleted. Clips selected together (same track only) share as
  `?clip=<id>,<id>,...` (up to 20), one id per clip; the visitor
  watches them as one replay and is asked about the ones they don't have. The same clip always gets the same id back, so
  sharing it again costs nothing against the hourly limit.
- **Views.** `/nsws/clips/view` counts a watch against the run itself (the clip's
  key), so every copy of a shared clip adds to one count; a repeat within 30 s
  from the same account doesn't count. The clip list reports views and distinct
  viewers, leaving out the account's own watches.

- **Another device.** `/nsws/device/*` move a profile to the player's other device (the
  Account screen, `mod/nsws_devices.js`). The page makes up an 8-character code and works out two
  things from it with PBKDF2: an id, and the key that encrypts the profile. `offer` stores the
  encrypted profile under the id for 10 minutes (one per account), `take` hands it out
  once and wipes it, `done` and `status` tell the first device where it is now in use. The
  code itself is never sent, so the Worker can't read what it holds.

Only the site may call these (the same Origin check as the chat). The Worker
must be deployed before a site push that uses them; until then the page shows
the device's clips and keeps them.

## Referrals and tags

Tags are name tags shown next to a player's name in the chat. They live in the
same `Accounts` Durable Object (new tables, created in its constructor), so they
belong to the account, not the device. `mod/nsws_tags.js` draws them; `TAGS` in
`src/accounts.js` and in that file must list the same ids, costs and counts.

- **Referral codes.** Every account has one 8-character code (no `I`, `O`, `0`
  or `1`) that never changes, so a link posted in Discord or a video keeps
  working. Main menu → Referrals shows it with a link (`?ref=CODE`, used on the
  visitor's profile as soon as it exists) and a box to type a friend's code.
  Codes from before codes stopped changing are in `ref_expired`, so they answer
  "expired". The share window's week card carries the same link.
  Each profile can use one code, never its own, and not the code of someone who
  joined with theirs. One address can use 10 codes a day, 3 of them for the same
  player (a whole school shares one address); only a hash of it is stored.
- **Points.** A used code makes the new player `REFERRED` straight away, but the
  referrer's point only counts once that player uploads a run on an NSWS board
  (`Accounts.uploaded`, called from `handleSubmit`), so empty profiles are worth
  nothing. Points = confirmed referrals + the owner's bonus − points spent.
  `refer/me` returns the last 5 confirmed referrals (`recent`); the page shows a
  toast for any it hasn't announced yet (`_nswsTagsSeen:<code>` in localStorage).
- **Hours played.** `TrafficStats` adds up each visitor's focused seconds from the
  beats in its `play_due` table and hands them to `Accounts.creditPlay` in one call
  every 5 minutes (`PLAY_FLUSH_MS`, an alarm), at most 16 minutes per visitor per
  batch (the rest waits for the next one). They can't wait in memory: the object
  leaves memory after a few idle seconds, so nothing reached the accounts and each
  wake pushed the alarm back, until 2026-10-30. `Accounts` maps the visitor to the
  account through `chat_links` and adds to `playtime`. The first flush after that fix
  lifted every account to its sessions' total `focus` (`restorePlay`, `meta` key
  `play_restore` in `TrafficStats`). Hours tags (`FIRST LAPS` 1 h,
  `REGULAR` 5, `GRINDER` 10, `VETERAN` 25, `ROAD WARRIOR` 50, `CENTURION` 100,
  `LIFER` 250) are owned once the hours are there. No tag of any kind is ever put
  on automatically: the page says a new one is theirs, and the player wears it.
- **Weekly bingo.** Every NSWS week has one 5x5 card with a free centre, the same
  for everyone. `mod/nsws_bingo.js` makes it from the week's tracks (seeded by the
  week, the round and the track ids): one column per track with an easy, a medium
  and a hard square (one column epic), and activities in the rest. Only finished
  runs count: medal squares judge each run's own time (`nsws-finish` event +
  `__nswsMedalForTime` in main.bundle.js), so restarting or opening menus marks
  nothing. The page sends newly done squares to `/nsws/bingo/mark`
  (`{userToken, week, round, squares}`), which only takes the `CURRENT_WEEK` card
  (or the next one, for the gap between a site push and the Worker deploy) and
  drops marks for another round (marks with no round, from pre-v2 pages, too).
  `Accounts` keeps the marks as a 25-bit mask per account and week (`bingo` table)
  and counts bingos, full rows, columns and diagonals, over every week
  (`bingoLines`). A card with a bingo can be swapped with `/nsws/bingo/reset`
  (`{userToken, week, round}`): its bingos and blackout move into `banked` /
  `banked_full`, the marks clear and `round` goes up. The first cards (v9.50) had
  other squares, so the migration that added those columns banked every old card
  and cleared it. `refer/me`, `bingo/mark` and `bingo/reset` return it as `bingo`
  (`{live, total, blackouts, cards: [{week, round, banked, marks}]}`). Bingo tags (`BINGO` 1, `DAUBER` 5,
  `FULL HOUSE` 15, `JACKPOT` 30, `CARD SHARK` 60) come with the total, and
  `BLACKOUT` with one whole card. Squares are the player's own word, like the
  hours: the tags are for fun, not for the boards. (An earlier weekly streak left
  an unused `played_weeks` table and `meta` key `weeks_backfill`.)
- **NSWS King.** One player at a time owns `NSWS KING`: whoever holds the most
  WRs (first place on a board) over every NSWS week, live week included. When the
  Worker serves the first page of an NSWS board (version 0.6.2, all runs, with the
  anti-cheat reachable), it passes the board's first place, after bans and hidden
  runs, to `Accounts.noteWrs`. Only tracks the anti-cheat has synced count, and
  only under their real week (`AntiCheat.trackWeeks`), so a made-up `nswsWeek`
  on another board counts for nothing. Each Worker instance remembers what it last
  sent per track, and `Accounts` keeps the `wrs` table in memory, so an
  unchanged board costs no rows. A tie keeps the current King; with no King among
  the tied, whoever got there first. The new King puts the tag on themselves, and
  an old King still wearing it goes to no tag. (`wr_king.before` only holds a tag
  for a King crowned before 2026-10-30, when the crown was put on for them; they
  get that tag back.) The chat stores the King's
  tag with the count (`king:7`), and `refer/me` returns `wrs` (the player's
  own count) and `king` (`{nickname, wrs, since}`). Boards nobody opens would
  never be noted, so the owner's page opens every NSWS board once every 12 hours
  (`sweepWrs` in `mod/nsws_traffic.js`, after the track sync). On every load it
  also posts every track still in a week to `POST /nsws/wrs/keep` (owner key):
  WRs on any other board (a map swapped out of a week, like week 11's old Launch
  Control) are deleted and the board goes in `wr_dropped`, so `noteWrs` ignores it
  until it is back in the list. Fewer than 20 tracks is refused, as a week list
  that failed to load. The same post carries `authors` (`{track: author line}`
  from the week list), kept in `track_authors` for FAN FAVORITE (see "Best track
  votes"); a post without it leaves the stored lines alone.
- **Hover text.** Every tag chip (chat, garage, profiles) says on hover how the tag is
  earned and how many accounts own it. The page asks `GET /nsws/tag-counts` (site
  only) on the first hover. `Accounts.tagCounts` applies `ownedTags`'s rules to whole
  tables, so it runs at most every 6 hours and is saved in `tag_counts`; the Worker
  keeps the reply in the colo cache and the browser for an hour.
- **Ready-made lists.** Production drops `Accounts` from memory after about 10 idle seconds, and until 2027-01-01 each
  wake read the vote, WR, board and author tables again: about 1,040 rows, some 2,000 times a day. Now
  the table `lists` holds one JSON row for each: `wrs` (with the King, `wr_dropped` and `wr_kept`), `votes`, `authors`,
  `recruits` (the top recruiters) and `fans` (who has FAN FAVORITE, for 5 minutes). Code that changes one of those tables must
  save or drop its list in the same call. Each is worked out from its tables again after a day, which also fixes one left
  stale by a hand edit or by rolling back to a Worker from before `lists`.
- **Kinds of tag.** Shop tags are bought with points and kept for good. Reward
  tags (`RECRUITER`, `AMBASSADOR`, `HYPE TRAIN`) come free at 5, 15 and 30
  confirmed referrals. Discord tags (`NSWS WINNER`, `CLEAN SWEEP`,
  `MAPPO BUILDER`, `YOUTUBER`, `AUTHOR TIME`, `OG`, `FAN FAVORITE`) only the owner gives, on Race
  Control's Tags tab, by nickname; that tab can also add or take bonus points.
  Nothing syncs with Discord itself. The `DISCORD` tag is different: it comes by itself to players
  who connect Discord and are in the NSWS server (below, "Discord"). Event tags are earned during an
  event and kept: "Halloween event" and "Holiday Campaign".
- **Wearing one.** Garage → Tags lists every tag with what it needs and previews
  it on a nameplate and a chat line. One tag at a time; buying puts it on.
- **The chat.** The chat only knows a player by the hash of their visitor id.
  `/nsws/refer/me` (sent on every visit with the visitor id) links that hash to
  the account, so the `ChatRoom` asks `Accounts.chatTag(uid)` without ever seeing
  a token. Each message stores the tag it was sent with (`tag` column); putting a
  tag on or losing one tells the room at once (`ChatRoom.retag`), so the next
  message shows it.

Player endpoints (`userToken` in a `text/plain` JSON body, site only):
`/nsws/refer/me`, `/nsws/refer/redeem`, `/nsws/tags/buy`, `/nsws/tags/equip`, `/nsws/bingo/mark`, `/nsws/bingo/reset`.
Owner endpoints (owner key as `token`): `/nsws/tagadmin`,
`/nsws/tagadmin/search` (any part of any name an account has been seen with;
3+ letters also match letters in order), `/nsws/tagadmin/lookup` (by `userId`
or exact `nickname`), `/nsws/tagadmin/grant`, `/nsws/tagadmin/bonus`. Deploy
the Worker before pushing the site; until then the Tags tab and Referrals window
say they aren't switched on yet.

## Best track votes

Each account has one vote per NSWS week for that week's best track (`mod/nsws_vote.js`: a popup once
the player has a time on every track of a week, and a line on the week's heading in the Play menu to
vote or change the vote later). Votes live in the `Accounts` object (`track_votes`, one row per
account and week, replaced by a new vote).

- `POST /nsws/vote/cast` (`{userToken, week, track}`, `text/plain` JSON, site only). The week's
  tracks are the anti-cheat's synced tracks for that week, minus boards in `wr_dropped`. Event weeks
  and weeks after `CURRENT_WEEK` answer 409 `closed`. The first vote on a week asks Kodub for the
  account's entry on every one of those boards (the secret id first from `HIDDEN_FROM_WEEK` on, then
  the real one); any without a run answers 409 `{error: "unplayed", missing: [ids]}`. A pass is kept
  in `vote_played`, so changing a vote costs no upstream requests. Banned accounts and addresses get
  403. 60 casts per address per 10 minutes. The reply is `{votes, weeks}`.
- `GET /nsws/vote/results` (site only): `{weeks: {<week>: {votes: {<track>: n}, total, star, stars}}}`,
  kept 30 s per Worker instance. Once the week has 3 votes (`VOTE_STAR_MIN`), `stars` lists every
  track tied for the most votes, and the page draws a star on each of their tiles for everyone.
  `star` is one of them (the first to reach the count), for pages from before `stars`. Counts in the vote window stay hidden until the player has voted.
- `refer/me` returns the account's own votes as `votes` (`{<week>: <track>}`).
- The `FAN FAVORITE` role (`favorite`, `Accounts.fanFavorites`) comes by itself. In every week,
  the most voted track gives it to whoever built it once it has 10 votes (`FAN_FAVORITE_MIN`);
  tracks tied at the top all give it. When another track passes it, the role goes (taken off if
  worn) and the chat tag changes at once. Builders come from the week list's author line, which the
  owner's page sends with `wrs/keep`: the account holding that whole line as a name, else the
  accounts holding each part split on `,` `&` `+` `and` (a note in brackets dropped). A name an
  account claimed is its own for good, so a builder who never played NSWS under that name gets
  nothing, and anyone who claimed a builder's name first would. Old owner grants of it are ignored,
  and Race Control's Roles tab no longer lists it. Votes on boards no longer in a week (not in
  `wr_kept`) count for neither the star nor the role.

## Competitions (Cuppa)

The main menu's **Competitions** button opens Cuppa, the site's cup mode (source in
`competitions/`, built to `mod/competitions.js`, which only loads when someone opens Competitions
or a cup link). It sits on the game's own multiplayer, and every part of it goes through this Worker:
there is no Kodub matchmaking and nothing peer to peer. `competitions/README.md` covers the page side.

- **Routes** (allowed sites only): `GET /nsws/cup/list` (public cups), `GET /nsws/cup/info?code=`
  (a cup's name, map pool and status, read for the join card; `{cup: null}` if it isn't open), and
  three WebSockets that stand
  in for Kodub's matchmaking server and WebRTC: `/nsws/cup/host` (a new cup code, reserved by
  `LobbyDirectory`, 10 per address per 10 minutes; `?reclaim=CODE` asks for the organizer's own code
  back), `/nsws/cup/join?code=` and `/nsws/cup/mux?code=&token=` (`&resume=1` to resume).
- **Shared cup links** (2026-10-19): `GET /c/<CODE>`, the link the Competitions panel's **Copy
  invite link** hands out, and `GET /c/<CODE>/card.png`, the picture under it. A chat app runs no
  scripts, so a link straight to the site can only ever show the site's own card; this page is
  built per cup instead, with the cup's name as its title, what it is playing and doing and its
  map pool as the description, a stripe colour that follows the phase, and a 1200x630 card drawn
  in `src/cupcard.js`. Whoever clicks it is sent on to `SHARE_SITE` + `?cup=CODE` at once (a meta
  refresh and `location.replace`), so nothing about joining changes. Unlike the rest of the API
  these two take no `Origin` and no key - a chat app sends neither - so they are limited to 40
  page views an address a minute, codes that can't exist never reach a Durable Object, and a cup
  that can't be looked up (daily limits, an old link) reads as one that has ended. They say no
  more than `/cup/info` already tells anyone holding the code. The card is drawn inside the cup's
  `LobbyRoom` (`card()`), because 1200x630 takes more CPU than a Worker request gets on the free
  plan; the room keeps the last one it drew, and the reply is cacheable for 5 minutes.
- **Status:** the organizer's page sends `{type: "nswsStatus", status: {phase, round, racers,
  canRace, format}}` on its matchmaking socket when the cup changes (at most every 2 s). The room
  keeps it on the attachment and puts it in the list row and `/info`, so the list and the join card
  say what a cup is doing and whether a newcomer can still race.
- **Dropped connections:** each mux socket carries a random token. When one closes with anything but
  1000/1005 (a page closing on purpose), its links are parked for 20 s instead of going down: the
  other ends are not told, and frames for the parked end are dropped. The page reconnects with the
  same token and `resume=1&relink=1` and gets `{t: "resumed", ok: true, relink: true}`. It then
  sends one `{t: "rejoin", pairs: [{pair, side, recv}]}` listing every connection it still has, with
  `recv`, the number of records it got from the other end (pairs it doesn't list go down). Each listed
  pair starts over on a new link: the other end gets `{t: "relink", pair}` and answers with its own
  `open` and `recv`, and both get `{t: "up", pair, link, recv}` carrying the other end's count. Each
  page then resends what it sent past that count from its log (`transport.js` keeps the last 1 MB
  per connection), so nothing is lost or doubled, whichever side lost frames. An expired token, or a
  page without `relink=1` (from before re-linking), gets `ok: false` and tears its links down.
- **Deploys:** a Worker deploy restarts every room and drops every socket at once, with no close
  events. A room that comes back knows no tokens, so it accepts any token it never expired, and the
  pages re-link both ends of each pair themselves (`rejoin` from each side, `up` once both are back).
  Link numbers start from the clock in seconds, so a restarted room never reuses one a page still
  holds. Pages keep reconnecting for 60 s. While the organizer's page is cut off (and for 10 s after),
  it doesn't end a round, and a finish that was held up is judged from when the outage began
  (`window.__nswsMuxOutage`, `host.ts #outageFrom`). Tested with `wrangler dev` killed and restarted
  mid-round (`cup-test-tools/cdp/sc_proxyrestart.mjs`): the organizer had its code back about 6 s
  after the kill, and a finish lost in flight was resent and counted.
- **Reclaiming the code:** the organizer's `createInvite` carries a random `reclaim` secret. The room
  stores `{key, code, until, cup}` as soon as the cup opens (the only thing it ever stores), with
  `until: null` while the organizer is connected, so the record is there when a restart drops the
  socket without a close event. If the matchmaking socket drops (not a deliberate close), `until` is
  set 60 s ahead. A room alarm every 10 minutes notices an organizer that is gone without a close
  (after a restart) and starts the same 60 s. Meanwhile the row is hidden from the list but the code
  stays reserved, and `/cup/host?reclaim=CODE` whose `createInvite` has the same secret gets the same
  code, name, pool and status back. When the time is up the alarm deletes the record and frees the
  code; a deliberate close deletes it at once. The page retries every 1.5 s for a minute
  (`Fn.prototype.requestInvite` in `main.bundle.js`), and the organizer sends its status again on
  the new socket (`host.ts #reportStatus`).
- **No official cups** (removed after v9.36): Cup Champion (`cupchamp`) is an ordinary owner grant on
  Race Control -> Tags. The `cup` column on `announcements` and the old `cup_results` table are unused.
- **Set before the room opens** (the host's `createInvite` carries them as `nsws`): the cup's name,
  public or private, room size, the map pool (`{shorts, main: [Summer|Winter|Desert], community:
  [game versions]}`; only the weekly shorts are on by default) and a random secret for the cup chat.
  The room keeps them on the host socket's attachment.
- **Cup chat** is the universal chat (`ChatRoom`, `src/chat.js`) in a room of its own per cup:
  `/nsws/chat?cup=CODE` (WebSocket only) is the Durable Object named `cup:CODE`. Same filter, slow
  mode, spam timeouts and tags as the main chat. The organizer's hello carries the chat secret, which
  the room checks with `LobbyRoom.isHost`; only that socket (or the owner) can send `cupmute`, which
  mutes a player for the cup and broadcasts `{t: "mutes", uids}`; `init` tells that socket
  `you.host`. Whispers only go through the main room. A cup chat room wipes itself a day after the
  last player joined it.
- **Trolling** (owner only, cup chats only): `/troll effect name` (or `everyone`), `/troll say name text`,
  `/troll stop`. `/troll` alone, or the grin button on the cup chat's title bar, opens a list of every command
  with Use and Copy buttons (`openPanel` in `mod/nsws_troll.js`). The page sends `{t:"troll", fx, rest}`; the room checks the owner's key, finds the name and sends
  `{t:"troll", fx, text}` to those players' sockets alone, `{t:"trollseen", fx, text, names}` to the whole cup (their
  cars show it on every page: flipped, backwards, swaying, tiny, glowing, and a sign over the car), then answers
  `{t:"trolled", text}`. `everyone` leaves the owner out, `everyone+me` doesn't. Nothing is stored.
  The effects are in `mod/nsws_troll.js` (their ids also in `TROLLS`, `src/chat.js`): they change the picture and
  never the driving, end by themselves within 14 s, and say it was a joke.
- **The room** (`LobbyRoom` in `proxy/src/lobby.js`, one Durable Object per code) answers the same
  JSON handshake the game speaks to Kodub (`createInvite`, `joinInvite`, `acceptJoin`,
  `declineJoin`, `iceCandidate`, `joinDisconnect`), censoring nicknames and cup names. It then
  relays data channels: each page's mux socket carries frames of records
  `[u32 link][u16 channel][u8 kind][u32 length][bytes]`, and the room forwards each record to the
  other end of its link (one frame per destination). A page that opens its mux socket with `fan=1`
  sends its own car states as kind 2, `[u32 0][f64 car start on the cup clock][game bytes]`;
  the room writes the link the record came in on over the first four bytes, passes it to the organizer
  (kind 1 without the 12-byte prefix if the organizer's page didn't ask for `fan=1`) and also straight
  to every other `fan=1` page, on that page's link, so other cars skip the organizer's page. Pages learn
  whose link is whose only from the organizer (`lk` on each player in the cup state) and drop a copy
  from a link it hasn't named, so a page can't pass its car off as someone else's. Only outgoing messages multiply, which aren't billed. `up` says
  `fan: true` to a page whose socket asked for it and `peerFan: true` when the other end's did; older
  pages never see kind 2. The organizer's game leaves a racer's states out of its batches to a
  `peerFan` page once that racer's states arrive as kind 2. Pages don't count
  these copies among their link's records (`transport.js`). It never reads the game data and stores nothing
  but the reclaim record above; socket attachments hold its state. Bindings `LOBBY`/`LOBBY_DIR`, migration `v5` (the class names
  are kept from the earlier lobbies, so no migration was needed).
- **WebRTC car states** (`competitions/src/rtc.js`): pages also send car states straight to each
  other over WebRTC data channels, through TURN relays only, so other cars can be drawn where they are
  now. The room carries only the handshake on the mux socket: `{t:"rtcIce"}` gets
  `{t:"rtcIce", iceServers}` (null when the Worker has no TURN), only from a socket with a live link
  in the cup (pages ask after their first `up`; v10.53 pages asked before it and stay on the mux), and `{t:"rtc", to, d:{type, sdp, n}}`
  goes to page `to` as `{t:"rtc", from, d}`, where `from`/`to` are a page's own link to the organizer
  (0 = the organizer's page) and `from` is filled in by the room, so a page can't pose as another.
  Every `a=candidate` line that isn't `typ relay` is removed and every `c=` line's address is zeroed;
  pages gather relay candidates only anyway (`iceTransportPolicy: "relay"`), so no player's address
  reaches another player, only Cloudflare's TURN. At most 80 handshake messages per socket per 10 s.
  Credentials: with the secrets `TURN_KEY_ID` and `TURN_KEY_API_TOKEN` (a TURN key from Cloudflare
  Realtime: dashboard -> Realtime -> TURN Server -> Create), the room asks
  `rtc.live.cloudflare.com/v1/turn/keys/<id>/credentials/generate-ice-servers` for 24 h credentials,
  reuses them for 6 h, and drops port-53 and STUN URLs. Without those, a fixed login: `TURN_STATIC_URLS`
  in wrangler.toml (now ExpressTURN's free plan, `free.expressturn.com:3478`, 1,000 GB a month, one
  server in Amsterdam: ~0 ms ghosts in Europe, ~110 ms for US players, Node harness) with the secrets
  `TURN_STATIC_USER` and `TURN_STATIC_PASS`. Every page in a cup gets that login, so a leaked one is
  fixed by "Refresh Username, Password" in the ExpressTURN dashboard and setting both secrets again.
  `TURN_DEV_ICE` (a JSON iceServers list) is for
  local testing (`cup-test-tools/rtc/turn.mjs`, `cdp/sc_rtc_rig.mjs`). Neither set: pages stay on the
  mux exactly as before. The mux still carries every state, so a page whose WebRTC fails only loses
  time. TURN traffic is billed by Cloudflare per GB, not per request (`competitions/README.md`, "Cost
  on Cloudflare").
- **Cost on the free plan:** incoming WebSocket messages bill 20 to a request. A page bundles everything
  it sends into one frame: every 200 ms while its car is moving (the organizer: while anyone's is) and
  every second otherwise; clicks, finishes and phase changes go at once. Pages drop what carries
  nothing (the organizer's empty car batches, repeated car states, most pings between rounds) and
  send nothing from a background tab unless racing or organizing (`competitions/README.md`, "Cost on
  Cloudflare"). Measured: about 3.9 frames a second per driving page and 0.1-0.3 between rounds. An
  8-player cup is about 1.5 requests a second while everyone races and about 0.1 between rounds.
  Spectating and live timing send nothing of their own. The room rejects more than 60 frames a second
  from one socket.
- **Cup PBs go on the boards:** with "Upload PBs" on in a cup's rules (the default), a personal best set
  in a cup is uploaded like any other run: the normal replay check, then Kodub, and it shows on the
  boards at once. If the upload fails it is queued and retried like any other PB.
  Until 2026-11-08 cup PBs were held (`lobby_runs` in the `AntiCheat` Durable Object) until the owner
  verified them in Race Control -> Anti-cheat -> "Lobby PBs to review". Nothing is added there any
  more, and the Durable Object puts any still waiting up when it starts; the card only shows if one is
  left. Ones the owner hid stay hidden (Allow under "Hidden from the boards" puts them up).
  A cup with player collisions never saves or uploads a time.
  Cup finishes are checked on the organizer's page instead: each racer's finish carries its replay,
  which the organizer runs through the game's own physics (`competitions/README.md`).

## Worker names: nsws-api and the old pt-leaderboard-proxy

The Worker is `nsws-api` (`proxy/wrangler.toml`). It was `pt-leaderboard-proxy` until 2026-12-08, when
Securly (school filter) blocked that name as an anonymous proxy. Every Durable Object class and its data
moved over with a `transferred_classes` migration; the secrets were set again on `nsws-api`.

`pt-leaderboard-proxy` is now `proxy/alias`: a tiny Worker that forwards every request (WebSockets too) to
`nsws-api` over a service binding, for cached pages, old links and old Better Editor copies. Pushes don't
deploy it; `npx wrangler deploy` from `proxy/alias`. Deploying the old full Worker code to that name is
refused by Cloudflare (its classes now belong to `nsws-api`), so it can't undo the move.

`DISCORD_REDIRECT` is the nsws-api callback; both addresses are registered with Discord.

## HTTPS fallback for sockets

School and work firewalls often block WebSockets but let ordinary HTTPS through (that is why the
leaderboards work there). Everything in a cup is a WebSocket: the matchmaking sockets
(`/nsws/cup/host`, `/nsws/cup/join`), the relay (`/nsws/cup/mux`) and the cup chat
(`/nsws/chat?cup=`). So all of them go through `window.__nswsSocket` (`mod/nsws_socket.js`), which
is a real WebSocket whenever one can open, and otherwise carries on over HTTPS without the page
noticing. The main chat has its own fallback (see "Chat") and doesn't use this.

- **When it switches:** a socket that is refused, or not open within 8 s, reopens over HTTPS. If
  that works, the page remembers it for 12 hours (`_nswsChatHttpAt`, the same key the main chat
  uses) and later sockets go straight to HTTPS. Once a visit the page quietly tries a WebSocket
  again, and if it opens, the next visit uses WebSockets.
- **Sockets that open and then stop:** some filters let the WebSocket open and then hold back or
  cut its traffic without closing it. The relay pings when it has heard nothing for 5 s (the room
  answers "pong" itself) and treats 15 s of silence as a drop; the cup chat does the same with an
  unanswered 30 s ping. Two such breaks (or 1006 drops) within 10 minutes, counted once per 5 s so
  a deploy is one, set `_nswsSockBreakAt`, and the cup's sockets use HTTPS for 12 hours. The
  once-a-visit check doesn't clear it (a socket opening proves nothing there), and the main chat
  doesn't read it. Tested behind a fake firewall that stalls WebSockets after they open: on HTTPS
  about 30 s after the stall, where the old page heard nothing for the rest of the test.
- **Joining tries again (v14.23):** school filters often hold, cut or silence a page's first cup
  socket and let the next one straight through, which players saw as "The cup didn't answer in
  time" or "WebSocket closed before receiving answer" until they pressed Race again. The join card
  (`competitions/src/ui/hub.ts`) now makes up to 3 tries: the first gets 12 s, later ones 20 s, and
  a join socket that opened on a real WebSocket but heard nothing for 6 s is closed with `stale()`
  (a break, so a network that silences every socket ends up on HTTPS). Full, kicked, ended and
  server refusals are never retried. A failed try cancels its join socket and closes its relay link
  (`Client.dispose` in main.bundle.js). Tested with a fake filter on the first cup socket: silent
  after opening 20 s error -> joined in 8.4 s, cut instantly error -> 1.0 s, every socket silent
  never -> 15.2 s over HTTPS.
- **The bridge:** `SocketBridge` (`proxy/src/bridge.js`, binding `BRIDGE`, migration `v6`), one per
  cup code. It opens the real WebSockets to `LobbyRoom` and `ChatRoom` on the page's behalf, so
  those rooms see ordinary sockets and needed no changes. `/nsws/sock/open` resolves a socket path
  with the same checks and limits as the WebSocket routes (`cupTarget`, `chatTarget` in
  `worker.js`), so nothing else can be reached through it. `/nsws/sock/down` and `/nsws/sock/up`
  carry the traffic. Site only, `text/plain` or binary POSTs, so there is no CORS preflight.
- **One session per page and cup:** every socket a page has in a cup shares one stream down and one
  stream up, numbered so that nothing is lost or doubled when a request drops and is retried.
  A page that stops calling for 45 s is gone, and its sockets close with 4001, which the rooms treat
  as a dropped connection (the relay parks, the organizer can reclaim the code). Nothing is stored.

**Keeping it inside the free plan.** Each request counts against Workers' 100,000 a day, and
each request to the bridge counts against Durable Objects' 100,000 a day.

- **Down** is one streamed response that stays open for 30 s and gets everything as it comes,
  however busy the cup is: two requests a minute. If the network's proxy holds a response back
  until it ends (the first byte doesn't arrive in 5 s), the page long-polls instead (waits up to
  20 s, or answers after the relay's pace once something arrives) and remembers that for 12 hours.
- **Up** is one streamed request body per 50 s where the browser can stream uploads (Chrome, over
  HTTP/2). If the upload isn't acknowledged within 5 s (HTTP/1.1, or a proxy in the way), the page
  sends one POST per batch instead, never more than one at a time. While it does, the relay batches
  every 300 ms instead of every 200 ms (`window.__nswsMuxMinPace`).
- **Bodies are raw records**, `[u8 kind][u32 seq][u16 ch][u32 length][bytes]`, never JSON or
  base64. The Worker passes `/down` and `/up` straight through without reading them, so a 300 KB
  track transfer costs it no CPU (the free plan allows 10 ms a request).
- **One bridge per cup**, not per player, so the Durable Object time (13,000 GB-s a day free) grows
  with the number of cups using the fallback, not the number of players.
- **Only blocked networks use it.** Everyone else stays on WebSockets, where incoming messages bill
  20 to a request.

Measured locally (`wrangler dev`) with a car-state frame every 200 ms, per racing player:

| Network                                        | Worker requests                          |
| ---------------------------------------------- | ---------------------------------------- |
| WebSockets (normal)                            | ~0.25 a second (20 messages bill as one) |
| Streams both ways (Chrome, where allowed)      | ~4 a **minute**                          |
| Stream down, one POST per batch (Firefox, Safari, HTTP/1.1) | ~3.3 a second while driving, ~2 a minute otherwise |
| Long-poll down, POST up (proxy holds responses back) | ~3.3 POSTs plus up to ~3 polls a second while driving |

Each Worker request to `/sock/down` or `/sock/up` is also one Durable Object request. The bridge's own
sockets to the rooms bill like any WebSocket player's. So a fallback player in Chrome costs less
than a WebSocket player, and one on POSTs can race for about 8 hours a day before the free plan's
100,000 requests run out. If many players at once end up on POSTs, the $5 Workers Paid plan
(10 million requests a month) removes the limit.

## Custom tracks, clubs and submissions

`src/trackhub.js`, the `TrackHub` Durable Object (one instance, `"global"`, binding `TRACKHUB`,
migration `v7`), behind `/nsws/tracks/*`. Only the site may call it (the Accounts Origin check). Every request is at most one
call to the object; errors are `{ error }` with a sentence for the player, 429 when rate-limited.
An account is the userId (SHA-256 of the token); the token is never stored.

- **Packs.** `POST pack` stores an `NSWSPack1...` code (4 MB at most) as-is and answers a
  10-character id; the same pack always gets the same id back. 30 new links a day per address and
  per account. A pack nobody has opened for 180 days is deleted. `GET pack/<id>` reads it; `/t/<id>` is the unfurl page (pack
  name, track count, first names) that sends players on to `SHARE_SITE?tracks=<id>`, like cup links.
- **Clubs.** `club/create|get|join|leave|mine|members|update|role|delete` and
  `campaign/get|save|delete`. `GET club/<code>` is public; a club by its id and `campaign/get` need
  membership or the current invite code, so a new code locks out kicked members. Up to 3 owned and
  20 joined clubs per account, 20 campaigns of 25 tracks per club, 8 MB of codes per club. Each
  campaign keeps a JSON summary of its tracks, so a club page never reads the track codes.
- **Submissions.** `submit` (3 a day per address and per account, one an hour, 10 waiting per account, 2 MB per
  code) and `submissions/mine`. A submission is `new`, `shortlist` (players see "In review"), `changes`
  (the builder was asked for a new version), `planned` (week and map number) or `rejected`.
  `submissions/update` replaces the code of the player's own `new` or `changes` submission (5 a day): `rev`
  goes up, it returns to `new`, and reviews stay marked with the version they were written for.
- **Mapping Council.** The board for submissions (`mod/nsws_council.js`), open to accounts holding the
  `council` role (a grant tag, given in Race Control → Roles) and to the owner. All routes are
  `POST council/...` with the member's `token`; the Worker asks Accounts `councilMember` (kept 60 s per
  isolate, so a role taken away stops working within a minute) and passes `who = { userId, nickname,
  owner }` to the hub. `council/submissions` is the whole list without codes or texts: per submission
  the verdict tally, average mark, the member's own verdict, claim, unread council talk and unread player
  replies, plus the council's names and a `stamp`. `council/pulse` returns only the stamp (one row in
  `sub_stamp`, raised by every change), so an open board polls it every 45 s and re-reads the list only
  when it moved. `council/submission/<id>` gives reviews, talk and the player thread and marks them read;
  `.../code` the track code; `.../review` (one per member: yes, maybe or no, marks 1 to 5 for flow,
  scenery, fun and fresh, a note, "drove it"); `.../note` (council-only talk, table `sub_notes`, which
  also logs every decision, claim and new version as kind `log`); `.../claim` ("I'm testing this
  one", one member at a time, `take` replaces another's, forgotten after 3 days); `.../status`
  (`changes` needs a `message`, which is sent to the player); `.../message`; `.../delete` (owner only).
  `GET /nsws/council` is the public list of council names for the credits, cached 5 minutes.
- **Submission messages.** Table `sub_msgs` (one row a message, `who` owner (the council) or player, `seen`
  once the other side has read it, `by_name` the member who wrote it, which only the council sees). The
  page (`mod/nsws_submsgs.js`) asks `submissions/inbox` when it loads, shows each thread with an unread
  council message, marks it with `submissions/seen` and answers with `submissions/reply` (500 characters,
  3 in a row until the council answers, 20 a day, none while chat-banned). The inbox also says whether the
  account has ever submitted (`submitter`); a browser told no doesn't ask again for that account.
- **Storage.** SQLite refuses values over 2 MB, so pack and submission codes are split across
  `blobs` rows. Each address may store 30 MB of codes a day across packs, campaigns and
  submissions. Rate limits are daily counters in the `limits` table (yesterday's rows are dropped
  on the first hit of a day). Every filtered column is indexed and every list has a LIMIT.

## Discord

`src/discord.js`. A player connects their Discord account from Garage → Tags (Connect Discord) and
gets the `DISCORD` tag once that Discord account is in the NSWS server.

- **Sign-in.** `POST /nsws/discord/start` (`{userToken, back}`, site only) stores a one-time `state`
  for the account in `Accounts.discord_states` (15 minutes, one per account) and returns Discord's
  authorize link (scopes `identify guilds.members.read`, redirect `<worker>/nsws/discord/callback`).
  The page opens it in a popup it opened during the click; a blocked popup gets an Open Discord link,
  and the desktop app opens it in the system browser. Discord sends the player to the callback, the
  only route here that takes no Origin: it uses the `state` once, trades the code for tokens, reads
  `/users/@me` and `/users/@me/guilds/<DISCORD_GUILD_ID>/member`, and answers with a small page
  (connected / join the server / cancelled / ran out / failed) that posts `{nswsDiscord}` to the game
  window and closes itself when it can.
- **Joining later.** Until the account is seen in the server, `discord_links` keeps its OAuth tokens.
  The page calls `POST /nsws/discord/check` on load, when its tab gets focus again, and from the
  I've joined button; the Worker asks Discord at most once every 5 s per account and refreshes an
  expired token (a refresh token works once, so the new pair is saved even when the look fails).
  A dead token answers 409 `relink`. Once the player is in, `in_guild` is set, the tokens are
  deleted and the tag is theirs; leaving the server later doesn't take it away.
- **One to one.** A Discord account linked to a second NSWS account moves there; the first loses the
  tag. `POST /nsws/discord/unlink` disconnects and takes the tag off if it was worn.
- `refer/me` and the other tag replies carry `discord: {name, inGuild} | null`. Config:
  `DISCORD_CLIENT_ID`, `DISCORD_GUILD_ID`, `DISCORD_INVITE` in wrangler.toml and the secret
  `DISCORD_CLIENT_SECRET`; without all three the routes answer 404 and the page says connecting
  isn't switched on yet. The Discord application must list the callback URL as a redirect.
  `DISCORD_API` / `DISCORD_AUTHORIZE` point at a fake Discord for local tests.

## Feedback

`src/feedback.js`, the `Feedback` Durable Object (one instance, `"global"`, binding `FEEDBACK`, migration `v8`).
The main menu's Give feedback bar (above Standings and Play) opens `mod/nsws_feedback.js`: up to 200 words and up
to 3 images or videos, each under 10 MB. Race Control's Feedback tab is the only reader.

- **Send:** `POST /nsws/feedback/send`, site only, `text/plain` body like a chat upload: a 4-byte big-endian header
  length, header JSON `{token, nickname, visitor, text, files: [{name, size}]}`, then the files' bytes in order. The
  Worker hashes the token to the userId (the token is never stored) and refuses any banned account, chat-only bans
  included (`403 {banned: true}`); IP bans are refused like every other route. The object checks the word count,
  line breaks are kept, and each file's bytes must sniff as PNG, JPEG, GIF, WebP, AVIF/HEIC, MP4/MOV or WebM.
  The browser's client (browser, OS, device, country) is saved with it.
- **Limits:** one per 30 minutes per account and per browser (`nsws_visitor`), three per 30 minutes per address
  (a school shares one), 300 a day in all, and 1 GB of files stored (then text only). The owner skips the gap. The page
  remembers the account's next allowed time (`_nswsFeedbackNext`) and its chat ban (`_nswsAccountBans`) to lock the
  box before anything is typed; the Worker's check is the real one.
- **Storage:** files in 1 MB `parts` rows; `meta` keeps the stored bytes and today's count so nothing sums the table.
  Nothing expires: deleting in Race Control frees the space.
- **Owner routes** (`/nsws/feedback/admin/*`, the owner's key as `token` in the body, from anywhere): `list` (30 newest,
  `before` for older; marks them read), `unseen` (count for the tab label, one request per Race Control opening),
  `file/<id>-<n>` (the bytes, fetched into a blob URL), `delete/<id>`, `message/<id>` (`text`, below).
- **Messages,** like submission messages. Table `msgs` (one row a message, `who` owner or player, `seen` once the
  other side has read it). Race Control writes under any feedback with `admin/message/<id>`; `list` carries each item's
  thread and `replies` (unread), orders by `last` (the newest feedback or message, column added by `meta.schema` 1)
  and marks the replies read, and `unseen` counts them with the feedback. The player routes take `{token}`: `inbox`
  (feedback with an unread owner message, plus `sender`; asked once a page load at most once a minute, and only by
  browsers whose account has sent feedback, `_nswsFbSender`), `mine` (up to 10 threads, listed in the Give feedback box),
  `seen` and `reply` (500 characters, 3 in a row until Race Control answers, 20 a day, none while chat-banned). The
  popup is `mod/nsws_submsgs.js`'s box (`talk`), taking turns with submission messages (`later`). Deleting feedback
  deletes its messages.

## Name moderation

Every name and line players write goes through the chat's filter (`proxy/src/chatfilter.js`:
`cleanText` strips invisible and direction-changing characters and zalgo, `censor` replaces slurs
with `#`; `moderate` is both): chat messages and nicknames, lobby names, lobby nicknames and lobby
chat. Usernames follow the same filter: a profile save (`POST /v6/user`) or a name check whose name
has a slur is refused (`422 {nicknameBlocked}` / `{available: false, blocked: true}`, shown as "That
username isn't allowed"), upload nicknames are censored before they reach Kodub, and every nickname
the leaderboard routes hand out is censored on the way out. Bans and name matching still use the
raw name.

## IP bans

`BANNED_NICKNAMES` hides a name from the boards. A banned address can still play: GETs and the POSTs in `BANNED_POSTS`
(`playsWhileBanned` in `worker.js`) go through with `cfg.ipBan` set, and everything else (chat, cups, sockets, track
links, clubs, submissions) gets `403 {"banned": true, "until": <ms or null>, "reason": <text or null>}`. Of what goes
through, uploads (`/v6/leaderboard`, Custom Tracks `board/submit`) get the same 403, profile saves that change the name
or country get 409, and `names/check|claim` say banned. `refer/me` carries the ban (`ip: true`), so the page shows a
notice once a visit (`showBanned` in `mod/nsws_traffic.js`, the game's own message box) and locks the profile like an
account ban.

- **The address is a hash:** `ipHash` in `worker.js`, the first 16 hex characters of
  `sha256("nsws-chat-ip:" + address)`. Raw addresses are never stored, though a hash of an IPv4 address can be
  reversed by anyone who has the database. IPv6 counts per /64, since a home connection holds a whole /64.
- **Who holds what:** `TrafficStats.ip_bans` is the list; every change writes it to KV (`ip-bans`). Each Worker
  instance rereads KV every `IP_BANS_TTL_MS` (2 minutes; a read per instance counts against KV's 100k a day), so a
  ban reaches the other instances within a few minutes, and bans keep working on a bad day. If KV can't be read the
  instance keeps its last list. The global `ChatRoom` has its own `ip_blocks` copy, which takes effect at once, so a
  kicked player can't reconnect through an instance that hasn't heard yet.
- **Finding the address:** Race Control -> Bans -> "Find a player" searches names like the Tags tab (any part of any
  name an account was seen with), then looks each of that account's names up in `sessions.ip` and lists the addresses
  with the other names on them and a warning past 3 browsers (probably a school or workplace). An address shows as the
  first 8 characters of its hash, never an IP, so it is banned from its row; "Ban an address" is only for a real IP. The chat's Moderate menu uses
  `messages.ip`, or the sender's open socket for older messages. Visits and messages from before this feature have
  no hash. Beats name their own nickname, so a lookup is only as honest as the page that sent it.
- **Cost:** `sessions_ip` indexes only `ip`, one row written per visit. Don't add `nickname` to it: every beat's
  UPDATE sets that column, which would rewrite the index entry per beat. A lookup walks the index, so it reads
  every session with a hash; only the owner's click pays for that.
- **Ban message:** optional, up to 200 characters, from the Bans tab or the Moderate menu. It is saved with the ban
  and copied into the KV list (`[until, message]`), so a banned player sees it in the ban notice, within a few
  minutes like the ban itself. To change one, unban and ban again.
- **Their runs:** the ban saves every name its address's sessions used (plus the name it was made on, up to 50) and
  copies them into the KV list (`[until, message, names]`). While it lasts, the Worker adds those names to
  `cfg.banned`, so they leave boards, ranks and live standings like `BANNED_NICKNAMES`, and the runs come back when it
  ends. Locked standings are static files, so `/nsws/late` lists the names and the page takes them out. A beat's
  nickname is only the page's word.
- **Renames:** names alone missed a player who renamed (Hiksi came back as Simo_900, 2026-11-07), so each ban also
  keeps the accounts that hold its names in `Accounts` (`ip_bans.users`, KV `[until, message, names, accounts]`,
  accounts as `[userId, the name that found it, its other names]`). The Worker hides those userIds under any name, and
  their other names for locked standings; an account found through a `PUBLIC_NICKNAMES` name, or the owner's, is
  skipped. Bans from before this get their accounts when `TrafficStats` next wakes (and again on each wake while
  `Accounts` can't be reached). A name `Accounts` never saw finds no account.
  `PUBLIC_NICKNAMES` are never hidden this way. Freezing a week during a ban leaves that player out of its file for good.
- **The owner:** can't ban their own address or their own message. A request with the owner's key passes, and
  `OWNER_ROUTE` skips the check on Race Control's routes, so the owner can lift a ban from a banned network.
- **Not covered:** a cup socket that is already open keeps running until it drops (only new ones are refused). A VPN
  or a new address from the ISP gets past any IP ban, and everyone sharing a banned address is blocked with the player.

## Account bans

A ban on one account (its userId, `sha256(token)`), in two kinds. **Ban:** it can still play, but its runs leave every
board, rank and standing (live and locked, Custom Tracks boards too), its uploads get `403 {"banned": true, "account": true, ...}`
(the game keeps the PB on the device and shows a toast, `__nswsUploadRefused`), it can't post in the chat, and the
page shows a notice once a visit. **Chat ban:** it only can't post, react, edit or send files in the chat. Under
either, a profile save that changes the name or country gets 409 (the Worker compares with Kodub's copy), and the
page locks the nickname box, the country button, Delete and Import.

- **Where:** Race Control -> Bans -> "Find a player" (any part of any name, or a 64-character user id), or the chat's Moderate
  menu (Chat ban... / Ban account...), which finds the account through `chat_links`, so a chat that was never linked
  to a profile can't be banned this way. Same lengths and optional message as IP bans.
- **Who holds what:** `TrafficStats.user_bans` is the list, published into the same KV value as IP bans (`ip-bans`),
  keyed by the userId, as `{ until, chat, reason, names, nick }`, so no extra KV read. `names` are the account's names
  in `Accounts` (claimed and WR names) when banned, `nick` the one it held. The global `ChatRoom` keeps
  `user_blocks` by chat uid; a browser the account links after the ban (`refer/me`) is added to it.
- **Boards:** `cfg.bannedUsers` hides the userId on live boards; the names go into `cfg.banned` too, since late runs
  and locked standings (`/nsws/late`) only carry names. An account `Accounts` never saw (no NSWS board, upload or
  profile read) has no names, so only its live runs are hidden.
- **Renames:** `names/check`, `names/claim` answer `{available: false, banned: true}` and a profile save gets 409 (the
  game puts the old name back) for any name but `nick`. Deleting a profile only happens in the browser, so the page
  stops it: `refer/me` replies carry `ban`, saved per profile in `_nswsAccountBans` (`mod/nsws_traffic.js`), which
  locks the nickname box and Delete in the profile screen and `deleteProfileSlot` itself (import over a full set of
  slots goes through it).
- **Timing:** a ban made in Race Control reaches the instance that saved it at once and the others within a few
  minutes; one made in the chat reaches every Worker instance within a few minutes, but the chat at once. The page
  learns it on its next `refer/me` (each visit, and now and then during a long one).
- **Not covered:** cups and real-time ghosts don't know accounts, so an account ban (unlike an IP ban) doesn't keep
  anyone out of them. A new profile (a fresh token) is a new account. Clearing site data undoes the page's locks, though the
  Worker still refuses the old account's renames and uploads.

## Grinding stats

`mod/nsws_grind.js` counts time, attempts, finishes, resets, respawns and PBs per track, after the
Openplanet plugin for Trackmania. It shows them in a Stats window on the main menu and, if the player
turns it on, in a panel during the race (Settings → Gameplay → Grinding stats, off by default, with
layout, background, colour, position and size). Both show the time since the last PB. The Share PB
image says how long the player grinded for that PB. Only solo runs count: not cups, multiplayer or
editor test drives.

`POST /nsws/grind/sync` takes `{userToken, id, add}` and answers with the account's totals.

- **Storage:** `Accounts` keeps one JSON row per account in the `grind` table, so a sync reads one row
  and writes one row however many tracks it holds.
- **Batches:** the page saves counts in localStorage and sends them as a batch with a random `id`. The
  row remembers the last 32 ids, so a batch resent after a lost reply counts once. With no `add` the
  call is a plain read and writes nothing.
- **Limits:** 500 tracks (the least recently played go first), 24 PBs per track (the first is always
  kept) and 70 days with driving. A batch that fails validation gets a 400 and nothing from it is saved. The page
  retries it three times, then drops it so it can't block later batches.
- **Requests:** a tab sends every 5 minutes at most while there are new counts, stretching to every
  30 minutes when many players are online, plus once on leaving a race and once on closing the page.
  Hidden tabs send nothing after that.
- **Trust:** the numbers come from the page, so nothing here feeds a tag or a leaderboard. Check them on
  the server first if they ever do. Only their owner reads the per-track detail; profiles show the totals.
- **Older PBs:** a track that already had a PB when its stats began is marked `o`, and the share image
  shows its numbers with a `+`.

## Settings presets

Settings → Presets (`mod/nsws_presets.js`): each account has 3 named slots for its own settings and 3
for presets other players shared. A preset is `{s, k, x}`: the game's settings by name (not Language),
its key bindings by name, and the mod's own stored settings (clip/cup/ghost/PolyFX keys, Visual FX,
controller bindings, chat on/font/media, PolyFX preset; never the ATO link). Loading one fills the
Settings screen like Reset does, so it needs Apply; Cancel also undoes the mod settings it changed.

`POST /nsws/presets/<route>`, text/plain JSON with `userToken` (except `get`):

- `list` → `{own: [3], shared: [3]}`, each `null` or `{name, author, data, at}`.
- `save {slot, name, data}` (own only), `rename {kind, slot, name}`, `delete {kind, slot}`; `kind` 0 =
  own, 1 = shared. Each answers with the new list.
- `share {kind, slot}` → `{code}`, 8 characters. The link is `__nswsShareBase + ?preset=CODE`.
  `preset_shares` keeps its own copy, so a link keeps giving what was shared after the slot changes or
  is deleted. The same name, author and data give the same code; 20 new codes an hour per account (429).
  A shared-with-me preset keeps its original author.
- `get {code}` → `{name, author, data}`, no token needed; `accept {code, slot}` copies a share into a
  shared slot.
- **Trust:** the Worker only checks shapes and sizes (names 24 characters, censored; data 16 KB). The
  page takes a value only if the Settings screen offers it on that device (`settingChoices` in
  main.bundle.js, filled by the row builders), so a shared preset can't set an Ultra shadow level a
  weak GPU can't run or anything a button couldn't.
- Banned addresses can list, save, load and accept presets but not share them.

## Player profiles

Clicking a name on a leaderboard, in the standings or in the chat opens that player's profile
(`mod/nsws_profile.js`): their car (drawn by the game's own thumbnail renderer, `__nswsCarThumb`,
turned any way by dragging; double-click puts it back), flag, tags, where they place, their weekly
standings and their totals. Tabs switch between NSWS, Main (official tracks), Community (Kodub's
community tracks) and All; the choice is remembered.

- **NSWS boards:** the page reads every NSWS board itself through the normal `/v6/leaderboard` request
  (first 500 runs, with `nswsProfile=1`), so hidden times, bans and the anti-cheat apply as everywhere
  else. The boards are kept in the page (3 minutes for the live week, 20 for ended ones), and the
  Worker marks these replies `private, max-age` (2 minutes live, 15 ended; the Holiday Campaign's count as live) so the browser keeps them
  across reloads too. The first profile of a visit costs one Worker request per track (about 60; boards
  the snapshot covers call no Durable Object); later ones, and the same profile after a reload, cost
  nothing. A player is matched by nickname; on ended weeks, where entries carry userIds, every run of
  the same account counts, so runs under an old name are found too.
- **Refresh** re-reads only the live week's boards (the account part only if it is over 2 minutes old)
  and then waits a minute, counting down on the button.
- **Weekly standings** come from `__nswsStandingsData(week)` in `main.bundle.js`, the same code the
  Standings window draws ended weeks with, so the two always agree. The live week is worked out from
  the boards already read. Locked weeks keep the names players had when the week ended, and a rename
  leaves nothing on the Worker linking an old name to the account, so `oldNames` lines each locked
  board up with today's (names on both pin the order; between two pins with as many unpinned runs on
  each side, the runs are the same) and takes an old name for the week when two of its boards agree.
- **`GET /nsws/profile?nick=`** (site only) answers the account part: worn tag, owned tags, hours,
  bingos, WR count and King, confirmed referrals, first-seen date and grinding totals
  (`Accounts.publicProfile`). It finds the account by exact nickname (names are unique) and never
  returns a userId or token. Banned names get `{found: false}`. Answers are cached for 2 minutes
  per name in the colo's cache, so a popular profile costs the Accounts object one call per
  2 minutes. While Durable Objects are limited it answers `busy`, and the window shows the boards
  without the account part.
- **`GET /nsws/profile-runs?nick=&tracks=id,id,...`** (site only, at most 20 track ids) answers the
  Main and Community tabs: `{found, runs: {trackId: {position, frames, total} | null}, failed}`.
  Those boards are far too big to read, so the Worker asks Kodub for the account's own entry
  (`leaderboardUserEntry`) and the board's size (`amount=1`, kept 10 minutes per instance): two
  subrequests a board, under the free plan's 50. Positions are Kodub's own, so a player banned on
  NSWS above them still counts. The account's userId comes from the same `publicProfile` call as the
  account part and stays in the colo's cache (`nsws-profile-owner.invalid`), so it costs no extra
  Accounts call; answers are cached 10 minutes per name and track list. The tabs load only when
  picked: Main is one call, Community four.
- **Spam limits:** the page sends at most 12 player lookups (account or runs calls) in a burst, then one
  every 4 seconds, counted across reloads in localStorage; a profile closed before its turn sends
  nothing, and a waiting one says so. Both profile endpoints also answer 429 after 60 calls a minute
  from one address (counted per Worker instance), before any cache, Accounts or Kodub call.

## Bad days (free-plan limits)

On the free plan the Durable Objects have daily limits (100,000 requests, 5M rows read, 100,000
rows written). Once one runs out, every DO call fails until about 00:15 UTC. Each Worker instance
then stops calling DOs for 10 minutes at a time (`doLimited()`), and what still works is:

- **Leaderboards** load, filtered by the anti-cheat's last verdicts. Every 5 minutes a cron asks
  `AntiCheat.saveSnapshot()` to save them to Workers KV (binding `FALLBACK`, only when they
  changed). Per board, the snapshot holds the newest run id seen, the runs to hide, the lobby holds,
  and the valid runs newer than that id. Each board's part is kept in the object (`snap_tracks`) and
  worked out again only when that board changed (`snap_dirty`), so a cron with nothing new reads
  one row. Rebuilding every board on every cron read the whole `runs` table 12 times an hour; with
  week 11's reused track (2,000+ old Kodub runs) that alone used up the 5M daily reads on 10-29.
  While limited, a board uses this instance's own verdicts
  first, then the snapshot. A run newer than both stays hidden until the anti-cheat is back,
  because no upload reaches Kodub through the proxy while it is limited. A board neither has seen
  counts as all legacy, as it would on its first anti-cheat visit.
- **Everything else** that needs a DO answers `503 {error:"busy", retry:600, until}`, where
  `until` is the expected lift (00:15 UTC). This covers uploads to NSWS boards, chat, chat images,
  accounts, poll votes and cups. A beat answers `200 {busy:true, nv, until}`, with no `ann` or
  `pv` keys so the page leaves its announcement alone, and the page keeps that beat's counts for
  the next one.

On a normal day leaderboards read the same snapshot first. A board whose runs the anti-cheat had
all seen when the snapshot was saved (id up to the board's newest, or in its valid list) is
filtered from it, with no Durable Object call. Only a board with a newer run asks
`AntiCheat.classify`. The snapshot also holds each synced track's week and, every 15 minutes, the
WR holders from `Accounts.wrKeys()`. Names go to `Accounts.observeNames` only for runs newer than
the snapshot, and `noteWrs` is skipped when the snapshot already has that holder. So a fresh Worker
instance no longer spends up to 4 DO calls on its first view of each board. A verdict that changes
later (a legacy run found invalid, an owner approval) reaches boards within about 10 minutes
(the 5-minute cron plus each instance's 5-minute copy).

The page side is `mod/nsws_offline.js`. `__nswsBusy` remembers `until` and tells the player once;
any normal reply (a beat, a chat connect, a queued upload) clears it early. A PB whose upload got a
busy, 5xx or no reply goes in a queue (`_nswsUploadQueue`) and is sent through the game's own
`syncRecord` once the server is back. While busy, one queued upload is still tried every 10
minutes. Cup PBs are queued too.

A queued run remembers when it was set (and its time, so a later record on that track never takes the
date) and its upload sends `nswsAchievedAt`. The Worker notes each spell in which it refused uploads
for the limits in KV (`upload-outages`, `{from, to}`), and believes the date only inside one of them
(10 minutes' slack before `from`). The anti-cheat stores it (`runs.achieved`) and gives the run a
`tie_id`: the smallest id among equal times on that board set after it, so the run sorts where it
would have landed. Equal times always go to whoever set theirs first: the Worker sorts them by Kodub's upload id (a
reverted PB by its old run's id, a hidden week's two boards together), and the snapshot's per-board `late` list ([id, tie id, achieved, nickname, frames, week]) moves
backdated runs into place. `GET /nsws/late?week=N` (site origin, ended weeks only) hands that list
out, and the standings page adds the runs set before an ended week's `frozenAt` to its saved file
(only files that carry `runs`, written by the freeze script since this change).

The chat shows its last 40 messages (`_nswsChatLog`) and "paused until …", and looks again every 10
minutes. A busy poll ends the HTTPS session, so the page goes back to WebSockets afterwards
instead of long-polling for 12 hours.

If the Worker itself is out of requests, nothing answers at all. Every board the game loaded is
kept in Cache Storage (`nsws-boards`, the newest 60) and shown with a "saved copy" note;
standings keep nicknames only. Tags and the bingo card show the last account state
(`_nswsAccountState`, up to 7 days).

Testing: copy `proxy/` next to the repo (not under %TEMP%), add a route that sets `doLimitedUntil`,
and run `wrangler dev --test-scheduled` (`/__scheduled` runs the cron). `bad-day-test/` next to the
repo has the scripts.

## Content security policy

`index.html` carries a `Content-Security-Policy` meta tag, so player text that ever reached the page as HTML could not run as
script and take the account token out of `localStorage`. The page had no such hole when it was added (player text goes in
with `textContent`, links are checked for `http(s)`); the policy is the second lock.

- **Script** may come only from the site itself, Better Editor (`brinleyww.github.io/Better-Editor-PT/` and the Worker's
  mirror under `/be/`), `disable-devtool` on jsDelivr (that one file), YouTube's player (`www.youtube.com`, the music
  window) and `localhost` (a Better Editor copy under test). **No inline `<script>` and no `onclick=`-style attributes run**,
  which is why the site's settings moved from `index.html` to `mod/nsws_config.js`.
- **When adding to the site:** a script from a new host needs that host in the tag, or it silently doesn't load (the console
  says so). Never write an inline script or an `on...=` attribute; use a file and `addEventListener`. A changed API hostname
  changes the mirror entry too.
- Workers may be the site's own files or `blob:` (the block, merge and Draco workers). `<object>`/`<embed>` and `<base>` to
  another site are off. Images, media, frames, styles and connections are not limited: tab out frames any site, chat shows
  GIFs from KLIPY, and the music window plays the player's own links.
- `'unsafe-eval'` is in the list because Safari before 16 refuses WebAssembly without it. Nothing on the site calls `eval`.
- The Worker's own pages (`/c/`, `/t/`, the Discord page) escape what they print, and uploaded chat and feedback files are
  sent with `nosniff` and a sandbox policy.

## Abuse limits (v13.28)

Checks added after a security pass. None of them is a setting; the numbers are constants next to the code.

- **Trusted headers.** The rooms trust `X-Chat-*` and `X-Cup-*`, so `connectSocket` deletes any the client sent.
  A main-chat socket with its own `X-Chat-Cup` used to count as a cup room: organizer mutes, and the alarm that
  empties the room. The main room also ignores that alarm and `cupmute` whatever sets them.
- **Chat ids are free**, so everything keyed on one has a second check by address:
  - A mute or ban also covers chat ids first seen after it on the same address, for 24 hours (`inherited`,
    `chat_ids`). Ids that were already chatting from that address (classmates) are left alone. After a day the
    owner's IP ban is the tool.
  - 40 messages per 20 s per address across ids (`ipFlood`), 100 different long-polling players per address,
    40 model checks a day per address out of the 300.
  - A name held by another account shows as `Guest` (`Accounts.chatWho`); the id has to be linked to the holder
    (`refer/me`). Tags and the owner badge never came from the client.
  - Cup rooms ask the main room for the account ban at hello, and an address may open 30 cup chats per 10 minutes.
- **Uploads.** A non-owner's video is stored as a plain download (nothing here can look inside a video). A GIF frame
  held three times longer than usual is always one of the 16 sampled.
- **Runs.** An upload with a repeated form field is refused, so Kodub can never read a second `frames` or
  `recording`. Better Editor runs can't be replayed here; `recordingProblem` (macro.js) only refuses what is
  plainly not a run (unreadable, no inputs, under a second). A forged BE time with made-up inputs still passes.
- **Accounts.** Referrals: 10 codes a day per address, 3 for the same player (`redeem`). Per-address write limits
  per 10 minutes on the account routes (`ACCOUNT_WRITES_PER_10_MIN`, held per Worker instance), 3000 clip-view rows
  per account, a new bingo card no sooner than 10 minutes after the last, 12 feedback sends a day per address.
- **Cups.** A relay socket that never linked gives up its place when a room is full; a socket over 60 messages a
  second in three different seconds is closed.
- **Discord.** The sign-in link asks with `prompt=consent`. A link sent to someone else can still tie their Discord
  to the sender's account if they press Authorize; closing that needs the callback bound to the browser that started.
- **Usage caps**, so one player can't use up the day's free Cloudflare limits. Days are UTC, like Cloudflare's.
  - Chat (`DAILY` in chat.js, stored in the room's `daily` table): per player and per address, 1000 / 2500 messages
    (whispers included), 100 / 500 edits, 300 / 1500 reaction changes, 100 / 500 deletes. The owner has none.
  - Chat sockets: frames past 40 in 10 s are dropped, three such windows close the socket, and an address past 60,000
    frames a day can't connect until the next.
  - Every `/nsws/` and `/v6/` call except the owner's (`CALL_LIMITS` in worker.js): a limit per address and kind of call
    for 10 minutes and for the day, and 40,000 calls a day in all. Runs have their own, 300 and 2000; the page keeps a
    refused run and sends it later. Past a limit the answer is a 429 with `retry` (seconds), before any Durable Object
    is called. Counted in each Worker instance's memory, so a deploy starts them over.
  - A refused call is still one Worker request. Only a rate limiting rule on a custom domain stops those.
- **Not checked by the server:** bingo squares, Bolts and crate saves are whatever the page sends.

## Privacy note

Leaderboard reads for Not So Weekly Shorts tracks, submissions and profile
updates carry a player's `userToken` — an account secret — through this Worker.
Invocation logs are turned off in `wrangler.toml` because they would record
request URLs. Do not enable Logpush with request bodies or query strings for
this Worker, and do not add logging of `request.url`.
Tripwire reports (see Tripwires) keep no IP address.

## Reverting

`main.bundle.js.bak` is the bundle from before the proxy moved to this Worker.
To go back to the old proxy:

    cp main.bundle.js.bak main.bundle.js

drop the `__nswsApiBase` line from `mod/nsws_config.js`, and put back the
`window.__nswsLeaderboardBanlist = [...]` script there — that bundle reads the
ban list from the page. Times are then visible in the network panel again.

## Halloween event (2026)

A limited event, pseudo week 1031, label "Halloween" (`proxy/src/halloween.js`, `mod/nsws_halloween.js`, and the
week's entry in `main.bundle.js`; keep the dates, ids and Horseman time the same in all three). The week number is above
any real week and is never renumbered, since runs are stored under ids derived from it.

- Its boards are not secret, unlike `week >= CURRENT_WEEK`. Its first places don't count toward the NSWS King.
- Bingo marks for its card are only taken inside the window. The card counts alongside the weekly card.
- Tags: `haunted` (a bingo on its card, read from `bingo` in `ownedTags`), `pumpkin` (either side of a confirmed referral
  whose `at` is in the window, no extra rows: it shares the referrals scan) and `horseman` (a `tag_grants` row, written
  by `handleSubmit` for a run on `horsemanTrack` the anti-cheat passed at upload, at or under `horsemanFrames`).
- A run uploaded before the owner's page has synced the track is pending, so it never earns `horseman`. Open the live
  site as owner straight after a deploy that adds a track. Race Control can still grant it by hand.
- When the window ends the page drops the group from the Play menu and cup pools, and the theme and button go away.
  Tags stay. Nothing has to ship to end it. Boards still accept uploads after the end, but no page offers the tracks.
- Changing a track's parts starts it on an empty board. The Halloween card's layout is pinned to `BINGO_SEED` in
  `mod/nsws_halloween.js` (the first tracks it was dealt with), so swapping a track keeps marks on their squares.

## Holiday Campaign (January 2027)

A 30 day event with 8 Better Editor tracks, pseudo week 1225, and a town of windows every player lights together. All of it
is in `proxy/src/campaign.js`: `CAMPAIGN = {week, from, until, goal, steps, perTrack, tracks: [{id, side}]}` (side `cm`
Christmas or `ny` New Year). The dates (2027-01-01 to 2027-01-31, 00:00 UTC) are there once; keep `mod/nsws_campaign.js` in
step. Like Halloween's, the week number is never renumbered once runs exist.

Release order, all before `from`: the Worker, then the site, then the owner opens the site (it syncs the tracks) and races all 8.

**Boards.** Never secret once it has started, whatever `CURRENT_WEEK` is, and never the current week: no `week-start` key, no
crown, no best-track vote, no bingo card. Before `from` an upload is refused (409 `{error: "closed", opens}`, never sent to
Kodub), except the owner's, and everybody but the owner (his `userToken` or `nswsOwner`) reads an empty board (`{total: 0,
entries: [], userEntry: null, medals: null}`, `no-store`; the user entry route answers `null`), so his times stay secret until
midnight. After `until` uploads still go on the boards but light nothing. If the owner's page hasn't synced a track yet, its
runs are checked as the Better Editor runs they are (`CAMPAIGN_PAYLOAD`) instead of waiting.

**Medals.** As from week 14 on (see "Medal times"), with `from` as the release: the owner's run on the first day, then
retaken daily from everybody, last times kept after `until`. They need the owner's run on every track before the start.

**Windows.** `handleSubmit` calls `Accounts.campaignRun` once Kodub has taken a run the anti-cheat passed. The first finish on
a track and the next two improvements light one window each (`perTrack`). The same or a slower time again lights nothing, so
sending a run twice is safe. Runs that light nothing: refused ones, those of banned accounts, names or addresses, of players
banned from the track, and runs of a player whose best there is hidden. A call that fails is tried again after the reply.
Taking a run down later doesn't put its window out. Everything after Kodub's answer, for every week, is also held by
`waitUntil` (`sendRun`), so closing the tab doesn't lose the window.

- A run set before the end during a noted upload outage (`upload-outages`, "Bad days") and sent after it still counts.
- The owner's runs from before the start light nothing then. The first `campaign/me` after the start (his opening the
  campaign) lights one window for each, so the town is dark at midnight and he needn't beat his own Author Times.
- Windows are numbered 1 up to `goal` in the order they are lit, and each belongs to the player and track that lit it, for
  good, under the name the player had then. Lights past `goal` count for the player but have no window.

**Storage** (Accounts): `campaign_players`, one row a player (`runs`: `{track id: [best frames, windows]}`, `lights`, `sides`:
bit 1 all of cm finished, bit 2 all of ny; `windows`, the player's window numbers), `campaign_town`, one row with every counter
(`lit`, `players`, `reached`, `finishers` by track id, the newest 24 windows), and `campaign_windows` (`block`, `data`), the
windows in order, 100 a row, each `[userId, nick, track 0 to 7]`. Nothing counts rows: a run that lights a window is about 3 read
and 3 written, one that doesn't is 1 read, and a read of the town is 1 or none. The list of windows is kept in memory, but
the object leaves memory seconds after its last call, so it is read again often: 21 rows for the whole town.

**Routes**, all only from the site:

- `GET /nsws/campaign`: `{now, from, until, goal, steps, lit, players, reached: [ms or null, one a step], tracks: [{id,
  finishers}], recent: [{name, track (id), at, car (its car style, missing on older ones)}]}`. `lit` may pass `goal`. `recent` is the last 8 windows, without players who
  are banned or whose run is hidden (within 5 minutes or so). Each Worker instance keeps the counters for a minute (10 minutes
  after the end) and asks for none before the start. `now` is always fresh and the reply is `no-store`, so a page can set its
  countdown by it. 503 when the counters can't be had.
- `GET /nsws/campaign/windows?from=N` (0 to `goal`, else 400): `{from, names: [[name, track 0 to 7], ...]}` for windows N + 1 and
  up, so a page only asks for the ones it lacks. A player who is banned, or banned from that track, is "Anonymous". Each Worker
  instance keeps the names and asks Accounts only for new ones, when the count it knows (the minute above) has gone up. The list can
  be shorter than `lit` for a moment. 503 when there are none to give.
- `POST /nsws/campaign/me` `{userToken}` (text/plain JSON, as the other account routes): `{tracks: [{finished, lights}], lights,
  cm, ny, tags, windows: [n, ...]}`, tracks in campaign order, windows ascending.
- `POST /nsws/campaign/here` `{userToken}`: gives `frontrow` to an account whose page is open when the campaign opens; the
  reply is the account state `refer/me` gives. 409 `closed` before the start and 16 minutes after it. Beats do the same for
  visits that began by 2 minutes after the start (`drop_due` in TrafficStats, handed to Accounts by its alarm within about 5
  minutes), so pages from before v15.42 count too.
- An upload's reply gains `campaign: {lights (0 or 1), lit, mine (this player's windows on the track), firstFinish, window (its
  number, or null), tags (ids this upload earned)}` when the run counted. No `campaign` means it didn't.

**Tags** (`frontrow` is a `grant`, so Race Control can give it to someone who was missed. The rest are `kind: "campaign"`, no
grants, so Race Control doesn't list or give them): `jolly` all four cm tracks, `midnight` all
four ny ones, `lamplighter` a window in a town that has reached `goal`, whichever came first. They are kept for good, also if
a track is swapped out later.

Each open page that polls costs Worker requests (100k a day free), so the page should only ask while the town is on screen.
The page asks every 2 minutes for its first 10 minutes, then every 6, and not at all while its tab is hidden: about 245 a day for
one left open all day, so about 400 pages open around the clock would use up the 100k alone. A read of the names comes on top whenever a window was lit in between.
A Better Editor time can't be replayed here ("Abuse limits"), so made-up runs from made-up accounts could light windows.

## 2026 Wrapped

A player's year in numbers, for `mod/nsws_wrapped.js`. It costs one Worker request per player per day: the page keeps the answer.

**`POST /nsws/wrapped/me`** `{userToken}` (text/plain JSON, site only, as the other account routes; 200 per address in 10
minutes, 503 `busy` on a bad day; banned players get theirs too):

- `year`, `final` (2026 is over, UTC), `key` (below), `name`, `joined`. `joined` is when the account was first seen here. It is
  null for accounts already there when names were first kept (October 4 to 10) and for ones from 2027.
- `hours` (since October 14), `hoursTop` ("top N%" of players with any hours, null under 20 players), `wrs` held, `bingos`,
  `blackouts`, `votes`.
- `grind` (since October 30, or null): `since`, `seconds`, `attempts`, `finishes`, `resets`, `respawns`, `pbs`, `tracks`,
  `attemptsTop`, `days: {n, best: [day, seconds] or null, streak}`, `top` (5 tracks by time: `{id, name, seconds, attempts,
  finishes, resets, best}`, `best` null without a counted PB), `stubborn` `{id, name, attempts, seconds, best}` (the PB that took the
  most attempts since the one before it) and `climb` `{id, name, first, last, pbs}` (the biggest gain in frames from the first
  counted PB to the last), both null when there is none. Names come from the page and can be empty. Frames are 1/1000 s.
- `together` `{players, hours, attempts, finishes, resets}`: the whole site. Counts that can't be true next to the hours the
  Worker saw (`believable` in `src/wrapped.js`) are left out, here and in `attemptsTop`.

**Only 2026.** `playtime`, `grind` and `bingo` have a column `y26`: how the row stood as the year ended, written together with
the row's first change after it, so it costs no row of its own. Null means unchanged since. A grind batch with no 2027 day in it
(the player's own dates) still counts as 2026, however late it comes. From one that spans midnight only the 2026 days count, and the
tracks last driven before 00:00 UTC. WRs are saved on the first change after the year ends (`wrapped_site`, id 1), and votes go by their date.

**Rows.** `hoursTop`, `attemptsTop` and `together` come from one scan (2 rows read per account), kept in `wrapped_site` (id 0) for 6
hours, made again as the year ends, and for good 3 days later. Everything else is about 5 rows an answer.

**`data/wrapped26/`** is a static file of the boards of weeks 1 to 14, which have ended (never one of the live week). `index.json`:
`{built, boards: [{id, name, week, by, total}], site: {weeks, tracks, players, runs, updates, first}}`; `players` and `runs`
count weeks 1 to 14, `updates` the version numbers in git. `<first hex digit of the key>.json`: `{key: {p: [[board index, place, frames],
...], first (ms, the oldest run still on a board), rival: {name, both, ahead} or null}}`. The key is the first 12 hex digits of
`sha256("wrapped26:" + userId)`, so the files list no userIds. A rival needs 5 shared boards; names that share a word with the
player's own (second accounts), censored and banned names are never one.
