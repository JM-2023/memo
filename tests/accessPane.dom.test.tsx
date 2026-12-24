// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccessPane } from "../src/components/settings/AccessPane";
import { TipProvider } from "../src/components/Tip";
import type { AccessKey } from "../src/lib/accessKeys";
import { DEFAULT_POLICY, parseAccessKey, type AccessPolicy } from "../src/lib/accessPolicy";
import { ApiError, AuthRequiredError } from "../src/lib/api";
import { LanguageProvider } from "../src/lib/i18n";
import type { Memo } from "../src/lib/types";
import { InSettings } from "./inSettings";

const mocks = vi.hoisted(() => ({
  listAccessKeys: vi.fn(),
  createAccessKey: vi.fn(),
  updateAccessKey: vi.fn(),
  pauseAccessKey: vi.fn(),
  revokeAccessKey: vi.fn(),
  syncAccessShares: vi.fn()
}));

vi.mock("../src/lib/accessKeys", async (importOriginal) => ({ ...(await importOriginal<typeof import("../src/lib/accessKeys")>()), ...mocks }));

const memo = (id: string, content: string): Memo => ({
  id,
  content,
  createdAt: "2026-06-01T00:00:00.000Z",
  updatedAt: "2026-06-01T00:00:00.000Z",
  pinnedAt: null,
  deletedAt: null,
  seq: 1,
  images: []
});
const MEMOS = [memo("a", "plan #work"), memo("b", "pay #work/pay"), memo("c", "milk #home")];

const accessKey = (change: Partial<Omit<AccessKey, "policy">> & { policy?: Partial<AccessPolicy> } = {}): AccessKey => ({
  id: "key-1",
  name: "Laptop",
  paused: false,
  rev: 1,
  createdAt: "2026-06-01T00:00:00.000Z",
  lastUsedAt: null,
  writesToday: 0,
  shared: 0,
  secret: "A".repeat(43),
  ...change,
  policy: { ...DEFAULT_POLICY, ...change.policy }
});

let keys: AccessKey[];
beforeEach(() => {
  keys = [];
  mocks.listAccessKeys.mockImplementation(async () => keys);
  mocks.syncAccessShares.mockResolvedValue(undefined);
  mocks.createAccessKey.mockImplementation(async (name: string, policy: AccessPolicy) => {
    const key = accessKey({ id: "key-new", name, policy });
    keys = [key, ...keys];
    return key;
  });
  mocks.updateAccessKey.mockImplementation(async (key: AccessKey, name: string, policy: AccessPolicy) => ({ ...key, name, policy }));
  mocks.pauseAccessKey.mockImplementation(async (key: AccessKey, paused: boolean) => ({ ...key, paused }));
  mocks.revokeAccessKey.mockResolvedValue(undefined);
});
afterEach(() => cleanup());

function open(props: Partial<Parameters<typeof AccessPane>[0]> = {}) {
  const onClose = vi.fn();
  const onAuthLost = vi.fn();
  render(
    <LanguageProvider>
      <TipProvider>
        <InSettings section="access" onClose={onClose}>
          <AccessPane memos={MEMOS} knownTags={["home", "work/pay", "work/plan"]} loadingMemos={false} onAuthLost={onAuthLost} {...props} />
        </InSettings>
      </TipProvider>
    </LanguageProvider>
  );
  return { user: userEvent.setup(), onClose, onAuthLost };
}

