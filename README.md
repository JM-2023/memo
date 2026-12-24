<p align="center">
  <img src="docs/readme/hero.svg" width="100%" alt="MEMO. You can read this. Your AI can, if you let it. Your server can’t. A line sweeps across the sentence and turns it into the ciphertext the database holds.">
</p>

**MEMO is a private notebook you host yourself.** Everything you write is encrypted before it
leaves your device, so the server has the ciphertext and nothing to open it with. The green
text up there is not decoration. It is what the app stored when we saved that sentence.

There is an [MCP](https://modelcontextprotocol.io/) server built in, too. Claude, ChatGPT, or any
other assistant that speaks MCP can work with the notes you choose and with no others. It runs on
your own computer, or on a server so that it works while your computer is off. A server that does
this can read those notes, and [this table says which server, and when](#hand-it-over).

<p align="center">
  <b><a href="#one-question-four-answers">Four answers</a></b> ·
  <b><a href="#cut-a-key-for-each-assistant">Cut a key</a></b> ·
  <b><a href="#the-notebook-itself">See the notebook</a></b> ·
  <b><a href="#what-your-server-knows">What the server knows</a></b> ·
  <b><a href="#get-yours">Get yours</a></b>
</p>

## One question, four answers

<img src="docs/readme/answers.svg" width="100%" alt="The question: What did I decide about the reading corner? Studio helper, which reads #work, finds 2 memos and answers: oak shelf, warm white lamp, woven chair, keep the first version simple. Meal planner, which reads #life/cooking, gets: No memo you can read matches. Quick capture, which only writes, can’t read anything. Your server, which has all 96 memos, answers with ciphertext.">

<sub>The gray lines are what MEMO’s MCP server really returned for each key, asked about a sample
notebook of 96 memos. We wrote the replies under them. The dark box is one of the two memos in
question, as the database has it.</sub>

Notes are usually either private or useful to an AI. Here you decide that one assistant at a
time, and you can change your mind.

## Cut a key for each assistant

<img src="docs/readme/keys.svg" width="100%" alt="Four keys on a rack, above the 96 memos each could open. Quick capture is an uncut key and opens 0. Studio helper reads #work and opens 16. Meal planner reads #life/cooking and opens 19. Research buddy reads everything but #journal and opens 84.">

<sub>One dot, one memo. The filled ones are those the key can open.</sub>

Every assistant gets a key of its own, cut to your rules:

| Rule | What you can choose |
| --- | --- |
| **It reads** | nothing (the default), only what it wrote, the tags you pick, or everything |
| **It never sees** | the tags you keep back, anything older than a date you set, or images |
| **It writes** | new memos, edits, moves to Trash, each allowed or not. It can’t delete for good |
| **It wears out** | after 7 days, say, or 20 changes a day |

These are not polite requests in a prompt. A key for `#work` is only ever given the encryption
keys of `#work` memos, so there is nothing to talk it into. Take the tag off a memo and that
same edit closes it. Pause or revoke the key and it stops at the assistant’s next request.

One thing no key can change: what an assistant does read goes to its provider, like the rest
of your conversation.

### Hand it over

An assistant can’t read ciphertext, so MEMO’s MCP server opens the notes for it. You choose where
that happens, for each assistant separately:

| | On your computer | On your MEMO site | On another server of yours |
| --- | --- | --- | --- |
| **Works with your computer off, and from your phone** | No | Yes | Yes |
| **To set up** | Download one file | Nothing to install | Download one file, add HTTPS |
| **Who keeps the access key** | Your computer | The app you connect | The app you connect |
| **Where the notes are opened** | Your computer | Your Cloudflare account | That server |
| **What your MEMO site can read** | Nothing | **Whatever that key opens** | Nothing |

> [!IMPORTANT]
> **The middle column is the one exception to “your server can’t.”** Every request brings the
> site the whole access key, and the site opens the notes to answer it. MEMO does that in memory
> and stores neither the key nor the text, but for those notes you are trusting the server, not
> the encryption. If you never connect an assistant this way, the site has nothing to open
> anything with.

Going with either server? Cut that assistant a key for just the tags it needs. A key for *all*
memos carries what opens the whole notebook, images and Trash included.

**Settings → AI access** makes the key, and its **Connect** page has the lines below filled in.

<details open>
<summary><b>On your computer</b></summary>
<br>

You need Node.js 20 or later. Download the MCP server:

```bash
curl -fo ~/memo-mcp.mjs https://<your-memo>/mcp/memo-mcp.mjs
```

Then add it to **Claude Code**

```bash
claude mcp add memo --scope user --env MEMO_ACCESS_KEY=<key> -- node ~/memo-mcp.mjs
```

or to **ChatGPT’s desktop app and Codex**, which share their MCP settings.

```bash
codex mcp add memo --env MEMO_ACCESS_KEY=<key> -- node ~/memo-mcp.mjs
```

You can also add it inside the ChatGPT app, under **Settings → MCP servers**. Claude Desktop
installs it as an extension, and other MCP clients run the same file.

</details>

<details>
<summary><b>On your MEMO site</b>, for Claude and ChatGPT in a browser or on a phone</summary>
<br>

Your site already answers at this address:

```text
https://<your-memo>/api/mcp
```

Add it to **Claude** as a custom connector, or to **ChatGPT** as a custom MCP server if your plan
has them, and sign in with OAuth. A page of your MEMO opens. Paste the access key there.
[Where to click →](docs/ai-access.md#on-your-memo-site)

While the assistant works, your Cloudflare account can read what this key opens.

</details>

<details>
<summary><b>On another server of yours</b>, so your MEMO site stays blind</summary>
<br>

The same file, on a machine that stays on:

```bash
curl -fo ~/memo-mcp.mjs https://<your-memo>/mcp/memo-mcp.mjs
```

```bash
MEMO_URL=https://<your-memo> node ~/memo-mcp.mjs --http 8787
```

Put HTTPS in front of it, then connect Claude or ChatGPT to `https://<that-server>/mcp` in the
same way. [An example with Caddy →](docs/ai-access.md#on-your-own-server)

That machine can now read what the key opens, so make it one you trust.

</details>

[All the rules, and the tools they turn on →](docs/ai-access.md)

## The notebook itself

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/screenshots/feed.png">
  <img src="docs/readme/tour.webp" width="100%" alt="A recording of the app: writing a memo with a suggested tag and sending it, searching for fruit, opening the daily review and the year’s statistics, then switching to dark mode">
</picture>

Write it, tag it, find it, bump into it again next year. Lights off at the end.

The rest of the tour comes the way your server would give it. These nine rows are real memos,
sealed by the app, and the key that sealed them is gone. **Click a row to read it the way you
would.**

<details open>
<summary><code>2026-12-24T16:03Z e2e1:1puYgWxqHno2YgNgNSD3adjKnaLXQbHBr3F9sAlyNmDKVwhO8oOP3ScH…</code></summary>
<br>

**There is no title to invent.** Type a thought, add a `#tag`, send. Tags complete as you type, so one idea does not end up with three spellings. Paste or drop up to nine images into a memo.

<img src="docs/screenshots/tile-write.png" width="460" alt="The composer, suggesting #life/cooking, #life/running and #life/garden">

</details>

<details>
<summary><code>2026-12-24T16:07Z e2e1:px0DmLfDxSEwypQ5+Fn1VCfyYsVjqIdKCAhVkzpGycYxKGtDZ9gZfop3…</code></summary>
<br>

**Markdown goes in, plain text stays.** Tables, code, real math, and checkboxes you can tick right on the card. Underneath, it is still the text you typed.

<img src="docs/screenshots/tile-markdown.png" width="460" alt="A memo with a table and a highlighted line">

</details>

<details>
<summary><code>2026-12-24T16:11Z e2e1:t585HBS4q1wXc/bv+lHpsdx2HZO900Q6bbwwA4LLmJHG3X/0UYB+C8JG…</code></summary>
<br>

**Folders happen by accident.** Write `#life/cooking` and the branch exists. Rename it once and every memo follows.

<img src="docs/screenshots/tile-tags.png" width="460" alt="The tag tree with #life/cooking open">

</details>

<details>
<summary><code>2026-12-24T16:15Z e2e1:myTtvDGAOcLLUWDmGMJ4icrmRUBnjZRDiZlew6unTh6VeS4DsirklpUn…</code></summary>
<br>

**Words first, then meaning.** A memo you can name by its words always comes before one the model merely likes. The model is optional and runs in your browser, so nobody learns what you were looking for.

<img src="docs/screenshots/tile-search.png" width="460" alt="Searching for fruit finds two memos, with the word marked in each">

</details>

<details>
<summary><code>2026-12-24T16:19Z e2e1:LRCYK4bzTJRZSQupaEhZzbm8a1gPRZQur1wCDZq+s26QrMrChuKrrf7o…</code></summary>
<br>

**Old thoughts come back to visit.** Every day brings a few memos: from this date in past years, from a week or a month ago, or by pure chance. Each one says why it is there.

<img src="docs/screenshots/tile-review.png" width="460" alt="Daily review: ten memos, each marked with the anniversary it came back on">

</details>

<details>
<summary><code>2026-12-24T16:23Z e2e1:xFeKVOQmjImaPBIpfzb4DDLkO1aTABqom7jqjSJZKrD0Bs4iDsfhYYI6…</code></summary>
<br>

**Your year, worked out on your device.** Streaks, busy months, and the hours you really write in. Click any figure to see the memos behind it.

<img src="docs/screenshots/tile-statistics.png" width="460" alt="A year of writing: a strip of days, and memos by month">

</details>

<details>
<summary><code>2026-12-24T16:27Z e2e1:70w8Dxy3bXts+lPDCsnsFLMuXfW/EcMNWSWd7b/2A9HdaJons7whzmVv…</code></summary>
<br>

**Some notes want to be seen.** Turn a memo into a card, typeset or handwritten. It is drawn in the browser, so making one uploads nothing.

<img src="docs/screenshots/tile-share.png" width="460" alt="A quote set on a cream card, ready to copy or save">

</details>

<details>
<summary><code>2026-12-24T16:31Z e2e1:duIxQE+OKn7GkByAELRvk0UY5fsjA3kSMf3imcwB3jnLFhzJdry/Hlsi…</code></summary>
<br>

**It fits in a pocket.** One column, a drawer you can swipe open, light or dark, in English or Simplified Chinese.

<img src="docs/screenshots/tile-phone.png" width="460" alt="MEMO on a phone, in light and dark mode">

</details>

<details>
<summary><code>2026-12-24T16:35Z e2e1:V7JNJq5Ip2G2laxgjlSinDpI7bH/trHZZ5pOL8PWobJh6S3dFcOA/NJg…</code></summary>
<br>

**You can leave.** Export the whole notebook, images and Trash included, to one readable file. No lock-in, for a notebook that is mostly lock.

</details>

It installs like an app, too, and opens without a network: your passcode unlocks the memos that
device last synced. [How that works →](docs/guide.md#install-it-and-open-it-offline)

Prefer your features unencrypted? The [guide](docs/guide.md) has all of them, with pictures.

## What your server knows

<img src="docs/readme/server-view.svg" width="100%" alt="A scatter plot of 96 sample memos over eleven months, by the time each was written and the bytes it takes up. One dot is picked out: Sep 9, 07:20 UTC, 477 bytes. The server’s comment: Something long. Could be anything.">

Encryption hides what you write. It does not hide that you write.

| Your server never sees | Your server does see |
| --- | --- |
| Memo text, images and tag names | How many memos there are, how big, and when each was written |
| Your passcode, recovery code or any open key | Which memos each access key was given |
| What you search for | When you and your assistants connect |

There is one exception, and only you can make it: an assistant connected
[on your MEMO site](#hand-it-over) lets the server read what its key opens and what it searches for.

### Where the lock ends

- **Nobody can reset your passcode.** You get a recovery code when you start. Lose both, and
  your notebook is a very tidy pile of `e2e1:`.
- **It is a web app.** Whoever controls the Cloudflare account serves the code, and could serve
  a dishonest version of it. That is why the account should be yours.
- **Short passcodes can be guessed** by someone holding a copy of the database, or the disk of a
  device that opens MEMO offline. Argon2id makes each guess slow. A long passcode does the rest.
- **It is for one person.** No teams, no shared notebooks.

<details>
<summary><b>How the locks fit together</b></summary>
<br>

```text
passcode ───────Argon2id──▶ ┐
                            ├─▶ notebook key ──▶ one key per memo ──▶ text and images
recovery code ──HKDF──────▶ ┘   random, made       AES-256-GCM
                                on your device
```

The server gets a proof that you knew the passcode, keeps a hash of that proof, and stores the
notebook key only in sealed form. Changing the passcode reseals that one key, so nothing else
has to be encrypted again. Each memo’s id is bound into its ciphertext, so the server can’t swap
one memo for another unnoticed.

[Read the full security notes →](docs/security.md)

</details>

## Get yours

<img src="docs/readme/receipt.svg" align="right" width="36%" alt="A receipt. 1 Worker, 0.00. 1 D1 database, 0.00. 2 secrets, 0.00. 0 servers to patch. 0 queues, crons or buckets. Total $0.00 per month, on the Free plan. Keep your recovery code. We don’t have a copy.">

**On your computer first.** You need Node.js 20.19+, 22.13+ or 24+.

```bash
git clone https://github.com/JM-2023/memo.git
cd memo
npm install
cp .dev.vars.example .dev.vars
cp wrangler.example.toml wrangler.toml
npm run db:migrate:local
npm run worker:dev
```

Open <http://localhost:8788>, choose a passcode, save the recovery code, write something.

**Then online.** It runs in your own Cloudflare account, and the Free plan is enough: the
database can grow to 500 MB. The [deployment guide](docs/deployment.md) goes from an empty
account to your own address.

<br clear="right">

## Look inside

React, TypeScript and Vite in the browser, a Cloudflare Worker and D1 behind it. More than 1,500
tests, some of them on Cloudflare’s real runtime with a real database.

| If you want to | Read |
| --- | --- |
| Use every corner of the notebook | [Guide](docs/guide.md) |
| Let an assistant in | [AI access](docs/ai-access.md) |
| Check our homework on encryption | [Security](docs/security.md) |
| Go online, back up, upgrade | [Deployment](docs/deployment.md) |
| Change the code | [Development](docs/development.md) |

[MIT licensed](LICENSE). The two bundled fonts, Dancing Script and STIX Two Math, keep their own
[SIL Open Font License](src/assets/fonts/).
