// @vitest-environment jsdom

// The surfaces that compare memos with each other through semantic search's
// vectors: Related memos (a card's ⋯), tags offered by similar memos (the
// tag sheet), and look-alikes in the Storage view.

import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BulkTagDialog } from "../src/components/BulkTagDialog";
import { MemoCard } from "../src/components/MemoCard";
import { RelatedMemosDialog } from "../src/components/RelatedMemosDialog";
import { StoragePane } from "../src/components/settings/StoragePane";
import { TipProvider } from "../src/components/Tip";
import type { StorageReport } from "../src/lib/api";
import { LanguageProvider } from "../src/lib/i18n";
import { EMBEDDING_DIM } from "../src/lib/modelRuntime";
import type { SemanticIndex, SemanticRow } from "../src/lib/semanticIndex";
import { memoVectorsOf } from "../src/lib/semanticNeighbors";
import type { Memo } from "../src/lib/types";
import { InSettings } from "./inSettings";

function Providers({ children }: { children: ReactNode }) {
  return (
    <LanguageProvider>
      <TipProvider>{children}</TipProvider>
    </LanguageProvider>
  );
}

function memo(id: string, content: string, createdAt: string, deletedAt: string | null = null): Memo {
  return { id, content, createdAt, updatedAt: createdAt, pinnedAt: null, deletedAt, seq: 1, images: [] };
}

/** A unit vector at `cosine` from axis 0, leaning into its own dimension. */
function near(cosine: number, side: number): Float32Array {
  const vector = new Float32Array(EMBEDDING_DIM);
  vector[0] = cosine;
  vector[side] = Math.sqrt(1 - cosine * cosine);
  return vector;
}

function indexOf(entries: Array<[string, Float32Array]>): SemanticIndex {
  const rows: SemanticRow[] = entries.map(([id]) => ({ id, updatedAt: "t", contentKey: "k", chunkIndex: 0, chunkCount: 1 }));
  const vectors = new Float32Array(entries.length * EMBEDDING_DIM);
  entries.forEach(([, vector], row) => vectors.set(vector, row * EMBEDDING_DIM));
  return { modelVersion: "test", rows, vectors };
}

beforeEach(() => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn()
    }))
  });
  Object.defineProperty(Element.prototype, "getAnimations", { configurable: true, value: vi.fn(() => []) });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("Related memos", () => {
  const source = memo("source", "How I plan a week\nthree slots a day", "2026-03-02T09:00:00.000Z");
  const notebook = new Map(
    [
      source,
      memo("close", "Weekly planning, again #planning", "2025-11-20T09:00:00.000Z"),
      memo("twin", "How I plan a week", "2026-01-05T09:00:00.000Z"),
      memo("loose", "Calendars in general", "2024-05-01T09:00:00.000Z"),
      memo("binned", "Planning, trashed", "2025-01-01T09:00:00.000Z", "2026-02-01T00:00:00.000Z"),
      memo("far", "Sourdough starter", "2023-01-01T09:00:00.000Z")
    ].map((entry) => [entry.id, entry])
  );
  const vectors = memoVectorsOf(
    indexOf([
      ["source", near(1, 1)],
      ["close", near(0.9, 2)],
      ["twin", near(0.985, 3)],
      ["loose", near(0.8, 4)],
      ["binned", near(0.95, 5)],
      ["far", near(0.3, 6)]
    ])
  );

  function renderRelated(props: Partial<Parameters<typeof RelatedMemosDialog>[0]> = {}) {
    const handlers = { onOpenMemo: vi.fn(), onOpenSettings: vi.fn(), onClose: vi.fn() };
    render(
      <Providers>
        <RelatedMemosDialog source={source} vectors={vectors} status="ready" memos={notebook} {...handlers} {...props} />
      </Providers>
    );
    return handlers;
  }

  it("lists the closest live memos, best first, without Trash or the memo itself", () => {
    renderRelated();
    const dialog = screen.getByRole("dialog", { name: "Related memos" });
    expect(within(dialog).getByText("Close in meaning to “How I plan a week”")).toBeTruthy();
    const rows = within(dialog).getAllByRole("button").filter((button) => button.classList.contains("related-row"));
    expect(rows.map((row) => row.querySelector(".related-excerpt")?.textContent)).toEqual([
      "How I plan a week",
      "Weekly planning, again #planning",
      "Calendars in general"
    ]);
    // A near-copy says so beside its date.
    expect(rows[0].querySelector(".related-meta")?.textContent).toBe("Jan 5, 2026Nearly the same");
    expect(rows[1].querySelector(".related-meta")?.textContent).toBe("Nov 20, 2025");
  });

  it("opens a picked memo once the sheet has gone", async () => {
    const user = userEvent.setup();
    const { onOpenMemo } = renderRelated();
    await user.click(screen.getByText("Weekly planning, again #planning"));
    await waitFor(() => expect(onOpenMemo).toHaveBeenCalledWith("close"));
  });

  it("says why there is nothing to show", () => {
    renderRelated({ vectors: null, status: "preparing" });
    expect(screen.getByRole("status").textContent).toBe("Opening the search index…");
    cleanup();
    renderRelated({ source: memo("new", "Just written", "2026-03-03T09:00:00.000Z"), status: "ready" });
    expect(screen.getByRole("status").textContent).toBe("This memo hasn’t been read yet. It will be in a moment.");
    cleanup();
    renderRelated({ source: notebook.get("far")! });
    expect(screen.getByRole("status").textContent).toBe("Nothing close in meaning yet.");
  });

  it("points to the settings when semantic search has stopped", async () => {
    const user = userEvent.setup();
    const { onOpenSettings } = renderRelated({ status: "error" });
    await user.click(screen.getByRole("button", { name: "Open semantic search" }));
    await waitFor(() => expect(onOpenSettings).toHaveBeenCalledTimes(1));
  });
});