describe("making a key", () => {
  it("focuses the new page on commit and leaves the first keystrokes in the name field", async () => {
    const { user } = open();
    await screen.findByText("No access keys yet.");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "New access key" }));
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "New access key" }));
    const name = screen.getByRole<HTMLInputElement>("textbox", { name: "Name" });
    name.focus();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await user.keyboard("Assistant");
    expect(name.value).toBe("Assistant");
  });

  it("refuses an invalid exclusion instead of granting access to all memos", async () => {
    const { user } = open();
    await screen.findByText("No access keys yet.");
    await user.click(screen.getByRole("button", { name: "New access key" }));
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Assistant");
    await user.click(screen.getByRole("radio", { name: "All memos" }));
    const field = screen.getByRole("textbox", { name: "Tags it never sees" });
    await user.click(field);
    await user.paste("#work #home");
    await user.click(screen.getByRole("button", { name: "Create key" }));
    expect(mocks.createAccessKey).not.toHaveBeenCalled();
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(field);
    await user.clear(field);
    await user.type(field, "#work");
    await user.click(screen.getByRole("button", { name: "Create key" }));
    expect(mocks.createAccessKey).toHaveBeenCalledWith("Assistant", { ...DEFAULT_POLICY, read: "all", exclude: ["work"] });
  });

  it("starts from write-only, and a named write-only key can be made as is", async () => {
    const { user } = open();
    await screen.findByText("No access keys yet.");
    await user.click(screen.getByRole("button", { name: "New access key" }));
    expect(screen.getByRole("radio", { name: "Nothing (write only)" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("It can’t read any memo")).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "Create key" }));
    expect(screen.getByText("Give it a name")).not.toBeNull();
    expect(mocks.createAccessKey).not.toHaveBeenCalled();

    await user.type(screen.getByRole("textbox", { name: "Name" }), "Claude{Enter}");
    await screen.findByRole("heading", { name: "Connect “Claude”" });
    expect(mocks.createAccessKey).toHaveBeenCalledWith("Claude", DEFAULT_POLICY);
    // The memos it may read are handed over right away.
    await waitFor(() => expect(mocks.syncAccessShares).toHaveBeenCalledWith(MEMOS));
  });

  it("counts what the rules open while they are chosen, and hides what doesn't apply", async () => {
    const { user } = open();
    await screen.findByText("No access keys yet.");
    await user.click(screen.getByRole("button", { name: "New access key" }));
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Work helper");
    await user.click(screen.getByRole("radio", { name: "All memos" }));
    expect(screen.getByText("It can read 3 memos now")).not.toBeNull();

    await user.click(screen.getByRole("radio", { name: "Memos with chosen tags" }));
    expect(screen.getByText("Choose at least one tag it may read")).not.toBeNull();
    const tags = within(screen.getByRole("group", { name: "Tags it can read" }));
    // Whole branches first, whether or not a memo carries the bare tag; a chosen one covers its own.
    expect(tags.getAllByRole("button").map((button) => button.textContent)).toEqual(["#home", "#work", "#work/pay", "#work/plan"]);
    await user.click(tags.getByRole("button", { name: "#work" }));
    expect(tags.getAllByRole("button").map((button) => button.textContent)).toEqual(["#work", "#home"]);
    expect(screen.getByText("It can read 2 memos now")).not.toBeNull();
    await user.type(screen.getByRole("textbox", { name: "Tags it never sees" }), "#work/pay{Enter}");
    expect(screen.getByText("It can read 1 memo now")).not.toBeNull();

    await user.click(screen.getByRole("checkbox", { name: "It can see the images in those memos" }));
    await user.type(screen.getByRole("textbox", { name: "Tag on every memo it adds" }), "ai");
    await user.click(within(screen.getByRole("radiogroup", { name: "Editing" })).getByRole("radio", { name: "What it wrote" }));
    await user.type(screen.getByRole("textbox", { name: "Changes per day" }), "20");
    await user.click(screen.getByRole("button", { name: "Create key" }));
    await screen.findByRole("heading", { name: "Connect “Work helper”" });
    expect(mocks.createAccessKey).toHaveBeenCalledWith("Work helper", {
      ...DEFAULT_POLICY,
      read: "tags",
      tags: ["work"],
      exclude: ["work/pay"],
      images: true,
      stampTag: "ai",
      edit: "own",
      dailyWrites: 20
    });
  });

  it("keeps a tag still being typed when Create is pressed, and moves nothing under the press", async () => {
    const { user } = open();
    await screen.findByText("No access keys yet.");
    await user.click(screen.getByRole("button", { name: "New access key" }));
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Inbox");
    await user.type(screen.getByRole("textbox", { name: "Tag on every memo it adds" }), "ai/inbox");
    const create = screen.getByRole("button", { name: "Create key" });
    await user.pointer({ keys: "[MouseLeft>]", target: create });
    expect(screen.queryByRole("button", { name: "Remove #ai/inbox" })).toBeNull();
    await user.pointer({ keys: "[/MouseLeft]", target: create });
    await waitFor(() => expect(mocks.createAccessKey).toHaveBeenCalledWith("Inbox", { ...DEFAULT_POLICY, stampTag: "ai/inbox" }));
  });

  it("turns a typed tag into a chip when the field is left by keyboard", async () => {
    const { user } = open();
    await screen.findByText("No access keys yet.");
    await user.click(screen.getByRole("button", { name: "New access key" }));
    await user.type(screen.getByRole("textbox", { name: "Tag on every memo it adds" }), "ai/inbox");
    await user.tab();
    await user.click(await screen.findByRole("button", { name: "Remove #ai/inbox" }));
    expect(screen.queryByRole("button", { name: "Remove #ai/inbox" })).toBeNull();
  });

  it("shows how to connect, with a key the MCP server accepts", async () => {
    keys = [accessKey()];
    const { user } = open();
    await user.click(await screen.findByRole("button", { name: "Connect with Laptop" }));
    const key = screen.getByRole("group", { name: "access key" }).textContent ?? "";
    expect(parseAccessKey(key)).toMatchObject({ url: window.location.origin, id: "key-1" });
    expect(screen.getByRole("group", { name: "setup command" }).textContent).toBe(
      `claude mcp add memo --scope user --env MEMO_ACCESS_KEY=${key} -- node ~/memo-mcp.mjs`
    );
    await user.click(screen.getByRole("button", { name: "Claude Desktop" }));
    expect(screen.getByRole("link", { name: "memo.mcpb" }).getAttribute("href")).toBe("/mcp/memo.mcpb");
    await user.click(screen.getByRole("button", { name: "ChatGPT" }));
    expect(screen.getByRole("group", { name: "download command" }).textContent).toBe(`curl -fo ~/memo-mcp.mjs ${window.location.origin}/mcp/memo-mcp.mjs`);
    expect(screen.getByRole("group", { name: "setup command" }).textContent).toBe(`codex mcp add memo --env MEMO_ACCESS_KEY=${key} -- node ~/memo-mcp.mjs`);
    await user.click(screen.getByRole("button", { name: "Other apps" }));
    expect(JSON.parse(screen.getByRole("group", { name: "MCP settings" }).textContent ?? "")).toMatchObject({
      mcpServers: { memo: { command: "node", env: { MEMO_ACCESS_KEY: key } } }
    });
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByRole("heading", { name: "AI access" })).not.toBeNull();
  });

  it("shows how to connect without this computer, and says who can read then", async () => {
    keys = [accessKey({ policy: { read: "tags", tags: ["work"] } }), accessKey({ id: "key-2", name: "All", policy: { read: "all" } })];
    const { user } = open();
    const origin = window.location.origin;
    const shown = (name: string) => screen.getByRole("group", { name }).textContent;
    await user.click(await screen.findByRole("button", { name: "Connect with Laptop" }));
    await user.click(screen.getByRole("button", { name: "Claude Desktop" }));
    await user.click(screen.getByRole("button", { name: "On this MEMO site" }));
    expect(screen.getByText(/this site’s server decrypts what the key opens/)).not.toBeNull();
    expect(screen.queryByText(/opens the whole notebook/)).toBeNull();
    // Claude Desktop connects like Claude elsewhere: by address, with a sign-in.
    expect(screen.getByRole("button", { name: "Claude" }).getAttribute("aria-pressed")).toBe("true");
    expect(shown("server address")).toBe(`${origin}/api/mcp`);
    await user.click(screen.getByRole("button", { name: "Claude Code" }));
    expect(shown("setup command")).toBe(`claude mcp add --transport http memo ${origin}/api/mcp --scope user --header "Authorization: Bearer ${shown("access key")}"`);

    await user.click(screen.getByRole("button", { name: "On your own server" }));
    expect(screen.getByText(/this site’s server still can’t read anything/)).not.toBeNull();
    expect(shown("start command")).toBe(`MEMO_URL=${origin} node ~/memo-mcp.mjs --http 8787`);
    await user.click(screen.getByRole("button", { name: "Other apps" }));
    expect(JSON.parse(shown("MCP settings") ?? "")).toMatchObject({ mcpServers: { memo: { url: "https://your-server.example/mcp" } } });

    await user.click(screen.getByRole("button", { name: "Done" }));
    await user.click(screen.getByRole("button", { name: "Connect with All" }));
    await user.click(screen.getByRole("button", { name: "On this MEMO site" }));
    expect(screen.getByText(/opens the whole notebook/)).not.toBeNull();
  });
});

