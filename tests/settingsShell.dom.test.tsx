// @vitest-environment jsdom

// Settings as one panel: which section shows, what survives going to another,
// and which way out is open when a section holds something.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PaneHead, SettingsShell, useSettingsPane, type PaneGuard, type SettingsPlace, type SettingsSection } from "../src/components/settings/SettingsShell";
import { LanguageProvider } from "../src/lib/i18n";

let narrow = false;
beforeEach(() => {
  narrow = false;
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: query.includes("760px") ? narrow : query.includes("reduced-motion"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    }))
  });
});
afterEach(() => cleanup());

function Pane({ name, guard }: { name: SettingsSection; guard?: (draft: string) => PaneGuard }) {
  const [draft, setDraft] = useState("");
  useSettingsPane(guard?.(draft));
  return (
    <>
      <PaneHead title={`Page ${name}`} />
      <input aria-label={`${name} draft`} value={draft} onChange={(event) => setDraft(event.target.value)} />
    </>
  );
}

function Host({ start, onClose, guards = {}, closeSignal }: { start: SettingsPlace; onClose: () => void; guards?: Partial<Record<SettingsSection, (draft: string) => PaneGuard>>; closeSignal?: number }) {
  const [place, setPlace] = useState(start);
  return (
    <LanguageProvider>
      <SettingsShell place={place} onNavigate={setPlace} onClose={onClose} closeSignal={closeSignal}>
        {(section) => <Pane name={section} guard={guards[section]} />}
      </SettingsShell>
    </LanguageProvider>
  );
}

const keepsDraft = (draft: string): PaneGuard => ({ holds: (way) => way === "stray" && draft !== "" });

describe("the settings panel", () => {
  it("opens on General beside the list, and takes its name from the page shown", async () => {
    render(<Host start={{ section: null }} onClose={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Page general" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "General" }).getAttribute("aria-current")).toBe("page");
    await userEvent.setup().click(screen.getByRole("button", { name: "Storage" }));
    expect(screen.getByRole("dialog", { name: "Page storage" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Page general" })).toBeNull();
  });

  it("marks each section with a hue of its own, whether or not it is the one shown", () => {
    render(<Host start={{ section: "review" }} onClose={vi.fn()} />);
    const hues = [...document.querySelectorAll<HTMLElement>(".settings-sections button")].map((button) => button.dataset.hue);
    expect(hues).toEqual(["cyan", "amber", "rose", "violet", "coral", "indigo"]);
  });

  it("keeps a section as it was left while another is looked at", async () => {
    const user = userEvent.setup();
    render(<Host start={{ section: "review" }} onClose={vi.fn()} />);
    await user.type(screen.getByLabelText("review draft"), "half");
    await user.click(screen.getByRole("button", { name: "Security" }));
    await user.click(screen.getByRole("button", { name: "Daily review" }));
    expect((screen.getByLabelText("review draft") as HTMLInputElement).value).toBe("half");
  });

  it("does not let a stray click or Back drop a draft in a section out of sight", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const view = render(<Host start={{ section: "review" }} onClose={onClose} guards={{ review: keepsDraft }} />);
    await user.type(screen.getByLabelText("review draft"), "half");
    await user.click(screen.getByRole("button", { name: "Security" }));
    const overlay = screen.getByRole("dialog");
    fireEvent.pointerDown(overlay);
    fireEvent.click(overlay);
    expect(onClose).not.toHaveBeenCalled();
    // Back goes to where the draft is, so what holds the panel can be seen.
    view.rerender(<Host start={{ section: "review" }} onClose={onClose} guards={{ review: keepsDraft }} closeSignal={1} />);
    await waitFor(() => expect(screen.getByRole("dialog", { name: "Page review" })).toBeTruthy());
    expect(onClose).not.toHaveBeenCalled();
    // The ✕ means it.
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("has no way out, and nowhere else to go, while a section is locked", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Host start={{ section: "access" }} onClose={onClose} guards={{ access: () => ({ locked: true }) }} />);
    expect(screen.getByRole("dialog").getAttribute("aria-busy")).toBe("true");
    expect((screen.getByRole("button", { name: "Close" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Storage" }) as HTMLButtonElement).disabled).toBe(true);
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("the settings panel on a narrow window", () => {
  beforeEach(() => {
    narrow = true;
  });

  it("shows the list, then a section in its place, and Back retraces the way", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const view = render(<Host start={{ section: null }} onClose={onClose} />);
    expect(screen.getByRole("dialog", { name: "Settings" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Semantic search" }));
    expect(screen.queryByRole("navigation", { name: "Settings" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Page semantic" }));

    view.rerender(<Host start={{ section: null }} onClose={onClose} closeSignal={1} />);
    expect(screen.getByRole("dialog", { name: "Settings" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Semantic search" }));
    expect(onClose).not.toHaveBeenCalled();
    view.rerender(<Host start={{ section: null }} onClose={onClose} closeSignal={2} />);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on Back when a section was opened from elsewhere, though its arrow leads to the list", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const view = render(<Host start={{ section: "storage" }} onClose={onClose} />);
    view.rerender(<Host start={{ section: "storage" }} onClose={onClose} closeSignal={1} />);
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "All settings" }));
    expect(screen.getByRole("dialog", { name: "Settings" })).toBeTruthy();
  });
});
