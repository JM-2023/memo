# Security

MEMO is end-to-end encrypted. A copy of the database, its backups, the D1 console or the
Cloudflare account yields no memo text, image or tag name.

## How the encryption works

### Sign-in on an encrypted notebook

Argon2id (64 MiB, 3 passes) turns the passcode into two
unrelated keys. One is sent as proof that the passcode was right, and the server keeps
only a hash of it. The other stays, and opens the *notebook key*: a random 256-bit key made
on the device that set the notebook up, of which the server holds a sealed copy. The
recovery code opens a second sealed copy. Changing the passcode re-seals that one key, so
no memo has to be written again.

After upgrading from 2.x, refresh every old tab before entering the new passcode. An
already loaded 2.x page can still send its password field to the legacy login route.
The current server rejects that request on an encrypted notebook. If you entered the
new passcode on such a page, change it from the updated app.

### Everything readable is sealed

Every memo has its own AES-256-GCM key derived from the
notebook key, and its id is bound into the ciphertext, so the server cannot swap one memo
for another unnoticed. Images, their previews, dimensions and types are sealed the same
way. Tags are stored under a keyed hash next to their sealed name. Search, statistics, tag
renames, import and export all happen on the device. The code is in
[`src/lib/e2ee.ts`](../src/lib/e2ee.ts).

### A signed-in device stays unlocked

IndexedDB stores a copy of the notebook key wrapped with a device key supplied by
the server during an authenticated session. The notebook key provides the keys for the
snapshot, index and previews. It also protects recent searches, saved filters, review
data, open tag paths and each tab's navigation history. On the first successful unlock
with 3.0.1, the app migrates those preferences from plaintext on that browser. Close or
refresh older tabs on each device because they can still save plaintext.
Sessions slide: a sync or bootstrap re-signs a cookie with under 20 days of its 30 left,
up to 180 days after the passcode was entered. When a session merely expires the device
keeps its sealed snapshot and index and warm-starts after the next sign-in; an explicit
logout, or a session revoked by a passcode change elsewhere, deletes the notebook key, the
snapshot, the vector index, saved filters and review settings (theme, language, sort and
the public model weights stay).

### An access key is a small notebook key

It carries a token for the server and a secret
the server never sees. The secret opens a bundle with the key's rules and either the
notebook's content keys (*all memos*) or a keypair to which your devices seal the keys of
single memos. The server enforces what it can judge without reading: which memos were
shared, who wrote what, the daily limit, the expiry. A memo written by a key that cannot
read is sealed to the notebook's public key, so not even its author can open it again.

## What the server still sees

- how many memos and images there are, their ids and sizes, when each was written, changed,
  pinned or trashed, and which access key wrote it;
- which memos are shared with which access key, when a key was last used, and its limits,
  though not its name or its tags.

## What encryption does not cover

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

## How the rest is guarded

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
