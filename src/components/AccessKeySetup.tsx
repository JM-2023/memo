import { Check, Copy, Download } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { accessKeyString, type AccessKey } from "../lib/accessKeys";
import { readsEverything } from "../lib/accessPolicy";
import { DEMO_MODE } from "../lib/demo";
import { useI18n } from "../lib/i18n";

/** Where the MCP server runs, which is also where memos are decrypted for the assistant. */
type Place = "computer" | "site" | "server";
type Client = "code" | "desktop" | "claude" | "chatgpt" | "other";

function Chips<Value extends string>({ label, items, value, onChange }: { label: string; items: { value: Value; label: string }[]; value: Value; onChange: (value: Value) => void }) {
  return (
    <div className="review-chips" role="group" aria-label={label}>
      {items.map((item) => (
        <button key={item.value} type="button" aria-pressed={value === item.value} className={`review-chip${value === item.value ? " is-active" : ""}`} onClick={() => onChange(item.value)}>
          {item.label}
        </button>
      ))}
    </div>
  );
}

function CopyBlock({ label, text, wrap = false }: { label: string; text: string; wrap?: boolean }) {
  const { tr } = useI18n();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef(0);
  const textRef = useRef<HTMLElement>(null);
  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Refused: select it, so the reader's own copy works.
      if (textRef.current) window.getSelection()?.selectAllChildren(textRef.current);
      return;
    }
    setCopied(true);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 2_000);
  }

  return (
    <div className="access-code">
      <pre className={wrap ? "is-wrapped" : undefined} tabIndex={0} role="group" aria-label={label}>
        <code ref={textRef}>{text}</code>
      </pre>
      <button type="button" className="ghost-button" onClick={() => void copy()} aria-label={tr(`Copy ${label}`, `复制${label}`)}>
        {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
        <span aria-live="polite">{copied ? tr("Copied", "已复制") : tr("Copy", "复制")}</span>
      </button>
    </div>
  );
}