describe("the card's ⋯", () => {
  const props = {
    memo: memo("m", "hello", "2026-07-16T08:00:00.000Z"),
    variant: "normal" as const,
    knownTags: [],
    editing: false,
    savingEdit: false,
    editConflict: false,
    selecting: false,
    selected: false,
    onToggleSelect: vi.fn(),
    onStartEdit: vi.fn(),
    onCancelEdit: vi.fn(),
    onSaveEdit: vi.fn(async () => true),
    onAcceptEditConflict: vi.fn(),
    onTogglePin: vi.fn(),
    onAddTag: vi.fn(),
    onCopy: vi.fn(),
    onShare: vi.fn(),
    onDelete: vi.fn(),
    onRestore: vi.fn(),
    onPurge: vi.fn(),
    onPickTag: vi.fn(),
    onOpenImage: vi.fn(),
    onToggleTask: vi.fn()
  };

  it("offers Related memos only when there are some to find", async () => {
    const user = userEvent.setup();
    const onShowRelated = vi.fn();
    const view = render(
      <Providers>
        <MemoCard {...props} onShowRelated={onShowRelated} />
      </Providers>
    );
    await user.click(screen.getByRole("button", { name: /^Memo actions/ }));
    await user.click(screen.getByRole("menuitem", { name: "Related memos" }));
    expect(onShowRelated).toHaveBeenCalledTimes(1);
    view.unmount();

    render(
      <Providers>
        <MemoCard {...props} />
      </Providers>
    );
    await user.click(screen.getByRole("button", { name: /^Memo actions/ }));
    expect(screen.queryByRole("menuitem", { name: "Related memos" })).toBeNull();
  });
});

