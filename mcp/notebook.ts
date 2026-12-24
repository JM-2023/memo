// The notebook as one access key sees it. Whoever runs this holds the key,
// asks MEMO's API for sealed memos and opens them here, in memory: nothing
// readable goes back through the API and nothing is written to disk.

import {
  accessSecret,
  importEverythingKeys,
  importMemoKey,
  memoKeyOf,
  openBundle,
  openImage,
  openSharedMemoKey,
  randomBytes,
  sealMemoText,
  sealToInbox,
  shareMemoKey,
  toBase64,
  type AccessSecret,
  type ContentKeys
} from "../src/lib/e2ee";
import { agentMayRead, stampContent, type AccessKeyParts, type AgentBundle, type AgentPolicy } from "../src/lib/accessPolicy";
import { MAX_CONTENT_CHARS, memoBodyIssue } from "../src/lib/memoRules";
import { openMemoWith, type WireMemo } from "../src/lib/wire";
import type { Memo, MemoImage } from "../src/lib/types";

const TIMEOUT_MS = 30_000;
const FETCH_IDS = 200;
/** Batches of memo text on their way at once, on a first read. */
const PARALLEL = 4;
/** Retries send the identical write, including its original id or expected sequence. */
const TRIES = 3;

/** Something the assistant should be told in these words. */
export class MemoError extends Error {
  constructor(
    message: string,
    readonly code = ""
  ) {
    super(message);
    this.name = "MemoError";
  }
}

export interface OpenedMemo extends Memo {
  /** Written with this access key. */
  own: boolean;
}

interface Held {
  memo: OpenedMemo;
  key: Promise<CryptoKey>;
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  onLostReply?: () => void;
}

export interface Session {
  name: string;
  policy: AgentPolicy;
  expiresAt: string | null;
  writesLeft: number | null;
  inbox: string;
  /** The owner's time zone, when their device noted it in the key. */
  timeZone: string | null;
  /** Set when the key opens every memo; otherwise each memo's key comes with it. */
  everything: ContentKeys | null;
}

const ANSWERS: Record<string, string> = {
  ACCESS_KEY_INVALID: "This access key does not exist or was revoked. The owner can make a new one in MEMO under AI access.",
  ACCESS_KEY_PAUSED: "The owner has paused this access key.",
  ACCESS_KEY_EXPIRED: "This access key has expired. The owner can extend it in MEMO under AI access.",
  MEMO_NOT_FOUND: "There is no such memo that this access key may change.",
  STORAGE_FULL: "The notebook's storage is full."
};

/** Plain http only to this machine: the bearer token would travel readable. */
export function serverUrl(value: string): string {
  const url = new URL(value);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new MemoError(`The notebook's address must start with https:// (it is ${url.origin}).`);
  }
  return url.origin;
}

export class AgentNotebook {
  private readonly origin: string;
  private readonly accessId: string;
  private readonly secret: Promise<AccessSecret>;
  private bundle: { sealed: string; opened: Promise<{ bundle: AgentBundle; everything: ContentKeys | null }> } | null = null;
  private held = new Map<string, Held>();
  private rev = "";
  private refreshing: Promise<void> | null = null;

  /** `ask` replaces fetch where the API is in the same process (functions/api/_utils/remoteMcp.ts). */
  constructor(
    key: AccessKeyParts,
    url = key.url,
    private readonly ask: (url: string, init: RequestInit) => Promise<Response> = (input, init) => fetch(input, init)
  ) {
    this.origin = serverUrl(url);
    this.accessId = key.id;
    this.secret = accessSecret(key.secret);
  }

  // ---- Requests ----

  private async send(path: string, init: RequestOptions = {}): Promise<Response> {
    const { token } = await this.secret;
    const method = init.method ?? (init.body === undefined ? "GET" : "POST");
    let response: Response | null = null;
    for (let attempt = 1; response === null; attempt += 1) {
      try {
        response = await this.ask(`${this.origin}${path}`, {
          method,
          headers: { Authorization: `Bearer ${this.accessId}.${token}`, ...(init.body === undefined ? {} : { "Content-Type": "application/json" }) },
          body: init.body === undefined ? undefined : JSON.stringify(init.body),
          // A redirect would mean another address: say so instead of following it.
          redirect: "manual",
          signal: AbortSignal.timeout(TIMEOUT_MS)
        });
      } catch {
        init.onLostReply?.();
        if (attempt >= TRIES) throw new MemoError(`Could not reach the notebook at ${this.origin}. Check the connection and try again.`, "UNREACHABLE");
        await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
      }
    }
    if (response.ok) return response;
    if (response.status >= 300 && response.status < 400) {
      throw new MemoError(`${this.origin} redirects elsewhere. Set MEMO_URL to the notebook's current address.`);
    }
    const answer = (await response.json().catch(() => ({}))) as { code?: string; error?: string };
    const code = answer.code ?? "";
    throw new MemoError(ANSWERS[code] ?? answer.error ?? `The notebook answered with an error (${response.status}).`, code);
  }

