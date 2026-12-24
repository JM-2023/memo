import { type RefObject, useEffect } from "react";
import { flushSync } from "react-dom";
import type { ComposerControl, EditorSubmission } from "../components/Editor";
import { sendStatusLabel, sendStatusTone } from "../components/SendStatus";
import { createMemo, trashMemo, updateMemo } from "../lib/api";
import { peekImage } from "../lib/imageCache";
import { announce } from "../lib/liveAnnouncer";
import { freshImages, optimisticMemo, type OutboxEntry } from "../lib/outbox";
import type { OutboxDeps, OutboxQueue, OutboxVoice } from "../lib/outboxQueue";
import { memoMatchesQuery, memoMatchesSearchScope } from "../lib/search";
import { inheritTagContext } from "../lib/tags";
import type { Memo } from "../lib/types";
import type { SyncStatus } from "../lib/useSync";
import { withViewTransition } from "../lib/viewTransition";
import { holdFeedFocus } from "./feedFocus";
import type { Notebook } from "./notebook";
import type { ToastOptions } from "./toasts";
import type { BootstrapLoad } from "./useBootstrapLoad";
import type { Dialogs } from "./useDialogs";
import type { Feed } from "./useFeed";
import type { FeedMotion } from "./useFeedMotion";
import type { Lens } from "./useLens";
import type { MemoActions } from "./useMemoActions";
import type { MemoEditing } from "./useMemoEditing";
import type { Records } from "./useRecords";
import type { Session } from "./useSession";
import type { StorageActions } from "./useStorageActions";
import type { Toasts } from "./useToasts";
import { useI18n } from "../lib/i18n";

interface CreateDeps {
  session: Session;
  records: Records;
  notebook: Notebook;
  lens: Lens;
  memoActions: MemoActions;
  dialogs: Dialogs;
  toaster: Toasts;
  motion: FeedMotion;
  coldLoad: BootstrapLoad;
  feed: Feed;
  editing: MemoEditing;
  storage: StorageActions;
  sendQueue: OutboxQueue;
  composerControlRef: RefObject<ComposerControl | null>;
  dropToLogin: (revoked?: boolean) => void;
  syncStatus: SyncStatus;
  revealMemo: (id: string, missed?: () => void, deep?: boolean) => void;
  createdPlacementRef: RefObject<string | null>;
}

/**
 * Sending a memo: the outbox it waits in, and the card it lands as.
 */
