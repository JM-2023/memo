import { Check, Copy, Download } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { accessKeyString, type AccessKey } from "../lib/accessKeys";
import { DEMO_MODE } from "../lib/demo";
import { useI18n } from "../lib/i18n";

type Client = "code" | "desktop" | "chatgpt" | "other";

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

/** How to connect an assistant with this key: the server program to fetch, and the lines to paste. */
export function AccessKeySetup({ access }: { access: AccessKey }) {
  const { tr } = useI18n();
  const [client, setClient] = useState<Client>("code");
  const origin = window.location.origin;
  const key = accessKeyString(access, origin) ?? "";
  const server = `${origin}/mcp/memo-mcp.mjs`;
  const clients: { value: Client; label: string }[] = [
    { value: "code", label: "Claude Code" },
    { value: "desktop", label: "Claude Desktop" },
    { value: "chatgpt", label: "ChatGPT" },
    { value: "other", label: tr("Other apps", "其他应用") }
  ];

  const download = (
    <li>
      {tr("Download the MCP server (needs Node.js 20 or later):", "下载 MCP 服务器（需要 Node.js 20 或更高版本）：")}
      <CopyBlock label={tr("download command", "下载命令")} text={`curl -fo ~/memo-mcp.mjs ${server}`} />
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
        <h3 className="review-section-title">{tr("Connect it", "接入方式")}</h3>
        <div className="review-chips" role="group" aria-label={tr("Connect it", "接入方式")}>
          {clients.map((item) => (
            <button
              key={item.value}
              type="button"
              aria-pressed={client === item.value}
              className={`review-chip${client === item.value ? " is-active" : ""}`}
              onClick={() => setClient(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {client === "code" ? (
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
                "No codex command? In the app, open Settings → MCP servers → Add server and choose STDIO. The command is node, its argument the full path to memo-mcp.mjs, and MEMO_ACCESS_KEY an environment variable. ChatGPT in the browser can’t run it.",
                "没有 codex 命令？在应用里打开 Settings → MCP servers → Add server，选择 STDIO：命令填 node，参数填 memo-mcp.mjs 的完整路径，再加一个环境变量 MEMO_ACCESS_KEY。网页版 ChatGPT 无法运行它。"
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