  private async json<T>(path: string, init?: RequestOptions): Promise<T> {
    const response = await this.send(path, init);
    try {
      return (await response.json()) as T;
    } catch (cause) {
      init?.onLostReply?.();
      throw cause;
    }
  }

  // ---- What this key may do ----

  /** Asked before every tool runs: the owner may have changed or paused the key since. */
  async session(): Promise<Session> {
    const { open } = await this.secret;
    const answer = await this.json<{ bundle: string; expiresAt: string | null; writesLeft: number | null }>("/api/agent/session");
    if (this.bundle?.sealed !== answer.bundle) {
      this.bundle = {
        sealed: answer.bundle,
        opened: (async () => {
          const bundle = await openBundle<AgentPolicy>(open, this.accessId, answer.bundle);
          return { bundle, everything: bundle.everything ? await importEverythingKeys(bundle.everything) : null };
        })()
      };
      // New rules may hand the memos over differently: start over.
      this.held = new Map();
      this.rev = "";
    }
    const { bundle, everything } = await this.bundle.opened.catch(() => {
      this.bundle = null;
      throw new MemoError("This access key does not open its own settings. Copy the whole key again from MEMO under AI access.");
    });
    return { name: bundle.name, policy: bundle.policy, inbox: bundle.inbox, timeZone: bundle.timeZone ?? null, everything, expiresAt: answer.expiresAt, writesLeft: answer.writesLeft };
  }

  // ---- Reading ----

  private openWire(wire: WireMemo & { share: string | null; own: boolean }, session: Session, open: CryptoKey): Held["key"] {
    const key = session.everything
      ? memoKeyOf(session.everything, wire.id, wire.sealedKey)
      : openSharedMemoKey(open, this.accessId, wire.id, wire.share ?? "").then(importMemoKey);
    key.catch(() => undefined);
    return key;
  }

  /**
   * Brings what this process holds up to date; an unchanged notebook costs one
   * small request. With `only`, it settles for those memos.
   */
  private async refresh(session: Session, only?: ReadonlySet<string>): Promise<void> {
    const answer = await this.json<{ rev: string; unchanged?: boolean; memos?: [id: string, seq: number][] }>(
      `/api/agent/memos?rev=${encodeURIComponent(this.rev)}`
    );
    if (answer.unchanged || !answer.memos) return;
    const { open } = await this.secret;
    const held = this.held;
    const listed = new Map(answer.memos);
    for (const id of held.keys()) if (!listed.has(id)) held.delete(id);

    const wanted = answer.memos.filter(([id, seq]) => held.get(id)?.memo.seq !== seq && (only?.has(id) ?? true)).map(([id]) => id);
    const batches: string[][] = [];
    for (let start = 0; start < wanted.length; start += FETCH_IDS) batches.push(wanted.slice(start, start + FETCH_IDS));
    const work = async () => {
      for (let ids = batches.shift(); ids; ids = batches.shift()) {
        const page = await this.json<{ memos: (WireMemo & { share: string | null; own: boolean })[]; more: string[] }>("/api/agent/memos/fetch", { body: { ids } });
        await Promise.all(
          page.memos.map(async (wire) => {
            const key = this.openWire(wire, session, open);
            const memo = await openMemoWith(key, wire);
            // The owner's rules once more, on the text itself.
            if (memo.unreadable || !agentMayRead(session.policy, memo, wire.own)) held.delete(wire.id);
            else held.set(wire.id, { memo: { ...memo, own: wire.own }, key });
          })
        );
        if (page.more.length > 0 && page.memos.length > 0) batches.push(page.more);
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, work));
    if (held === this.held && !only) this.rev = answer.rev;
  }

  private async current(session: Session, only?: ReadonlySet<string>): Promise<Map<string, Held>> {
    if (only && !this.refreshing) await this.refresh(session, only);
    else await (this.refreshing ??= this.refresh(session).finally(() => (this.refreshing = null)));
    return this.held;
  }

  /** Some memos by id, those this key can read. */
  async pick(session: Session, ids: ReadonlySet<string>): Promise<Map<string, OpenedMemo>> {
    const held = await this.current(session, ids);
    return new Map([...ids].flatMap((id) => (held.has(id) ? [[id, held.get(id)!.memo]] : [])));
  }