describe("tags offered by similar memos", () => {
  function renderSheet(props: Partial<Parameters<typeof BulkTagDialog>[0]> = {}) {
    render(
      <Providers>
        <BulkTagDialog
          scope="memo"
          selectedCount={1}
          knownTags={["work", "reading", "books", "life"]}
          onApply={vi.fn(async () => true)}
          onDismiss={vi.fn()}
          onApplied={vi.fn()}
          {...props}
        />
      </Providers>
    );
  }

  it("lead the chips and are named in the note", () => {
    renderSheet({ recommendedTags: ["books", "reading"] });
    const chips = within(screen.getByRole("group", { name: "Tag suggestions" })).getAllByRole("button");
    expect(chips.map((chip) => chip.textContent)).toEqual(["#books", "#reading", "#work", "#life"]);
    expect(chips.slice(0, 2).every((chip) => chip.classList.contains("is-recommended"))).toBe(true);
    expect(chips[2].classList.contains("is-recommended")).toBe(false);
    expect(screen.getByText((_, element) => element?.tagName === "SPAN" && element.textContent === "Similar memos use #books, #reading.")).toBeTruthy();
  });

  it("never offers a tag the memo already has", () => {
    renderSheet({ recommendedTags: ["books"], ownedTags: ["books"] });
    expect(screen.getByText("Choose an existing tag or type a new one.")).toBeTruthy();
    const chips = within(screen.getByRole("group", { name: "Tag suggestions" })).getAllByRole("button");
    expect(chips.some((chip) => chip.textContent === "#books")).toBe(false);
  });
});

describe("Duplicates in Storage", () => {
  const report: StorageReport = {
    measuredAt: new Date().toISOString(),
    database: { bytes: 2_000_000, limitBytes: 500_000_000 },
    notes: { memos: 5, textBytes: 300, images: 0, imageBytes: 0 },
    trash: { memos: 0, textBytes: 0, images: 0, imageBytes: 0 },
    images: [],
    trashMemos: []
  };
  const notebook = [
    memo("a1", "The same excerpt", "2026-01-01T09:00:00.000Z"),
    memo("a2", "The  same excerpt ", "2026-02-01T09:00:00.000Z"),
    memo("b1", "A paragraph I clipped", "2026-03-01T09:00:00.000Z"),
    memo("b2", "A paragraph I clipped, lightly edited", "2026-04-01T09:00:00.000Z"),
    memo("c", "Unrelated", "2026-05-01T09:00:00.000Z")
  ];

  function renderStorage(props: Partial<Parameters<typeof StoragePane>[0]> & { onClose?: () => void } = {}) {
    const handlers = {
      loadReport: vi.fn(async () => report),
      onClose: vi.fn(),
      onOpenMemo: vi.fn(),
      onOpenTrash: vi.fn(),
      onPurge: vi.fn(async () => undefined),
      onTrashMemo: vi.fn()
    };
    render(
      <Providers>
        <InSettings section="storage" onClose={handlers.onClose}>
          <StoragePane memos={notebook} {...handlers} {...props} />
        </InSettings>
      </Providers>
    );
    return handlers;
  }

  it("finds identical text without semantic search, and lists it on the Duplicates page", async () => {
    const user = userEvent.setup();
    renderStorage();
    const line = await screen.findByText((_, element) => element?.classList.contains("dupe-line") ?? false);
    expect(line.textContent).toBe("2 memos look like copies of one another, in 1 group.");
    await user.click(screen.getByRole("button", { name: "Review" }));
    expect(screen.getByRole("heading", { name: "Same text" })).toBeTruthy();
    expect(document.querySelectorAll(".dupe-group")).toHaveLength(1);
    expect(document.querySelectorAll(".dupe-memo")).toHaveLength(2);
  });

  it("adds near-copies from the vectors, and moves one memo to Trash on its own", async () => {
    const user = userEvent.setup();
    const vectors = memoVectorsOf(
      indexOf([
        ["a1", near(1, 1)],
        ["a2", near(1, 1)],
        ["b1", near(0.5, 2)],
        ["b2", near(0.5, 2)],
        ["c", near(0.1, 3)]
      ])
    );
    const { onTrashMemo } = renderStorage({ vectors, semanticStatus: "ready" });
    await user.click(await screen.findByRole("button", { name: "Review" }));
    await waitFor(() => expect(document.querySelectorAll(".dupe-group")).toHaveLength(2));
    const kinds = [...document.querySelectorAll(".dupe-kind h3")].map((node) => node.textContent);
    expect(kinds).toEqual(["Same text", "Nearly the same"]);
    await user.click(screen.getByRole("button", { name: /^Move to Trash: A paragraph I clipped, lightly edited/ }));
    expect(onTrashMemo).toHaveBeenCalledWith("b2");
  });
});