/** How to connect an assistant with this key: where its MCP server runs, and the lines to paste. */
export function AccessKeySetup({ access }: { access: AccessKey }) {
  const { tr } = useI18n();
  const [place, setPlace] = useState<Place>("computer");
  const [chosen, setClient] = useState<Client>("code");
  const origin = window.location.origin;
  const key = accessKeyString(access, origin) ?? "";
  const server = `${origin}/mcp/memo-mcp.mjs`;
  const endpoint = place === "server" ? "https://your-server.example/mcp" : `${origin}/api/mcp`;
  const places: { value: Place; label: string }[] = [
    { value: "computer", label: tr("On this computer", "这台电脑") },
    { value: "site", label: tr("On this MEMO site", "这个 MEMO 网站") },
    { value: "server", label: tr("On your own server", "你自己的服务器") }
  ];
  const other = { value: "other" as const, label: tr("Other apps", "其他应用") };
  const clients: { value: Client; label: string }[] =
    place === "computer"
      ? [{ value: "code", label: "Claude Code" }, { value: "desktop", label: "Claude Desktop" }, { value: "chatgpt", label: "ChatGPT" }, other]
      : [{ value: "claude", label: "Claude" }, { value: "chatgpt", label: "ChatGPT" }, { value: "code", label: "Claude Code" }, other];
  const client = clients.some(({ value }) => value === chosen) ? chosen : clients[0].value;

  const download = (
    <li>
      {tr("Download the MCP server (needs Node.js 20 or later):", "下载 MCP 服务器（需要 Node.js 20 或更高版本）：")}
      <CopyBlock label={tr("download command", "下载命令")} text={`curl -fo ~/memo-mcp.mjs ${server}`} />
    </li>
  );

  const address = <CopyBlock wrap label={tr("server address", "服务器地址")} text={endpoint} />;
  const signIn = (
    <li>
      {tr("Connect. When MEMO’s page opens, paste the access key above.", "点击连接。MEMO 的页面打开后，粘贴上面的访问密钥。")}
    </li>
  );

  return (
    <div className="review-body">
      {DEMO_MODE ? (
        <p className="access-lead">
          {tr(
            "This demo lives inside your browser, so an assistant can’t reach it. On your own MEMO these steps connect one.",
            "这个示例只存在于你的浏览器里，AI 连不上它。在你自己部署的 MEMO 上，按下面的步骤即可接入。"
          )}
        </p>
      ) : null}
      <section className="review-section">
        <h3 className="review-section-title">{tr("Access key", "访问密钥")}</h3>
        <CopyBlock wrap label={tr("access key", "访问密钥")} text={key} />
        <p className="access-note">
          {tr(
            "Whoever has this key can do what it allows. Give it to one assistant, and revoke it here if it gets out.",
            "拿到这个密钥就拥有它的全部权限。请只给一个 AI 使用，泄露时在这里撤销即可。"
          )}
        </p>
      </section>

      <section className="review-section">
        <h3 className="review-section-title">{tr("Where it runs", "在哪里运行")}</h3>
        <Chips label={tr("Where it runs", "在哪里运行")} items={places} value={place} onChange={setPlace} />
        <p className="access-lead">
          {place === "computer"
            ? tr("Memos are decrypted on your own computer, which has to be on.", "笔记在你自己的电脑上解密，使用时电脑要开着。")
            : place === "site"
              ? tr(
                  "Works from your phone and with your computer off. In exchange, this site’s server decrypts what the key opens, in memory, each time the assistant uses it. It stores neither the key nor the text.",
                  "手机上能用，电脑关着也能用。代价是：AI 每次使用时，这个网站的服务器会在内存里解开这个密钥能打开的内容。密钥和原文都不会保存。"
                )
              : tr(
                  "Works from your phone and with your computer off. That server decrypts what the key opens, in memory; this site’s server still can’t read anything.",
                  "手机上能用，电脑关着也能用。内容在那台服务器的内存里解密，这个网站的服务器依然什么都读不到。"
                )}
        </p>
        {place !== "computer" && readsEverything(access.policy) ? (
          <p className="access-note">
            {tr(
              "This key reads all memos, so it carries what opens the whole notebook, images and Trash included. A key for a few tags hands over only those memos.",
              "这个密钥能读全部笔记，所以它带着打开整本笔记的钥匙，图片和回收站也包括在内。只开放几个标签的密钥，交出去的就只有那些笔记。"
            )}
          </p>
        ) : null}
      </section>

      <section className="review-section">
        <h3 className="review-section-title">{tr("Connect it", "接入方式")}</h3>
        <Chips label={tr("Connect it", "接入方式")} items={clients} value={client} onChange={setClient} />

        {place !== "computer" ? (
          <>
            <ol className="access-steps">
              {place === "server" ? (
                <>
                  <li>
                    {tr("On the server, download the MCP server (needs Node.js 20 or later):", "在那台服务器上下载 MCP 服务器（需要 Node.js 20 或更高版本）：")}
                    <CopyBlock label={tr("download command", "下载命令")} text={`curl -fo ~/memo-mcp.mjs ${server}`} />
                  </li>
                  <li>
                    {tr("Keep it running there. It holds no key: each assistant brings its own.", "让它一直运行。它不保存密钥，每个 AI 自带自己的。")}
                    <CopyBlock wrap label={tr("start command", "启动命令")} text={`MEMO_URL=${origin} node ~/memo-mcp.mjs --http 8787`} />
                  </li>
                  <li>
                    {tr(
                      "Give it an https:// address with a web server such as Caddy in front. Below, put that address in place of your-server.example.",
                      "在它前面放一个 Caddy 之类的网页服务器，提供 https:// 地址。下面的 your-server.example 换成你的地址。"
                    )}
                  </li>
                </>
              ) : null}
              {client === "claude" ? (
                <>
                  <li>
                    {tr("On claude.ai or in Claude Desktop, open Customize → Connectors → Add → Add custom connector and paste this address:", "在 claude.ai 或 Claude Desktop 里打开 Customize → Connectors → Add → Add custom connector，粘贴这个地址：")}
                    {address}
                  </li>
                  <li>{tr("If it asks how to sign in, choose OAuth with automatic registration (DCR).", "如果询问登录方式，选择 OAuth，注册方式选 Automatic registration (DCR)。")}</li>
                  {signIn}
                </>
              ) : client === "chatgpt" ? (
                <>
                  <li>
                    {tr("On chatgpt.com, open Plugins → + → Add custom MCP server, and paste this address with OAuth as the sign-in:", "在 chatgpt.com 打开 Plugins → + → Add custom MCP server，粘贴这个地址，登录方式选 OAuth：")}
                    {address}
                  </li>
                  {signIn}
                </>
              ) : client === "code" ? (
                <li>
                  {tr("Add it to Claude Code:", "添加到 Claude Code：")}
                  <CopyBlock
                    wrap
                    label={tr("setup command", "添加命令")}
                    text={`claude mcp add --transport http memo ${endpoint} --scope user --header "Authorization: Bearer ${key}"`}
                  />
                </li>
              ) : (
                <li>
                  {tr("Add it to the app’s MCP settings. An app that can only sign in needs just the address:", "加到应用的 MCP 设置里。只支持登录的应用填地址即可：")}
                  <CopyBlock
                    label={tr("MCP settings", "MCP 设置")}
                    text={JSON.stringify({ mcpServers: { memo: { type: "http", url: endpoint, headers: { Authorization: `Bearer ${key}` } } } }, null, 2)}
                  />
                </li>
              )}
            </ol>
            {client === "claude" ? (
              <p className="access-note">{tr("Once added, it also works in Claude’s phone apps.", "添加以后，手机上的 Claude 也能用。")}</p>
            ) : client === "chatgpt" ? (
              <p className="access-note">{tr("Whether ChatGPT offers this depends on your plan.", "ChatGPT 是否提供这一项，取决于你的套餐。")}</p>
            ) : null}
          </>
        ) : client === "code" ? (
          <ol className="access-steps">
            {download}
            <li>
              {tr("Add it to Claude Code:", "添加到 Claude Code：")}
              <CopyBlock
                wrap
                label={tr("setup command", "添加命令")}
                text={`claude mcp add memo --scope user --env MEMO_ACCESS_KEY=${key} -- node ~/memo-mcp.mjs`}
              />
            </li>
          </ol>
        ) : client === "desktop" ? (
          <ol className="access-steps">
            <li>
              {tr("Download the extension and open it with Claude Desktop:", "下载扩展，并用 Claude Desktop 打开：")}
              <a className="ghost-button access-download" href="/mcp/memo.mcpb" download>
                <Download size={14} aria-hidden="true" />
                memo.mcpb
              </a>
            </li>
            <li>{tr("Paste the access key above when it asks.", "安装时粘贴上面的访问密钥。")}</li>
          </ol>
        ) : client === "chatgpt" ? (
          <>
            <ol className="access-steps">
              {download}
              <li>
                {tr("Add it to ChatGPT’s desktop app and Codex, which share their MCP servers:", "添加到 ChatGPT 桌面应用和 Codex（两者共用 MCP 设置）：")}
                <CopyBlock
                  wrap
                  label={tr("setup command", "添加命令")}
                  text={`codex mcp add memo --env MEMO_ACCESS_KEY=${key} -- node ~/memo-mcp.mjs`}
                />
              </li>
              <li>{tr("Restart the app if it is open.", "如果应用已经打开，请重新启动。")}</li>
            </ol>
            <p className="access-note">
              {tr(
                "No codex command? In the app, open Settings → MCP servers → Add server and choose STDIO. The command is node, its argument the full path to memo-mcp.mjs, and MEMO_ACCESS_KEY an environment variable. ChatGPT in the browser can’t run it: for that, choose this MEMO site above.",
                "没有 codex 命令？在应用里打开 Settings → MCP servers → Add server，选择 STDIO：命令填 node，参数填 memo-mcp.mjs 的完整路径，再加一个环境变量 MEMO_ACCESS_KEY。网页版 ChatGPT 无法运行它，请在上面改选“这个 MEMO 网站”。"
              )}
            </p>
          </>
        ) : (
          <ol className="access-steps">
            <li>
              {tr("Download the MCP server (needs Node.js 20 or later):", "下载 MCP 服务器（需要 Node.js 20 或更高版本）：")}
              <a className="ghost-button access-download" href="/mcp/memo-mcp.mjs" download>
                <Download size={14} aria-hidden="true" />
                memo-mcp.mjs
              </a>
            </li>
            <li>
              {tr("Add it to the app’s MCP settings, with the path you saved it to:", "加到应用的 MCP 设置里，路径改成你保存的位置：")}
              <CopyBlock
                label={tr("MCP settings", "MCP 设置")}
                text={JSON.stringify({ mcpServers: { memo: { command: "node", args: ["/path/to/memo-mcp.mjs"], env: { MEMO_ACCESS_KEY: key } } } }, null, 2)}
              />
            </li>
          </ol>
        )}
      </section>
    </div>
  );
}
