# Security

MEMO is end-to-end encrypted. A copy of the database, its backups, the D1 console or the
Cloudflare account yields no memo text, image or tag name. The server itself can read a memo
in one case only, which you have to set up:
[an assistant connected to the site](#an-assistant-away-from-your-computer).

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
the public model weights stay). The offline copy described next goes with them.

### Opening without a network

The device key comes from the server, so without a network that copy stays shut. For this
the device keeps a second one: the notebook key sealed under the passcode, with the Argon2id
settings, exactly as the server stores them. It holds no passcode, no proof and no hash of
either. It lands when a passcode has been entered successfully (sign-in, setup, recovery, a
passcode change, any check of the current passcode), so a device that was already signed in
before this existed has none until then. It opens only the snapshot of the same notebook and
the same database history. The code is in
[`src/lib/offlineUnlock.ts`](../src/lib/offlineUnlock.ts).

The copy is deleted on logout, when a passcode change elsewhere revokes the session, when the
database is replaced, and when the server names a different passcode salt, which a device
with an expired session also learns as soon as it is online. What this costs:

- **A stolen, locked device can be guessed against.** Whoever copies its disk can try
  passcodes at their own speed, with no server to slow them down, as someone with a copy of
  the database already could. Argon2id and the length of the passcode are what stands in the
  way.
- **A device that stays offline does not hear of a change.** After you change the passcode
  elsewhere, the old one still opens the last snapshot there until the device reaches the
  server. Changing the passcode does not take back what a stolen device already holds.
- **Logging out needs the server.** Without a network the app refuses, and the copy stays.

Once the network is back, the next sync decides: a valid session carries on, an expired one
asks for the passcode and keeps the draft, a revoked one clears the device.

A service worker keeps the app's own files so that there is something to open. It never
handles `/api/*` or `/mcp/*`, and holds nothing from the notebook. Logout empties it as well,
but the files, which are the same for everybody, may be fetched again right away.

### An access key is a small notebook key

It carries a token for the server and a secret
the server never sees, unless an assistant is connected to the site itself, as described next.
The secret opens a bundle with the key's rules and either the
notebook's content keys (*all memos*) or a keypair to which your devices seal the keys of
single memos. The server enforces what it can judge without reading: which memos were
shared, who wrote what, the daily limit, the expiry. A memo written by a key that cannot
read is sealed to the notebook's public key, so not even its author can open it again.

### An assistant away from your computer

An assistant normally runs MEMO's MCP server on your computer, which decrypts there. Claude or
ChatGPT in a browser or on a phone can't. They connect
[to your MEMO site or to a server of yours](ai-access.md#where-the-mcp-server-runs), which gets
the whole access key with every request and decrypts in your computer's place.

On the MEMO site (`/api/mcp`) this means:

- While it answers, the Worker holds the access key and the memos it needs in memory. It stores
  and logs neither, and forgets both with the request.
- It can open what that key opens and no more. A key for some tags gives it those memos. A key for
  **all memos** carries the notebook's content keys, which open every memo and image, Trash
  included. To keep the site from ever holding those, give such an assistant a key for tags.
- Someone who takes over the site can keep the keys that pass through from then on. Revoking a
  key stops it as a login, but content keys, once taken, still open the data of anyone who also
  has the database.
- The assistant's provider holds the access key, because it sends it. Apps that sign in with OAuth
  get it as their access token. The sign-in page shows which address asks, hands the key only
  to the address that app registered, and never puts it in a link: what the browser carries back
  is sealed, works for a minute, and only for the app that started the sign-in (PKCE).

On a server of your own the same is true of that machine, and the MEMO site stays blind.

Without an assistant connected this way, none of this applies. The endpoint is there on every
site, but the server has nothing it could decrypt with.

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
  key had written it. The app's offline copy changes little here. It is no protection: an
  online load always runs what the server sends now, so nothing pins the good version. And a
  bad version, once loaded, stays on the device and runs offline too, until the browser has
  fetched a good one.
- **A weak passcode.** Someone with the database, or with the disk of a device you have
  signed in on and not logged out of, can guess passcodes offline. Argon2id makes each guess
  slow; length does the rest.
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
  assistant connects: it brings an access key, not a browser session. One that connects to the
  site itself needs `/api/mcp`, `/api/mcp/*` and `/.well-known/oauth-*`.