  /** Every memo this key can read, newest first. */
  async memos(session: Session): Promise<OpenedMemo[]> {
    const held = await this.current(session);
    return [...held.values()].map(({ memo }) => memo).sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  }

  async image(session: Session, imageId: string): Promise<{ mime: string; data: string; image: MemoImage }> {
    const held = await this.current(session);
    for (const { memo, key } of held.values()) {
      const image = memo.images.find((item) => item.id === imageId);
      if (!image) continue;
      const response = await this.send(`/api/agent/images/${encodeURIComponent(imageId)}`);
      const { mime, bytes } = await openImage(await key, imageId, "full", new Uint8Array(await response.arrayBuffer()));
      return { mime, data: toBase64(bytes), image };
    }
    throw new MemoError("There is no such image that this access key may see.");
  }

  // ---- Writing ----

  private checkText(text: string, imageCount: number): void {
    const issue = memoBodyIssue(text, imageCount);
    if (issue === "MEMO_EMPTY") throw new MemoError("A memo can't be empty.");
    if (issue) throw new MemoError(`A memo can hold up to ${MAX_CONTENT_CHARS} characters; this one would have ${text.length}.`);
  }

  async create(session: Session, content: string): Promise<{ id: string; content: string; readable: boolean }> {
    const text = stampContent(session.policy, content.trim());
    this.checkText(text, 0);
    const { open } = await this.secret;
    const id = crypto.randomUUID();
    const raw = randomBytes(32);
    const [sealedContent, sealedKey, share] = await Promise.all([
      importMemoKey(raw).then((key) => sealMemoText(key, id, text)),
      sealToInbox(session.inbox, id, raw),
      session.policy.read === "none" || session.everything ? undefined : shareMemoKey(open, this.accessId, id, raw)
    ]);
    const { createdAt } = await this.json<{ createdAt: string }>("/api/agent/memos", { body: { id, content: sealedContent, sealedKey, share } });
    return { id, content: text, readable: agentMayRead(session.policy, { content: text, createdAt }, true) };
  }

  private async writable(session: Session, id: string, scope: "edit" | "trash"): Promise<Held> {
    const found = (await this.current(session, new Set([id]))).get(id);
    if (!found) throw new MemoError(`There is no memo ${id} that this access key can read.`);
    if (session.policy[scope] === "own" && !found.memo.own) {
      throw new MemoError(`This access key may only ${scope === "edit" ? "edit" : "move to Trash"} memos it wrote itself.`);
    }
    return found;
  }

  /**
   * Reapply a change on a newer version only after a definite conflict. A
   * lost answer can also mean the edit was saved and then edited again.
   */
  async edit(session: Session, id: string, change: (content: string) => string): Promise<string> {
    let intended: string | null = null;
    for (let attempt = 1; ; attempt += 1) {
      const { memo, key } = await this.writable(session, id, "edit");
      if (memo.content === intended) return memo.content;
      const next = change(memo.content);
      if (next === memo.content) return next;
      this.checkText(next, memo.images.length);
      if (!agentMayRead(session.policy, { content: next, createdAt: memo.createdAt }, memo.own)) {
        throw new MemoError("This edit would remove the tag that lets this access key read the memo. Keep the tag.");
      }
      intended = next;
      const body = { expectedSeq: memo.seq, content: await sealMemoText(await key, id, next) };
      let lostReply = false;
      try {
        await this.json(`/api/agent/memos/${id}`, { method: "PUT", body, onLostReply: () => (lostReply = true) });
        return next;
      } catch (cause) {
        if (lostReply) {
          const current = await this.current(session, new Set([id])).catch(() => null);
          if (current?.get(id)?.memo.content === next) return next;
          throw new MemoError("The edit may already have been saved. Read the memo and check the changes before trying again.", "EDIT_UNCONFIRMED");
        }
        if (!(cause instanceof MemoError) || cause.code !== "VERSION_CONFLICT" || attempt > 1) throw cause;
      }
    }
  }

  async trash(session: Session, id: string): Promise<void> {
    for (let attempt = 1; ; attempt += 1) {
      const { memo } = await this.writable(session, id, "trash");
      try {
        await this.json(`/api/agent/memos/${id}?expectedSeq=${memo.seq}`, { method: "DELETE" });
        return;
      } catch (cause) {
        if (!(cause instanceof MemoError)) throw cause;
        // In Trash already (the answer to an earlier try was lost): that is what was asked for.
        if (cause.code === "MEMO_NOT_FOUND" && !(await this.current(session, new Set([id]))).has(id)) return;
        if (cause.code !== "VERSION_CONFLICT" || attempt > 1) throw cause;
      }
    }
  }
}
