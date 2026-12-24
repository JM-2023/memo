# Deployment

## Running it locally

Requirements: Node.js 20.19+, 22.13+, or 24+, and a Cloudflare account (Wrangler
authentication is only needed for remote setup and deployment).

```bash
npm install
cp .dev.vars.example .dev.vars
cp wrangler.example.toml wrangler.toml
npm run db:migrate:local
npm run worker:dev
```

Both copied files are ignored by Git. The template's placeholder database id is fine for a
local database.

The app is then at <http://localhost:8788>. On the first visit it asks you to
create a passcode of 10–64 letters, digits or symbols (case-sensitive, ASCII, no
spaces, not only digits) and then shows a recovery code. **Save the code.** Nobody can
reset a passcode for you: without both, the memos cannot be opened again.

The unauthenticated in-app setup endpoint is restricted to loopback hosts — public
deployments must be provisioned with `APP_PASSWORD_HASH` instead. That passcode only
claims the notebook: the first sign-in with it asks for a new one, which the server never
sees.

## Putting it online

MEMO runs as one Cloudflare Worker, which serves the app and its API, with one D1
database. Deployment-specific identifiers stay in a local `wrangler.toml` that Git ignores
on purpose. Start from the public template, if you have not copied it yet:

```bash
cp wrangler.example.toml wrangler.toml
```

Fill in a name for the Worker and one for the database, and put your hostname in both
`routes` and `CANONICAL_HOST`. Its domain has to be on Cloudflare, in the same account. If
you have none, delete `routes` and `[vars]` and set `workers_dev = true`: MEMO is then at
`<worker>.<your-subdomain>.workers.dev`. Keep the D1 binding named `DB`. Never commit the
completed file.

Then, once per deployment:

```bash
npm install
npx wrangler login

npx wrangler d1 create <your-private-database-name>   # copy database_id into wrangler.toml
npm run db:migrate:remote

openssl rand -hex 32                                  # paste at the prompt
npx wrangler secret put SESSION_SECRET                # offers to create the Worker: yes

npm run hash-password -- "<a-one-time-passcode>"      # paste the whole output at the prompt
npx wrangler secret put APP_PASSWORD_HASH

npm run deploy
```

Later releases are `npm run deploy`, after `npm run db:migrate:remote` when there is a new
migration file. The release you are running keeps working on the migrated database in
between. `npx wrangler rollback` returns to the release before.

<details>
<summary><strong>Routing and cache notes</strong></summary>

The Worker answers every address except the files listed with a `!` in `run_worker_first`:
Cloudflare serves those directly, which costs no Worker request. A missing `/assets/*` file
gets a real `404` from `assets/404.html`, so a browser never takes the app's page for a
script of an older release. Every other unknown path gets the app's page, from
[`functions/[[path]].ts`](../functions/[[path]].ts). Do not change `not_found_handling` to
`single-page-application`: it would answer missing assets with the page too.

The repository deliberately leaves `Cache-Control` unset, so Cloudflare stays responsible
for its cache policy. In the domain's zone, remove Cache Rules that force a browser TTL for
this hostname, or configure them to respect origin headers — a zone-level rule can
override the repository's `_headers` behaviour, and no repository check can make an
externally forced cache policy safe.
</details>

<details>
<summary><strong>Removing the offline copy of the app from every device</strong></summary>

Each build ships a service worker, `/sw.js`, that keeps the app's files for loads without a
network. Online loads do not depend on it: the page is always asked from the server first.
Should it ever misbehave, deploy a build that takes it away again:

```bash
VITE_OFFLINE=0 npm run deploy
```

This puts a worker in its place that deletes the kept files and unregisters itself. A device
picks it up the next time it opens MEMO online. Leave it deployed for as long as devices may
still have the old one; a normal `npm run deploy` turns the offline copy back on. Deleting
`/sw.js` instead would not work: Pages answers a missing path with the app's page, which the
browser refuses as a worker, and keeps the one it has. The notebook's sealed snapshot is not
touched either way.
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

## Staying on Cloudflare Pages

MEMO was a Pages project before it was a Worker, and still runs as one from the same code.
Nothing has to change: keep your `wrangler.toml` as it is, and use `npm run deploy:pages`
where this page says `npm run deploy`, and `npx wrangler pages secret put` for secrets. If
you have lost the file, [`wrangler.pages.example.toml`](../wrangler.pages.example.toml) is
its template. `npm run deploy` refuses a Pages `wrangler.toml` and changes nothing.

On Pages, `public/_routes.json` lists the files served without running a function. Keep
`/assets/*` in it, and do not add a root `404.html`: it would switch off the app's page for
unknown paths.

## Moving from Pages to Workers

The Worker uses the same D1 database, so no memo is copied or converted. Both can run at
once, on the same release.

1. Bring the Pages project to the current release first, with its migrations.
2. Keep the old config and start a new one. The name and id of the database stay the same:

   ```bash
   mv wrangler.toml wrangler.pages.toml
   cp wrangler.example.toml wrangler.toml
   ```

   Put your hostname in `routes` and `CANONICAL_HOST`, and copy `D1_DATABASE_LIMIT_MB` if you
   had set it.
