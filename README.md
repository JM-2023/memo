<div align="center">

<img src="public/favicon.svg" width="84" height="84" alt="">

**MEMO**

# Your AI can read your notes.<br>Your server can't.

A private notebook you host yourself: end-to-end encrypted, with an MCP server built in.<br>
It runs on Cloudflare and fits inside the Free plan. There is no machine to look after.

**[Give your AI a key](#give-your-ai-a-key-not-your-notebook)** ·
**[Look around](#a-notebook-you-will-want-to-open)** ·
**[How private is it?](#how-private-is-it-really)** ·
**[Get your own](#get-your-own)**

</div>

![Four memos as the app shows them, each beside the row the database holds for it: a timestamp and a block of ciphertext](docs/screenshots/hero.png)

<div align="center"><sub>The same four memos, in the app and in the database. These are real rows from a demo notebook.</sub></div>

<br>

Most notes apps can read what you write. MEMO can't: every memo, image and tag name is
encrypted on your device before it is sent, and the passcode that opens them never leaves it.

That usually rules out AI. Here it doesn't. Your assistant connects through a small program
on your own computer, which decrypts only the memos you have shared with it.

- **Zero-knowledge.** The server keeps ciphertext, and has no key to open it.
- **AI on your terms.** Write-only, a few tags, or everything except your journal. You decide per assistant.
- **Yours to run.** One Cloudflare Worker and one D1 database, in your own account.
- **Fast.** Each device keeps an encrypted copy, so opening the notebook only fetches what changed.
- **Search by meaning, on your device.** An optional model runs in the browser, so no text is sent out to be searched.

## Give your AI a key, not your notebook

<img src="docs/screenshots/ai-access.png" align="right" width="39%" alt="Making an access key: it reads #work and #learning but never #work/studio, tags what it adds #from/claude, edits only what it wrote, and stops after 90 days">

Each assistant gets its own access key, and each key has its own rules. A key can:

- **Take notes, and see nothing.** Write-only is the default.
- **Know your projects, not your pay.** Read `#work`, never `#work/salary`.
- **Stay out of your diary.** Read everything except `#journal`.
- **Tidy up after itself.** Edit only what it wrote.
- **Be on trial.** Stop after 7 days, with 20 changes a day at most.

Mix them as you like. The form counts the memos a key would open while you choose.

### Rules it can't talk its way around

What a key may not read, it cannot decrypt. A key for `#work` is handed the encryption keys of
those memos and no others, so no clever prompt opens the rest.

Pause or revoke a key whenever you like. Take the tag off a memo and it is closed to the
assistant by that same edit. No key can delete a memo for good.

### Then just ask

> *What did I decide about the reading corner?*
>
> *Save this as a memo, and tag it #ideas.*

What an assistant reads does go to its provider, like the rest of your conversation.

<br clear="right">

### Connected in two lines

For Claude Code, the app fills in both for you:

```bash
curl -fo ~/memo-mcp.mjs https://<your-memo>/mcp/memo-mcp.mjs
```

```bash
claude mcp add memo --scope user --env MEMO_ACCESS_KEY=<key> -- node ~/memo-mcp.mjs
```

Claude Desktop installs it as an extension, and any other
[MCP](https://modelcontextprotocol.io/) client can run the same file.
[More about access keys →](docs/ai-access.md)

## A notebook you will want to open

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/feed-dark.png">
  <img src="docs/screenshots/feed.png" alt="The notebook: a month of activity and the tag list in the sidebar, the composer on top, memos below">
</picture>

Write a thought, add a `#tag`, send. There are no folders to plan and no titles to invent.

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/tile-write.png" alt="The composer, suggesting #life/cooking, #life/running and #life/garden">
      <br><b>Capture without friction</b><br>
      Tags complete as you type. Paste or drop up to nine images into a memo.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/tile-markdown.png" alt="A memo with a table and a highlighted line">
      <br><b>Markdown that stays plain text</b><br>
      Tables, tasks you can tick, code, and real math.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/tile-tags.png" alt="The tag tree with #life/cooking open">
      <br><b>Tags that nest</b><br>
      Write <code>#life/cooking</code> and the branch exists. Rename it everywhere at once.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/tile-search.png" alt="Searching for fruit finds two memos, with the word marked in each">
      <br><b>Words first, meaning second</b><br>
      Exact matches always lead. With the model on, memos about the same thing follow.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/tile-review.png" alt="Daily review: ten memos, each marked with the anniversary it came back on">
      <br><b>Old thoughts come back</b><br>
      A few memos a day: from this date in past years, from a week or a month ago, or by chance.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/tile-statistics.png" alt="A year of writing: a strip of days, and memos by month">
      <br><b>See your year</b><br>
      Streaks, months and the hours you write in, all worked out on your device.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/tile-share.png" alt="A quote set on a cream card, ready to copy or save">
      <br><b>Share one, beautifully</b><br>
      Turn a memo into a card. It is drawn in the browser, so nothing is uploaded.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/tile-phone.png" alt="MEMO on a phone, in light and dark mode">
      <br><b>At home on a phone</b><br>
      Light or dark, in English or Simplified Chinese.
    </td>
  </tr>
</table>

There is more in the [guide](docs/guide.md): saved filters, batch edits with undo, duplicate
clean-up, keyboard shortcuts, and export to one readable file whenever you want to leave.

It installs like an app on a phone or a computer, and opens without a network: your passcode
unlocks the memos that device last synced. [More →](docs/guide.md#install-it-and-open-it-offline)

## How private is it, really?

```mermaid
flowchart LR
    subgraph device["Your device"]
        app["MEMO in the browser<br><b>encrypts and decrypts</b>"]
    end
    subgraph cf["Your Cloudflare account"]
        db[("D1 database<br><b>ciphertext only</b>")]
    end
    subgraph pc["Your computer"]
        mcp["MCP server<br><b>decrypts what its key allows</b>"]
        ai["Your AI assistant"]
        mcp --> ai
    end
    app <-- ciphertext --> db
    db <-- ciphertext --> mcp
```

Your passcode goes through Argon2id on your device and opens a random *notebook key*. Every
memo has an AES-256-GCM key of its own, made from that one, which also seals its images. The server gets only a
proof that you knew the passcode, and stores a hash of that.

| The server never sees | The server does see |
| --- | --- |
| Memo text, images and tag names | How many memos there are, their sizes, and when they were written |
| Your passcode, recovery code or any open key | Which memos each access key has been given |
| What you search for | When you and your assistants connect |

<img src="docs/screenshots/recovery-code.png" align="right" width="39%" alt="The recovery code screen, shown once when the notebook is set up">

And the parts a privacy page usually leaves out:

- **Nobody can reset your passcode.** You get a recovery code once. Lose both and the
  notebook stays shut.
- **It is a web app.** Whoever controls the Cloudflare account serves the code, and could
  serve a dishonest version. That is why the account should be yours.
- **A short passcode can be guessed** by someone who has copied the database, or the disk of
  a device that opens MEMO offline. Argon2id makes each guess slow. A long passcode does the
  rest.
- **It is made for one person.** There are no shared notebooks and no team accounts.

[Read the full security notes →](docs/security.md)

<br clear="right">

## Get your own

### Try it on your computer

You need Node.js 20.19+, 22.13+ or 24+.

```bash
git clone https://github.com/JM-2023/memo.git && cd memo && npm install
```

```bash
cp .dev.vars.example .dev.vars && cp wrangler.example.toml wrangler.toml && npm run db:migrate:local
```

```bash
npm run worker:dev
```

Open <http://localhost:8788>, choose a passcode, and save the recovery code. To look around
with something in it, import the [demo notebook](docs/demo/notebook.json) from **Settings → General**.

### Put it online

You need a Cloudflare account. The Free plan is enough. The
[deployment guide](docs/deployment.md) takes you from an empty account to your own address:
one database, one Worker, two secrets, `npm run deploy`.

## Under the hood

React, TypeScript and Vite in the browser. A Cloudflare Worker and D1 on the server, with no R2,
queues or cron jobs. More than 1,500 tests, some of them on Cloudflare's real runtime with a
real database.

- **[Guide](docs/guide.md):** everything the notebook can do
- **[AI access](docs/ai-access.md):** access keys, their rules, and connecting an assistant
- **[Security](docs/security.md):** the encryption design, and what it does not cover
- **[Deployment](docs/deployment.md):** going online, settings, limits, backups and upgrades
- **[Development](docs/development.md):** architecture, project layout, scripts, tests and the demo build

## License

[MIT](LICENSE). The two bundled fonts, Dancing Script and STIX Two Math, keep their own
[SIL Open Font License](src/assets/fonts/).