export function useCreate({
  session, records, notebook, lens, memoActions, dialogs, toaster, motion, coldLoad, feed, editing, storage, sendQueue, composerControlRef,
  dropToLogin, syncStatus, revealMemo, createdPlacementRef
}: CreateDeps) {
  const { errorMessage, tr } = useI18n();
  const { leavingRef, loggingOut, phase, phaseRef, sessionEpochRef } = session;
  const { syncState } = records;
  const { applySyncChanges, guard, moveFeed, notifyPeers, runSync, showToast, syncStateRef } = notebook;
  const { activeTag, view } = lens;
  const { handleRestore, memoActionTokensRef, runOptimisticMemoAction } = memoActions;
  const { changingPasscode } = dialogs;
  const { dismissToast, reviseToast } = toaster;
  const { applyRemoteChanges, feedMotion } = motion;
  const { changingPasscodeRef, passcodeChangesRef } = coldLoad;
  const { lensRef } = feed;
  const { reconcileVersionConflict } = editing;
  const { storageFullHelp } = storage;

  /**
   * Land a send, at the press: `apply` puts the memo in the feed, as the
   * outbox's card until the server has it. It comes in at the head of the
   * list as one change of the feed's motion layer — the cards below glide
   * down to make room — and the typed text becomes the new card in a view
   * transition around that change. The composer, cleared inside the same update through
   * onCommitted, morphs shut instead of snapping a frame later, and the
   * sticky bar is captured with it so the text passes under the bar (app.css
   * names both through `data-vt-create`, for this morph only). The cards
   * carry no names: they stay live, and move, under it. Resolves once the
   * DOM holds the new state.
   *
   * The text's journey is a shared name: for the outgoing capture the
   * composer's field carries the new card's `memo-<id>`, and the update takes
   * it off again before the card mounts with it, so the name stays unique.
   * Under reduced motion, without the API, or for a memo whose card is
   * already in the feed (an idempotent retry that sync delivered first)
   * there is no morph: the card drops in — fades in, under reduced motion,
   * as the composer's typed look hands over to the emptied one.
   *
   * The pictures ride along the same way: each composer tile going out
   * carries `sent-img-<id>` for the outgoing capture, and the update hands
   * the name to that picture's cell in the new card (as Lightbox hands its
   * photo's name over), so a tile grows into its cell instead of riding up
   * with the composer's frame.
   */
  /**
   * Decodes primed images for up to a beat before the composer→card morph so
   * they don't grow into a blank cell; yields at once if Esc aborts first.
   */
  function warmCreatedImages(saved: Memo, signal?: AbortSignal): Promise<{ warm: Set<string>; decoders: HTMLImageElement[] }> {
    const decodeWait = 120;
    const morphs = typeof document.startViewTransition === "function" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const decoders: HTMLImageElement[] = [];
    const decoding = saved.images.map((image) => {
      // The variant the card's first render takes: a lone picture the
      // original, a grid the preview (StoredImage, cachedVariant).
      const url = morphs ? peekImage(image.id, saved.images.length === 1 ? "full" : "thumb") : null;
      if (!url || typeof HTMLImageElement.prototype.decode !== "function") return Promise.resolve(null);
      const decoder = new Image();
      decoder.src = url;
      decoders.push(decoder);
      return decoder.decode().then(
        () => image.id,
        () => null
      );
    });
    const warm = new Set<string>();
    for (const task of decoding) void task.then((id) => id && warm.add(id));
    if (decoders.length === 0 || signal?.aborted) return Promise.resolve({ warm, decoders });
    return new Promise((done) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        signal?.removeEventListener("abort", finish);
        done({ warm: new Set(warm), decoders });
      };
      const timer = window.setTimeout(finish, decodeWait);
      signal?.addEventListener("abort", finish, { once: true });
      void Promise.allSettled(decoding).then(finish);
    });
  }

  /** landCreated once its pictures are decoded (`warm`: the ones that are). */
  function landCreatedNow(saved: Memo, data: EditorSubmission, apply: () => void, warm: ReadonlySet<string>, decoders: HTMLImageElement[]): Promise<void> {
    return new Promise((resolve) => {
      const root = document.documentElement;
      const name = `memo-${saved.id}`;
      const field = document.querySelector<HTMLElement>(".composer .editor-field");
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      // The composer stays editable during landing: if the reader has already
      // started typing the next memo, skip the composer→card morph so the new
      // draft never flies into the old card.
      const intact = (field?.querySelector<HTMLTextAreaElement>("textarea")?.value.trim() ?? "") === data.content;
      const shared =
        field !== null &&
        intact &&
        typeof document.startViewTransition === "function" &&
        !reduced &&
        !Array.from(document.querySelectorAll<HTMLElement>(".memo-slot[data-vt]")).some((slot) => slot.dataset.vt === name);
      // The commit, as the motion layer's change. A morph closing the
      // composer, or reduced motion's hand-over, wants the emptied field at
      // its new height at once; otherwise it eases down on its own.
      const land = (morphed: boolean, then?: () => void) =>
        feedMotion.run(
          "create",
          [saved.id],
          () => {
            flushSync(() => {
              apply();
              data.onCommitted?.(morphed || reduced);
            });
            then?.();
          },
          { morphed: morphed ? saved.id : undefined }
        );
      if (!shared) {
        try {
          land(false);
        } finally {
          decoders.length = 0;
          resolve();
        }
        return;
      }
      // Where a box's first line of text starts, from its border box.
      const firstLine = (frame: HTMLElement, text: HTMLElement | null) => {
        if (!text) return null;
        const outer = frame.getBoundingClientRect();
        const inner = text.getBoundingClientRect();
        const style = getComputedStyle(text);
        const px = (value: string) => Number.parseFloat(value) || 0;
        const leading = (px(style.lineHeight) - px(style.fontSize)) / 2;
        return {
          x: inner.left - outer.left + px(style.borderLeftWidth) + px(style.paddingLeft),
          y: inner.top - outer.top + px(style.borderTopWidth) + px(style.paddingTop) + Math.max(0, leading) - text.scrollTop
        };
      };
      const typed = firstLine(field, field.querySelector<HTMLElement>("textarea"));
      // Named for the outgoing capture: the field, the composer tiles going
      // out with it, and — through the root's mark — the composer and the bar.
      field.style.viewTransitionName = name;
      root.dataset.vtCreate = saved.id;
      const sent = new Set(saved.images.map((image) => image.id));
      const riders = Array.from(document.querySelectorAll<HTMLElement>(".composer .attachment[data-image-id]:not(.is-removing)")).filter(
        (tile) => sent.has(tile.dataset.imageId ?? "") && warm.has(tile.dataset.imageId ?? "")
      );
      for (const tile of riders) {
        tile.style.viewTransitionName = `sent-img-${tile.dataset.imageId}`;
        tile.style.setProperty("view-transition-class", "sent-img");
      }
      const unname = () => {
        field.style.viewTransitionName = "";
        for (const tile of riders) {
          tile.style.viewTransitionName = "";
          tile.style.removeProperty("view-transition-class");
        }
      };
      let landed: HTMLElement | null = null;
      // The card cells that took the tiles' names over.
      const cells: HTMLElement[] = [];
      const transition = withViewTransition((animated) => {
        unname();
        try {
          land(animated, () => {
            // The arriving half of the pair: named and classed so app.css
            // can seat the composer's text on the card's own text as the two
            // cross-fade, by the distance between the two first lines.
            landed = animated ? document.querySelector<HTMLElement>(`.memo-slot[data-vt="${name}"]`) : null;
            if (!landed) return;
            landed.style.viewTransitionName = name;
            landed.style.setProperty("view-transition-class", "sent");
            const card = firstLine(landed, landed.querySelector<HTMLElement>(".memo-content"));
            if (typed && card) {
              root.style.setProperty("--sent-dx", `${card.x - typed.x}px`);
              root.style.setProperty("--sent-dy", `${card.y - typed.y}px`);
            }
            for (const tile of riders) {
              const id = tile.dataset.imageId ?? "";
              const index = saved.images.findIndex((image) => image.id === id);
              const cell = landed.querySelector<HTMLElement>(`.memo-images > [data-lightbox-index="${index}"]`);
              if (index < 0 || !cell) continue;
              cell.style.viewTransitionName = `sent-img-${id}`;
              cell.style.setProperty("view-transition-class", "sent-img");
              cells.push(cell);
            }
            // A slot's content-visibility leaves a just-mounted card's
            // insides unrendered at capture, and names in there unseen.
            if (cells.length > 0) landed.style.contentVisibility = "visible";
          });
        } finally {
          resolve();
        }
      });
      // The marks last exactly as long as the transition that reads them.
      const clear = () => {
        unname();
        for (const cell of cells) {
          cell.style.viewTransitionName = "";
          cell.style.removeProperty("view-transition-class");
        }
        if (cells.length > 0) landed?.style.removeProperty("content-visibility");
        // The decoded pictures needed holding only until the card drew them.
        decoders.length = 0;
        if (landed) {
          landed.style.viewTransitionName = "";
          landed.style.removeProperty("view-transition-class");
        }
        if (root.dataset.vtCreate !== saved.id) return;
        delete root.dataset.vtCreate;
        root.style.removeProperty("--sent-dx");
        root.style.removeProperty("--sent-dy");
      };
      if (transition) void transition.finished.then(clear, clear);
      else clear();
    });
  }

  /**
   * Send. The memo lands as its card at the press — the composer→card morph
   * plays now, not after the round trip — and the composer is free for the
   * next one at once. The queue takes it to the server behind that
   * (lib/outboxQueue): the card says "Sending…" only if the trip takes a
   * while, and says so, with what can be done, if it fails.
   */
  async function handleCreate(data: EditorSubmission): Promise<boolean> {
    if (data.signal?.aborted) return false;
    const tag = activeTag;
    const content = tag ? inheritTagContext(data.content, tag) : data.content;
    const entry: OutboxEntry = {
      id: data.clientId,
      memo: optimisticMemo(data.clientId, content, data.newImages),
      content,
      draft: data.content,
      tag,
      images: data.newImages,
      selection: data.selection ?? { start: data.content.length, end: data.content.length },
      status: "sending",
      failure: null
    };
    const warmed = entry.memo.images.length > 0 ? await warmCreatedImages(entry.memo, data.signal) : { warm: new Set<string>(), decoders: [] as HTMLImageElement[] };
    if (data.signal?.aborted) {
      warmed.decoders.length = 0;
      return false;
    }
    // The composer stays up under a search, a day or a filter, and a memo
    // those lenses exclude would just vanish as the editor clears — read
    // as a failed send. Say where it went and offer the way to it.
    const id = entry.id;
    const inMemos = lensRef.current.view === "memos";
    const hidden = inMemos && !lensShows(entry.memo);
    if (inMemos && !hidden) {
      // In the view, but maybe past the render window (see the effect —
      // it runs as the memo lands, so this is marked first).
      createdPlacementRef.current = id;
      window.setTimeout(() => {
        if (createdPlacementRef.current === id) createdPlacementRef.current = null;
      }, 1000);
    }
    await sendQueue.send(entry, {
      hidden,
      land: async (admit) => {
        await landCreatedNow(entry.memo, data, admit, warmed.warm, warmed.decoders);
        // A small knock as the card lands under a finger.
        if (window.matchMedia?.("(pointer: coarse)").matches) navigator.vibrate?.(8);
      }
    });
    return true;
  }

  /** Whether the feed as it stands shows `memo` (a send's card, or the memo it became). */
  function lensShows(memo: Memo): boolean {
    const lens = lensRef.current;
    return lens.view === "memos" && memoMatchesSearchScope(memo, lens) && memoMatchesQuery(memo, lens.parsedQuery);
  }

  /**
   * A send the server has, said: by the stamp to the eye and in words to a
   * screen reader — or, when the view hides the memo, by a toast with the
   * way to it (the one that spoke for the hidden card, where there was one).
   */
  function saySent(saved: Memo, said: { toast: number } | undefined, leaves: boolean): number | void {
    if (!lensShows(saved) && (leaves || said)) {
      return reviseToast(said?.toast ?? 0, sendStatusLabel("sent", tr, "toast"), "info", {
        ...showSendAction(saved.id),
        sendStatus: "sent"
      });
    }
    // In view after all (the reader went to it): the card says the rest.
    if (said?.toast) dismissToast(said.toast);
    announce(sendStatusLabel("sent", tr, "card"));
  }

  /**
   * Put a sent memo back into the composer: the text as it was typed (with
   * the lens's tag written out if the lens has moved on), the pictures under
   * fresh ids, the caret where it was. False when the composer holds
   * anything — a draft is never clobbered.
   */
  function recallIntoComposer(entry: OutboxEntry): boolean {
    const control = composerControlRef.current;
    if (!control || view !== "memos") return false;
    const typed = entry.tag !== null && entry.tag === activeTag;
    return control.recall({
      content: typed ? entry.draft : entry.content,
      newImages: freshImages(entry.images),
      selectionStart: entry.selection.start,
      selectionEnd: entry.selection.end
    });
  }

  /**
   * ⌘Z on a send the server confirmed a moment ago: its text and pictures are
   * back in the composer while the stored copy goes to Trash (OutboxQueue.undoLast),
   * and the toast says so clearly so the reader knows a copy moved to Trash.
   */
  function trashUndoneSend(memo: Memo, said?: { toast: number }) {
    const toastId = reviseToast(
      said?.toast ?? 0,
      tr("Back in the composer — the sent copy moved to Trash", "已撤回到输入框，发出的副本已移入回收站"),
      "info"
    );
    void (async () => {
      try {
        await runOptimisticMemoAction(memo, { deletedAt: new Date().toISOString() }, async () => (await guard(() => trashMemo(memo.id, memo.seq)))?.memo ?? null);
      } catch (cause) {
        if (reconcileVersionConflict(cause)) return;
        reviseToast(toastId, errorMessage(cause, "Couldn’t delete the memo.", "删除笔记失败"), "error");
      }
    })();
  }

  /**
   * A memo taken back (or discarded) that reached the server after all: it
   * was sent, so it goes to Trash with the way back on its toast — nothing
   * doubled, nothing lost.
   */
  async function trashReturned(memo: Memo) {
    try {
      const trashed = await runOptimisticMemoAction(
        memo,
        { deletedAt: new Date().toISOString() },
        async () => (await guard(() => trashMemo(memo.id, memo.seq)))?.memo ?? null
      );
      if (!trashed) return;
      showToast(tr("That memo had reached the server after all — moved it to Trash", "这条笔记其实已经发出，已移入回收站"), "info", {
        action: { label: tr("Undo", "撤销"), run: () => void handleRestore(trashed) }
      });
    } catch (cause) {
      if (reconcileVersionConflict(cause)) return;
      showToast(errorMessage(cause, "Couldn’t delete the memo.", "删除笔记失败"), "error");
    }
  }

  // What the queue says, in App's words and places: the toast that speaks
  // for a card the view hides (through the shared <SendStatus>), the live
  // region for one in view.
  const showSendAction = (id: string): ToastOptions => ({
    action: { label: tr("Show", "显示"), run: (missed) => revealMemo(id, missed), movesFocus: true }
  });
  const sendVoice: OutboxVoice = {
    sending: (id) =>
      showToast(sendStatusLabel("sending", tr, "toast"), "info", {
        ...showSendAction(id),
        sendId: id,
        sendStatus: "sending"
      }),
    failedHidden: (id, toast, state) =>
      reviseToast(toast, sendStatusLabel(state, tr, "toast"), sendStatusTone(state), {
        ...showSendAction(id),
        sendId: id,
        sendStatus: state
      }),
    sent: saySent,
    retrying: () => announce(sendStatusLabel("retrying", tr, "card"), "assertive"),
    offline: () => announce(sendStatusLabel("failed", tr, "card"), "assertive"),
    refused: (cause) => void showToast(errorMessage(cause, "Couldn’t send the memo.", "笔记发送失败"), "error", storageFullHelp(cause)),
    purged: () => void showToast(tr("That memo was sent earlier and has since been deleted for good", "这条笔记之前已经发出，后来被彻底删除了")),
    composerBusy: () => void showToast(tr("Send or clear what’s in the composer first", "先发出或清空输入框里的内容")),
    tookBack: (said) => {
      if (said?.toast) dismissToast(said.toast);
      announce(tr("Took the memo back into the composer", "已撤回到输入框"));
    },
    discarded: (undo, said) =>
      void reviseToast(said?.toast ?? 0, tr("Discarded the unsent memo", "已舍弃这条未发送的笔记"), "info", {
        action: { label: tr("Undo", "撤销"), run: undo }
      })
  };
  // The queue reads these as it works, so they are this render's.
  const sendDeps: OutboxDeps = {
    create: createMemo,
    update: updateMemo,
    signedIn: () => phaseRef.current === "ready",
    changingPasscode: () => changingPasscodeRef.current,
    leaving: () => leavingRef.current,
    session: () => ({ epoch: sessionEpochRef.current, passcodeChanges: passcodeChangesRef.current }),
    dropToLogin: () => dropToLogin(),
    stored: (id) => syncStateRef.current.memos.get(id),
    store: (saved) => applySyncChanges([saved], [], []),
    storeRemote: (saved) => applyRemoteChanges([saved], [], []),
    sync: () => void runSync(),
    notifyPeers: () => notifyPeers(),
    shows: lensShows,
    move: moveFeed,
    holdFocus: (id) => holdFeedFocus(id),
    recall: recallIntoComposer,
    busy: (id) => memoActionTokensRef.current.has(id),
    trashUndone: trashUndoneSend,
    trashReturned: (memo) => void trashReturned(memo),
    voice: sendVoice
  };
  sendQueue.connect(sendDeps);

  // What sync says about the queue (OutboxQueue.settle): a memo it brings
  // in that waits there with no request in flight was stored all along (its
  // answer lost): sent. One taken back or discarded that it brings in goes
  // to Trash.
  useEffect(() => {
    sendQueue.settle(syncState.memos);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs as the truth moves
  }, [syncState.memos]);

  // The link coming back is the retry the reader would have pressed: pulls
  // succeeding again, a sign-in, the end of a passcode change (sends pause
  // while the cookie changes hands). The browser going online and the page
  // coming back into view are the queue's own cues (useOutbox).
  const syncHealthy = syncStatus.online && !syncStatus.degraded;
  useEffect(() => {
    if (phase === "ready" && !changingPasscode && !loggingOut && syncHealthy) sendQueue.resume("link");
  }, [phase, changingPasscode, loggingOut, syncHealthy, sendQueue]);

  return { handleCreate };
}