3. Set the secret. Pages does not show the old one, so make a new one:

   ```bash
   openssl rand -hex 32
   npx wrangler secret put SESSION_SECRET
   ```

   Every device is signed out once and keeps its data. Access keys go on working.
   `APP_PASSWORD_HASH` is not needed: the notebook has its passcode. `MEMO_ENC_KEY` is
   needed only while an old notebook has not been
   [encrypted](#upgrading-to-end-to-end-encryption) yet. If you no longer have that key,
   finish the upgrade on Pages first.
4. `npm run deploy`. The hostname still points at Pages, so Wrangler asks whether to point it
   at the Worker instead. Saying yes is the move. **Outside a terminal, in a script or CI,
   Wrangler moves it without asking.**
5. Open MEMO, sign in, and check that a new memo reaches your other devices. Then remove the
   hostname under **Custom domains** in the Pages project, and keep the project itself for a
   while. Its `*.pages.dev` address goes on redirecting to your hostname.

A route does the same without touching the hostname's DNS record, and keeps Pages one step
away. The Worker answers first for as long as the route exists; delete it and Pages answers
again:

```toml
routes = [{ pattern = "notes.example.com/*", zone_name = "example.com" }]
```

To go back from a custom domain, remove the hostname from the Worker (**Settings → Domains &
Routes**) and add it again under **Custom domains** in the Pages project, which still has
its last deployment and its secrets. Swap the two config files before the next `npm run
deploy:pages`. The memos written in between are in the same database; devices sign in once
more.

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

2. **Save any drafts and close all older MEMO tabs on every device.** An already open
   2.x page still sends the passcode itself to the server over HTTPS, even if it asks for
   the new one. Rejecting its request cannot undo that transmission. If you entered the
   new passcode on such a page, reopen MEMO and change it in the current app.
3. Open the new version and sign in with your current passcode. MEMO offers a backup,
   asks for a new passcode, shows a recovery code, and then encrypts every memo and image
   on that device. The old passcode still goes to the server during setup. The new app
   uses a proof to sign in with the new passcode. Keep the page open. If interrupted,
   reopen MEMO and sign in with the new passcode to continue, or use the old one followed
   by the recovery code. Large sets of pinned tags are sealed in pages. Intermediate
   pages can be replayed and the original pins stay intact until the final transaction.
4. Leave `MEMO_ENC_KEY` in place until that is done. It is needed to read the old memos, and
   unused afterwards.

If an old plain-text memo literally begins with `enc1:`, set that row's `content_format` to
`plain` first, or the upgrade will stop at it.

The backup preserves legacy text in full. If MEMO warns about an empty memo or one over
40,000 characters, keep the original file. Before importing, edit a copy to split long
memos into shorter ones with unique IDs and give empty memos some text.

This is one-way: earlier releases cannot read the notebook afterwards. Two copies of the old
data outlive the upgrade for a while. D1's
[Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) can restore the
database as it was for 7 days on the Free plan and 30 days on a paid one, and the backup
file is plain text for as long as you keep it.

## Configuration

| Name | Where | Required | What it does |
| --- | --- | --- | --- |
| `SESSION_SECRET` | Secret / `.dev.vars` | Yes | Signs the session cookie. Long and random. |
| `APP_PASSWORD_HASH` | Secret | Public deployments | Hash of the one-time passcode that claims the notebook, from `npm run hash-password`. Ignored once a passcode is set in the app. |
| `MEMO_ENC_KEY` | Secret / `.dev.vars` | Upgrades only | The key a notebook from before version 3 was sealed with. Read once, by the [upgrade](#upgrading-to-end-to-end-encryption). |
| `CANONICAL_HOST`, `PRODUCTION_PAGES_HOST` | `wrangler.toml` `[vars]` | No | Visits to the second hostname, a `*.workers.dev` or `*.pages.dev` address, are redirected to the first. |
| `D1_DATABASE_LIMIT_MB` | `wrangler.toml` `[vars]` | No | The database ceiling the Storage view measures against, in MB. Defaults to `500`, the Free plan's; set it on a paid plan. |
| `DB` | `wrangler.toml` binding | Yes | The D1 database binding. |

## Storage and Free-plan limits

Images are compressed in the browser to WebP (JPEG fallback; PNG when a transparent
image fits), limited to 1600px on the longest edge — images longer than 2:1, such as
scrolling screenshots, to 1280px on the short edge and 6 megapixels instead — and
900 KB per file, and stored in D1 alongside a feed preview of at most 140 KB — so no R2
bucket is required. A memo holds up to nine stored images and 40,000 characters. External
HTTPS image links are displayed remotely and consume no storage.

Cloudflare's Free plan currently includes 5 million D1 rows read per day, 100,000 rows
written per day, 5 GB of D1 storage per account, and a 500 MB maximum per database —
see the official [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)
and [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) pages for
current values. Images are stored as their encrypted bytes, so a 900 KB image costs about
900 KB plus its preview; watch D1 storage if the notebook is image-heavy. The
[Storage](guide.md#storage) section of Settings shows the database's size against
that ceiling and every stored image by size, so the largest ones and old Trash are easy to
find and clear.

Releases up to 3.0.1 stored images as base64 text, a third larger. Those images keep
working, and an open notebook converts them by itself, one with every sync, until none is
left. Release 3.0.1 cannot show an image stored as bytes, so going back to it means
restoring the database with Time Travel as well.
