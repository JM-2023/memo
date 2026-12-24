// The one page a remote assistant sends the user to: it says who is asking and
// takes an access key. No script, so it works under the site's own CSP and
// under a stricter one elsewhere.

export interface Asking {
  zh: boolean;
  /** What the app calls itself. Anyone can claim a name; the address is what counts. */
  name: string;
  redirect: string;
  action: string;
  cancel: string;
}

/** Addresses of assistants people connect. Any other one is pointed out. */
const KNOWN_HOSTS = ["claude.ai", "claude.com", "chatgpt.com"];
const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

const escape = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const STYLE = `
:root{color-scheme:light dark;--bg:#f3f4f7;--card:#fff;--ink:#161922;--soft:#4a5160;--line:#d3d7e0;--leaf:#3d7a5b;--on:#fff;--warn:#b5483f}
@media(prefers-color-scheme:dark){:root{--bg:#0c0e13;--card:#16191f;--ink:#e9ebf1;--soft:#b3bacb;--line:#39404f;--leaf:#7fbf9f;--on:#0e2118;--warn:#e2837a}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;background:var(--bg);color:var(--ink);font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,"PingFang SC","Microsoft YaHei",sans-serif}
main{width:100%;max-width:420px;padding:28px;background:var(--card);border-radius:16px;overflow-wrap:anywhere}
svg{display:block;width:44px;height:44px;margin-bottom:16px}
h1{margin:0 0 8px;font-size:20px;line-height:1.35}
p{margin:0 0 14px;color:var(--soft)}
label{display:block;margin:18px 0 6px;font-weight:600}
input{width:100%;padding:10px 12px;font:16px ui-monospace,Menlo,monospace;color:var(--ink);background:transparent;border:1px solid var(--line);border-radius:10px}
input~p{margin:10px 0 0}
.warn{color:var(--warn)}
.row{display:flex;align-items:center;gap:18px;margin-top:18px}
button,.go{padding:10px 20px;font:inherit;font-weight:600;color:var(--on);background:var(--leaf);border:0;border-radius:10px;cursor:pointer;text-decoration:none}
a{color:var(--soft)}
:focus-visible{outline:2px solid var(--leaf);outline-offset:2px}`;

const MARK = `<svg viewBox="4 4 56 56" aria-hidden="true"><rect x="4" y="4" width="56" height="56" rx="14" fill="#4d8a6b"/><g transform="translate(16 16) scale(1.3333)" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M13.4 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7.4M2 6h4M2 10h4M2 14h4M2 18h4"/><path d="M21.378 5.626a1 1 0 1 0-3.004-3.004l-5.01 5.012a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506z"/></g></svg>`;

function page(zh: boolean, body: string, status = 200, head = ""): Response {
  const html = `<!doctype html><html lang="${zh ? "zh-CN" : "en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MEMO</title>${head}<style>${STYLE}</style></head><body><main>${MARK}${body}</main></body></html>`;
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      "X-Frame-Options": "DENY",
      "X-Content-Type-Options": "nosniff",
      // Not no-referrer: the form's Origin header would then read "null".
      "Referrer-Policy": "same-origin"
    }
  });
}

/** Who gets the key, as its address says. */
function receiver({ redirect, zh }: Asking): { label: string; known: boolean } {
  const { hostname, host } = new URL(redirect);
  if (LOOPBACK.includes(hostname)) return { label: zh ? "这台电脑上的一个程序" : "A program on this computer", known: true };
  return { label: host, known: KNOWN_HOSTS.some((known) => hostname === known || hostname.endsWith(`.${known}`)) };
}

export function signInPage(asking: Asking, problem = ""): Response {
  const { zh, name, action, cancel } = asking;
  const { label, known } = receiver(asking);
  const who = `<strong>${escape(label)}</strong>`;
  const called = name === "" ? "" : zh ? `（自称“${escape(name)}”）` : `, which calls itself “${escape(name)}”,`;
  return page(
    zh,
    `<h1>${zh ? "连接到你的 MEMO" : "Connect to your MEMO"}</h1>
<p>${zh ? `${who}${called}请求使用你的笔记本。它会拿到你粘贴的访问密钥，只能做这个密钥允许的事。` : `${who}${called} asks to use your notebook. It gets the access key you paste here, and can do what that key allows.`}</p>
${known ? "" : `<p class="warn">${zh ? "MEMO 不认识这个地址。如果不是你刚刚发起的连接，请关闭这个页面。" : "MEMO doesn’t know this address. If you didn’t just start this connection, close this page."}</p>`}
<form method="post" action="${escape(action)}">
<label for="key">${zh ? "访问密钥" : "Access key"}</label>
<input id="key" name="key" type="password" required autofocus autocomplete="off" spellcheck="false" placeholder="memokey1_…"${problem ? ' aria-invalid="true" aria-describedby="problem"' : ""}>
${problem ? `<p id="problem" class="warn" role="alert">${escape(problem)}</p>` : ""}
<p>${zh ? "在 MEMO 的“设置 → AI 访问”里创建或复制。" : "Make or copy one in MEMO, under Settings → AI access."}</p>
<div class="row"><button type="submit">${zh ? "连接" : "Connect"}</button><a href="${escape(cancel)}">${zh ? "取消" : "Cancel"}</a></div>
</form>`
  );
}

/**
 * Goes on to the app by itself. A redirect in answer to the form would be
 * stopped by `form-action 'self'`, which browsers apply to redirects too.
 */
export function signedInPage(asking: Asking, next: string): Response {
  const { zh } = asking;
  const link = escape(next);
  return page(
    zh,
    `<h1>${zh ? "已连接" : "Connected"}</h1><p>${zh ? "正在返回" : "Returning to"} ${escape(receiver(asking).label)}…</p><p><a class="go" href="${link}">${zh ? "继续" : "Continue"}</a></p>`,
    200,
    `<meta http-equiv="refresh" content="0;url=${link}">`
  );
}

export function errorPage(zh: boolean): Response {
  return page(
    zh,
    `<h1>${zh ? "这个连接请求不完整" : "This connection request is incomplete"}</h1><p>${zh ? "请回到 Claude 或 ChatGPT，重新添加 MEMO。" : "Go back to Claude or ChatGPT and add MEMO again."}</p>`,
    400
  );
}
