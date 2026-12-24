<div align="center">

<img src="docs/screenshots/logo.png" width="72" height="72" alt="">

# MEMO

**A private notebook for one person, running entirely on your own Cloudflare account.**

Pages · Pages Functions · D1 — no server to babysit, no third party holding your notes,
and small enough to live comfortably inside Cloudflare's Free plan.

</div>

![The MEMO feed: a month heatmap in the sidebar, the composer on top, memos below](docs/screenshots/feed.png)

<sub>Captured from v2.5.35 with a fictional September 2026 notebook. The <a href="docs/demo/notebook.json">demo notebook</a> and <a href="docs/demo/README.md">capture notes</a> are included for future screenshot updates.</sub>

---

## Contents

- [What MEMO is](#what-memo-is)
- [A tour](#a-tour)
  - [Capture](#capture)
  - [Markdown that stays plain text](#markdown-that-stays-plain-text)
  - [Tags that behave like folders — without being folders](#tags-that-behave-like-folders--without-being-folders)
  - [Select, batch, and undo](#select-batch-and-undo)
  - [Search: keyword first, meaning second](#search-keyword-first-meaning-second)
  - [The model lives on your device](#the-model-lives-on-your-device)
  - [Daily review](#daily-review)
  - [Statistics](#statistics)
  - [Storage](#storage)
  - [Share a memo as a card](#share-a-memo-as-a-card)
  - [Let an AI in, a little](#let-an-ai-in-a-little)
  - [Dark, small, and bilingual](#dark-small-and-bilingual)
- [How it works](#how-it-works)
- [Getting started](#getting-started)
- [Deploying to Cloudflare](#deploying-to-cloudflare)
- [Upgrading to end-to-end encryption](#upgrading-to-end-to-end-encryption)
- [Public demo](#public-demo)
- [Configuration](#configuration)
- [Security](#security)
- [Storage and Free-plan limits](#storage-and-free-plan-limits)
- [Scripts](#scripts)
- [Tests and project layout](#tests-and-project-layout)

---

## What MEMO is

MEMO is a single-owner notebook: one passcode, one notebook, one account. It is the
kind of app you deploy once and then forget is infrastructure.

- **Yours alone.** Your notes live in your own D1 database, end-to-end encrypted: text,
  images and tag names are sealed on your device with keys made from your passcode, and
  neither the passcode nor a key ever leaves it. The server stores what it cannot read.
- **Open to an AI, on your terms.** An MCP server lets an assistant work with the notebook
  under an access key you shape: write-only, some tags only, nothing with a private tag,
  a daily limit, an expiry date.
- **Instant after the first visit.** Every device keeps an encrypted snapshot of the
  notebook in IndexedDB. A page load is one incremental sync, not a full download —
  the same whether the notebook holds 90 memos or 9,000.
- **Finds notes by meaning, without sending them anywhere.** An optional embedding
  model runs in your browser through WebAssembly. Keyword hits always come first;
  memos that merely *mean* the same thing are added underneath.
- **Shaped for the Free plan.** No R2, no queues, no cron. Images are compressed in
  the browser and stored in D1. Reads are cheap, writes are budgeted.

---

## A tour

### Capture

The composer sits at the top of the feed and stays out of the way. Type, tag,
send. Tag autocomplete offers the paths you already use, so a notebook does not
quietly grow three spellings of the same idea.

![The composer, mid-note, with tag autocomplete offering #life/cooking, #life/garden and #life/running](docs/screenshots/write.png)

Images arrive by picking, pasting, or dragging — up to nine per memo. Photos are
resized to 1600px on the longest edge and compressed to WebP (JPEG as a fallback)
in the browser before upload, so a photo costs kilobytes rather than megabytes; long
screenshots keep their width so the text stays legible. The feed draws a small
preview and keeps the full image for the lightbox. External image URLs are rendered
remotely and cost no storage at all.

A memo lands in the feed the moment you press Send, before the server has answered.
While it is on its way its card says so; if the connection drops it waits and retries
on its own, and if the server refuses it the card offers Retry or takes the text back
into the composer. Like the composer's draft, an unsent memo is held in memory only —
never in Web Storage or IndexedDB — so a refresh drops it the way it drops unsent text.

### Markdown that stays plain text

Memos render Markdown: `#`–`###` headings, bullet and numbered lists with
nesting, `- [ ]` task checkboxes you can tick from the card, `>` quotes, `---`
dividers, tables, and inline **bold**, *italic*, ~~strikethrough~~, ==highlight==,
`code`, and `[links](https://example.com)` — with `#tags` still clickable inside
styled text. Fenced code blocks preserve diagram spacing. Math supports `$…$`,
`\(…\)`, and single- or multi-line `$$…$$` / `\[…\]` formulas. Reference
links and tables with optional outer pipes also render in feed and share cards.
The original Markdown stays editable as plain text.

![Reading-corner notes rendering a Markdown table, highlighted text, a math formula, and a list](docs/screenshots/markdown.png)

The composer helps you write it and then gets out of the way: <kbd>Enter</kbd>
continues a list (and exits on an empty item), tables are built row by row,
<kbd>Tab</kbd>/<kbd>Shift</kbd>+<kbd>Tab</kbd> indent lists and hop between table
cells, and <kbd>⌘B</kbd> / <kbd>⌘I</kbd> / <kbd>⌘E</kbd> / <kbd>⌘⇧S</kbd> /
<kbd>⌘⇧H</kbd> wrap the selection. What gets stored is still plain text, so nothing
about sync, search, or encryption has to know Markdown exists.

### Tags that behave like folders — without being folders

Write `#life/cooking` and the hierarchy appears. Navigate by breadcrumb, pin the
paths you use daily (they get a quiet rail in the margin rather than a badge in the
row), and rename or remove a tag everywhere at once — a bounded, resumable rewrite
that syncs to your other devices. It checks the whole notebook before its first
write: a change that would leave a memo empty or past the length limit is refused,
naming those memos, and nothing is half-renamed.

![The sidebar tag tree expanded, with #life/cooking selected and its memos in the feed](docs/screenshots/tags.png)

### Select, batch, and undo

Select mode picks any number of memos at once to tag, move to Trash, or restore; a
large selection is applied in bounded batches with visible progress. Most actions end
in a toast with **Undo**, and <kbd>⌘Z</kbd> (<kbd>Ctrl</kbd>+<kbd>Z</kbd> elsewhere)
undoes the newest one from anywhere outside a text field.

| Key | Action |
| --- | --- |
| <kbd>/</kbd> or <kbd>⌘K</kbd> | Search |
| <kbd>N</kbd> | Write a new memo |
| <kbd>⌘Z</kbd> | Undo the newest toast |
| <kbd>?</kbd> | List every shortcut, including the editor's |

App shortcuts never fire while you are typing, during IME composition, or on key
combinations the app does not own.

### Search: keyword first, meaning second

Space separates keywords (all must match); `"quotes"` match an exact phrase.
Structured filters narrow further — no tags, with images, with links, with open
tasks, plus a date range (four quick ranges, or Custom… for any span) — and any combination can be saved as a named filter.

![The filter panel: filter by no tags, with images, with links, with open tasks, plus a date range](docs/screenshots/filters.png)

Keyword search finds the notes that contain **fruit**.

![Keyword search for "fruit", returning the kitchen and breakfast notes](docs/screenshots/search.png)

Turn on the brain toggle beside the search box and the same query can also find
memos related by meaning, such as a market note about apples, pears and peaches
that never uses the word "fruit". The screenshot above shows keyword search;
semantic search is off in this demo.

The ranking is deliberately two-tier: a keyword hit scores `2 + similarity`, a
semantic-only hit scores its raw similarity, and results are sorted descending. A
memo you can name by its words can therefore **never** be pushed below a memo the
model merely likes. Similarity is cosine, floored at `0.74`, capped at 200 results,
and narrowed by whatever tag, day, or filter the view is already showing.

### The model lives on your device

The embedding model is IBM Granite Embedding 97M Multilingual R2 (52 languages, 384
dimensions), quantized to about 123 MB across four files. It is downloaded once from
a pinned Hugging Face revision, each file checked against a SHA-256 hash baked into
the app, and executed through same-origin WebAssembly.

![The Semantic search panel before download, with model details and download and local-import controls](docs/screenshots/semantic-model.png)

No memo text ever leaves the device. The vector index is derived from your memos, so
it is sealed with the same server-held key as the local snapshot; logging out deletes
both. For offline or air-gapped machines, the panel can export each verified file and
import it again on another device by content hash. Keyword search keeps working
throughout, whether the model is downloading, missing, or turned off.

### Daily review

A per-day sample of your own notebook, drawn on the device and frozen for the day —
no streaks, no score, nothing to keep up with. Choose the scope (all, include or
exclude tags, untagged), a time range, and how many memos to draw.

![Daily review: ten memos to revisit, drawn from across the year](docs/screenshots/daily-review.png)

### Statistics

The sidebar carries the running totals and a heatmap that follows the week / month /
year selector and pages backwards period by period. The full view takes one year
at a time: its memo count against the same stretch of the year before, active days,
the longest streak, characters and images; the year as a single strip of days;
memos by month with last year's months marked beside them; a weekday × hour
writing-rhythm grid; top tags; and all-time figures. Every figure drills into the
memos behind it.

![The statistics view: the year's figures, a strip of days, memos by month against last year, and the writing rhythm](docs/screenshots/statistics.png)

All timestamps are stored in UTC and rendered in the reader's local time zone.

### Storage

A D1 database on the Free plan stops accepting writes at 500 MB, so the notebook menu
has a **Storage** view that shows how close it is. The figure is the size D1 itself
reports for the database file, set against the ceiling and split by what fills it:
images, memo text, Trash, and everything else (indexes and sync history). Text and
images are measured as stored — sealed memos count their ciphertext, attachments their
base64 original plus feed preview — with `octet_length`, which reads sizes from the
record header, so opening the view costs one row read per memo and per image and
loads no image data.

Trash is the one share a single action gives back. The view names the memos that
have sat there for more than 30 days and how much they hold, and deletes exactly those
after a second click. Below it, every stored image is laid out as a wall, newest or
largest first, optionally only those in Trash; each tile shows what it costs and opens
the memo it belongs to, in Trash if that is where it is. When a send is refused because
the database is full, its message leads straight here.

### Share a memo as a card

Portrait or landscape, cream or cool gray, typeset or handwritten, with or without
the dateline and seal. The card is rendered in the browser — copy it to the clipboard
or save the PNG.

![The share dialog rendering a quote memo as a cream card with a dateline](docs/screenshots/share-card.png)

### Let an AI in, a little

**AI access** in the notebook menu makes access keys for assistants that speak
[MCP](https://modelcontextprotocol.io/), such as Claude Code and Claude Desktop. Each key
has its own rules, and the form counts the memos they open while you choose:

| | Choices |
| --- | --- |
| Reads | Nothing (write-only, the default) · only memos it wrote · memos with chosen tags, subtags included · all memos |
| Never sees | Tags that stay private whatever else a memo is tagged · memos older than a date · images, unless allowed |
| Writes | New memos, with a tag of your choice stamped on each · edits and Trash: not at all, only what it wrote, or anything it can read |
| Limits | Changes per day · an expiry date |

Keys can be changed, paused or revoked at any time, and take effect with the assistant's
next request. An assistant can never delete a memo for good.

The MCP server is one file that runs on the computer the assistant runs on. It fetches
sealed memos and decrypts them there, so the web server learns nothing from an AI being
connected. For Claude Code (Node.js 20 or later), the dialog fills in both lines:

```bash
curl -fo ~/memo-mcp.mjs https://<your-memo>/mcp/memo-mcp.mjs
```

```bash
claude mcp add memo --scope user --env MEMO_ACCESS_KEY=<key> -- node ~/memo-mcp.mjs
```

For Claude Desktop, open `https://<your-memo>/mcp/memo.mcpb` and paste the key when asked.
Any other MCP client runs `node memo-mcp.mjs` with `MEMO_ACCESS_KEY` set.

The tools offered follow the key: `memo_access_info`, `search_memos`, `get_memos`,
`list_tags`, `get_memo_image`, `create_memo`, `edit_memo` and `trash_memo`. A write-only
key shows only the first and `create_memo`.

Some things to know before handing one out:

- What an assistant reads goes to its provider, like anything else in the conversation.
- Rules are enforced with keys, not manners: an assistant limited to `#work` is only ever
  given the keys of those memos, sealed for it by one of your devices. A memo you tag
  `#work` becomes readable once an open MEMO has shared it, a moment later. A memo whose
  tag you remove is closed by that very edit.
- Renaming a tag everywhere updates the keys first, so what was hidden stays hidden. Merging
  a tag a key may read into one it may not leaves the key without those memos. Removing a tag
  that hides memos from a key asks you first, since that key may read them afterwards.
- Revoking a key ends its access, but cannot take back what was already read. A key that
  read all memos without exception has also held the notebook's content keys, so treat a
  leaked one as you would a leaked backup.
- Access keys outlive a passcode change. Revoke those you no longer want.

### Dark, small, and bilingual

Light, dark, or follow the system. English or Simplified Chinese, remembered per
browser. The layout collapses to a single column with a drawer on phones (swipe from
the edge to open it). With *Reduce motion* turned on in the system, slides and morphs
become short dissolves rather than disappearing outright, so nothing changes without
a cue. Dialogs trap focus and return it, and results are announced to screen readers.

<p align="center">
  <img src="docs/screenshots/feed-dark.png" width="74%" alt="The same feed in dark mode">
  &nbsp;
  <img src="docs/screenshots/mobile.png" width="22%" alt="The Chinese interface on a phone-sized screen, finding a bilingual journal note">
</p>

Deleting a memo moves it to Trash with its attachments intact; permanent deletion
leaves only a small tombstone so other devices learn about it. The whole notebook —
Trash, inline images, and pinned tags included — exports to a readable JSON file and
imports back, skipping ids that already exist. An export is one moment of the
notebook: if a memo changes while its pages are downloading, the export stops and
asks to be run again rather than mixing old and new versions.

---

## How it works

```mermaid
flowchart LR
    subgraph device["Your device"]
        ui["React 18 app<br>encrypts and decrypts"]
        idb[("IndexedDB<br>sealed snapshot<br>+ vector index")]
        wasm["Embedding model<br>(WebAssembly, optional)"]
        ui <--> idb
        ui <--> wasm
    end
    subgraph cf["Your Cloudflare account"]
        fn["Pages Functions<br>/api/*"]
        d1[("D1<br>sealed memos · images · tags")]
        fn <--> d1
    end
    subgraph ai["Where your AI runs"]
        mcp["MCP server<br>decrypts what its key allows"]
    end
    ui -- "ciphertext<br>GET /api/sync?since=N" --> fn
    mcp -- "ciphertext<br>/api/agent/*" --> fn
```

**One sequence for everything.** Every synchronized memo or tag mutation claims a
globally increasing `seq`. Clients merge responses by entity version and pull
`GET /api/sync?since=N` after local writes, when the window regains focus, and every
60 seconds. Tabs in the same browser share a single network pull through Web Locks
and hand each other the delta over `BroadcastChannel`.

**The passcode never leaves the device.** Argon2id (64 MiB, 3 passes) turns it into two
unrelated keys. One is sent as proof that the passcode was right, and the server keeps
only a hash of it. The other stays, and opens the *notebook key*: a random 256-bit key made
on the device that set the notebook up, of which the server holds a sealed copy. The
recovery code opens a second sealed copy. Changing the passcode re-seals that one key, so
no memo has to be written again.

**Everything readable is sealed.** Every memo has its own AES-256-GCM key derived from the
notebook key, and its id is bound into the ciphertext, so the server cannot swap one memo
for another unnoticed. Images, their previews, dimensions and types are sealed the same
way. Tags are stored under a keyed hash next to their sealed name. Search, statistics, tag
renames, import and export all happen on the device. The code is in
[`src/lib/e2ee.ts`](src/lib/e2ee.ts).

**A signed-in device stays unlocked.** The notebook key and the snapshot of the notebook
rest in IndexedDB, sealed with a random key that lives server-side and is only handed out
on authenticated responses. A device without a valid session stores nothing it can read.
Sessions slide: a sync or bootstrap re-signs a cookie with under 20 days of its 30 left,
up to 180 days after the passcode was entered. When a session merely expires the device
keeps its sealed snapshot and index and warm-starts after the next sign-in; an explicit
logout, or a session revoked by a passcode change elsewhere, deletes the notebook key, the
snapshot, the vector index, saved filters and review settings (theme, language, sort and
the public model weights stay).

**An access key is a small notebook key.** It carries a token for the server and a secret
the server never sees. The secret opens a bundle with the key's rules and either the
notebook's content keys (*all memos*) or a keypair to which your devices seal the keys of
single memos. The server enforces what it can judge without reading: which memos were
shared, who wrote what, the daily limit, the expiry. A memo written by a key that cannot
read is sealed to the notebook's public key, so not even its author can open it again.

**Workspace state stays local.** Sort order, saved filters, review settings and the
frozen review batch are per-device furniture in `localStorage`; they are outside the
sync pipeline by design. Logout clears the ones that name tags or memos (saved
filters, review settings and batch) and keeps display preferences such as sort order.

---

## Getting started

Requirements: Node.js 20.19+, 22.13+, or 24+, and a Cloudflare account (Wrangler
authentication is only needed for remote setup and deployment).

```bash
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run pages:dev
```

Set a long, random `SESSION_SECRET` in `.dev.vars` before starting the local Pages
server; the app is then at <http://localhost:8788>. On the first visit it asks you to
create a passcode of 10–64 letters, digits or symbols (case-sensitive, ASCII, no
spaces, not only digits) and then shows a recovery code. **Save the code.** Nobody can
reset a passcode for you: without both, the memos cannot be opened again.

The unauthenticated in-app setup endpoint is restricted to loopback hosts — public
deployments must be provisioned with `APP_PASSWORD_HASH` instead. That passcode only
claims the notebook: the first sign-in with it asks for a new one, which the server never
sees.

## Deploying to Cloudflare

The Pages project must exist before Pages secrets can be added, and deployment-specific
identifiers stay in a local `wrangler.toml` that Git ignores on purpose. Start from the
public template and replace every placeholder:

```bash
cp wrangler.example.toml wrangler.toml
```

Fill in your Pages project name, D1 database name and `database_id`, and set
`CANONICAL_HOST` and `PRODUCTION_PAGES_HOST` to the deployment's real hostnames. Keep
the D1 binding named `DB`. Never commit the completed file.

Then, once per deployment:

```bash
npm install
npx wrangler login

npx wrangler d1 create <your-private-database-name>   # copy database_id into wrangler.toml
npm run db:migrate:remote

npx wrangler pages project create <your-private-project-name> --production-branch main

openssl rand -hex 32                                  # paste at the prompt
npx wrangler pages secret put SESSION_SECRET

npm run hash-password -- "<a-one-time-passcode>"      # paste the whole output at the prompt
npx wrangler pages secret put APP_PASSWORD_HASH

npm run deploy
```

Later releases are `npm run deploy`, plus `npm run db:migrate:remote` when a new
migration file exists.

<details>
<summary><strong>Pages routing and cache notes</strong></summary>

The build intentionally contains `assets/404.html` and no root `404.html`, so Pages
returns a real `404` for a missing `/assets/*` file while keeping its SPA fallback for
application routes. `/assets/*` must stay in the `exclude` list in
`public/_routes.json` so hashed assets are served directly by Pages instead of
invoking Functions. The repository deliberately leaves `Cache-Control` unset so Pages
stays responsible for its status-specific cache policy.

Keep Pages' default cache headers on both the `pages.dev` hostname and any custom
domain. In the custom domain's zone, remove Cache Rules that force a browser TTL for
this project, or configure them to respect origin headers — a zone-level rule can
override the repository's `_headers` behaviour, and no repository check can make an
externally forced cache policy safe.
</details>

<details>
<summary><strong>Restoring a backup into the same D1 database</strong></summary>

Migration `0004_sync_integrity.sql` creates a random `sync_epoch` for the database
history, so a freshly bound D1 database is detected even if its numeric sync counter
has already passed a sleeping device's cursor. If you deliberately restore an older
backup into the same database, rotate the epoch once afterwards so connected clients
discard snapshots from the replaced history:

```sql
UPDATE sync_counter SET sync_epoch = lower(hex(randomblob(16))) WHERE id = 1;
```

A restored backup is opened by the passcode and recovery code it was made under. Access
keys return as they were then, revoked ones included, so look through **AI access** after a
restore.
</details>

## Upgrading to end-to-end encryption

Notebooks from before version 3 were readable by the server (`MEMO_ENC_KEY` was a key the
server held). To move one:

1. Apply the migration, then deploy. The old release keeps working in between.

   ```bash
   npm run db:migrate:remote
   ```

   ```bash
   npm run deploy
   ```

2. Sign in with your current passcode. MEMO offers a backup, asks for a new passcode, shows
   a recovery code, and then encrypts every memo and image on that device. The current
   passcode is sent once more, as it always was; the new one never is. Keep the page open; if
   it is interrupted, sign in with the new passcode on any device to carry on, or with the
   old one and then the recovery code.
3. Leave `MEMO_ENC_KEY` in place until that is done. It is needed to read the old memos, and
   unused afterwards.

If an old plain-text memo literally begins with `enc1:`, set that row's `content_format` to
`plain` first, or the upgrade will stop at it.

This is one-way: earlier releases cannot read the notebook afterwards. Two copies of the old
data outlive the upgrade for a while. D1's
[Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) can restore the
database as it was for 7 days on the Free plan and 30 days on a paid one, and the backup
file is plain text for as long as you keep it.

## Public demo

`npm run build:demo` builds a demo of MEMO that anyone can open, into `dist-demo/`. It
has no database and holds no visitor data on the server. A service worker
([`demo/sw.ts`](demo/sw.ts)) runs the real handlers in `functions/` in the browser,
against SQLite compiled to WebAssembly ([sql.js](https://sql.js.org/)) behind a small
D1 shim ([`demo/d1.ts`](demo/d1.ts)). Each visitor gets a private notebook seeded from
[`docs/demo/notebook.json`](docs/demo/README.md). Its dates are moved forward so the
newest memo falls on the visitor's current day. The notebook is kept in that browser's
IndexedDB. Writing, editing, tags, Trash, Storage, import and export all behave as
they do on a real deployment, encryption included. An access key made there connects to
nothing, since no assistant can reach a notebook inside a browser. The notebook menu adds **Reset demo**, which lays the
sample notebook out again. The sign-in screen fills in the demo passcode, `demo`.

The demo's only Pages Function is [`demo/pages/functions/_middleware.ts`](demo/pages/functions/_middleware.ts).
It applies the app's own middleware (canonical-host redirect, CSP and security
headers). It answers an `/api` request that reaches the server, which happens only
while the worker is not running, with a `503`. Deploy from that folder, so Wrangler
picks up the demo's `functions/` and not the app's. The folder's
[`wrangler.jsonc`](demo/pages/wrangler.jsonc) keeps Wrangler from reaching up to the
app's `wrangler.toml` and its D1 binding; Wrangler skips it with a warning, and the
demo project keeps its dashboard settings. When one Wrangler login reaches both
projects, set `CLOUDFLARE_ACCOUNT_ID` for each deploy, since Wrangler remembers the
last account it used:

```sh
npm run build:demo
cd demo/pages
npx wrangler pages deploy ../../dist-demo --project-name <demo-project> --branch main
```

A demo project needs no D1 binding and no secrets. Set `CANONICAL_HOST` and
`PRODUCTION_PAGES_HOST` on it, as for the app, to send its `*.pages.dev` address to
the custom domain.

## Configuration

| Name | Where | Required | What it does |
| --- | --- | --- | --- |
| `SESSION_SECRET` | Pages secret / `.dev.vars` | Yes | Signs the session cookie. Long and random. |
| `APP_PASSWORD_HASH` | Pages secret | Public deployments | Hash of the one-time passcode that claims the notebook, from `npm run hash-password`. Ignored once a passcode is set in the app. |
| `MEMO_ENC_KEY` | Pages secret / `.dev.vars` | Upgrades only | The key a notebook from before version 3 was sealed with. Read once, by the [upgrade](#upgrading-to-end-to-end-encryption). |
| `CANONICAL_HOST`, `PRODUCTION_PAGES_HOST` | `wrangler.toml` | Deployment | The deployment's real hostnames, used for origin checks. |
| `D1_DATABASE_LIMIT_MB` | `wrangler.toml` `[vars]` | No | The database ceiling the Storage view measures against, in MB. Defaults to `500`, the Free plan's; set it on a paid plan. |
| `DB` | `wrangler.toml` binding | Yes | The D1 database binding. |

## Security

MEMO is end-to-end encrypted. A copy of the database, its backups, the D1 console or the
Cloudflare account yields no memo text, image or tag name.

What the server still sees:

- how many memos and images there are, their ids and sizes, when each was written, changed,
  pinned or trashed, and which access key wrote it;
- which memos are shared with which access key, when a key was last used, and its limits,
  though not its name or its tags.

What encryption does not cover:

- **A server that turns hostile.** The app is served by the same account that stores the
  data. Whoever controls it can ship JavaScript that steals the passcode the next time you
  type it. This holds for every encrypted web app. Even without that, they could
  delete or withhold memos, bring back an old version, or slip in a memo as if an access
  key had written it.
- **A weak passcode.** Someone with the database can guess passcodes offline. Argon2id makes
  each guess slow; length does the rest.
- **An unlocked device.** Whoever can use your signed-in browser can read the notebook.
- **Exports.** Backup files are plain text by design, so that they outlive a lost passcode.
- **External image links.** They are fetched from wherever they point, which tells that
  site they were opened.

How the rest is guarded:

- The server stores a hash of the proof derived from the passcode, and the notebook key
  only sealed; never the passcode, the proof itself or an open key.
- Session cookies are HMAC-SHA-256 signed and set `HttpOnly`, `Secure`,
  `SameSite=Lax`, with a 30-day maximum age.
- Changing the passcode increments the session generation: every other device is
  signed out immediately, and the current device gets a fresh session.
- The proof hash and session generation live in one `auth_state` row. Setup is a
  single-winner insert and changes are conditional updates, so concurrent
  setup/login/change requests cannot mint a cookie against mismatched state.
- State-changing requests carrying an `Origin` header are rejected when it does not
  match the app. Responses ship a restrictive CSP plus clickjacking, MIME-sniffing and
  `noindex` protections.
- Data and image APIs return `401` until the session is authenticated.
- The API refuses memo text that is not sealed, so an outdated client cannot store a
  readable one.
- `.dev.vars` and `wrangler.toml` are ignored by Git. Never commit them, session
  secrets, passcode hashes, or private exported notebook data.
- For a publicly discoverable or higher-risk deployment, put Cloudflare Access or an
  equivalent layer in front of it. Leave `/api/agent/*` and `/mcp/*` out of it if an
  assistant connects: it brings an access key, not a browser session.

## Storage and Free-plan limits

Images are compressed in the browser to WebP (JPEG fallback; PNG when a transparent
image fits), limited to 1600px on the longest edge — images longer than 2:1, such as
scrolling screenshots, to 1280px on the short edge and 6 megapixels instead — and
900 KB per file, and stored base64-encoded in D1 alongside a feed preview of at most
140 KB — so no R2 bucket is required. A memo holds up to nine stored images and
40,000 characters. External HTTPS image links are displayed remotely and consume no
storage.

Cloudflare's Free plan currently includes 5 million D1 rows read per day, 100,000 rows
written per day, 5 GB of D1 storage per account, and a 500 MB maximum per database —
see the official [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)
and [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) pages for
current values. Base64 inflates binary size by about a third, so a 900 KB image costs
roughly 1.2 MB before database overhead; watch D1 storage if the notebook is
image-heavy. The [Storage](#storage) view in the notebook menu shows the database's
size against that ceiling and every stored image by size, so the largest ones and old
Trash are easy to find and clear.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server for the front end only (no Functions or D1). |
| `npm run pages:dev` | Production build served by `wrangler pages dev` with Functions and local D1, at <http://localhost:8788>. |
| `npm test` | Unit/DOM suite, then the Workers runtime suite. |
| `npm run test:unit` / `npm run test:workers` | Either suite on its own. |
| `npm run build` | Type-check, build to `dist/` with the MCP server in `dist/mcp/`, verify the Pages output. |
| `npm run build:mcp` | Build only the MCP server and its Claude Desktop extension. |
| `npm run build:demo` | Build the [public demo](#public-demo) to `dist-demo/`. |
| `npm run db:migrate:local` / `npm run db:migrate:remote` | Apply D1 migrations locally or to the bound remote database. |
| `npm run hash-password -- "<passcode>"` | Produce an `APP_PASSWORD_HASH` value. |
| `npm run deploy` | Build and deploy `dist/` to Cloudflare Pages. |

## Tests and project layout

```bash
npm test      # Node unit suite, then the Workers suite on a real workerd + D1
npm run build # type-check, production build, and the Pages output verifier
```

The Workers suite starts a temporary local `workerd` process and applies every
migration to an isolated D1 binding, so migrations are exercised on every run.

```
functions/api/   Pages Functions: auth, memos, images, tags, sync, storage, export/import,
                 e2ee (the upgrade), access (AI keys), agent (what the MCP server calls)
mcp/             The MCP server: fetches, decrypts and offers tools within a key's rules
migrations/      D1 schema history (0001 … 0008)
src/components/  Feed, composer, sidebar, dialogs, share card, semantic panel
src/hooks/       Outbox, semantic search, sheets, drawers, modal a11y, reduced motion
src/lib/         Encryption, access rules, sync, cache, outbox, search, tags, Markdown, stats, motion, model loader/runtime
scripts/         Passcode hashing, the MCP server's build and the Pages build-output verifier
tests/           Unit and DOM tests   ·   tests-workers/  runtime + migration tests
docs/            Model hosting design, feed motion engine plan, demo notebook, screenshots
```

Hosting design for the embedding model — mirrors, CORS, and the immutable release
that backs manual import — lives in
[`docs/embedding-model-hosting.md`](docs/embedding-model-hosting.md). How the feed
moves cards, chrome and view transitions is planned and recorded in
[`docs/feed-motion-engine-plan.md`](docs/feed-motion-engine-plan.md).
