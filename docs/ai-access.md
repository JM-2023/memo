# AI access

**Settings → AI access** makes access keys for assistants that speak
[MCP](https://modelcontextprotocol.io/), such as Claude, Claude Code, ChatGPT and Codex. Each key has its own rules, and the form counts the memos they open
while you choose them.

<img src="screenshots/ai-access.png" width="360" alt="The form for a new access key">

## Rules


| | Choices |
| --- | --- |
| Reads | Nothing (write-only, the default) · only memos it wrote · memos with chosen tags, subtags included · all memos |
| Never sees | Tags that stay private whatever else a memo is tagged · memos older than a date · images, unless allowed |
| Writes | New memos, with a tag of your choice stamped on each · edits and Trash: not at all, only what it wrote, or anything it can read |
| Limits | Changes per day · an expiry date |

Keys can be changed, paused or revoked at any time, and take effect with the assistant's
next request. An assistant can never delete a memo for good.

## Where the MCP server runs

Something has to decrypt memos before an assistant can read them. That is the MCP server,
and you choose where it runs, for each assistant separately:

| | On your computer | On your MEMO site | On your own server |
| --- | --- | --- | --- |
| Works with your computer off, and in phone apps | No | Yes | Yes |
| Set up | Download one file | Nothing | Download one file, add HTTPS |
| Where memos are decrypted | Your computer | The site's Cloudflare Worker | That server |
| What the MEMO site can read | Nothing | What the key opens, while an assistant uses it | Nothing |

All three follow the same rules and offer the same tools. **The site can read memos only in
the middle column, and only through a key you gave an assistant to use there.** If you never
connect one that way, nothing changes: the site has nothing it could decrypt with.
[What that means for security](security.md#an-assistant-away-from-your-computer).

**Settings → AI access → Connect** shows the lines below filled in.

## On your computer

It needs Node.js 20 or later.

### Claude Code

```bash
curl -fo ~/memo-mcp.mjs https://<your-memo>/mcp/memo-mcp.mjs
```

```bash
claude mcp add memo --scope user --env MEMO_ACCESS_KEY=<key> -- node ~/memo-mcp.mjs
```

### Claude Desktop

Open `https://<your-memo>/mcp/memo.mcpb` and paste the key when asked.

### ChatGPT and Codex

ChatGPT's desktop app, the Codex CLI and its IDE extension
[share their MCP settings](https://developers.openai.com/codex/mcp), so adding MEMO to one adds
it to all three. Download the server with the `curl` line above, then:

```bash
codex mcp add memo --env MEMO_ACCESS_KEY=<key> -- node ~/memo-mcp.mjs
```

Without the Codex CLI, open **Settings → MCP servers → Add server** in the ChatGPT app and choose
**STDIO**. The command is `node`, its argument is the full path to `memo-mcp.mjs`, and
`MEMO_ACCESS_KEY` goes in as an environment variable. Save, then restart the app.

ChatGPT in the browser can't run a program on your computer. Connect it to one of the two below.

### Anything else

Any other MCP client runs `node memo-mcp.mjs` with `MEMO_ACCESS_KEY` set.

## On your MEMO site

Every MEMO site answers MCP at `https://<your-memo>/api/mcp`. There is nothing to install or
switch on, and without an access key it opens nothing.

### Claude

On claude.ai or in Claude Desktop, open **Customize → Connectors → Add → Add custom
connector** and paste the address. If it asks how to sign in, choose OAuth with
**Automatic registration (DCR)**. A page of your MEMO opens: paste the access key there.
The connector then [works in Claude's phone apps](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)
too.

### ChatGPT

On chatgpt.com, open **Plugins → + → Add custom MCP server**, paste the address, choose OAuth,
and paste the access key when MEMO's page opens. Whether you see this depends on
[your plan](https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt).

### Claude Code

```bash
claude mcp add --transport http memo https://<your-memo>/api/mcp --scope user --header "Authorization: Bearer <key>"
```

### Anything else

An MCP client that connects by address sends the key as `Authorization: Bearer <key>`, or signs
in with OAuth: it registers itself, and MEMO's page asks you for the key.

## On your own server

The same file speaks HTTP when told to:

```bash
curl -fo ~/memo-mcp.mjs https://<your-memo>/mcp/memo-mcp.mjs
```

```bash
MEMO_URL=https://<your-memo> node ~/memo-mcp.mjs --http 8787
```

It listens on that machine only, so put something in front that adds HTTPS and passes the
`Host` header on. With [Caddy](https://caddyserver.com/) that is two lines:

```text
mcp.example.com {
    reverse_proxy 127.0.0.1:8787
}
```

Assistants then connect to `https://mcp.example.com/mcp`, with the steps above. A tunnel works
as well, but whoever ends the HTTPS connection could read what passes through.

The server holds no access key and writes nothing to disk. Each assistant sends its own key,
and what that opened stays in memory for ten minutes after its last use. It only ever talks to
the notebook in `MEMO_URL`. `--http 0.0.0.0:8787` listens on every network interface, for a
container.

## Tools

The tools offered follow the key: `memo_access_info`, `search_memos`, `get_memos`,
`list_tags`, `get_memo_image`, `create_memo`, `edit_memo` and `trash_memo`. A write-only
key shows only the first and `create_memo`.

## Before you hand one out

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
- An assistant you connected by signing in holds the access key itself, not a stand-in for it.
  Revoking the key in MEMO disconnects it everywhere.
- Away from your computer, times are given in the time zone of the browser that made the key
  or last changed it. For a key from before 3.2.0 they are in UTC until you save its rules
  again.
- Access keys outlive a passcode change. Revoke those you no longer want.
