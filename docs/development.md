# Development

## Architecture

```mermaid
flowchart LR
    subgraph device["Your device"]
        ui["React 19 app<br>encrypts and decrypts"]
        idb[("IndexedDB<br>sealed snapshot<br>+ vector index")]
        wasm["Embedding model<br>(WebAssembly, optional)"]
        ui <--> idb
        ui <--> wasm
    end
    subgraph cf["Your Cloudflare account"]
        fn["Worker<br>/api/*"]
        d1[("D1<br>sealed memos · images · tags")]
        fn <--> d1
    end
    subgraph ai["Where your AI runs"]
        mcp["MCP server<br>decrypts what its key allows"]
    end
    ui -- "ciphertext<br>GET /api/sync?since=N" --> fn
    mcp -- "ciphertext<br>/api/agent/*" --> fn
```

The MCP server can also run inside the Worker, at `/api/mcp`, for assistants that can't start a
program ([AI access](ai-access.md#where-the-mcp-server-runs)). It calls the same `/api/agent/*`
handlers in process and decrypts in memory, once per request.

**One sequence for everything.** Every synchronized memo or tag mutation claims a
globally increasing `seq`. Clients merge responses by entity version and pull
`GET /api/sync?since=N` after local writes, when the window regains focus, and every
60 seconds. Tabs in the same browser share a single network pull through Web Locks
and hand each other the delta over `BroadcastChannel`.

**Workspace state stays local.** Sort order, saved filters, review settings and the
frozen review batch are per-device furniture in `localStorage`; they are outside the
sync pipeline by design. Logout clears the ones that name tags or memos (saved
filters, review settings and batch) and keeps display preferences such as sort order.

**Images are bytes in D1, and base64 on the wire.** `memo_images.data` and `thumb` hold
the sealed bytes. The client sends and exports them as base64, and D1 would pass a BLOB as
a JSON array of numbers, so the server binds them with `unhex(?)` and reads them with
`hex()`: for a 1 MB image that is 7 ms of CPU instead of 54 to write, and 10 instead of 26
to read. A row written before migration 0009 still has its text in `data_base64`, and
`data` is NULL; `/api/sync` converts one of them after each answer
([`imageBytes.ts`](../functions/api/_utils/imageBytes.ts)).

**One API, two platforms.** `functions/` follows the file routing of Pages Functions, and
Pages compiles it on deploy. For Workers, `npm run build:worker` has Wrangler do the same
compilation, and [`wrangler.example.toml`](../wrangler.example.toml) puts the result behind
Cloudflare's asset router. There is no second list of routes to keep.
`tests/workerDeployment.test.ts` runs that template as it stands.

**App is an order of hooks.** Each file in `src/app/` owns one concern and returns what it
makes; `App.tsx` calls them in order, passes each the results it reads, and lays out the page.
[React Compiler](https://react.dev/learn/react-compiler) memoizes the build, and the tests run
its output. It skips a component it cannot follow, and a few here read refs while rendering.
Two things follow from it: a value that changes with the clock comes from a hook
(`useToday`), and an object made only for its identity has to contain what should renew it.

**The stylesheet has two layers.** [`app.css`](../src/styles/app.css) loads one file per part
of the interface into the layer `app`, and `still.css`, what reduced motion changes, into the
layer `still` after it. A rule there wins whatever its specificity, so neither needs
`!important`. A stylesheet outside the layers would win over both.

How the notebook is encrypted is described in [Security](security.md).

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server for the front end only (no Functions or D1). |
| `npm run worker:dev` | Production build served by `wrangler dev` with the API and local D1, at <http://localhost:8788>. |
| `npm run pages:dev` | The same through `wrangler pages dev`, with a [Pages config](deployment.md#staying-on-cloudflare-pages). |
| `npm test` | Unit/DOM suite, then the Workers runtime suite. |
| `npm run test:unit` / `npm run test:workers` | Either suite on its own. |
| `npm run build` | Type-check, build to `dist/` with the offline worker and the MCP server in `dist/mcp/`, compile `functions/` to `dist-worker/`, verify the output. |
| `npm run build:sw` | Build only `dist/sw.js`, from the files already in `dist/`. |
| `npm run icons` | Draw the home-screen and install icons again (needs Playwright with Chromium). |
| `npm run build:mcp` | Build only the MCP server and its Claude Desktop extension. |
| `npm run build:worker` | Compile only `functions/`, to `dist-worker/index.js`. |
| `npm run build:demo` | Build the [public demo](#public-demo) to `dist-demo/`. |
| `npm run db:migrate:local` / `npm run db:migrate:remote` | Apply D1 migrations locally or to the bound remote database. |
| `npm run hash-password -- "<passcode>"` | Produce an `APP_PASSWORD_HASH` value. |
| `npm run deploy` | Build and deploy to Cloudflare Workers. |
| `npm run deploy:pages` | Build and deploy to a Cloudflare Pages project. |

## Tests and project layout

```bash
npm test      # Node unit suite, then the Workers suite on a real workerd + D1
npm run build # type-check, production build, and the output verifier
```

The Workers suite starts a temporary local `workerd` process and applies every
migration to an isolated D1 binding, so migrations are exercised on every run.

```
functions/api/   The API: auth, memos, images, tags, sync, storage, export/import,
                 e2ee (the upgrade), access (AI keys), agent (what the MCP server calls)
functions/api/mcp/, functions/.well-known/   The MCP server on the site itself, and its sign-in
mcp/             The MCP server: notebook (fetches, decrypts), tools (within a key's rules),
                 server (stdio, for this computer), http and signIn (for assistants elsewhere)
sw/              The service worker that keeps the app's own files for loads without a network
migrations/      D1 schema history (0001 … 0009)
src/app/         What App is made of: one hook per concern (session, lens, navigation, editing, sending …)
src/components/  Feed, composer, sidebar, dialogs, share card, semantic panel
src/hooks/       Outbox, semantic search, sheets, drawers, modal a11y, reduced motion
src/lib/         Encryption, access rules, sync, cache, outbox, search, tags, Markdown, stats, motion, model loader/runtime
src/styles/      app.css and the sheets it loads; shareCard.css, which also styles the exported picture
scripts/         Passcode hashing, the MCP server's build and the build-output verifier
tests/           Unit and DOM tests   ·   tests-workers/  runtime + migration tests
docs/            Guide, AI access, security, deployment, design notes, demo notebook, screenshots
```

Hosting design for the embedding model — mirrors, CORS, and the immutable release
that backs manual import — lives in
[`docs/embedding-model-hosting.md`](embedding-model-hosting.md). How the feed
moves cards, chrome and view transitions is planned and recorded in
[`docs/feed-motion-engine-plan.md`](feed-motion-engine-plan.md).


## Public demo

`npm run build:demo` builds a demo of MEMO that anyone can open, into `dist-demo/`. It
has no database and holds no visitor data on the server. A service worker
([`demo/sw.ts`](../demo/sw.ts)) runs the real handlers in `functions/` in the browser,
against SQLite compiled to WebAssembly ([sql.js](https://sql.js.org/)) behind a small
D1 shim ([`demo/d1.ts`](../demo/d1.ts)). Each visitor gets a private notebook seeded from
[`docs/demo/notebook.json`](demo/README.md). Its dates are moved forward so the
newest memo falls on the visitor's current day. The notebook is kept in that browser's
IndexedDB. Writing, editing, tags, Trash, Storage, import and export all behave as
they do on a real deployment, encryption included. An access key made there connects to
nothing, since no assistant can reach a notebook inside a browser. The notebook menu adds **Reset demo**, which lays the
sample notebook out again. The sign-in screen fills in the demo passcode, `demo`.

The demo's only Pages Function is [`demo/pages/functions/_middleware.ts`](../demo/pages/functions/_middleware.ts).
It applies the app's own middleware (canonical-host redirect, CSP and security
headers). It answers an `/api` request that reaches the server, which happens only
while the worker is not running, with a `503`. Deploy from that folder, so Wrangler
picks up the demo's `functions/` and not the app's. The folder's
[`wrangler.jsonc`](../demo/pages/wrangler.jsonc) keeps Wrangler from reaching up to the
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