describe("the keys there are", () => {
  it("blocks a malformed tag on Save only while its rule is active", async () => {
    keys = [accessKey({ policy: { read: "all" } })];
    const { user } = open();
    await user.click(await screen.findByRole("button", { name: "Change Laptop" }));
    await user.type(screen.getByRole("textbox", { name: "Tags it never sees" }), "private/");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(mocks.updateAccessKey).not.toHaveBeenCalled();
    await user.click(screen.getByRole("radio", { name: "Nothing (write only)" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(mocks.updateAccessKey).toHaveBeenCalledWith(keys[0], "Laptop", DEFAULT_POLICY);
  });

  it("reloads changed permissions after a stale form is refused", async () => {
    keys = [accessKey({ policy: { read: "all" } })];
    const { user } = open();
    await user.click(await screen.findByRole("button", { name: "Change Laptop" }));
    keys = [accessKey({ rev: 2, policy: { read: "all", exclude: ["private"] } })];
    mocks.updateAccessKey.mockRejectedValueOnce(new ApiError("VERSION_CONFLICT", 409, "Changed"));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toContain("This key changed elsewhere");
    await user.click(screen.getByRole("button", { name: "Change Laptop" }));
    expect(screen.getByRole("button", { name: "Remove #private" })).not.toBeNull();
    expect(mocks.updateAccessKey).toHaveBeenCalledTimes(1);
  });

  it("says what each may do, pauses one, and revokes one only on a second press", async () => {
    keys = [
      accessKey({ policy: { read: "tags", tags: ["work"] }, shared: 2, writesToday: 3 }),
      accessKey({ id: "key-2", name: "Phone", policy: { expiresAt: "2026-06-02T00:00:00.000Z" } }),
      accessKey({ id: "key-3", name: "", secret: null })
    ];
    const { user } = open();
    const laptop = (await screen.findByRole("heading", { name: "Laptop" })).closest("li")!;
    expect(within(laptop).getByText("Reads #work · adds memos")).not.toBeNull();
    expect(within(laptop).getByText("Never used · 2 memos readable · 3 written today")).not.toBeNull();
    expect(screen.getByText("Expired")).not.toBeNull();
    // A record this device can't open can still be revoked, and nothing else.
    expect(within(screen.getByText("Unreadable key").closest("li")!).getAllByRole("button")).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Pause Laptop" }));
    expect(await screen.findByText("Paused")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Resume Laptop" })).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "Revoke Laptop" }));
    const confirm = screen.getByRole("button", { name: "Revoke Laptop for good" });
    await user.click(confirm);
    expect(mocks.revokeAccessKey).not.toHaveBeenCalled(); // a double-click is not a yes
    await new Promise((resolve) => setTimeout(resolve, 460));
    await user.click(confirm);
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Laptop" })).toBeNull());
    expect(mocks.revokeAccessKey).toHaveBeenCalledWith("key-1");
  });

  it("changes a key's rules in place", async () => {
    keys = [accessKey({ policy: { read: "all" } })];
    const { user } = open();
    await user.click(await screen.findByRole("button", { name: "Change Laptop" }));
    await user.click(screen.getByRole("radio", { name: "Only memos it wrote" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocks.updateAccessKey).toHaveBeenCalledWith(keys[0], "Laptop", { ...DEFAULT_POLICY, read: "own" }));
    expect(await screen.findByRole("heading", { name: "AI access" })).not.toBeNull();
  });

  it("steps back with Esc before it closes, says a failure, and leaves on a lost session", async () => {
    mocks.createAccessKey.mockRejectedValueOnce(new ApiError("ACCESS_LIMIT_EXCEEDED", 409, "Too many", { max: 50 }));
    const { user, onClose, onAuthLost } = open();
    await screen.findByText("No access keys yet.");
    await user.click(screen.getByRole("button", { name: "New access key" }));
    await user.type(screen.getByRole("textbox", { name: "Name" }), "One too many{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("There are too many access keys. Revoke one you no longer use.");
    expect(onClose).not.toHaveBeenCalled();

    mocks.createAccessKey.mockRejectedValueOnce(new AuthRequiredError());
    await user.click(screen.getByRole("button", { name: "Create key" }));
    await waitFor(() => expect(onAuthLost).toHaveBeenCalled());

    await user.keyboard("{Escape}");
    expect(screen.getByRole("heading", { name: "AI access" })).not.toBeNull();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});
