# AI access

**AI access** in the notebook menu makes access keys for assistants that speak
[MCP](https://modelcontextprotocol.io/), such as Claude Code, Claude Desktop, ChatGPT's
desktop app and Codex. Each key has its own rules, and the form counts the memos they open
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

## Connecting an assistant

The MCP server is one file that runs on the computer the assistant runs on. It fetches
sealed memos and decrypts them there, so the web server learns nothing from an AI being
connected. It needs Node.js 20 or later.

### Claude Code

The dialog fills in both lines:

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

ChatGPT in the browser can't run a program on your computer, so it can't use this server.

### Anything else

Any other MCP client runs `node memo-mcp.mjs` with `MEMO_ACCESS_KEY` set.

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
- Access keys outlive a passcode change. Revoke those you no longer want.
